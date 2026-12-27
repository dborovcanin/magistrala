// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What people may be in a workspace. A guest has no role there.

import type { Role } from "../api/atom";

export const ROLES: [role: Role | "guest", name: string, about: string][] = [
  ["admin", "Admin", "Everything: people, devices and the workspace itself"],
  ["operator", "Operator", "Runs the devices and channels, and shares them"],
  ["viewer", "Viewer", "Sees all devices and their messages, and changes none"],
  ["guest", "Guest", "Sees only what is shared with them"],
];
export const roleOf = (roles: string[] = []) => ROLES.find(([r]) => roles.includes(r))?.[0] ?? "guest";
export const rolesFrom = (role: string) => (role === "guest" ? [] : [role]);
export const roleName = (roles?: string[]) => ROLES.find(([r]) => r === roleOf(roles))?.[1] ?? "Guest";
