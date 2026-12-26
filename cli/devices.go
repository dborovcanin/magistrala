// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli

import (
	"errors"
	"fmt"
	"strings"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/spf13/cobra"
)

func newDevicesCmd(o *options) *cobra.Command {
	return o.objects("devices", "Manage devices", `
A gateway is a device with "isGateway": true. Which devices it reaches is set
with "gateways".

"key" gives a device the key that it signs in with. It is shown only once.

  devices create '{"name":"Meter","external_id":"SN-1"}' <workspace_id>
  devices <id> update '{"tags":"cellar","metadata":{"floor":-1}}'`,
		[]string{create, getAll, get, update, enableVerb, disableVerb, deleteVerb, "key"},
		map[string]operation{
			create: {jsonWorkspaceArgs, func(r request) (any, error) {
				device, err := parseJSON[atom.Device](r.args[0])
				if err != nil {
					return nil, err
				}
				if device.Workspace, err = r.workspaceID(1); err != nil {
					return nil, err
				}
				return r.atom.CreateDevice(r, device)
			}},
			getAll: {workspaceArg, func(r request) (any, error) {
				workspace, err := r.workspaceID(0)
				if err != nil {
					return nil, err
				}
				return r.atom.ListDevices(r, workspace, page())
			}},
			get: {"", func(r request) (any, error) { return r.atom.GetDevice(r, r.workspace, r.id) }},
			update: {jsonArg, func(r request) (any, error) {
				device, err := parseJSON[atom.DeviceUpdate](r.args[0])
				if err != nil {
					return nil, err
				}
				return r.atom.UpdateDevice(r, r.workspace, r.id, device)
			}},
			enableVerb:  {"", func(r request) (any, error) { return setDeviceEnabled(r, true) }},
			disableVerb: {"", func(r request) (any, error) { return setDeviceEnabled(r, false) }},
			deleteVerb:  {"", func(r request) (any, error) { return nil, r.atom.DeleteEntity(r, r.id) }},
			"key": {"[key]", func(r request) (any, error) {
				key := ""
				if len(r.args) == 1 {
					key = r.args[0]
				}
				return r.atom.CreateSharedKey(r, r.id, key)
			}},
		})
}

func setDeviceEnabled(r request, enabled bool) (any, error) {
	if err := r.atom.SetEntityEnabled(r, r.id, enabled); err != nil {
		return nil, err
	}
	return r.atom.GetDevice(r, r.workspace, r.id)
}

func newGatewaysCmd(o *options) *cobra.Command {
	return o.objects("gateways", "Manage which gateways reach a device", `
setVerb replaces the gateways of a device. An empty list removes them all.

  gateways set <device_id> <gateway_id>,<gateway_id>`,
		[]string{setVerb, "devices"},
		map[string]operation{
			setVerb: {"<device_id> <gateway_ids>", func(r request) (any, error) {
				workspace, err := deviceWorkspace(r, r.args[0])
				if err != nil {
					return nil, err
				}
				gateways := strings.FieldsFunc(r.args[1], func(c rune) bool { return c == ',' })
				current, err := r.atom.DeviceGateways(r, workspace, r.args[0])
				if err != nil {
					return nil, err
				}
				err = r.atom.SetDeviceGateways(r, workspace, r.args[0], gateways, current)
				if errors.Is(err, atom.ErrGatewaysConflict) {
					return nil, fmt.Errorf("somebody else changed them, run it again: %w", err)
				}
				return nil, err
			}},
			"devices": {workspaceArg, func(r request) (any, error) {
				workspace, err := r.workspaceID(0)
				if err != nil {
					return nil, err
				}
				return r.atom.GatewayDevices(r, workspace, r.id, page())
			}},
		})
}

// deviceWorkspace is --workspace, or else what Atom says about the device.
func deviceWorkspace(r request, id string) (string, error) {
	if r.workspace != "" {
		return r.workspace, nil
	}
	device, err := r.atom.GetDevice(r, "", id)
	return device.Workspace, err
}

func newDeviceTypesCmd(o *options) *cobra.Command {
	var status string
	cmd := o.objects("devicetypes", "Manage device types", `
A type is retired by its status, which is active, deprecated or disabled. A
version never changes. One with "status": "draft" cannot be bound.

bindVerb gives a device the active version of a type, or the version you name.

  devicetypes create '{"key":"thermostat","name":"Thermostat"}' <workspace_id>
  devicetypes <id> update '{"status":"deprecated"}'
  devicetypes <id> create-version '{"capabilities":{"measurements":[{"name":"temperature","unit":"Cel"}]}}'`,
		[]string{create, getAll, get, update, "versions", "create-version", "active-version", bindVerb},
		map[string]operation{
			create: {jsonWorkspaceArgs, func(r request) (any, error) {
				deviceType, err := parseJSON[atom.DeviceType](r.args[0])
				if err != nil {
					return nil, err
				}
				if deviceType.Workspace, err = r.workspaceID(1); err != nil {
					return nil, err
				}
				return r.atom.CreateDeviceType(r, deviceType)
			}},
			getAll: {workspaceArg, func(r request) (any, error) {
				workspace, err := r.workspaceID(0)
				if err != nil {
					return nil, err
				}
				query := page()
				if status != "" {
					query.Filters = []atom.Filter{atom.Equal("status", status)}
				}
				return r.atom.ListDeviceTypes(r, workspace, query)
			}},
			get: {"", inWorkspace(func(r request, workspace string) (any, error) {
				return r.atom.GetDeviceType(r, workspace, r.id)
			})},
			update: {jsonArg, inWorkspace(func(r request, workspace string) (any, error) {
				deviceType, err := parseJSON[atom.DeviceType](r.args[0])
				if err != nil {
					return nil, err
				}
				return r.atom.UpdateDeviceType(r, workspace, r.id, deviceType)
			})},
			"versions": {"", inWorkspace(func(r request, workspace string) (any, error) {
				return r.atom.ListDeviceTypeVersions(r, workspace, r.id)
			})},
			"create-version": {jsonArg, inWorkspace(func(r request, workspace string) (any, error) {
				version, err := parseJSON[atom.DeviceTypeVersion](r.args[0])
				if err != nil {
					return nil, err
				}
				return r.atom.CreateDeviceTypeVersion(r, workspace, r.id, version)
			})},
			"active-version": {"", inWorkspace(func(r request, workspace string) (any, error) {
				return r.atom.ActiveDeviceTypeVersion(r, workspace, r.id)
			})},
			bindVerb: {"<device_id> [version_id]", func(r request) (any, error) {
				workspace, err := deviceWorkspace(r, r.args[0])
				if err != nil {
					return nil, err
				}
				version := ""
				if len(r.args) == 2 {
					version = r.args[1]
				}
				return r.atom.BindDeviceType(r, workspace, r.args[0], r.id, version)
			}},
		})
	cmd.Flags().StringVar(&status, "status", "", "list only types with this status")
	return cmd
}

// inWorkspace is for what Atom finds only in the workspace it is asked about.
func inWorkspace(call func(request, string) (any, error)) func(request) (any, error) {
	return func(r request) (any, error) {
		workspace, err := r.workspaceID(len(r.args))
		if err != nil {
			return nil, err
		}
		return call(r, workspace)
	}
}
