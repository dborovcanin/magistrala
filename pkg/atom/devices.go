// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// ErrGatewaysConflict means that the gateways of a device are not the ones the
// caller expected, so nothing was written.
var ErrGatewaysConflict = errors.New("the device's gateways changed since they were read")

// ErrGatewayChain means that a gateway was to be reached through a gateway.
// Atom's rules refuse it; checking first says why.
var ErrGatewayChain = errors.New("gateways do not chain: a gateway has no gateways of its own, and only a gateway can be one")

const (
	fieldDevice  = "device"
	fieldGateway = "gateway"
)

// Device is a thing that produces or takes data.
type Device struct {
	ID        string `json:"id,omitempty"`
	Workspace string `json:"tenant,omitempty"`
	Name      string `json:"name,omitempty"`
	// ExternalID is the serial, which messages carry. It is unique in the
	// workspace and kept exactly as written.
	ExternalID string `json:"external_id,omitempty"`
	Status     string `json:"status,omitempty"`
	// IsGateway means that it publishes for devices that cannot reach the
	// platform themselves.
	IsGateway         bool            `json:"isGateway"`
	DeviceTypeVersion string          `json:"deviceTypeVersion,omitempty"`
	Tags              string          `json:"tags,omitempty"`
	Metadata          json.RawMessage `json:"metadata,omitempty"`
}

// DeviceUpdate changes the fields that are set, and only them.
type DeviceUpdate struct {
	Name              *string         `json:"name"`
	ExternalID        *string         `json:"external_id"`
	IsGateway         *bool           `json:"isGateway"`
	DeviceTypeVersion *string         `json:"deviceTypeVersion"`
	Tags              *string         `json:"tags"`
	Metadata          json.RawMessage `json:"metadata"`
}

// record is what the app keeps of a device. Atom keeps the name itself.
func (u DeviceUpdate) record() map[string]any {
	values := map[string]any{}
	if u.ExternalID != nil {
		values["external_id"] = omitEmpty(*u.ExternalID)
	}
	if u.IsGateway != nil {
		values["isGateway"] = *u.IsGateway
	}
	if u.DeviceTypeVersion != nil {
		values["deviceTypeVersion"] = omitEmpty(*u.DeviceTypeVersion)
	}
	if u.Tags != nil {
		values["tags"] = omitEmpty(*u.Tags)
	}
	if len(u.Metadata) > 0 {
		values["metadata"] = jsonText(u.Metadata)
	}
	return values
}

// CreateDevice registers a device in its workspace: the entity, its membership
// (without which it is refused everything) and what the app keeps of it. When
// a later step fails, the entity is removed again.
func (c *Client) CreateDevice(ctx context.Context, device Device) (Device, error) {
	if device.Workspace == "" {
		return Device{}, badRequest("a device needs a workspace")
	}
	entity, err := c.CreateEntity(ctx, Entity{
		Kind: KindDevice, Name: device.Name, ExternalID: device.ExternalID, TenantID: device.Workspace,
	})
	if err != nil {
		return Device{}, err
	}
	created, err := c.completeDevice(ctx, entity.ID, device)
	if err == nil {
		return created, nil
	}
	if undo := c.DeleteEntity(context.WithoutCancel(ctx), entity.ID); undo != nil {
		return Device{}, errors.Join(err, fmt.Errorf("device %s is left half registered: %w", entity.ID, undo))
	}
	return Device{}, err
}

func (c *Client) completeDevice(ctx context.Context, id string, device Device) (Device, error) {
	if err := c.SetMember(ctx, device.Workspace, id); err != nil {
		return Device{}, err
	}
	values := DeviceUpdate{Metadata: device.Metadata}
	if device.IsGateway {
		values.IsGateway = &device.IsGateway
	}
	if device.DeviceTypeVersion != "" {
		values.DeviceTypeVersion = &device.DeviceTypeVersion
	}
	if device.Tags != "" {
		values.Tags = &device.Tags
	}
	return c.UpdateDevice(ctx, device.Workspace, id, values)
}

// GetDevice returns one device. Without a workspace, Atom is asked for it.
func (c *Client) GetDevice(ctx context.Context, workspace, id string) (Device, error) {
	workspace, err := c.workspaceOf(ctx, workspace, id)
	if err != nil {
		return Device{}, err
	}
	return Get[Device](ctx, c, workspace, ModelDevice, id)
}

// ListDevices lists the devices of a workspace the caller may read.
func (c *Client) ListDevices(ctx context.Context, workspace string, q Query) (Page[Device], error) {
	return List[Device](ctx, c, workspace, ModelDevice, q)
}

// UpdateDevice changes a device. Without a workspace, Atom is asked for it.
func (c *Client) UpdateDevice(ctx context.Context, workspace, id string, update DeviceUpdate) (Device, error) {
	workspace, err := c.workspaceOf(ctx, workspace, id)
	if err != nil {
		return Device{}, err
	}
	if values := update.record(); len(values) > 0 {
		if _, err := c.Write(ctx, workspace, UpdateRecord(ModelDevice, id, values)); err != nil {
			return Device{}, err
		}
	}
	if update.Name != nil {
		if _, err := c.UpdateEntity(ctx, id, Entity{Name: *update.Name}); err != nil {
			return Device{}, err
		}
	}
	return Get[Device](ctx, c, workspace, ModelDevice, id)
}

