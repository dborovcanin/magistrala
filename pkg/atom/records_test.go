// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom_test

import (
	"encoding/json"
	"fmt"
	"os"
	"testing"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/gofrs/uuid/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const missing = "00000000-0000-4000-8000-00000000dead"

// connect returns a platform administrator's client: of the stand-in, or of the
// real Atom at ATOM_TEST_URL, whose admin password is ATOM_TEST_SECRET. Atom
// must run the app in this repository.
func connect(t *testing.T) *atom.Client {
	t.Helper()
	if url := os.Getenv("ATOM_TEST_URL"); url != "" {
		return atom.NewClient(atom.Config{URL: url, Username: "admin", Secret: os.Getenv("ATOM_TEST_SECRET")})
	}
	return atomtest.New(t).Client()
}

func newName(prefix string) string {
	return prefix + "-" + uuid.Must(uuid.NewV4()).String()[:8]
}

func newWorkspace(t *testing.T, client *atom.Client) string {
	t.Helper()
	workspace, err := client.CreateWorkspace(t.Context(), atom.Workspace{Name: newName("Acme"), Alias: newName("acme")})
	require.NoError(t, err)
	return workspace.ID
}

func newDevice(t *testing.T, client *atom.Client, device atom.Device) atom.Device {
	t.Helper()
	if device.Name == "" {
		device.Name = newName("device")
	}
	created, err := client.CreateDevice(t.Context(), device)
	require.NoError(t, err)
	return created
}

func TestWorkspaces(t *testing.T) {
	client, ctx := connect(t), t.Context()
	name, alias := newName("Plant"), newName("plant")
	created, err := client.CreateWorkspace(ctx, atom.Workspace{Name: name, Alias: alias})
	require.NoError(t, err)
	assert.Equal(t, atom.StatusActive, created.Status)

	types, err := client.ListDeviceTypes(ctx, created.ID, atom.Query{Sort: "key"})
	require.NoError(t, err)
	var keys []string
	for _, deviceType := range types.Items {
		keys = append(keys, deviceType.Key)
		version, err := client.ActiveDeviceTypeVersion(ctx, created.ID, deviceType.ID)
		require.NoError(t, err)
		assert.NotEmpty(t, version.Capabilities.Measurements)
	}
	assert.Equal(t, []string{"energy-meter", "pressure-sensor", "pump-controller", "water-meter"}, keys)
	require.NoError(t, client.SeedDeviceTypes(ctx, created.ID), "seeding again adds nothing")
	again, err := client.ListDeviceTypes(ctx, created.ID, atom.Query{})
	require.NoError(t, err)
	assert.EqualValues(t, 4, again.Total)

	for _, twin := range []atom.Workspace{{Name: newName("Other"), Alias: alias}, {Name: name}} {
		_, err = client.CreateWorkspace(ctx, twin)
		assert.True(t, atom.IsConflict(err), "names and aliases are unique: %v", err)
	}

	found, err := client.ListWorkspaces(ctx, atom.WorkspaceQuery{Alias: alias})
	require.NoError(t, err)
	require.Len(t, found.Items, 1)
	assert.Equal(t, created.ID, found.Items[0].ID)

	renamed, err := client.UpdateWorkspace(ctx, created.ID, atom.Workspace{Name: name + " 2"})
	require.NoError(t, err)
	assert.Equal(t, name+" 2", renamed.Name)
	assert.Equal(t, alias, renamed.Alias, "what is not set stays")

	require.NoError(t, client.SetWorkspaceEnabled(ctx, created.ID, false))
	disabled, err := client.GetWorkspace(ctx, created.ID)
	require.NoError(t, err)
	assert.Equal(t, atom.StatusInactive, disabled.Status)
	require.NoError(t, client.DeleteWorkspace(ctx, created.ID))
}

func TestDevices(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	created := newDevice(t, client, atom.Device{
		Workspace: workspace, Name: "Meter", ExternalID: "SN/1 ü", Tags: "roof, water",
		IsGateway: true, Metadata: json.RawMessage(`{"floor":3}`),
	})
	assert.Equal(t, workspace, created.Workspace)
	assert.Equal(t, "SN/1 ü", created.ExternalID, "kept exactly as written")
	assert.True(t, created.IsGateway)
	assert.JSONEq(t, `{"floor":3}`, string(created.Metadata))

	read, err := client.GetDevice(ctx, "", created.ID)
	require.NoError(t, err, "its workspace is looked up")
	assert.Equal(t, created.ID, read.ID)

	_, err = client.CreateDevice(ctx, atom.Device{Workspace: workspace, Name: "Twin", ExternalID: "SN/1 ü"})
	assert.True(t, atom.IsConflict(err), "a serial is unique: %v", err)
	all, err := client.ListDevices(ctx, workspace, atom.Query{})
	require.NoError(t, err)
	assert.EqualValues(t, 1, all.Total, "and nothing is left of the second one")

	name, tags, no := "Meter 2", "", false
	updated, err := client.UpdateDevice(ctx, workspace, created.ID, atom.DeviceUpdate{Name: &name, Tags: &tags, IsGateway: &no})
	require.NoError(t, err)
	assert.Equal(t, "Meter 2", updated.Name)
	assert.Empty(t, updated.Tags)
	assert.False(t, updated.IsGateway)
	assert.Equal(t, "SN/1 ü", updated.ExternalID, "what is not set stays")

	require.NoError(t, client.SetEntityEnabled(ctx, created.ID, false))
	read, err = client.GetDevice(ctx, workspace, created.ID)
	require.NoError(t, err)
	assert.Equal(t, atom.StatusInactive, read.Status)

	require.NoError(t, client.DeleteEntity(ctx, created.ID))
	_, err = client.GetDevice(ctx, workspace, created.ID)
	assert.True(t, atom.IsNotFound(err), "%v", err)
	_, err = client.CreateDevice(ctx, atom.Device{Name: "Nowhere"})
	assert.Error(t, err)
}

func TestListPages(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	for i := range 5 {
		_, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace, Name: fmt.Sprintf("Line %d", i)})
		require.NoError(t, err)
	}
	cases := []struct {
		desc  string
		query atom.Query
		want  []string
		total uint64
	}{
		{"all, by name", atom.Query{Sort: "name"}, []string{"Line 0", "Line 1", "Line 2", "Line 3", "Line 4"}, 5},
		{"the first page", atom.Query{Sort: "name", Limit: 2}, []string{"Line 0", "Line 1"}, 5},
		{"a later page", atom.Query{Sort: "name", Limit: 2, Offset: 3}, []string{"Line 3", "Line 4"}, 5},
		{"past the end", atom.Query{Sort: "name", Limit: 2, Offset: 9}, []string{}, 5},
		{"backwards", atom.Query{Sort: "name", Desc: true, Limit: 1}, []string{"Line 4"}, 5},
		{"a filter", atom.Query{Filters: []atom.Filter{atom.Equal("name", "Line 2")}}, []string{"Line 2"}, 1},
		{"a search", atom.Query{Search: "line 3"}, []string{"Line 3"}, 1},
		{"nothing", atom.Query{Filters: []atom.Filter{atom.Equal("name", "Line 9")}}, []string{}, 0},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			page, err := client.ListChannels(ctx, workspace, tc.query)
			require.NoError(t, err)
			names := []string{}
			for _, channel := range page.Items {
				names = append(names, channel.Name)
			}
			assert.Equal(t, tc.want, names)
			assert.Equal(t, tc.total, page.Total)
		})
	}
}

