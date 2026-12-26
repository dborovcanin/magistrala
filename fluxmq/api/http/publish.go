// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package http exposes user-authenticated message publishing for the MG UI.
package http

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/absmach/magistrala/fluxmq"
	"github.com/absmach/magistrala/pkg/atom"
	smqauthn "github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/pkg/errors"
	"github.com/absmach/magistrala/pkg/messaging"
	"github.com/go-chi/chi/v5"
)

const (
	contentType = "application/json"
	httpProto   = "http"
)

var (
	errPublish        = errors.NewAuthZError("user is not allowed to publish to channel")
	errDevice         = errors.NewAuthZError("user is not allowed to use publisher device")
	errNotConnected   = errors.NewAuthZError("publisher device is not connected for publish")
	errInvalidToken   = errors.NewAuthNError("invalid bearer token")
	errAtomNoResponse = errors.NewUnavailableError("access could not be checked, try again")
)

type publishRequest struct {
	DeviceID string          `json:"device_id"`
	Subtopic string          `json:"subtopic"`
	Payload  json.RawMessage `json:"payload"`
}

type publishResponse struct {
	Status string `json:"status"`
}

type errorResponse struct {
	Error string `json:"error"`
}

type publishHandler struct {
	authn     smqauthn.Authentication
	atom      *atom.Client
	publisher messaging.Publisher
	logger    *slog.Logger
}

// MakePublishHandler returns an HTTP handler with which people send a message to
// a channel, as themselves or in the name of a device. What they may do is
// asked with their own token. Whether the device is connected to the channel is
// asked by atomClient, which has to be allowed to ask about others.
func MakePublishHandler(
	authn smqauthn.Authentication,
	atomClient *atom.Client,
	publisher messaging.Publisher,
	logger *slog.Logger,
) http.Handler {
	h := publishHandler{
		authn:     authn,
		atom:      atomClient,
		publisher: publisher,
		logger:    logger,
	}
	r := chi.NewRouter()
	r.Post("/{workspaceID}/channels/{channelID}/messages", h.publish)
	r.Get("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", contentType)
		w.WriteHeader(http.StatusOK)
		if err := json.NewEncoder(w).Encode(publishResponse{Status: "ok"}); err != nil {
			return
		}
	})
	return r
}

func (h publishHandler) publish(w http.ResponseWriter, r *http.Request) {
	workspaceID, validWorkspace := fluxmq.CanonicalID(chi.URLParam(r, "workspaceID"))
	channelID, validChannel := fluxmq.CanonicalID(chi.URLParam(r, "channelID"))
	if !validWorkspace || !validChannel {
		writeError(w, http.StatusBadRequest, "workspaceID and channelID have to be ids")
		return
	}

	token := bearerToken(r)
	if token == "" {
		writeError(w, http.StatusUnauthorized, "bearer token is required")
		return
	}
	session, err := h.authn.Authenticate(r.Context(), token)
	if err != nil {
		writeRefusal(w, err, errInvalidToken)
		return
	}

	var req publishRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid publish request")
		return
	}
	payload, err := payloadBytes(req.Payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	subtopic, err := messaging.ParsePublishSubtopic(cleanSubtopic(req.Subtopic))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid subtopic")
		return
	}

	channel := atom.Object{Model: atom.ModelChannel, ID: channelID}
	if err := h.atom.WithToken(token).Authorize(r.Context(), workspaceID, atom.ActionPublish, channel); err != nil {
		writeRefusal(w, err, errPublish)
		return
	}
	publisherID := session.UserID
	if req.DeviceID != "" {
		if publisherID, err = h.devicePublisher(r.Context(), workspaceID, channel, token, req.DeviceID); err != nil {
			writeRefusal(w, err, errDevice)
			return
		}
	}

	topic := messaging.EncodeTopicSuffix(workspaceID, channelID, subtopic)

	msg := &messaging.Message{
		Workspace: workspaceID,
		Channel:   channelID,
		Subtopic:  subtopic,
		Publisher: publisherID,
		ClientId:  session.UserID,
		Protocol:  httpProto,
		Payload:   payload,
		Created:   time.Now().UnixNano(),
	}
	if err := h.publisher.Publish(r.Context(), topic, msg); err != nil {
		writeError(w, http.StatusBadGateway, "failed to publish message")
		return
	}

	w.Header().Set("Content-Type", contentType)
	w.WriteHeader(http.StatusAccepted)
	if err := json.NewEncoder(w).Encode(publishResponse{Status: "accepted"}); err != nil {
		return
	}
}

// devicePublisher returns the id of a device in whose name the owner of token
// may publish: one they can read, that could have sent the message itself.
func (h publishHandler) devicePublisher(ctx context.Context, workspaceID string, channel atom.Object, token, deviceID string) (string, error) {
	device, err := h.atom.WithToken(token).GetDevice(ctx, workspaceID, deviceID)
	if err != nil {
		return "", atom.ServiceError(err)
	}
	decision, err := h.atom.CheckSubject(ctx, workspaceID, device.ID, atom.ActionPublish, channel)
	if err != nil {
		// Even a refusal is not about the person: this service lacks a right.
		h.logger.Error("Atom did not say whether a device may publish", slog.Any("error", err))
		return "", errAtomNoResponse
	}
	if !decision.Allowed {
		return "", errNotConnected
	}
	return device.ID, nil
}

func bearerToken(r *http.Request) string {
	token := r.Header.Get("Authorization")
	return strings.TrimPrefix(token, "Bearer ")
}

func payloadBytes(raw json.RawMessage) ([]byte, error) {
	if len(raw) == 0 {
		return nil, fmt.Errorf("payload is required")
	}
	if raw[0] == '"' {
		var value string
		if err := json.Unmarshal(raw, &value); err != nil {
			return nil, fmt.Errorf("payload must be a string or JSON value")
		}
		return []byte(value), nil
	}
	return raw, nil
}

func cleanSubtopic(subtopic string) string {
	return strings.Trim(strings.ReplaceAll(subtopic, ".", "/"), "/")
}

// writeRefusal answers why a message was not sent. That Atom gave no answer is
// told apart from a refusal, and other details stay here.
func writeRefusal(w http.ResponseWriter, err, refusal error) {
	status := http.StatusForbidden
	switch {
	case errors.Contains(err, errors.ErrUnavailable), errors.Contains(err, errAtomNoResponse):
		status, refusal = http.StatusServiceUnavailable, errAtomNoResponse
	case errors.Contains(err, errNotConnected):
		refusal = errNotConnected
	case errors.Contains(err, errors.ErrAuthentication):
		status, refusal = http.StatusUnauthorized, errInvalidToken
	}
	writeError(w, status, refusal.Error())
}

func writeError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", contentType)
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(errorResponse{Error: message}); err != nil {
		return
	}
}