func (c *Client) workspaceOf(ctx context.Context, workspace, entityID string) (string, error) {
	if workspace != "" {
		return workspace, nil
	}
	entity, err := c.GetEntity(ctx, entityID)
	if err != nil {
		return "", err
	}
	if entity.TenantID == "" {
		return "", badRequest("the device is in no workspace")
	}
	return entity.TenantID, nil
}

// GatewayLink says that a device can be reached through a gateway. It gives
// nobody access to anything.
type GatewayLink struct {
	ID      string `json:"id,omitempty"`
	Device  string `json:"device,omitempty"`
	Gateway string `json:"gateway,omitempty"`
	// Address is where the device is on the gateway's own bus.
	Address json.RawMessage `json:"address,omitempty"`
}

// DeviceGateways returns the ids of the gateways a device is reached through.
func (c *Client) DeviceGateways(ctx context.Context, workspace, deviceID string) ([]string, error) {
	links, err := c.gatewayLinks(ctx, workspace, fieldDevice, deviceID)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(links))
	for _, link := range links {
		ids = append(ids, link.Gateway)
	}
	return ids, nil
}

// SetDeviceGateways makes gatewayIDs the only gateways of a device. Links that
// stay keep their address. The gateways must be expected before, in any order,
// or it fails with ErrGatewaysConflict.
func (c *Client) SetDeviceGateways(ctx context.Context, workspace, deviceID string, gatewayIDs, expected []string) error {
	links, err := c.gatewayLinks(ctx, workspace, fieldDevice, deviceID)
	if err != nil {
		return err
	}
	current := make(map[string]string, len(links))
	for _, link := range links {
		current[link.Gateway] = link.ID
	}
	if !sameKeys(current, expected) {
		return ErrGatewaysConflict
	}

	wanted := slices.Compact(slices.Sorted(slices.Values(gatewayIDs)))
	if err := c.checkGateways(ctx, workspace, deviceID, wanted); err != nil {
		return err
	}
	var writes []Write
	for _, link := range links {
		if !slices.Contains(wanted, link.Gateway) {
			writes = append(writes, DeleteRecord(ModelGatewayLink, link.ID))
		}
	}
	for _, id := range wanted {
		if _, linked := current[id]; !linked {
			writes = append(writes, CreateRecord(ModelGatewayLink, map[string]any{fieldDevice: deviceID, fieldGateway: id}))
		}
	}
	_, err = c.Write(ctx, workspace, writes...)
	// Somebody else added or removed one of the same links meanwhile.
	if IsConflict(err) {
		return fmt.Errorf("%w: %w", ErrGatewaysConflict, err)
	}
	return err
}

func (c *Client) checkGateways(ctx context.Context, workspace, deviceID string, gatewayIDs []string) error {
	if len(gatewayIDs) == 0 {
		return nil
	}
	if slices.Contains(gatewayIDs, deviceID) {
		return ErrGatewayChain
	}
	page, err := c.ListDevices(ctx, workspace, Query{Filters: []Filter{AnyOf(keyID, append([]string{deviceID}, gatewayIDs...))}})
	if err != nil {
		return err
	}
	found := make(map[string]bool, len(page.Items))
	for _, device := range page.Items {
		found[device.ID] = true
		if device.IsGateway == (device.ID == deviceID) {
			return fmt.Errorf("%w (%s)", ErrGatewayChain, device.ID)
		}
	}
	for _, id := range append([]string{deviceID}, gatewayIDs...) {
		if !found[id] {
			return Error{StatusCode: 404, Code: "NOT_FOUND", Message: "no such device: " + id}
		}
	}
	return nil
}

// GatewayDevices lists the devices that are reached through a gateway.
func (c *Client) GatewayDevices(ctx context.Context, workspace, gatewayID string, q Query) (Page[Device], error) {
	links, err := c.gatewayLinks(ctx, workspace, fieldGateway, gatewayID)
	if err != nil {
		return Page[Device]{}, err
	}
	if len(links) == 0 {
		return Page[Device]{Items: []Device{}}, nil
	}
	ids := make([]string, 0, len(links))
	for _, link := range links {
		ids = append(ids, link.Device)
	}
	q.Filters = append(slices.Clone(q.Filters), AnyOf(keyID, ids))
	return c.ListDevices(ctx, workspace, q)
}

func (c *Client) gatewayLinks(ctx context.Context, workspace, field, id string) ([]GatewayLink, error) {
	page, err := List[GatewayLink](ctx, c, workspace, ModelGatewayLink, Query{Filters: []Filter{Equal(field, id)}})
	return page.Items, err
}

func sameKeys(have map[string]string, want []string) bool {
	seen := make(map[string]struct{}, len(want))
	for _, id := range want {
		if _, ok := have[id]; !ok {
			return false
		}
		seen[id] = struct{}{}
	}
	return len(seen) == len(have)
}
