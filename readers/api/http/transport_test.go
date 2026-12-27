// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	atomauthn "github.com/absmach/magistrala/pkg/authn/atom"
	"github.com/absmach/magistrala/readers"
	readermocks "github.com/absmach/magistrala/readers/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// plant is a workspace with one channel, three meters and a gateway.
type plant struct {
	t         *testing.T
	atom      *atomtest.Server
	repo      *readermocks.MessageRepository
	handler   http.Handler
	workspace string
	channel   string
	meters    [3]atom.Device
	gateway   atom.Device
}

const customer = "customer"

func newPlant(t *testing.T) *plant {
	t.Helper()
	server, ctx := atomtest.New(t), t.Context()
	client := server.Client()
	workspace, err := client.CreateWorkspace(ctx, atom.Workspace{Name: "Plant"})
	require.NoError(t, err)
	channel, err := client.CreateChannel(ctx, atom.Channel{Workspace: workspace.ID, Name: "Telemetry"})
	require.NoError(t, err)

	p := &plant{t: t, atom: server, repo: readermocks.NewMessageRepository(t), workspace: workspace.ID, channel: channel.ID}
	for i, serial := range []string{"Meter.1-01:X", "Meter.2/02 Y", "Meter.3,03 ü"} {
		p.meters[i], err = client.CreateDevice(ctx, atom.Device{Workspace: workspace.ID, Name: serial, ExternalID: serial})
		require.NoError(t, err)
	}
	p.gateway, err = client.CreateDevice(ctx, atom.Device{Workspace: workspace.ID, Name: "Gateway", ExternalID: "GW-1", IsGateway: true})
	require.NoError(t, err)

	cfg := atom.Config{URL: server.URL}
	p.handler = MakeHandler(p.repo, atomauthn.New(cfg), atom.NewClient(cfg), nil, "reader", "instance")
	server.Allow(customer, atom.ActionReadMessages, atom.ModelChannel, p.channel)
	return p
}

// share lets subject read devices and their messages.
func (p *plant) share(subject string, devices ...atom.Device) {
	for _, device := range devices {
		p.atom.Allow(subject, atom.ActionRead, atom.ModelDevice, device.ID)
		p.atom.Allow(subject, atom.ActionReadMessages, atom.ModelDevice, device.ID)
	}
}

// get asks for messages, devices or publishers of the channel.
func (p *plant) get(token, what string, query url.Values) (int, map[string]any) {
	p.t.Helper()
	r := httptest.NewRequest(http.MethodGet, "/"+p.workspace+"/channels/"+p.channel+"/"+what+"?"+query.Encode(), nil)
	r.Header.Set("Authorization", token)
	w := httptest.NewRecorder()
	p.handler.ServeHTTP(w, r)
	body := map[string]any{}
	require.NoError(p.t, json.Unmarshal(w.Body.Bytes(), &body))
	return w.Code, body
}

func (p *plant) bearer(subject string) string { return "Bearer " + p.atom.Token(subject) }

// expectRead lets the repository be asked once, and returns what it was asked.
func (p *plant) expectRead() *readers.PageMetadata {
	asked := &readers.PageMetadata{}
	p.repo.EXPECT().ReadAll(p.channel, mock.Anything).RunAndReturn(func(_ string, pm readers.PageMetadata) (readers.MessagesPage, error) {
		*asked = pm
		return readers.MessagesPage{PageMetadata: pm, Total: 1, Messages: []readers.Message{"message"}}, nil
	}).Once()
	return asked
}

func scopeOf(devices ...atom.Device) *readers.DeviceScope {
	ids := make([]string, 0, len(devices))
	for _, device := range devices {
		ids = append(ids, device.ID)
	}
	return newDeviceScope(ids, devices)
}

