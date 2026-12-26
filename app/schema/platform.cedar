// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Platform administrators hold `atom-admin`. Magistrala's own services hold
// `magistrala-service` or `magistrala-broker`, which allow what is named here
// and nothing else.

// ---- The platform ----

// Whoever signs up may start a workspace, and becomes its admin.
permit (principal is Human, action == Action::"create_tenant", resource is Platform);

permit (principal, action in [Action::"create_tenant", Action::"manage_platform", Action::"read_platform", Action::"rotate_keys", Action::"check_access", Action::"provision_pki"], resource is Platform)
when { context.platform_roles.contains("atom-admin") };

// ---- Services ----

// Scheduled work asks what the person it runs for may do. It never acts as a
// service that may do everything.
permit (principal, action == Action::"check_access", resource is Platform)
when { context.platform_roles.contains("magistrala-service") };

permit (principal, action == Action::"check_access", resource is Workspace)
when { context.platform_roles.contains("magistrala-service") };

// The broker's hook turns the names in a topic into ids.
permit (principal, action == Action::"read", resource is Workspace)
when { context.platform_roles.contains("magistrala-broker") };

permit (principal, action == Action::"read", resource is Channel)
when { context.platform_roles.contains("magistrala-broker") };

// An alias in a topic is looked up in the workspace of the device that uses it.
permit (principal is ServiceAccount, action == Action::"read", resource is Device)
when { context.platform_roles.contains("magistrala-broker") };

// ---- Callers: each sees itself and manages its own credentials ----

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is Human)
when { resource == principal };

// Operators find the people they share with. A person's credentials are not an
// admin's to manage: with them an admin could sign in as that person.
permit (principal, action == Action::"read", resource is Human)
when { resource has tenant && principal in resource.tenant.operator };

permit (principal, action in [Action::"read", Action::"update", Action::"delete"], resource is Human)
when { (resource has tenant && principal in resource.tenant.admin) || context.platform_roles.contains("atom-admin") };

permit (principal, action == Action::"manage_credentials", resource is Human)
when { context.platform_roles.contains("atom-admin") };

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is ServiceAccount)
when { resource == principal };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials"], resource is ServiceAccount)
when { (resource has tenant && principal in resource.tenant.admin) || context.platform_roles.contains("atom-admin") };

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is Workload)
when { resource == principal };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials"], resource is Workload)
when { (resource has tenant && principal in resource.tenant.admin) || context.platform_roles.contains("atom-admin") };

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is Application)
when { resource == principal };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials"], resource is Application)
when { (resource has tenant && principal in resource.tenant.admin) || context.platform_roles.contains("atom-admin") };

permit (principal, action in [Action::"read", Action::"manage_credentials"], resource is Agent)
when { resource == principal };

permit (principal, action in [Action::"read", Action::"update", Action::"delete", Action::"manage_credentials"], resource is Agent)
when { (resource has tenant && principal in resource.tenant.admin) || context.platform_roles.contains("atom-admin") };
