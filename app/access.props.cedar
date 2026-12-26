// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What must hold for every caller, record and grant. "member" is a guest: in
// the workspace, with no role. A property marked @without_grants is about the
// rules alone, since a grant is how such access is meant to be given.

// ---- Guests see only what is shared with them ----

@never("a guest never reads a device that is not shared with them, platform administrators and the broker's service aside")
@as("member")
@without_grants
permit (principal, action == Action::"read", resource is Device)
when {
  resource != principal &&
  !context.platform_roles.contains("atom-admin") &&
  !(principal is ServiceAccount && context.platform_roles.contains("magistrala-broker"))
};

@never("a guest never reads the messages of a device that is not shared with them")
@as("member")
@without_grants
permit (principal, action == Action::"read_messages", resource is Device);

@never("a guest never reads all messages of the workspace, whatever is shared with them")
@as("member")
permit (principal, action == Action::"read_messages", resource is Workspace);

@never("a guest never reads all alarms of the workspace, whatever is shared with them")
@as("member")
permit (principal, action == Action::"read_alarms", resource is Workspace);

@never("a guest never sees which devices a gateway reaches")
@as("member")
permit (principal, action == Action::"read", resource is GatewayLink)
when { resource.gateway != principal && resource.device != principal };

// ---- Viewers change nothing in the fleet ----

@never("a viewer never changes a device, platform administrators aside")
@as("viewer")
@without_grants
permit (principal, action in [Action::"update", Action::"delete", Action::"manage_credentials"], resource is Device)
when { resource != principal && !context.platform_roles.contains("atom-admin") };

@never("a viewer never publishes, unless they are given the channel")
@as("viewer")
@without_grants
permit (principal is Human, action == Action::"publish", resource is Channel);

@never("a viewer never manages enrollments, which hold keys")
@as("viewer")
permit (principal, action == Action::"manage_enrollments", resource is Workspace);

// ---- Sharing ----

@never("whoever is given something does not share it")
@as("viewer")
permit (principal, action == Action::"manage_access", resource is Group);

@never("whoever is given a device does not share it")
@as("viewer")
permit (principal, action == Action::"manage_access", resource is Device);

@never("whoever is given a channel does not share it")
@as("viewer")
permit (principal, action == Action::"manage_access", resource is Channel);

@never("a grant never moves a device to another group")
@as("viewer")
permit (principal, action == Action::"update.groups", resource is Device);

@never("a grant never connects a device")
@as("viewer")
permit (principal, action in [Action::"update.publishers", Action::"update.subscribers"], resource is Channel);

@never("an admin never manages another person's credentials")
@as("admin")
permit (principal, action == Action::"manage_credentials", resource is Human)
when { resource != principal && !context.platform_roles.contains("atom-admin") };

@never("an admin never puts themselves in a team")
@as("admin")
permit (principal, action == Action::"create", resource is TeamMember)
when { resource.person == principal };

// ---- Messaging ----

@always("messages pass only on an enabled channel")
permit (principal, action in [Action::"publish", Action::"subscribe"], resource is Channel)
when { resource.enabled };

@never("Magistrala's own services do not read messages")
@as("member")
@without_grants
permit (principal is ServiceAccount, action == Action::"read_messages", resource is Channel)
when { context.platform_roles.contains("magistrala-service") || context.platform_roles.contains("magistrala-broker") };

@never("the broker's service reads a device's record, and does nothing else with the device")
@as("member")
@without_grants
permit (principal is ServiceAccount, action in [Action::"update", Action::"update.groups", Action::"delete", Action::"manage_credentials", Action::"manage_access", Action::"read_messages", Action::"read_alarms", Action::"handle_alarms", Action::"delete_alarms"], resource is Device)
when { context.platform_roles.contains("magistrala-broker") && !context.platform_roles.contains("atom-admin") };

// ---- Gateways ----

@always("a device is reached through a gateway, and gateways do not chain")
permit (principal, action == Action::"create", resource is GatewayLink)
when { resource.gateway.isGateway && !resource.device.isGateway };

// ---- Device types ----

@never("a published version never changes what it declares")
permit (principal, action == Action::"update.capabilities", resource is DeviceTypeVersion);

// ---- Dashboards ----

@never("a dashboard is made only in one's own name")
permit (principal, action == Action::"create", resource is Dashboard)
when { resource.owner != principal };

@never("nobody but its owner gives a dashboard away")
permit (principal, action == Action::"update.owner", resource is Dashboard)
when { resource.owner != principal };
