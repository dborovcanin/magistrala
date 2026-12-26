// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package bootstrap

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/absmach/magistrala/pkg/errors"
	svcerr "github.com/absmach/magistrala/pkg/errors/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAtomResolver(t *testing.T) {
	server, ctx := atomtest.New(t), t.Context()
	client := server.Client()
	workspace, err := client.CreateWorkspace(ctx, atom.Workspace{Name: "Acme"})
	require.NoError(t, err)
	device, err := client.CreateDevice(ctx, atom.Device{
		Workspace: workspace.ID, Name: "Meter", ExternalID: "SN-1", Metadata: json.RawMessage(`{"secret":"do not copy"}`),
	})
	require.NoError(t, err)
	hidden, err := client.CreateDevice(ctx, atom.Device{Workspace: workspace.ID, Name: "Hidden"})
	require.NoError(t, err)
	channel, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace.ID, Name: "Telemetry", Route: "telemetry"})
	require.NoError(t, err)
	server.Allow("operator", atom.ActionRead, atom.ModelDevice, device.ID)
	server.Allow("operator", atom.ActionRead, atom.ModelChannel, channel.ID)

	// The resolver itself has no identity: all it can do is up to the token.
	resolver := NewAtomResolver(atom.NewClient(atom.Config{URL: server.URL}))
	resolve := func(workspace, kind, id string) ([]BindingSnapshot, error) {
		return resolver.Resolve(ctx, ResolveRequest{
			Enrollment: Config{WorkspaceID: workspace}, Token: server.Token("operator"),
			Requested: []BindingRequest{{Slot: "slot", Type: kind, ResourceID: id}},
		})
	}

	got, err := resolve(workspace.ID, "device", device.ID)
	require.NoError(t, err)
	require.Len(t, got, 1)
	assert.Equal(t, "slot", got[0].Slot)
	assert.Empty(t, got[0].SecretSnapshot)
	assert.Equal(t, map[string]any{
		"id": device.ID, "name": "Meter", "workspace_id": workspace.ID, "identity": device.ID, "external_id": "SN-1",
	}, got[0].Snapshot)

	got, err = resolve(workspace.ID, "channel", channel.ID)
	require.NoError(t, err)
	assert.Equal(t, map[string]any{
		"id": channel.ID, "name": "Telemetry", "workspace_id": workspace.ID, "route": "telemetry",
		"topic": "m/" + workspace.ID + "/c/" + channel.ID,
	}, got[0].Snapshot)

	_, err = resolve(workspace.ID, "device", hidden.ID)
	assert.True(t, errors.Contains(err, svcerr.ErrNotFound), "%v", err)
	_, err = resolve("another workspace", "device", device.ID)
	assert.True(t, errors.Contains(err, svcerr.ErrNotFound), "%v", err)

	// It has to stay a RequestError, for the API to answer 400.
	_, err = resolve(workspace.ID, "sensor", device.ID)
	var requestErr *errors.RequestError
	require.ErrorAs(t, err, &requestErr)

	server.Fail(http.StatusBadGateway)
	_, err = resolve(workspace.ID, "device", device.ID)
	assert.True(t, errors.Contains(err, svcerr.ErrUnavailable), "%v", err)
}
