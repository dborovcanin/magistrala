// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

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
