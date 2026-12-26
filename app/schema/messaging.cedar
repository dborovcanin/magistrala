// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// ---- Channels ----

permit (principal, action in [Action::"read", Action::"read_messages"], resource is Channel)
when { principal in resource.workspace.viewer };

permit (principal, action in [Action::"create", Action::"update", Action::"delete", Action::"manage_access"], resource is Channel)
when { principal in resource.workspace.operator };

permit (principal, action == Action::"update.groups", resource is Channel)
when { principal in resource.workspace.operator };

// Which devices are connected is for who runs the channel, not for a guest who
// may read some of its rows.
permit (principal, action in [Action::"read.publishers", Action::"read.subscribers"], resource is Channel)
when { principal in resource.workspace.viewer };

permit (principal, action in [Action::"update.publishers", Action::"update.subscribers"], resource is Channel)
when { principal in resource.workspace.operator };

// Whatever role a device holds, it does not connect itself.
forbid (principal is Device, action in [Action::"update.publishers", Action::"update.subscribers"], resource is Channel);

// A device sees its own connections, and not who else is on the channel.
permit (principal, action == Action::"read", resource is Publisher)
when { principal in resource.workspace.viewer || resource.device == principal };

permit (principal, action == Action::"read", resource is Subscriber)
when { principal in resource.workspace.viewer || resource.device == principal };

forbid (principal, action == Action::"manage_access", resource is Publisher);
forbid (principal, action == Action::"manage_access", resource is Subscriber);

// ---- Messages ----

permit (principal is Device, action == Action::"publish", resource is Channel)
when { resource.publishers.contains(principal) };

permit (principal is Device, action in [Action::"subscribe", Action::"read_messages"], resource is Channel)
when { resource.subscribers.contains(principal) };

permit (principal, action == Action::"subscribe", resource is Channel)
when { principal in resource.workspace.viewer };

permit (principal, action == Action::"publish", resource is Channel)
when { principal in resource.workspace.operator };

forbid (principal, action in [Action::"publish", Action::"subscribe"], resource is Channel)
when { !resource.enabled };

// ---- Sharing one channel ----

// For a program or a person that sends or follows a channel. Subscribing is to
// all of it: to share the rows of some devices, share the devices.
@grant("publisher")
permit (principal in ?principal, action in [Action::"read", Action::"publish"], resource is Channel in ?resource);

@grant("subscriber")
permit (principal in ?principal, action in [Action::"read", Action::"subscribe", Action::"read_messages"], resource is Channel in ?resource);
