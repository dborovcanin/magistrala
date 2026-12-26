// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"

	apiutil "github.com/absmach/magistrala/api/http/util"
	"github.com/absmach/magistrala/pkg/errors"
	"github.com/absmach/magistrala/readers"
	"github.com/go-kit/kit/endpoint"
)

func listMessagesEndpoint(svc readers.MessageRepository, readAuthz *readAuthorizer) endpoint.Endpoint {
	return func(ctx context.Context, request any) (any, error) {
		req := request.(listMessagesReq)
		if err := req.validate(); err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}

		grant, err := readAuthz.authorize(ctx, req.workspace, req.chanID, req.token)
		if err != nil {
			return nil, err
		}
		pageMeta := req.pageMeta
		publishers, deviceIDs, ok := grant.narrow(requestedPublishers(pageMeta), pageMeta.DeviceIDs)
		if !ok {
			return pageRes{PageMetadata: pageMeta, Messages: []readers.Message{}}, nil
		}
		pageMeta.Publisher = ""
		pageMeta.Publishers = publishers
		pageMeta.DeviceIDs = deviceIDs
		pageMeta.DeviceScope = grant.scope

		page, err := svc.ReadAll(req.chanID, pageMeta)
		if err != nil {
			return nil, err
		}

		return pageRes{
			PageMetadata: page.PageMetadata,
			Total:        page.Total,
			Messages:     page.Messages,
		}, nil
	}
}

// listGatewayDevicesEndpoint lists the devices a gateway was seen publishing
// for. Callers need no right on the gateway, as it may serve several customers.
// They get the rows of the devices they may read, which may be none.
func listGatewayDevicesEndpoint(svc readers.MessageRepository, readAuthz *readAuthorizer) endpoint.Endpoint {
	return func(ctx context.Context, request any) (any, error) {
		req := request.(deviceViewReq)
		if err := req.validate(); err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}

		grant, err := readAuthz.authorize(ctx, req.workspace, req.chanID, req.token)
		if err != nil {
			return nil, err
		}
		if _, _, ok := grant.narrow(nil, nil); !ok {
			return gatewayDevicesRes{Offset: req.pageMeta.Offset, Limit: req.pageMeta.Limit, Devices: []gatewayDeviceRes{}}, nil
		}

		pm := req.pageMeta
		pm.DeviceScope = grant.scope

		page, err := svc.ListGatewayDevices(req.chanID, req.filterVal, pm)
		if err != nil {
			return nil, err
		}

		devices := make([]gatewayDeviceRes, len(page.Stats))
		for i, s := range page.Stats {
			devices[i] = gatewayDeviceRes{DeviceID: s.ID, LastSeen: s.LastSeen, MessageCount: s.MessageCount}
		}

		return gatewayDevicesRes{
			Total:   page.Total,
			Offset:  page.PageMetadata.Offset,
			Limit:   page.PageMetadata.Limit,
			Devices: devices,
		}, nil
	}
}

// listDeviceGatewaysEndpoint lists the gateways a device was seen publishing
// through. Whoever may read the device may know all of them.
func listDeviceGatewaysEndpoint(svc readers.MessageRepository, readAuthz *readAuthorizer) endpoint.Endpoint {
	return func(ctx context.Context, request any) (any, error) {
		req := request.(deviceViewReq)
		if err := req.validate(); err != nil {
			return nil, errors.Wrap(apiutil.ErrValidation, err)
		}

		grant, err := readAuthz.authorize(ctx, req.workspace, req.chanID, req.token)
		if err != nil {
			return nil, err
		}
		if _, _, ok := grant.narrow(nil, []string{req.filterVal}); !ok {
			return deviceGatewaysRes{Offset: req.pageMeta.Offset, Limit: req.pageMeta.Limit, Publishers: []deviceGatewayRes{}}, nil
		}

		page, err := svc.ListDeviceGateways(req.chanID, req.filterVal, req.pageMeta)
		if err != nil {
			return nil, err
		}

		publishers := make([]deviceGatewayRes, len(page.Stats))
		for i, s := range page.Stats {
			publishers[i] = deviceGatewayRes{Publisher: s.ID, LastSeen: s.LastSeen, MessageCount: s.MessageCount}
		}

		return deviceGatewaysRes{
			Total:      page.Total,
			Offset:     page.PageMetadata.Offset,
			Limit:      page.PageMetadata.Limit,
			Publishers: publishers,
		}, nil
	}
}
