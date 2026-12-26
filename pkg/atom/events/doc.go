// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package events turns the events Atom publishes into cache invalidation, and
// nothing else. Events arrive at least once and in no set order, so nothing is
// rebuilt from what one says: the next lookup reads from Atom again.
//
// It has the mapping of event names to families of caches (event.go) and a
// Registry through which caches are told (registry.go).
//
// This only makes changes show sooner. Caches keep their time limit, so they
// are right without a broker too, just later.
package events