func TestGateways(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	meter := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	other := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	north := newDevice(t, client, atom.Device{Workspace: workspace, IsGateway: true}).ID
	south := newDevice(t, client, atom.Device{Workspace: workspace, IsGateway: true}).ID

	require.NoError(t, client.SetDeviceGateways(ctx, workspace, meter, []string{north, north}, nil))
	links, err := atom.List[atom.GatewayLink](ctx, client, workspace, atom.ModelGatewayLink, atom.Query{})
	require.NoError(t, err)
	require.Len(t, links.Items, 1)
	_, err = client.Write(ctx, workspace, atom.UpdateRecord(atom.ModelGatewayLink, links.Items[0].ID, map[string]any{"address": `{"unit":7}`}))
	require.NoError(t, err)

	err = client.SetDeviceGateways(ctx, workspace, meter, []string{south}, nil)
	assert.ErrorIs(t, err, atom.ErrGatewaysConflict, "the caller did not know of the first one")
	require.NoError(t, client.SetDeviceGateways(ctx, workspace, meter, []string{south, north}, []string{north}))
	gateways, err := client.DeviceGateways(ctx, workspace, meter)
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{north, south}, gateways)
	kept, err := atom.Get[atom.GatewayLink](ctx, client, workspace, atom.ModelGatewayLink, links.Items[0].ID)
	require.NoError(t, err)
	assert.JSONEq(t, `{"unit":7}`, string(kept.Address), "a link that stays keeps its address")

	for desc, attempt := range map[string]struct{ device, gateway string }{
		"itself":                 {other, other},
		"a device":               {other, meter},
		"a gateway of a gateway": {south, north},
	} {
		err := client.SetDeviceGateways(ctx, workspace, attempt.device, []string{attempt.gateway}, nil)
		assert.ErrorIs(t, err, atom.ErrGatewayChain, desc)
	}
	err = client.SetDeviceGateways(ctx, workspace, other, []string{missing}, nil)
	assert.True(t, atom.IsNotFound(err), "%v", err)

	devices, err := client.GatewayDevices(ctx, workspace, north, atom.Query{Limit: 10})
	require.NoError(t, err)
	require.Len(t, devices.Items, 1)
	assert.Equal(t, meter, devices.Items[0].ID)

	require.NoError(t, client.SetDeviceGateways(ctx, workspace, meter, nil, []string{north, south}))
	devices, err = client.GatewayDevices(ctx, workspace, north, atom.Query{})
	require.NoError(t, err)
	assert.Empty(t, devices.Items)
}