func TestCustomerReadsOnlyTheirDevices(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0], p.meters[2])
	mine, others := p.meters[0], p.meters[1]
	scope := scopeOf(p.meters[0], p.meters[2])

	cases := []struct {
		desc       string
		query      url.Values
		empty      bool
		publishers []string
		deviceIDs  []string
	}{
		{desc: "no filter", query: nil},
		{desc: "their serial", query: url.Values{"device_ids": {mine.ExternalID}}, deviceIDs: []string{mine.ExternalID}},
		{desc: "another's serial", query: url.Values{"device_ids": {others.ExternalID}}, empty: true},
		{desc: "a serial nobody has", query: url.Values{"device_ids": {"unknown"}}, empty: true},
		{desc: "both serials", query: url.Values{"device_ids": {mine.ExternalID, others.ExternalID, mine.ExternalID}}, deviceIDs: []string{mine.ExternalID}},
		{desc: "their device as publisher", query: url.Values{"publisher": {mine.ID}}, publishers: []string{mine.ID}},
		{desc: "another's device as publisher", query: url.Values{"publisher": {others.ID}}, empty: true},
		{desc: "both publishers", query: url.Values{"publishers": {others.ID}, "publisher": {mine.ID}}, publishers: []string{mine.ID}},
		{desc: "their publisher, another's serial", query: url.Values{"publisher": {mine.ID}, "device_ids": {others.ExternalID}}, empty: true},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			// The repository is a strict mock: without expectRead, asking it
			// anything fails the test.
			var asked *readers.PageMetadata
			if !tc.empty {
				asked = p.expectRead()
			}
			status, body := p.get(p.bearer(customer), "messages", tc.query)
			require.Equal(t, http.StatusOK, status)
			if tc.empty {
				assert.Empty(t, body["messages"], "and nothing says whether the device exists")
				assert.EqualValues(t, 0, body["total"])
				return
			}
			assert.Equal(t, scope, asked.DeviceScope)
			assert.Equal(t, tc.publishers, asked.Publishers)
			assert.Equal(t, tc.deviceIDs, asked.DeviceIDs)
			assert.Empty(t, asked.Publisher)
			raw, err := json.Marshal(body)
			require.NoError(t, err)
			assert.NotContains(t, string(raw), "device_scope")
			assert.NotContains(t, string(raw), p.meters[2].ID)
		})
	}
}

func TestCallerWithoutDevicesReadsNothing(t *testing.T) {
	p := newPlant(t)
	for _, what := range []string{"messages", "devices", "publishers"} {
		status, body := p.get(p.bearer(customer), what, url.Values{"publisher": {p.gateway.ID}, "device_id": {p.meters[0].ExternalID}})
		require.Equal(t, http.StatusOK, status)
		assert.EqualValues(t, 0, body["total"], what)
	}
	status, body := p.get(p.bearer(customer), "messages", nil)
	require.Equal(t, http.StatusOK, status)
	assert.Empty(t, body["messages"], "no devices must not mean no filter")
}

func TestMemberReadsEverything(t *testing.T) {
	p := newPlant(t)
	p.atom.Allow("viewer", atom.ActionReadMessages, atom.ModelWorkspace, p.workspace)
	p.atom.Allow("viewer", atom.ActionReadMessages, atom.ModelChannel, p.channel)
	asked := p.expectRead()
	status, _ := p.get(p.bearer("viewer"), "messages", url.Values{"publisher": {"any"}, "device_ids": {"a serial without a device"}})
	require.Equal(t, http.StatusOK, status)
	assert.Nil(t, asked.DeviceScope)
	assert.Equal(t, []string{"any"}, asked.Publishers)
	assert.Equal(t, []string{"a serial without a device"}, asked.DeviceIDs)
}

// A device reads the whole of a channel it is connected to. A person cannot
// claim to be one by sending their token in the scheme of devices.
func TestSchemeDoesNotDecideWhoTheCallerIs(t *testing.T) {
	p := newPlant(t)
	meter := p.meters[0]
	p.atom.Allow(meter.ID, atom.ActionRead, atom.ModelDevice, meter.ID)
	p.atom.Allow(meter.ID, atom.ActionReadMessages, atom.ModelChannel, p.channel)
	p.share(customer, meter)

	for _, scheme := range []string{"Bearer ", "Client "} {
		asked := p.expectRead()
		status, _ := p.get(scheme+p.atom.Token(meter.ID), "messages", nil)
		require.Equal(t, http.StatusOK, status)
		assert.Nil(t, asked.DeviceScope, scheme)

		asked = p.expectRead()
		status, _ = p.get(scheme+p.atom.Token(customer), "messages", nil)
		require.Equal(t, http.StatusOK, status)
		assert.Equal(t, scopeOf(meter), asked.DeviceScope, scheme)
	}
}

