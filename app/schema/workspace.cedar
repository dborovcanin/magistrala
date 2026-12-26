// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// ---- The workspace ----

// Every member sees the workspace they are in, guests too.
permit (principal, action == Action::"read", resource is Workspace);

// Atom asks `update` here before it registers a device, and also before it
// changes or deletes any caller in the workspace, revokes a certificate or
// shows the audit log. So registering is for admins: operators run the devices
// that are there.
permit (principal, action in [Action::"update", Action::"manage_members", Action::"manage_access", Action::"check_access", Action::"provision_pki", Action::"call_endpoints"], resource is Workspace)
when { principal in resource.admin };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_members", Action::"manage_access", Action::"check_access", Action::"provision_pki", Action::"call_endpoints"], resource is Workspace)
when { context.platform_roles.contains("atom-admin") };

permit (principal, action in [Action::"read_messages", Action::"read_alarms"], resource is Workspace)
when { principal in resource.viewer };

permit (principal, action in [Action::"handle_alarms", Action::"delete_alarms", Action::"manage_enrollments"], resource is Workspace)
when { principal in resource.operator };

// ---- Teams: operators share with them, admins say who is in them ----

permit (principal, action == Action::"read", resource is Team)
when { principal in resource.workspace.operator };

permit (principal, action in [Action::"create", Action::"update", Action::"delete"], resource is Team)
when { principal in resource.workspace.admin };

permit (principal, action == Action::"read", resource is TeamMember)
when { principal in resource.workspace.operator };

// What is shared with a team outlives the role of who is in it, so admins put
// in others, and not themselves.
permit (principal, action == Action::"create", resource is TeamMember)
when { principal in resource.workspace.admin && resource.person != principal };

permit (principal, action == Action::"delete", resource is TeamMember)
when { principal in resource.workspace.admin };

// Made as records, where the rule above sees who is added. A change to a set
// is checked against the record as it was before.
forbid (principal, action == Action::"update.members", resource is Team);
forbid (principal, action == Action::"update.teams", resource is Human);

// ---- Groups ----

permit (principal, action == Action::"read", resource is Group)
when { principal in resource.workspace.viewer };

permit (principal, action in [Action::"create", Action::"update", Action::"delete", Action::"manage_access"], resource is Group)
when { principal in resource.workspace.operator };

// A group brings along whoever it is shared with, so only operators move one.
permit (principal, action == Action::"update.parent", resource is Group)
when { principal in resource.workspace.operator };

permit (principal, action == Action::"read", resource is GroupDevice)
when { principal in resource.workspace.viewer };

permit (principal, action == Action::"read", resource is GroupChannel)
when { principal in resource.workspace.viewer };

forbid (principal, action == Action::"manage_access", resource is GroupDevice);
forbid (principal, action == Action::"manage_access", resource is GroupChannel);

// ---- Sharing: grants on a group, a device or a channel ----
//
// One to a group covers the groups, devices and channels in it, now and later.
// Whoever is given something does not pass it on.

// A customer: the devices, and the readings and alarms of those devices.
@grant("viewer")
permit (principal in ?principal, action == Action::"read", resource is Group in ?resource);
@grant("viewer")
permit (principal in ?principal, action == Action::"read", resource is GroupDevice in ?resource);
@grant("viewer")
permit (principal in ?principal, action == Action::"read", resource is GroupChannel in ?resource);
@grant("viewer")
permit (principal in ?principal, action in [Action::"read", Action::"read_messages", Action::"read_alarms"], resource is Device in ?resource);
@grant("viewer")
permit (principal in ?principal, action in [Action::"read", Action::"read_messages"], resource is Channel in ?resource);

// A field technician: installs and services the devices, and sees no readings.
@grant("technician")
permit (principal in ?principal, action == Action::"read", resource is Group in ?resource);
@grant("technician")
permit (principal in ?principal, action == Action::"read", resource is GroupDevice in ?resource);
@grant("technician")
permit (principal in ?principal, action in [Action::"read", Action::"update", Action::"manage_credentials", Action::"read_alarms", Action::"handle_alarms"], resource is Device in ?resource);
@grant("technician")
permit (principal in ?principal, action == Action::"read", resource is Publisher in ?resource);
@grant("technician")
permit (principal in ?principal, action == Action::"read", resource is Subscriber in ?resource);

// Runs a site: what a viewer and a technician may do, and its channels.
@grant("manager")
permit (principal in ?principal, action in [Action::"read", Action::"update"], resource is Group in ?resource);
@grant("manager")
permit (principal in ?principal, action == Action::"read", resource is GroupDevice in ?resource);
@grant("manager")
permit (principal in ?principal, action == Action::"read", resource is GroupChannel in ?resource);
@grant("manager")
permit (principal in ?principal, action in [Action::"read", Action::"update", Action::"manage_credentials", Action::"read_messages", Action::"read_alarms", Action::"handle_alarms"], resource is Device in ?resource);
@grant("manager")
permit (principal in ?principal, action == Action::"read", resource is Publisher in ?resource);
@grant("manager")
permit (principal in ?principal, action == Action::"read", resource is Subscriber in ?resource);
@grant("manager")
permit (principal in ?principal, action in [Action::"read", Action::"update", Action::"publish", Action::"subscribe", Action::"read_messages"], resource is Channel in ?resource);
