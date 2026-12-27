// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"cmp"
	"context"
	"encoding/json"
	"net/http"

	"github.com/absmach/magistrala"
	api "github.com/absmach/magistrala/api/http"
	apiutil "github.com/absmach/magistrala/api/http/util"
	"github.com/absmach/magistrala/pkg/atom"
	atomevents "github.com/absmach/magistrala/pkg/atom/events"
	smqauthn "github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/pkg/errors"
	"github.com/absmach/magistrala/readers"
	"github.com/go-chi/chi/v5"
	kithttp "github.com/go-kit/kit/transport/http"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

const (
	contentType    = "application/json"
	offsetKey      = "offset"
	limitKey       = "limit"
	formatKey      = "format"
	subtopicKey    = "subtopic"
	publisherKey   = "publisher"
	publishersKey  = "publishers"
	deviceIDKey    = "device_id"
	deviceIDsKey   = "device_ids"
	protocolKey    = "protocol"
	nameKey        = "name"
	valueKey       = "v"
	stringValueKey = "vs"
	dataValueKey   = "vd"
	boolValueKey   = "vb"
	comparatorKey  = "comparator"
	fromKey        = "from"
	toKey          = "to"
	aggregationKey = "aggregation"
	intervalKey    = "interval"
	defInterval    = "1s"
	defLimit       = 10
	defOffset      = 0
	defFormat      = "messages"
)

// MakeHandler returns a HTTP handler for API endpoints. What callers may read
// is remembered for a short while. With invalidation, which may be nil, a change
// in Atom shows sooner.
func MakeHandler(svc readers.MessageRepository, authn smqauthn.Authentication, client *atom.Client, invalidation *atomevents.Registry, svcName, instanceID string) http.Handler {
	opts := []kithttp.ServerOption{
		kithttp.ServerErrorEncoder(api.EncodeError),
	}

	readAuthz := newReadAuthorizer(authn, client)
	if invalidation != nil {
		invalidation.Register(atomevents.FamilyTranslation, readAuthz)
		invalidation.Register(atomevents.FamilyAuthorizedSet, readAuthz)
	}

	mux := chi.NewRouter()
	mux.Get("/{workspaceID}/channels/{chanID}/messages", kithttp.NewServer(
		listMessagesEndpoint(svc, readAuthz),
		decodeList,
		encodeResponse,
		opts...,
	).ServeHTTP)

	// MG-15 observed-device aggregation. Both directions are nested under
	// the channel, not under new top-level /gateways or /devices resources:
	// every read here is channel-scoped (readers hold no notion of a
	// gateway or device outside a channel's messages, and the only
	// authorization check available is the channel-level subscribe check
	// authorize() already performs), and a gateway's publisher id is only
	// meaningful within one channel's rows in this store. Nesting under
	// /channels/{chanID} keeps that scoping explicit in the URL, mirroring
	// the existing messages route.
	//
	// The anchoring identity (the gateway's publisher id, or the device's
	// serial) is a query parameter, not a URL path segment, on both routes.
	// A device serial is format-unconstrained (MG-09: Atom's external_id
	// accepts `/`, spaces and unicode — see readRepeatedQuery below, which
	// exists for the same reason), so putting one in a path segment risks
	// chi splitting it as extra path segments or requiring escaping a caller
	// has to know to apply. Keeping both directions consistent rather than
	// only routing device_id this way avoids that asymmetry looking
	// accidental.
	mux.Get("/{workspaceID}/channels/{chanID}/devices", kithttp.NewServer(
		listGatewayDevicesEndpoint(svc, readAuthz),
		decodeGatewayDevices,
		encodeResponse,
		opts...,
	).ServeHTTP)
	mux.Get("/{workspaceID}/channels/{chanID}/publishers", kithttp.NewServer(
		listDeviceGatewaysEndpoint(svc, readAuthz),
		decodeDeviceGateways,
		encodeResponse,
		opts...,
	).ServeHTTP)

	mux.Get("/health", magistrala.Health(svcName, instanceID))
	mux.Handle("/metrics", promhttp.Handler())

	return mux
}