func TestDeviceTypes(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	valve, err := client.CreateDeviceType(ctx, atom.DeviceType{Workspace: workspace, Key: "valve", Name: "Valve"})
	require.NoError(t, err)
	assert.Equal(t, atom.DeviceTypeStatusActive, valve.Status)
	_, err = client.CreateDeviceType(ctx, atom.DeviceType{Workspace: workspace, Key: "valve", Name: "Another"})
	assert.True(t, atom.IsConflict(err), "%v", err)

	_, err = client.ActiveDeviceTypeVersion(ctx, workspace, valve.ID)
	assert.True(t, atom.IsNotFound(err), "%v", err)

	publish := func(status string) atom.DeviceTypeVersion {
		version, err := client.CreateDeviceTypeVersion(ctx, workspace, valve.ID, atom.DeviceTypeVersion{
			Status:       status,
			Capabilities: atom.CapabilityDocument{Measurements: []atom.Measurement{{Name: " position ", Type: "float"}}},
		})
		require.NoError(t, err)
		return version
	}
	first, draft := publish(""), publish(atom.DeviceTypeVersionStatusDraft)
	assert.EqualValues(t, 1, first.Version)
	assert.EqualValues(t, 2, draft.Version)
	assert.Equal(t, atom.DeviceTypeVersionStatusActive, first.Status)
	assert.Equal(t, []atom.Measurement{{Name: "position", Type: atom.ValueTypeNumber, Access: atom.MeasurementAccessRead}}, first.Capabilities.Measurements)
	versions, err := client.ListDeviceTypeVersions(ctx, workspace, valve.ID)
	require.NoError(t, err)
	require.Len(t, versions, 2)
	assert.Equal(t, draft.ID, versions[0].ID, "the newest comes first")

	_, err = client.CreateDeviceTypeVersion(ctx, workspace, valve.ID, atom.DeviceTypeVersion{
		Capabilities: atom.CapabilityDocument{Measurements: []atom.Measurement{{Name: "position", Type: "vector"}}},
	})
	assert.ErrorContains(t, err, `unsupported value type "vector"`)

	device := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	bound, err := client.BindDeviceType(ctx, workspace, device, valve.ID, "")
	require.NoError(t, err)
	assert.Equal(t, first.ID, bound.DeviceTypeVersion, "the newest active one, not the draft")
	_, err = client.BindDeviceType(ctx, workspace, device, valve.ID, draft.ID)
	assert.ErrorIs(t, err, atom.ErrDeviceTypeVersionNotBindable)

	other, err := client.CreateDeviceType(ctx, atom.DeviceType{Workspace: workspace, Key: "tap", Name: "Tap"})
	require.NoError(t, err)
	_, err = client.BindDeviceType(ctx, workspace, device, other.ID, first.ID)
	assert.ErrorIs(t, err, atom.ErrDeviceTypeVersionNotBindable, "the version is of another type")

	_, err = client.UpdateDeviceType(ctx, workspace, valve.ID, atom.DeviceType{Status: atom.DeviceTypeStatusDeprecated})
	require.NoError(t, err)
	_, err = client.BindDeviceType(ctx, workspace, device, valve.ID, first.ID)
	assert.ErrorIs(t, err, atom.ErrDeviceTypeNotBindable)
}

