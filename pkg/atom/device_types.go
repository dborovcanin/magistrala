// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

// Statuses of a device type. One is retired by its status, and never deleted:
// devices keep pointing at it.
const (
	DeviceTypeStatusActive     = "active"
	DeviceTypeStatusDeprecated = "deprecated"
	DeviceTypeStatusDisabled   = "disabled"
)

// Statuses of a device type version.
const (
	DeviceTypeVersionStatusDraft      = "draft"
	DeviceTypeVersionStatusActive     = "active"
	DeviceTypeVersionStatusDeprecated = "deprecated"
)

// ErrDeviceTypeNotBindable means that the device type is not active.
var ErrDeviceTypeNotBindable = errors.New("the device type is not active")

// ErrDeviceTypeVersionNotBindable means that the version is not an active one
// of the device type.
var ErrDeviceTypeVersionNotBindable = errors.New("the version is not an active version of the device type")

const (
	fieldDeviceType   = "deviceType"
	fieldVersion      = "version"
	fieldCapabilities = "capabilities"
)

// DeviceType is what a class of devices measures and which commands it takes.
type DeviceType struct {
	ID        string `json:"id,omitempty"`
	Workspace string `json:"workspace,omitempty"`
	// Key names the type in its workspace, and never changes.
	Key         string     `json:"key,omitempty"`
	Name        string     `json:"name,omitempty"`
	Description string     `json:"description,omitempty"`
	Status      string     `json:"status,omitempty"`
	CreatedAt   *Timestamp `json:"createdAt,omitempty"`
	UpdatedAt   *Timestamp `json:"updatedAt,omitempty"`
}

// DeviceTypeVersion is one published revision of a type. What it declares
// never changes, so a new version never affects devices in the field.
type DeviceTypeVersion struct {
	ID           string             `json:"id,omitempty"`
	DeviceType   string             `json:"deviceType,omitempty"`
	Version      int64              `json:"version"`
	Status       string             `json:"status,omitempty"`
	Capabilities CapabilityDocument `json:"capabilities"`
	CreatedAt    *Timestamp         `json:"createdAt,omitempty"`
}

// CreateDeviceType makes a type in its workspace. Add what it declares with
// CreateDeviceTypeVersion.
func (c *Client) CreateDeviceType(ctx context.Context, deviceType DeviceType) (DeviceType, error) {
	id, err := c.create(ctx, deviceType.Workspace, ModelDeviceType, deviceType.values())
	if err != nil {
		return DeviceType{}, err
	}
	return c.GetDeviceType(ctx, deviceType.Workspace, id)
}

func (t DeviceType) values() map[string]any {
	values := map[string]any{}
	setValue(values, "key", t.Key)
	setValue(values, keyName, t.Name)
	setValue(values, "description", t.Description)
	setValue(values, keyStatus, t.Status)
	return values
}

// GetDeviceType returns one type.
func (c *Client) GetDeviceType(ctx context.Context, workspace, id string) (DeviceType, error) {
	return Get[DeviceType](ctx, c, workspace, ModelDeviceType, id)
}

// ListDeviceTypes lists the types of a workspace.
func (c *Client) ListDeviceTypes(ctx context.Context, workspace string, q Query) (Page[DeviceType], error) {
	return List[DeviceType](ctx, c, workspace, ModelDeviceType, q)
}

// UpdateDeviceType changes the name, description and status that are set.
func (c *Client) UpdateDeviceType(ctx context.Context, workspace, id string, deviceType DeviceType) (DeviceType, error) {
	if values := deviceType.values(); len(values) > 0 {
		if _, err := c.Write(ctx, workspace, UpdateRecord(ModelDeviceType, id, values)); err != nil {
			return DeviceType{}, err
		}
	}
	return c.GetDeviceType(ctx, workspace, id)
}

// CreateDeviceTypeVersion publishes a version of a type. With no number, it
// takes the next one; two callers who do so at once get a conflict. With no
// status, it is active: publish a draft to stage it.
func (c *Client) CreateDeviceTypeVersion(ctx context.Context, workspace, deviceTypeID string, version DeviceTypeVersion) (DeviceTypeVersion, error) {
	if version.Version == 0 {
		latest, err := c.versions(ctx, workspace, Query{Filters: []Filter{Equal(fieldDeviceType, deviceTypeID)}, Limit: 1})
		if err != nil {
			return DeviceTypeVersion{}, err
		}
		version.Version = 1
		if len(latest) > 0 {
			version.Version = latest[0].Version + 1
		}
	}
	values, err := version.values(deviceTypeID)
	if err != nil {
		return DeviceTypeVersion{}, err
	}
	id, err := c.create(ctx, workspace, ModelDeviceTypeVersion, values)
	if err != nil {
		return DeviceTypeVersion{}, err
	}
	return Get[DeviceTypeVersion](ctx, c, workspace, ModelDeviceTypeVersion, id)
}

