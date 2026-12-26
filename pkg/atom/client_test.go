// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNoAnswerIsNotADecision(t *testing.T) {
	server := atomtest.New(t)
	client := server.Client()
	object := atom.Object{Model: atom.ModelChannel, ID: "any"}

	for _, status := range []int{http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusTooManyRequests} {
		server.Fail(status)
		_, err := client.Check(t.Context(), "workspace", atom.ActionPublish, object)
		assert.ErrorIs(t, err, atom.ErrUnavailable, "status %d", status)
	}

	down := httptest.NewServer(http.NotFoundHandler())
	down.Close()
	_, err := atom.NewClient(atom.Config{URL: down.URL, Token: "token"}).Check(t.Context(), "workspace", atom.ActionPublish, object)
	assert.ErrorIs(t, err, atom.ErrUnavailable)

	for _, status := range []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusNotFound, http.StatusConflict} {
		server.Fail(status)
		_, err := client.GetEntity(t.Context(), "any")
		require.Error(t, err)
		assert.NotErrorIs(t, err, atom.ErrUnavailable, "status %d is an answer", status)
	}
}

func TestCheckReadsForbiddenAsNo(t *testing.T) {
	server := atomtest.New(t)
	server.Fail(http.StatusForbidden)
	allowed, err := server.Client().Check(t.Context(), "other workspace", atom.ActionPublish, atom.Object{Model: atom.ModelChannel, ID: "any"})
	require.NoError(t, err)
	assert.False(t, allowed)
}

func TestErrorCarriesAtomsWords(t *testing.T) {
	server := atomtest.New(t)
	_, err := server.Client().GetEntity(t.Context(), "missing")
	assert.True(t, atom.IsNotFound(err))
	assert.EqualError(t, err, "atom request failed with status 404: no such record")
}

func TestWithTokenNeverFallsBack(t *testing.T) {
	server := atomtest.New(t)
	for _, token := range []string{"", "unknown"} {
		_, err := server.Client().WithToken(token).ListWorkspaces(t.Context(), atom.WorkspaceQuery{})
		assert.True(t, atom.IsUnauthenticated(err), "token %q", token)
	}
}

// signIns answers like an Atom that knows only its newest session.
type signIns struct {
	count  atomic.Int64
	valid  atomic.Value
	expiry time.Duration
}

func (s *signIns) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if r.URL.Path == "/auth/login" {
		token := "session-" + time.Now().Add(time.Duration(s.count.Add(1))).Format(time.RFC3339Nano)
		s.valid.Store(token)
		_, _ = w.Write([]byte(`{"token":"` + token + `","expires_at":"` + time.Now().Add(s.expiry).UTC().Format(time.RFC3339Nano) + `"}`))
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+s.valid.Load().(string) {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	_, _ = w.Write([]byte(`{"items":[],"total":0}`))
}

func TestServiceSignsInOnce(t *testing.T) {
	atomServer := &signIns{expiry: time.Hour}
	server := httptest.NewServer(atomServer)
	defer server.Close()
	client := atom.NewClient(atom.Config{URL: server.URL, Username: "service", Secret: "secret"})
	list := func(ctx context.Context) error {
		_, err := client.ListWorkspaces(ctx, atom.WorkspaceQuery{})
		return err
	}

	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() { assert.NoError(t, list(t.Context())) })
	}
	wg.Wait()
	assert.EqualValues(t, 1, atomServer.count.Load())

	atomServer.valid.Store("another session")
	require.NoError(t, list(t.Context()), "a revoked session is replaced")
	assert.EqualValues(t, 2, atomServer.count.Load())
}

func TestServiceSignsInAgainBeforeExpiry(t *testing.T) {
	atomServer := &signIns{expiry: 10 * time.Second}
	server := httptest.NewServer(atomServer)
	defer server.Close()
	client := atom.NewClient(atom.Config{URL: server.URL, Username: "service", Secret: "secret"})
	for range 2 {
		_, err := client.ListWorkspaces(t.Context(), atom.WorkspaceQuery{})
		require.NoError(t, err)
	}
	assert.EqualValues(t, 2, atomServer.count.Load())
}