func TestChannelsAndGroups(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	channel, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace, Name: "Telemetry", Route: "telemetry"})
	require.NoError(t, err)
	assert.True(t, channel.Enabled)
	assert.False(t, channel.CreatedAt.IsZero())
	_, err = client.CreateChannel(ctx, atom.Channel{Workspace: workspace, Name: "Second", Route: "telemetry"})
	assert.True(t, atom.IsConflict(err), "%v", err)

	device := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	for range 2 {
		require.NoError(t, client.SetConnection(ctx, workspace, channel.ID, atom.FieldPublishers, device, true), "connecting again is no error")
	}
	publishers, err := client.Members(ctx, workspace, atom.ModelChannel, channel.ID, atom.FieldPublishers)
	require.NoError(t, err)
	assert.Equal(t, []string{device}, publishers)
	require.NoError(t, client.SetConnection(ctx, workspace, channel.ID, atom.FieldPublishers, device, false))
	publishers, err = client.Members(ctx, workspace, atom.ModelChannel, channel.ID, atom.FieldPublishers)
	require.NoError(t, err)
	assert.Empty(t, publishers)

	parent, err := client.CreateGroup(ctx, atom.Group{Workspace: workspace, Name: "Building"})
	require.NoError(t, err)
	child, err := client.CreateGroup(ctx, atom.Group{Workspace: workspace, Name: "Floor", Parent: parent.ID})
	require.NoError(t, err)
	assert.Equal(t, parent.ID, child.Parent)
	team, err := client.CreateTeam(ctx, atom.Team{Workspace: workspace, Name: "Customer A"})
	require.NoError(t, err)
	teams, err := client.ListTeams(ctx, workspace, atom.Query{})
	require.NoError(t, err)
	assert.Equal(t, []atom.Team{team}, teams.Items)
}

func TestWriteIsAllOrNothing(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	_, err := client.Write(ctx, workspace,
		atom.CreateRecord(atom.ModelChannel, map[string]any{"name": "First", "route": "same"}),
		atom.CreateRecord(atom.ModelChannel, map[string]any{"name": "Second", "route": "same"}),
	)
	assert.True(t, atom.IsConflict(err), "%v", err)
	channels, err := client.ListChannels(ctx, workspace, atom.Query{})
	require.NoError(t, err)
	assert.Empty(t, channels.Items)

	ids, err := client.Write(ctx, workspace)
	require.NoError(t, err)
	assert.Empty(t, ids)
	_, err = client.Write(ctx, workspace, make([]atom.Write, 101)...)
	assert.Error(t, err)
}

func TestPeopleSignInAndAskForThemselves(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	name := newName("guest")
	person, err := client.CreateEntity(ctx, atom.Entity{Kind: atom.KindHuman, Name: name, TenantID: workspace})
	require.NoError(t, err)
	require.NoError(t, client.SetPassword(ctx, person.ID, "a-long-password"))
	require.NoError(t, client.SetMember(ctx, workspace, person.ID))

	session, err := client.Login(ctx, atom.LoginRequest{Identifier: person.ID, Secret: "a-long-password"})
	require.NoError(t, err)
	assert.Equal(t, person.ID, session.EntityID)
	guest := client.WithToken(session.Token)
	self, err := guest.Introspect(ctx)
	require.NoError(t, err)
	assert.Equal(t, person.ID, self.EntityID)

	device := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	ids, err := guest.AuthorizedIDs(ctx, workspace, person.ID, atom.ModelDevice, atom.ActionReadMessages)
	require.NoError(t, err)
	assert.Empty(t, ids, "a guest sees nothing that is not shared")
	allowed, err := guest.Check(ctx, workspace, atom.ActionRead, atom.Object{Model: atom.ModelDevice, ID: device})
	require.NoError(t, err)
	assert.False(t, allowed)
	_, err = guest.GetDevice(ctx, workspace, device)
	assert.True(t, atom.IsNotFound(err), "%v", err)
	_, err = guest.CreateChannel(ctx, atom.Channel{Workspace: workspace, Name: "Mine"})
	assert.True(t, atom.IsForbidden(err), "%v", err)

	_, err = client.Login(ctx, atom.LoginRequest{Identifier: person.ID, Secret: "wrong"})
	assert.True(t, atom.IsUnauthenticated(err), "%v", err)
	people, err := client.ListEntities(ctx, atom.EntityQuery{Kind: atom.KindHuman, TenantID: workspace, Q: name, Limit: 5})
	require.NoError(t, err)
	require.Len(t, people.Items, 1)
	require.NoError(t, client.DeleteEntity(ctx, person.ID))
}

func TestDevicesSignInWithTheirKey(t *testing.T) {
	client, ctx := connect(t), t.Context()
	workspace := newWorkspace(t, client)
	device := newDevice(t, client, atom.Device{Workspace: workspace}).ID
	key, err := client.CreateSharedKey(ctx, device, "")
	require.NoError(t, err)
	assert.NotEmpty(t, key.Key)
	session, err := client.Login(ctx, atom.LoginRequest{Identifier: device, Secret: key.Key, Kind: "shared_key"})
	require.NoError(t, err)
	assert.Equal(t, device, session.EntityID)
}