func (v DeviceTypeVersion) values(deviceType any) (map[string]any, error) {
	capabilities, err := normalizeCapabilityDocument(v.Capabilities)
	if err != nil {
		return nil, Error{StatusCode: http.StatusBadRequest, Code: "BAD_REQUEST", Message: err.Error()}
	}
	declared, err := json.Marshal(capabilities)
	if err != nil {
		return nil, err
	}
	values := map[string]any{fieldDeviceType: deviceType, fieldVersion: v.Version, fieldCapabilities: jsonText(declared)}
	setValue(values, keyStatus, v.Status)
	return values, nil
}

// ListDeviceTypeVersions returns the versions of a type, newest first.
func (c *Client) ListDeviceTypeVersions(ctx context.Context, workspace, deviceTypeID string) ([]DeviceTypeVersion, error) {
	return c.versions(ctx, workspace, Query{Filters: []Filter{Equal(fieldDeviceType, deviceTypeID)}})
}

// ActiveDeviceTypeVersion returns the newest active version of a type.
func (c *Client) ActiveDeviceTypeVersion(ctx context.Context, workspace, deviceTypeID string) (DeviceTypeVersion, error) {
	found, err := c.versions(ctx, workspace, Query{Filters: []Filter{
		Equal(fieldDeviceType, deviceTypeID), Equal(keyStatus, DeviceTypeVersionStatusActive),
	}, Limit: 1})
	if err != nil {
		return DeviceTypeVersion{}, err
	}
	if len(found) == 0 {
		return DeviceTypeVersion{}, Error{StatusCode: http.StatusNotFound, Code: "NOT_FOUND", Message: "the device type has no active version"}
	}
	return found[0], nil
}

func (c *Client) versions(ctx context.Context, workspace string, q Query) ([]DeviceTypeVersion, error) {
	q.Sort, q.Desc = fieldVersion, true
	page, err := List[DeviceTypeVersion](ctx, c, workspace, ModelDeviceTypeVersion, q)
	return page.Items, err
}

// BindDeviceType says which version of a type a device is. Without a version
// it takes the newest active one. Only an active version of an active type can
// be bound; devices bound before keep what they have.
func (c *Client) BindDeviceType(ctx context.Context, workspace, deviceID, deviceTypeID, versionID string) (Device, error) {
	deviceType, err := c.GetDeviceType(ctx, workspace, deviceTypeID)
	if err != nil {
		return Device{}, err
	}
	if deviceType.Status != DeviceTypeStatusActive {
		return Device{}, ErrDeviceTypeNotBindable
	}
	if versionID == "" {
		active, err := c.ActiveDeviceTypeVersion(ctx, workspace, deviceTypeID)
		if err != nil {
			return Device{}, err
		}
		versionID = active.ID
	} else {
		version, err := Get[DeviceTypeVersion](ctx, c, workspace, ModelDeviceTypeVersion, versionID)
		if err != nil {
			return Device{}, err
		}
		if version.DeviceType != deviceTypeID || version.Status != DeviceTypeVersionStatusActive {
			return Device{}, ErrDeviceTypeVersionNotBindable
		}
	}
	return c.UpdateDevice(ctx, workspace, deviceID, DeviceUpdate{DeviceTypeVersion: &versionID})
}

// SeedDeviceTypes gives a workspace the default device types it does not have.
func (c *Client) SeedDeviceTypes(ctx context.Context, workspace string) error {
	existing, err := c.ListDeviceTypes(ctx, workspace, Query{})
	if err != nil {
		return err
	}
	have := make(map[string]bool, len(existing.Items))
	for _, deviceType := range existing.Items {
		have[deviceType.Key] = true
	}
	var writes []Write
	for _, seed := range defaultDeviceTypes() {
		if have[seed.deviceType.Key] {
			continue
		}
		writes = append(writes, CreateRecord(ModelDeviceType, seed.deviceType.values()))
		version := DeviceTypeVersion{Version: 1, Capabilities: seed.capabilities}
		values, err := version.values(Created{Index: len(writes) - 1})
		if err != nil {
			return fmt.Errorf("default device type %q: %w", seed.deviceType.Key, err)
		}
		writes = append(writes, CreateRecord(ModelDeviceTypeVersion, values))
	}
	_, err = c.Write(ctx, workspace, writes...)
	return err
}
