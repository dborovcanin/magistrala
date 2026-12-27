// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/absmach/magistrala/readers"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func gatewayDevicesReq(publisherID string) deviceViewReq {
	return deviceViewReq{
		chanID:    "chan-1",
		token:     "token",
		workspace: "workspace-1",
		filterVal: publisherID,
		pageMeta:  readers.PageMetadata{Limit: 10},
	}
}

func TestRequestsTakeATokenInEitherScheme(t *testing.T) {
	for _, header := range []string{"Bearer token", "Client token"} {
		r := httptest.NewRequest("GET", "/?publisher=gw-1", nil)
		r.Header.Set("Authorization", header)
		list, err := decodeList(context.Background(), r)
		require.NoError(t, err)
		assert.Equal(t, "token", list.(listMessagesReq).token)
		view, err := decodeGatewayDevices(context.Background(), r)
		require.NoError(t, err)
		assert.Equal(t, "token", view.(deviceViewReq).token)
	}
	assert.Error(t, deviceViewReq{chanID: "chan-1", filterVal: "gw-1", pageMeta: readers.PageMetadata{Limit: 10}}.validate(), "no token")
}

func TestDecodeListReadsPluralFilters(t *testing.T) {
	r := httptest.NewRequest("GET", "/?publishers=pub-a&publishers=pub-b&publisher=pub-c&device_ids=meter-a&device_ids=meter-b", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeList(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(listMessagesReq)
	require.True(t, ok)
	assert.Equal(t, "pub-c", req.pageMeta.Publisher)
	assert.Equal(t, []string{"pub-a", "pub-b"}, req.pageMeta.Publishers)
	assert.Equal(t, []string{"meter-a", "meter-b"}, req.pageMeta.DeviceIDs)
}

func TestDecodeListReadsDeviceIDFilter(t *testing.T) {
	r := httptest.NewRequest("GET", "/?device_ids=Meter.A-01%3AX&device_ids=meter%2Fb%2C02&device_ids=", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeList(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(listMessagesReq)
	require.True(t, ok)
	// Serials carry no format constraint (MG-09), so values are taken verbatim:
	// no splitting on a separator that a real serial may contain, and empty
	// entries dropped rather than turned into a filter for "".
	assert.Equal(t, []string{"Meter.A-01:X", "meter/b,02"}, req.pageMeta.DeviceIDs)
}

func TestDecodeListTellsZeroFromNoFilter(t *testing.T) {
	for query, want := range map[string]readers.PageMetadata{
		"":              {},
		"v=0&vb=false":  {Value: new(0.0), BoolValue: new(false)},
		"v=2.5&vb=true": {Value: new(2.5), BoolValue: new(true)},
	} {
		decoded, err := decodeList(context.Background(), httptest.NewRequest("GET", "/?"+query, nil))
		require.NoError(t, err, query)
		got := decoded.(listMessagesReq).pageMeta
		assert.Equal(t, want.Value, got.Value, query)
		assert.Equal(t, want.BoolValue, got.BoolValue, query)
	}
	for _, query := range []string{"v=much", "v=", "vb=maybe", "vb=", "v=1&v=2"} {
		_, err := decodeList(context.Background(), httptest.NewRequest("GET", "/?"+query, nil))
		assert.Error(t, err, query)
	}
}

func TestDecodeListWithoutDeviceIDFilterLeavesItUnset(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeList(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(listMessagesReq)
	require.True(t, ok)
	assert.Nil(t, req.pageMeta.DeviceIDs)
	assert.Nil(t, req.pageMeta.Publishers)
}

func TestDeviceViewReqValidateRequiresFilterVal(t *testing.T) {
	req := gatewayDevicesReq("")
	err := req.validate()
	assert.Error(t, err)
}

// The gateway->devices direction keys on a publisher id, which lives in a
// UUID column; a malformed value must surface as a request error, not a
// database error. The device->gateways direction keys on a device serial,
// which has no format constraint (MG-09), so it is left alone.
func TestDeviceViewReqValidateRejectsMalformedPublisherID(t *testing.T) {
	valid := deviceViewReq{
		chanID:            "chan-1",
		token:             "token",
		workspace:         "workspace-1",
		filterVal:         "1dcf1a0e-7a9d-4b1e-8d5f-9c2e6a3b4d01",
		filterIsPublisher: true,
		pageMeta:          readers.PageMetadata{Limit: 10},
	}
	require.NoError(t, valid.validate())

	malformed := valid
	malformed.filterVal = "not-a-uuid"
	require.Error(t, malformed.validate())

	serial := deviceViewReq{
		chanID:    "chan-1",
		token:     "token",
		workspace: "workspace-1",
		filterVal: "Meter.A-01:X",
		pageMeta:  readers.PageMetadata{Limit: 10},
	}
	require.NoError(t, serial.validate())
}

// A from/to bound outside the int64 range of the stored "time" column must
// be rejected as a request error, not reach the repository: the column is a
// BIGINT of Unix nanoseconds, and binding an out-of-range float64 against it
// fails in the database driver, which previously surfaced as a 500 instead
// of a 400.
func TestDeviceViewReqValidateRejectsOutOfRangeTimeBounds(t *testing.T) {
	valid := deviceViewReq{
		chanID:            "chan-1",
		token:             "token",
		workspace:         "workspace-1",
		filterVal:         "1dcf1a0e-7a9d-4b1e-8d5f-9c2e6a3b4d01",
		filterIsPublisher: true,
		pageMeta:          readers.PageMetadata{Limit: 10, From: 100, To: 200},
	}
	require.NoError(t, valid.validate())

	tooLargeTo := valid
	tooLargeTo.pageMeta.To = 9999999999999999999
	require.Error(t, tooLargeTo.validate())

	tooLargeFrom := valid
	tooLargeFrom.pageMeta.From = -9999999999999999999
	require.Error(t, tooLargeFrom.validate())
}

// The unbounded form must not be the easy one to call: omitting both from
// and to bounds the query to the last 24h rather than the whole table.
func TestDecodeGatewayDevicesAppliesDefaultWindow(t *testing.T) {
	r := httptest.NewRequest("GET", "/?publisher=gw-1", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeGatewayDevices(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(deviceViewReq)
	require.True(t, ok)
	assert.Equal(t, "gw-1", req.filterVal)
	assert.True(t, req.filterIsPublisher, "the gateway->devices transport must mark filterVal as a publisher id")
	assert.NotZero(t, req.pageMeta.From)
	assert.NotZero(t, req.pageMeta.To)
	assert.InDelta(t, float64(readers.DeviceViewDefaultWindow.Nanoseconds()), req.pageMeta.To-req.pageMeta.From, 2)
}

// A caller who supplies either bound gets exactly what they asked for,
// unmodified.
func TestDecodeGatewayDevicesHonoursExplicitWindow(t *testing.T) {
	r := httptest.NewRequest("GET", "/?publisher=gw-1&from=100&to=200", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeGatewayDevices(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(deviceViewReq)
	require.True(t, ok)
	assert.Equal(t, float64(100), req.pageMeta.From)
	assert.Equal(t, float64(200), req.pageMeta.To)
}

func TestDecodeDeviceGatewaysReadsDeviceIDQueryParam(t *testing.T) {
	r := httptest.NewRequest("GET", "/?device_id=Meter.A-01%3AX", nil)
	r.Header.Set("Authorization", "Bearer token")

	decoded, err := decodeDeviceGateways(context.Background(), r)
	require.NoError(t, err)

	req, ok := decoded.(deviceViewReq)
	require.True(t, ok)
	assert.Equal(t, "Meter.A-01:X", req.filterVal)
	assert.False(t, req.filterIsPublisher, "the device->gateways transport must not treat a serial as a publisher id")
}

// A partial bound is not left dangling: the missing bound is defaulted to
// close a 24h window around the one supplied, so the query can never turn
// into an unbounded scan.
func TestDefaultTimeWindowCompletesPartialBounds(t *testing.T) {
	window := float64(readers.DeviceViewDefaultWindow.Nanoseconds())
	from, to := readers.DefaultTimeWindow(50, 0)
	assert.Equal(t, float64(50), from)
	assert.InDelta(t, window, to-from, 2)

	from, to = readers.DefaultTimeWindow(0, 50)
	assert.InDelta(t, window, to-from, 2)
	assert.Equal(t, float64(50), to)
}

func TestDefaultTimeWindowFillsInLast24hWhenBothAbsent(t *testing.T) {
	before := time.Now()
	from, to := readers.DefaultTimeWindow(0, 0)
	after := time.Now()

	assert.InDelta(t, float64(readers.DeviceViewDefaultWindow.Nanoseconds()), to-from, 2)
	assert.GreaterOrEqual(t, to, float64(before.UnixNano()))
	assert.LessOrEqual(t, to, float64(after.UnixNano()))
}
