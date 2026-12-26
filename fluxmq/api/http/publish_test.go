// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	atomauthn "github.com/absmach/magistrala/pkg/authn/atom"
	"github.com/absmach/magistrala/pkg/messaging"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type outbox struct {
	topic   string
	message *messaging.Message
}

func (o *outbox) Publish(_ context.Context, topic string, message *messaging.Message) error {
	o.topic, o.message = topic, message
	return nil
}

func (o *outbox) Close() error { return nil }

func TestPublish(t *testing.T) {
	const person = "person"
	server, ctx := atomtest.New(t), t.Context()
	client := server.Client()
	workspace, err := client.CreateWorkspace(ctx, atom.Workspace{Name: "Acme"})
	require.NoError(t, err)
	channel, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace.ID, Name: "Commands"})
	require.NoError(t, err)
	devices := map[string]string{}
	for _, name := range []string{"connected", "not connected", "hidden"} {
		device, err := client.CreateDevice(ctx, atom.Device{Workspace: workspace.ID, Name: name})
		require.NoError(t, err)
		devices[name] = device.ID
		if name != "hidden" {
			server.Allow(person, atom.ActionRead, atom.ModelDevice, device.ID)
		}
		if name != "not connected" {
			server.Allow(device.ID, atom.ActionPublish, atom.ModelChannel, channel.ID)
		}
	}
	server.Allow(person, atom.ActionPublish, atom.ModelChannel, channel.ID)

	sent := &outbox{}
	handler := MakePublishHandler(atomauthn.New(atom.Config{URL: server.URL}), client, sent, slog.New(slog.DiscardHandler))
	post := func(token, channel, body string) *httptest.ResponseRecorder {
		*sent = outbox{}
		r := httptest.NewRequest(http.MethodPost, "/"+workspace.ID+"/channels/"+channel+"/messages", strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+token)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}

	cases := []struct {
		desc, token, channel, body string
		status                     int
		publisher, topic, payload  string
	}{
		{desc: "as oneself", body: `{"payload":"on","subtopic":".pump.1."}`, status: 202, publisher: person, topic: "/pump/1", payload: "on"},
		{desc: "a JSON payload", body: `{"payload":{"v":1}}`, status: 202, publisher: person, payload: `{"v":1}`},
		{desc: "as a device", body: `{"payload":"on","device_id":"` + devices["connected"] + `"}`, status: 202, publisher: devices["connected"], payload: "on"},
		{desc: "as a device that is not connected", body: `{"payload":"on","device_id":"` + devices["not connected"] + `"}`, status: 403},
		{desc: "as a device they cannot see", body: `{"payload":"on","device_id":"` + devices["hidden"] + `"}`, status: 403},
		{desc: "by somebody else", token: server.Token("stranger"), body: `{"payload":"on"}`, status: 403},
		{desc: "with a bad token", token: "atom_unknown", body: `{"payload":"on"}`, status: 401},
		{desc: "to a route", channel: "commands", body: `{"payload":"on"}`, status: 400},
		{desc: "to a wildcard", body: `{"payload":"on","subtopic":"#"}`, status: 400},
		{desc: "without a payload", body: `{}`, status: 400},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			if tc.token == "" {
				tc.token = server.Token(person)
			}
			if tc.channel == "" {
				tc.channel = channel.ID
			}
			w := post(tc.token, tc.channel, tc.body)
			require.Equal(t, tc.status, w.Code, w.Body.String())
			if tc.status != http.StatusAccepted {
				assert.Nil(t, sent.message)
				return
			}
			assert.Equal(t, workspace.ID+"/c/"+channel.ID+tc.topic, sent.topic)
			assert.Equal(t, tc.publisher, sent.message.GetPublisher())
			assert.Equal(t, person, sent.message.GetClientId())
			assert.Equal(t, tc.payload, string(sent.message.GetPayload()))
		})
	}

	server.Fail(http.StatusInternalServerError)
	w := post(server.Token(person), channel.ID, `{"payload":"on"}`)
	assert.Equal(t, http.StatusServiceUnavailable, w.Code)
	assert.Nil(t, sent.message)
}
