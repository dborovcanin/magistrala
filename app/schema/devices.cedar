// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// ---- Device types: seen by all who may see a device, published by operators ----

permit (principal, action == Action::"read", resource is DeviceType);
permit (principal, action == Action::"read", resource is DeviceTypeVersion);

permit (principal, action in [Action::"create", Action::"update"], resource is DeviceType)
when { principal in resource.workspace.operator };

permit (principal, action in [Action::"create", Action::"update"], resource is DeviceTypeVersion)
when { principal in resource.workspace.operator };

// The key is what other systems know the type by. A version is what devices in
// the field were built against: only its status changes.
forbid (principal, action == Action::"update.key", resource is DeviceType);
forbid (principal, action in [Action::"update.deviceType", Action::"update.version", Action::"update.capabilities"], resource is DeviceTypeVersion);

// ---- Devices ----

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is Device)
when { resource == principal };

permit (principal, action in [Action::"read", Action::"read_messages"], resource is Device)
when { resource has tenant && principal in resource.tenant.viewer };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials", Action::"manage_access"], resource is Device)
when { resource has tenant && principal in resource.tenant.operator };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials"], resource is Device)
when { context.platform_roles.contains("atom-admin") };

// Putting a device in a group shares it with everyone the group is shared with.
// A device that is an operator does not choose its own groups: it would keep
// what they are given after it loses the role.
permit (principal, action == Action::"update.groups", resource is Device)
when { resource has tenant && principal in resource.tenant.operator && resource != principal };

// ---- Gateways ----

permit (principal, action == Action::"read", resource is GatewayLink)
when { principal in resource.workspace.viewer };

// The gateway learns which devices it is to reach.
permit (principal, action == Action::"read", resource is GatewayLink)
when { resource.gateway == principal || resource.device == principal };

// The path goes through a gateway, and gateways do not chain.
permit (principal, action in [Action::"create", Action::"update"], resource is GatewayLink)
when { principal in resource.workspace.operator && resource.gateway.isGateway && !resource.device.isGateway };

permit (principal, action == Action::"delete", resource is GatewayLink)
when { principal in resource.workspace.operator };

forbid (principal, action in [Action::"update.device", Action::"update.gateway"], resource is GatewayLink);

// Links are made as records, where the rule above sees both ends.
forbid (principal, action == Action::"update.gateways", resource is Device);