func TestGatewayRoster(t *testing.T) {
	p := newPlant(t)
	p.share(customer, p.meters[0])
	seen := readers.DeviceStatsPage{Total: 1, Stats: []readers.DeviceStat{{ID: p.meters[0].ExternalID, LastSeen: 100, MessageCount: 5}}}

	// The caller has no right on the gateway, which serves others too. They get
	// the rows of their own devices.
	p.repo.EXPECT().ListGatewayDevices(p.channel, p.gateway.ID, mock.MatchedBy(func(pm readers.PageMetadata) bool {
		return assert.ObjectsAreEqual(scopeOf(p.meters[0]), pm.DeviceScope)
	})).Return(seen, nil).Once()
	status, body := p.get(p.bearer(customer), "devices", url.Values{"publisher": {p.gateway.ID}})
	require.Equal(t, http.StatusOK, status)
	assert.Equal(t, []any{map[string]any{"device_id": p.meters[0].ExternalID, "last_seen": 100.0, "message_count": 5.0}}, body["devices"])

	// Every gateway of a device they may read is shown, whoever it belongs to.
	p.repo.EXPECT().ListDeviceGateways(p.channel, p.meters[0].ExternalID, mock.MatchedBy(func(pm readers.PageMetadata) bool {
		return pm.DeviceScope == nil
	})).Return(readers.DeviceStatsPage{Total: 1, Stats: []readers.DeviceStat{{ID: p.gateway.ID}}}, nil).Once()
	status, body = p.get(p.bearer(customer), "publishers", url.Values{"device_id": {p.meters[0].ExternalID}})
	require.Equal(t, http.StatusOK, status)
	assert.Len(t, body["publishers"], 1)

	status, body = p.get(p.bearer(customer), "publishers", url.Values{"device_id": {p.meters[1].ExternalID}})
	require.Equal(t, http.StatusOK, status)
	assert.Empty(t, body["publishers"])
}

func TestRefusals(t *testing.T) {
	p := newPlant(t)
	p.share("neighbour", p.meters[0])
	views := map[string]url.Values{
		"messages": nil, "devices": {"publisher": {p.gateway.ID}}, "publishers": {"device_id": {p.meters[0].ExternalID}},
	}
	for what, query := range views {
		status, _ := p.get(p.bearer("neighbour"), what, query)
		assert.Equal(t, http.StatusForbidden, status, "%s: a device does not open the channel", what)
		status, _ = p.get("Bearer atom_unknown", what, query)
		assert.Equal(t, http.StatusUnauthorized, status, what)
		status, _ = p.get("", what, query)
		assert.Equal(t, http.StatusUnauthorized, status, what)
		status, _ = p.get(p.bearer(customer), what, url.Values{"publisher": {p.gateway.ID}, "device_id": {"any"}, "to": {"9999999999999999999"}})
		assert.Equal(t, http.StatusBadRequest, status, "%s: a time the database cannot hold", what)

		p.atom.Fail(http.StatusBadGateway)
		status, body := p.get(p.bearer(customer), what, query)
		p.atom.Fail(0)
		assert.Equal(t, http.StatusServiceUnavailable, status, "%s: no answer is neither yes nor no", what)
		assert.NotEmpty(t, body["message"])
	}
}

// Such a value once took the caller's device scope out of the query with it.
func TestUnusableValueIsRefused(t *testing.T) {
	p := newPlant(t)
	for _, value := range []string{"NaN", "Inf", "-Inf", "1e999"} {
		status, _ := p.get(p.bearer(customer), "messages", url.Values{"v": {value}})
		assert.Equal(t, http.StatusBadRequest, status, value)
	}
}
