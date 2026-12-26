// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	atomauthn "github.com/absmach/magistrala/pkg/authn/atom"
	"github.com/absmach/magistrala/readers"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestAuthorizer(p *plant) *readAuthorizer {
	cfg := atom.Config{URL: p.atom.URL}
	return newReadAuthorizer(atomauthn.New(cfg), atom.NewClient(cfg))
}

func (p *plant) scope(a *readAuthorizer, subject string) *readers.DeviceScope {
	p.t.Helper()
	grant, err := a.authorize(p.t.Context(), p.workspace, p.channel, p.atom.Token(subject))
	require.NoError(p.t, err)
	return grant.scope
}

// loads counts the grants that were read from Atom since it was last asked.
func loads(server *atomtest.Server) int {
	count := 0
	for _, request := range server.Requests() {
		if strings.HasSuffix(request, "/authz/authorized-ids") {
			count++
		}
	}
	return count
}

func TestDeviceScope(t *testing.T) {
	meter := atom.Device{ID: "b", ExternalID: "serial-b"}
	gateway := atom.Device{ID: "a", ExternalID: "serial-a", IsGateway: true}
	plain := atom.Device{ID: "c"}
	got := newDeviceScope([]string{"c", "d", "b", "a"}, []atom.Device{meter, gateway, plain, {ID: "e", ExternalID: "serial-e"}})
	assert.Equal(t, &readers.DeviceScope{
		PublisherIDs: []string{"a", "b", "c", "d"},
		// Neither the gateway nor d, of which nothing is known, is taken at its
		// word that what it publishes is its own.
		SelfPublisherIDs: []string{"b", "c"},
		// A device without a serial adds none, and e is not authorized.
		DeviceIDs: []string{"serial-a", "serial-b"},
	}, got)
}

func TestNothingIsNeverEverything(t *testing.T) {
	for _, grant := range []readGrant{{}, {scope: &readers.DeviceScope{}}} {
		_, _, ok := grant.narrow(nil, nil)
		assert.False(t, ok)
	}
	scope := &readers.DeviceScope{}
	assert.Equal(t, []string{}, scope.Publishers(), "an empty array, not NULL")
	assert.Equal(t, []string{}, scope.Devices(), "an empty array, not NULL")
}

func TestGrantIsRememberedForAWhile(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz, clock := newTestAuthorizer(p), time.Now()
	authz.now = func() time.Time { return clock }
	p.scope(authz, customer)
	require.Equal(t, 1, loads(p.atom))

	p.atom.Deny(customer, atom.ActionReadMessages, atom.ModelDevice, p.meters[0].ID)
	clock = clock.Add(readAuthzCacheTTL - time.Second)
	assert.Equal(t, scopeOf(p.meters[0]), p.scope(authz, customer))
	assert.Zero(t, loads(p.atom))

	clock = clock.Add(2 * time.Second)
	assert.Nil(t, p.scope(authz, customer), "what was taken away does not outlive the time limit")
	assert.Len(t, authz.workspaces[p.workspace].grants, 1, "and the old answer is gone")
}

func TestChannelIsCheckedEveryTime(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz := newTestAuthorizer(p)
	p.scope(authz, customer)
	p.atom.Deny(customer, atom.ActionReadMessages, atom.ModelChannel, p.channel)
	_, err := authz.authorize(t.Context(), p.workspace, p.channel, p.atom.Token(customer))
	assert.Error(t, err)
}

func TestGrantsAreKeptApart(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	p.share("second", p.meters[2])
	p.atom.Allow("second", atom.ActionReadMessages, atom.ModelChannel, p.channel)
	authz := newTestAuthorizer(p)
	assert.Equal(t, scopeOf(p.meters[0]), p.scope(authz, customer))
	assert.Equal(t, scopeOf(p.meters[2]), p.scope(authz, "second"))
	loads(p.atom)

	// A second token of the same person may allow less than the first.
	_, err := authz.grant(t.Context(), p.workspace, customer, p.atom.Token("second"))
	require.NoError(t, err)
	assert.Equal(t, 1, loads(p.atom))

	require.NoError(t, authz.Invalidate(t.Context(), "another workspace"))
	p.scope(authz, customer)
	assert.Zero(t, loads(p.atom), "a change elsewhere is no concern of this one")
}

func TestInvalidate(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz := newTestAuthorizer(p)
	p.scope(authz, customer)
	p.atom.Deny(customer, atom.ActionReadMessages, atom.ModelDevice, p.meters[0].ID)
	for range 2 {
		require.NoError(t, authz.Invalidate(t.Context(), p.workspace), "events may come twice")
	}
	assert.Nil(t, p.scope(authz, customer))
}

// A change that comes while Atom is being asked must reach that very request.
func TestInvalidateDuringALoad(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz := newTestAuthorizer(p)
	calls := 0
	authz.now = func() time.Time {
		// The first load reads the clock when it starts, and the answer it is
		// about to get is the one before this change.
		if calls++; calls == 1 {
			require.NoError(t, authz.Invalidate(context.Background(), p.workspace))
		}
		return time.Now()
	}
	p.scope(authz, customer)
	assert.Equal(t, 2, loads(p.atom), "asked again")
	p.scope(authz, customer)
	assert.Zero(t, loads(p.atom), "the second answer is kept")
}

func TestConcurrentRequestsShareALoad(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz, token := newTestAuthorizer(p), p.atom.Token(customer)
	var wg sync.WaitGroup
	for range 20 {
		wg.Go(func() {
			grant, err := authz.grant(t.Context(), p.workspace, customer, token)
			assert.NoError(t, err)
			assert.Equal(t, scopeOf(p.meters[0]), grant.scope)
		})
	}
	wg.Wait()
	assert.Less(t, loads(p.atom), 20)
}

func TestOutageIsNotRemembered(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	authz, token := newTestAuthorizer(p), p.atom.Token(customer)
	p.atom.Fail(http.StatusInternalServerError)
	_, err := authz.grant(t.Context(), p.workspace, customer, token)
	require.ErrorIs(t, err, atom.ErrUnavailable)
	p.atom.Fail(0)
	assert.Equal(t, scopeOf(p.meters[0]), p.scope(authz, customer))
}

func BenchmarkNarrow(b *testing.B) {
	for _, size := range []int{100, 10000} {
		b.Run(fmt.Sprintf("devices=%d", size), func(b *testing.B) {
			scope := &readers.DeviceScope{}
			for i := range size {
				scope.DeviceIDs = append(scope.DeviceIDs, fmt.Sprintf("serial-%d", i))
			}
			slices.Sort(scope.DeviceIDs)
			grant := readGrant{scope: scope}
			for b.Loop() {
				grant.narrow(nil, []string{"serial-42", "unknown"})
			}
		})
	}
}
