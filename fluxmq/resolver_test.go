// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package fluxmq_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/absmach/magistrala/fluxmq"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestResolve(t *testing.T) {
	server, ctx := atomtest.New(t), t.Context()
	client := server.Client()
	workspace, err := client.CreateWorkspace(ctx, atom.Workspace{Name: "Acme", Alias: "acme"})
	require.NoError(t, err)
	other, err := client.CreateWorkspace(ctx, atom.Workspace{Name: "Other", Alias: "other"})
	require.NoError(t, err)
	channel, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace.ID, Name: "Telemetry", Route: "telemetry"})
	require.NoError(t, err)
	device, err := client.CreateDevice(ctx, atom.Device{Workspace: workspace.ID, Name: "Meter"})
	require.NoError(t, err)

	resolver, err := fluxmq.NewResolver(client, fluxmq.CacheConfig{NumCounters: 1000, MaxCost: 10000, BufferItems: 64, TTL: time.Minute})
	require.NoError(t, err)

	cases := []struct {
		desc, client, workspace, channel string
		err                              error
	}{
		{"ids", device.ID, workspace.ID, channel.ID, nil},
		{"ids in capitals", "", strings.ToUpper(workspace.ID), strings.ToUpper(channel.ID), nil},
		{"alias and route", device.ID, "acme", "telemetry", nil},
		{"id and route", "", workspace.ID, "telemetry", nil},
		{"alias of another workspace", device.ID, "other", "telemetry", fluxmq.ErrUnknownWorkspace},
		{"alias nobody has", device.ID, "nobody", "telemetry", fluxmq.ErrUnknownWorkspace},
		{"route of another workspace", "", other.ID, "telemetry", fluxmq.ErrUnknownChannel},
		{"route nobody has", device.ID, "acme", "nothing", fluxmq.ErrUnknownChannel},
		{"wildcards", device.ID, "+", "+", fluxmq.ErrUnknownWorkspace},
		{"no route", device.ID, workspace.ID, "", fluxmq.ErrUnknownChannel},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			workspaceID, channelID, err := resolver.Resolve(ctx, tc.client, tc.workspace, tc.channel)
			require.ErrorIs(t, err, tc.err)
			if tc.err == nil {
				assert.Equal(t, workspace.ID, workspaceID)
				assert.Equal(t, channel.ID, channelID)
			}
		})
	}

	t.Run("an unknown client has no alias", func(t *testing.T) {
		fresh, err := fluxmq.NewResolver(client, fluxmq.CacheConfig{NumCounters: 1000, MaxCost: 10000, BufferItems: 64, TTL: time.Minute})
		require.NoError(t, err)
		for _, id := range []string{"", "a client id", other.ID} {
			_, _, err := fresh.Resolve(ctx, id, "acme", "telemetry")
			assert.ErrorIs(t, err, fluxmq.ErrUnknownWorkspace)
		}
	})
	t.Run("known names need no Atom", func(t *testing.T) {
		require.Eventually(t, func() bool {
			server.Requests()
			_, _, err := resolver.Resolve(ctx, device.ID, "acme", "telemetry")
			return err == nil && len(server.Requests()) == 0
		}, time.Second, 5*time.Millisecond)
	})
	t.Run("no answer is not an unknown name", func(t *testing.T) {
		server.Fail(http.StatusBadGateway)
		defer server.Fail(0)
		_, _, err := resolver.Resolve(ctx, device.ID, workspace.ID, "new")
		assert.ErrorIs(t, err, atom.ErrUnavailable)
		assert.NotErrorIs(t, err, fluxmq.ErrUnknownChannel)
	})
}