func decodeList(_ context.Context, r *http.Request) (any, error) {
	offset, err := apiutil.ReadNumQuery[uint64](r, offsetKey, defOffset)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	limit, err := apiutil.ReadNumQuery[uint64](r, limitKey, defLimit)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	format, err := apiutil.ReadStringQuery(r, formatKey, defFormat)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	subtopic, err := apiutil.ReadStringQuery(r, subtopicKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	publisher, err := apiutil.ReadStringQuery(r, publisherKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	publishers := readRepeatedQuery(r, publishersKey)
	deviceIDs := readRepeatedQuery(r, deviceIDsKey)

	protocol, err := apiutil.ReadStringQuery(r, protocolKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	name, err := apiutil.ReadStringQuery(r, nameKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	var v *float64
	if r.URL.Query().Has(valueKey) {
		value, err := apiutil.ReadNumQuery[float64](r, valueKey, 0)
		if err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}
		v = &value
	}

	comparator, err := apiutil.ReadStringQuery(r, comparatorKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	vs, err := apiutil.ReadStringQuery(r, stringValueKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	vd, err := apiutil.ReadStringQuery(r, dataValueKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	var vb *bool
	if r.URL.Query().Has(boolValueKey) {
		value, err := apiutil.ReadBoolQuery(r, boolValueKey, false)
		if err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}
		vb = &value
	}

	from, err := apiutil.ReadNumQuery[float64](r, fromKey, 0)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	to, err := apiutil.ReadNumQuery[float64](r, toKey, 0)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	aggregation, err := apiutil.ReadStringQuery(r, aggregationKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	order, err := apiutil.ReadStringQuery(r, api.OrderKey, "time")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	dir, err := apiutil.ReadStringQuery(r, api.DirKey, "desc")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	var interval string
	if aggregation != "" {
		interval, err = apiutil.ReadStringQuery(r, intervalKey, defInterval)
		if err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}
	}

	req := listMessagesReq{
		chanID:    chi.URLParam(r, "chanID"),
		token:     extractToken(r),
		workspace: chi.URLParam(r, "workspaceID"),
		pageMeta: readers.PageMetadata{
			Offset:      offset,
			Limit:       limit,
			Format:      format,
			Subtopic:    subtopic,
			Publisher:   publisher,
			Publishers:  publishers,
			DeviceIDs:   deviceIDs,
			Protocol:    protocol,
			Name:        name,
			Value:       v,
			Comparator:  comparator,
			StringValue: vs,
			DataValue:   vd,
			BoolValue:   vb,
			From:        from,
			To:          to,
			Aggregation: aggregation,
			Interval:    interval,
			Order:       order,
			Dir:         dir,
		},
	}
	return req, nil
}

func decodeGatewayDevices(_ context.Context, r *http.Request) (any, error) {
	return decodeDeviceView(r, publisherKey, true)
}

func decodeDeviceGateways(_ context.Context, r *http.Request) (any, error) {
	return decodeDeviceView(r, deviceIDKey, false)
}

// decodeDeviceView decodes the shared request shape of both MG-15
// observed-device endpoints. idKey names the query parameter holding the
// fixed gateway publisher id or device serial for the given direction;
// filterIsPublisher records which one it is, so that validate() can check a
// publisher id for UUID well-formedness while leaving serials unconstrained.
func decodeDeviceView(r *http.Request, idKey string, filterIsPublisher bool) (any, error) {
	offset, err := apiutil.ReadNumQuery[uint64](r, offsetKey, defOffset)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	limit, err := apiutil.ReadNumQuery[uint64](r, limitKey, defLimit)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	filterVal, err := apiutil.ReadStringQuery(r, idKey, "")
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	from, err := apiutil.ReadNumQuery[float64](r, fromKey, 0)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}

	to, err := apiutil.ReadNumQuery[float64](r, toKey, 0)
	if err != nil {
		return nil, errors.Wrap(apiutil.ErrValidation, err)
	}
	from, to = readers.DefaultTimeWindow(from, to)

	req := deviceViewReq{
		chanID:            chi.URLParam(r, "chanID"),
		token:             extractToken(r),
		workspace:         chi.URLParam(r, "workspaceID"),
		filterVal:         filterVal,
		filterIsPublisher: filterIsPublisher,
		pageMeta: readers.PageMetadata{
			Offset: offset,
			Limit:  limit,
			From:   from,
			To:     to,
		},
	}
	return req, nil
}

// readRepeatedQuery collects a list-valued filter from repeated query parameters
// — ?device_ids=A&device_ids=B — and drops empty entries.
//
// Values are taken verbatim, never split on a separator. Device serials carry no
// format constraint at all (MG-09; Atom's external_id accepts `/`, spaces and
// unicode), so any separator we chose could occur inside a legitimate serial and
// splitting on it would silently query for something the caller never asked for.
func readRepeatedQuery(r *http.Request, key string) []string {
	raw := r.URL.Query()[key]
	out := make([]string, 0, len(raw))
	for _, v := range raw {
		if v == "" {
			continue
		}
		out = append(out, v)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func encodeResponse(_ context.Context, w http.ResponseWriter, response any) error {
	w.Header().Set("Content-Type", contentType)

	if ar, ok := response.(magistrala.Response); ok {
		for k, v := range ar.Headers() {
			w.Header().Set(k, v)
		}

		w.WriteHeader(ar.Code())

		if ar.Empty() {
			return nil
		}
	}

	return json.NewEncoder(w).Encode(response)
}

// extractToken returns the caller's Atom token. Devices may send theirs in the
// "Client" scheme, which means the same.
func extractToken(r *http.Request) string {
	return cmp.Or(apiutil.ExtractBearerToken(r), apiutil.ExtractClientSecret(r))
}
