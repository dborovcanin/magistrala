// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// ---- Rules, and the alarms they raise ----

permit (principal, action in [Action::"read", Action::"read_alarms"], resource is Rule)
when { principal in resource.workspace.viewer };

permit (principal, action in [Action::"create", Action::"update", Action::"delete", Action::"manage_access", Action::"handle_alarms", Action::"delete_alarms"], resource is Rule)
when { principal in resource.workspace.operator };

@grant("rule_viewer")
permit (principal in ?principal, action in [Action::"read", Action::"read_alarms"], resource is Rule in ?resource);

@grant("rule_editor")
permit (principal in ?principal, action in [Action::"read", Action::"update", Action::"read_alarms", Action::"handle_alarms"], resource is Rule in ?resource);

// Someone on call: handles what a rule raises and does not change the rule.
@grant("alarm_handler")
permit (principal in ?principal, action in [Action::"read", Action::"read_alarms", Action::"handle_alarms"], resource is Rule in ?resource);

// ---- Reports ----

permit (principal, action in [Action::"read", Action::"generate"], resource is Report)
when { principal in resource.workspace.viewer };

permit (principal, action in [Action::"create", Action::"update", Action::"delete", Action::"manage_access"], resource is Report)
when { principal in resource.workspace.operator };

@grant("report_viewer")
permit (principal in ?principal, action in [Action::"read", Action::"generate"], resource is Report in ?resource);

@grant("report_editor")
permit (principal in ?principal, action in [Action::"read", Action::"update", Action::"generate"], resource is Report in ?resource);

// ---- Dashboards ----

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_access"], resource is Dashboard)
when { resource.owner == principal };

// Anyone in the workspace, guests too, makes their own.
permit (principal, action == Action::"create", resource is Dashboard)
when { resource.owner == principal };

permit (principal, action == Action::"read", resource is Dashboard)
when { resource.shared && principal in resource.workspace.viewer };

// An admin takes over the dashboards of who left.
permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_access"], resource is Dashboard)
when { principal in resource.workspace.admin };

// Only its owner gives a dashboard away, and nobody takes one.
permit (principal, action == Action::"update.owner", resource is Dashboard)
when { resource.owner == principal };

permit (principal, action == Action::"update.shared", resource is Dashboard)
when { resource.owner == principal || principal in resource.workspace.admin };

@grant("dashboard_viewer")
permit (principal in ?principal, action == Action::"read", resource is Dashboard in ?resource);

@grant("dashboard_editor")
permit (principal in ?principal, action in [Action::"read", Action::"update"], resource is Dashboard in ?resource);
