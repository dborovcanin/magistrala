// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package atom is Magistrala's client for Atom, which keeps workspaces, people,
// devices, channels and groups, and decides who may do what with them.
//
// The models and access rules live in the app/ directory of this repository.
// Record types in this package name their JSON fields as the app does.
//
// Prefer calling as the person or device a request comes from, with
// Client.WithToken: Atom then decides together with the read or write itself.
package atom
