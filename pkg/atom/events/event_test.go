// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package events

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// rawEvent is a minimal events.Event for tests: it hands back the map it was
// built with, or errData if set, mirroring what a real AMQP delivery decodes
// into before Handler ever sees it.
type rawEvent struct {
	data    map[string]any
	errData error
}

func (r rawEvent) Encode() (map[string]any, error) {
	if r.errData != nil {
		return nil, r.errData
	}
	return r.data, nil
}

func TestHandlerInvalidatesMappedFamily(t *testing.T) {
	cases := []struct {
		name   string
		event  string
		family string
	}{
		{"entity update", "entity.update", FamilyTranslation},
		{"device record update", "app.record.update", FamilyTranslation},
		{"entity enable", "entity.enable", FamilyAuthorizedSet},
		{"entity disable", "entity.disable", FamilyAuthorizedSet},
		{"entity suspend", "entity.suspend", FamilyAuthorizedSet},
		{"member roles", "tenant_member.update", FamilyAuthorizedSet},
		{"member remove", "tenant_member.remove", FamilyAuthorizedSet},
		{"grant", "app.grant", FamilyAuthorizedSet},
		{"revoke", "app.revoke", FamilyAuthorizedSet},
		{"role create", "app.role.create", FamilyAuthorizedSet},
		{"role delete", "app.role.delete", FamilyAuthorizedSet},
		{"record create", "app.record.create", FamilyAuthorizedSet},
		{"record update", "app.record.update", FamilyAuthorizedSet},
		{"record delete", "app.record.delete", FamilyAuthorizedSet},
		{"record members", "app.record.members", FamilyAuthorizedSet},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			inv := &fakeInvalidator{}
			registry := NewRegistry()
			registry.Register(tc.family, inv)

			h := NewHandler(registry, nil)
			ev := rawEvent{data: map[string]any{"event": tc.event, "tenant_id": "workspace-1"}}

			require.NoError(t, h.Handle(context.Background(), ev))
			assert.Equal(t, []string{"workspace-1"}, inv.keys)
		})
	}
}

// TestHandlerEntityLifecycleInvalidatesBothFamilies pins the dual-family
// mapping: entity.delete, entity.restore and entity.purge each change both
// the translation map and the authorized set (a soft delete drops the device
// from authorized_object_ids, restore brings it back, purge removes it for
// good), so a subject re-reading after any of them must recompute both halves
// of the grant.
func TestHandlerEntityLifecycleInvalidatesBothFamilies(t *testing.T) {
	for _, event := range []string{"entity.delete", "entity.restore", "entity.purge"} {
		t.Run(event, func(t *testing.T) {
			translation := &fakeInvalidator{}
			authorized := &fakeInvalidator{}
			registry := NewRegistry()
			registry.Register(FamilyTranslation, translation)
			registry.Register(FamilyAuthorizedSet, authorized)

			h := NewHandler(registry, nil)
			ev := rawEvent{data: map[string]any{"event": event, "tenant_id": "workspace-1"}}

			require.NoError(t, h.Handle(context.Background(), ev))
			assert.Equal(t, []string{"workspace-1"}, translation.keys)
			assert.Equal(t, []string{"workspace-1"}, authorized.keys)
		})
	}
}

// atomEvents are the names Atom 2 emits for entities, members, records and
// grants. A name that is mapped but not in it never arrives, and one that is in
// it but not mapped has to be left out on purpose.
var atomEvents = []string{
	"entity.create", "entity.update", "entity.delete", "entity.restore", "entity.purge",
	"entity.enable", "entity.disable", "entity.suspend",
	"tenant_member.add", "tenant_member.update", "tenant_member.remove",
	"app.record.create", "app.record.update", "app.record.delete", "app.record.members",
	"app.grant", "app.revoke", "app.role.create", "app.role.delete",
}

func TestEveryAccessEventIsMappedOrLeftOutOnPurpose(t *testing.T) {
	leftOut := []string{"entity.create", "tenant_member.add"}
	for name := range eventFamilies {
		assert.Contains(t, atomEvents, name, "Atom never emits it")
	}
	for _, name := range atomEvents {
		_, mapped := eventFamilies[name]
		assert.NotEqual(t, mapped, slices.Contains(leftOut, name), name)
	}
}

func TestHandlerIgnoresUnrecognisedEvent(t *testing.T) {
	inv := &fakeInvalidator{}
	registry := NewRegistry()
	registry.Register(FamilyTranslation, inv)
	registry.Register(FamilyAuthorizedSet, inv)

	h := NewHandler(registry, nil)
	ev := rawEvent{data: map[string]any{"event": "audit.log", "tenant_id": "workspace-1"}}

	require.NoError(t, h.Handle(context.Background(), ev))
	assert.Empty(t, inv.keys, "an event this consumer does not track must never invalidate anything")
}

func TestHandlerSkipsEventMissingTenantID(t *testing.T) {
	inv := &fakeInvalidator{}
	registry := NewRegistry()
	registry.Register(FamilyTranslation, inv)

	h := NewHandler(registry, nil)
	ev := rawEvent{data: map[string]any{"event": "entity.update"}}

	require.NoError(t, h.Handle(context.Background(), ev), "a missing tenant_id must not be treated as an error worth Nack-ing")
	assert.Empty(t, inv.keys)
}

func TestHandlePropagatesDecodeError(t *testing.T) {
	h := NewHandler(NewRegistry(), nil)
	wantErr := errors.New("malformed payload")

	err := h.Handle(context.Background(), rawEvent{errData: wantErr})
	assert.ErrorIs(t, err, wantErr)
}

func TestHandleDuplicateDeliveryIsHarmless(t *testing.T) {
	inv := &fakeInvalidator{}
	registry := NewRegistry()
	registry.Register(FamilyTranslation, inv)

	h := NewHandler(registry, nil)
	ev := rawEvent{data: map[string]any{"event": "entity.update", "tenant_id": "workspace-1"}}

	require.NoError(t, h.Handle(context.Background(), ev))
	require.NoError(t, h.Handle(context.Background(), ev))

	assert.Equal(t, []string{"workspace-1", "workspace-1"}, inv.keys, "replaying the same event must not error even though it invalidates twice")
}

func TestHandleScopesInvalidationToEventsOwnTenant(t *testing.T) {
	inv := &fakeInvalidator{}
	registry := NewRegistry()
	registry.Register(FamilyTranslation, inv)

	h := NewHandler(registry, nil)

	require.NoError(t, h.Handle(context.Background(), rawEvent{data: map[string]any{"event": "entity.update", "tenant_id": "workspace-1"}}))
	require.NoError(t, h.Handle(context.Background(), rawEvent{data: map[string]any{"event": "entity.update", "tenant_id": "workspace-2"}}))

	assert.Equal(t, []string{"workspace-1", "workspace-2"}, inv.keys, "each event must only carry its own tenant into the invalidation")
}
