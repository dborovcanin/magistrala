// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package events

import (
	"context"
	"errors"
	"log/slog"

	"github.com/absmach/magistrala/pkg/events"
)

// Cache families an Atom event can invalidate. A cache of both kinds registers
// for both.
const (
	// FamilyTranslation covers what a device is known by: its serial, and
	// whether it is a gateway.
	FamilyTranslation = "translation"
	// FamilyAuthorizedSet covers which records a subject may do something with.
	FamilyAuthorizedSet = "authorized_set"
)

// eventFamilies maps the Atom events that matter for cache invalidation to the
// families they invalidate. Any other event is ignored.
//
// Left out on purpose, because no cached answer changes with them, and a burst
// of new devices would otherwise empty every cache of the workspace each time:
//   - entity.create: nobody was given anything of a new entity yet;
//   - tenant_member.add: whoever was no member was refused before anything
//     about them could be cached.
var eventFamilies = map[string][]string{
	"entity.update":  {FamilyTranslation},
	"entity.enable":  {FamilyAuthorizedSet},
	"entity.disable": {FamilyAuthorizedSet},
	"entity.suspend": {FamilyAuthorizedSet},
	"entity.delete":  {FamilyTranslation, FamilyAuthorizedSet},
	"entity.restore": {FamilyTranslation, FamilyAuthorizedSet},
	"entity.purge":   {FamilyTranslation, FamilyAuthorizedSet},

	"tenant_member.update": {FamilyAuthorizedSet},
	"tenant_member.remove": {FamilyAuthorizedSet},

	"app.grant":       {FamilyAuthorizedSet},
	"app.revoke":      {FamilyAuthorizedSet},
	"app.role.create": {FamilyAuthorizedSet},
	"app.role.delete": {FamilyAuthorizedSet},

	// The app keeps groups, teams and who is in them as records, and the
	// serial of a device and whether it is a gateway as fields of one.
	"app.record.create":  {FamilyAuthorizedSet},
	"app.record.update":  {FamilyTranslation, FamilyAuthorizedSet},
	"app.record.delete":  {FamilyAuthorizedSet},
	"app.record.members": {FamilyAuthorizedSet},
}

// Handler turns Atom's events into invalidations. It is the
// events.EventHandler that pkg/events/fluxmq.NewQueueSubscriber calls once per
// message.
type Handler struct {
	registry *Registry
	logger   *slog.Logger
}

var _ events.EventHandler = (*Handler)(nil)

// NewHandler returns a Handler dispatching through registry. A nil logger
// falls back to slog's default logger, matching pkg/events/fluxmq.
func NewHandler(registry *Registry, logger *slog.Logger) *Handler {
	return &Handler{registry: registry, logger: logger}
}

// Handle invalidates every family that one event maps to, for the workspace
// the event is about. It reads nothing else of the event: some events do not
// say whom they are about, and a cache that trusts only "something changed
// here" cannot be wrong about what.
//
// An event it does not know, or one without a workspace, is no error: refusing
// it would make the broker deliver it again and again.
func (h *Handler) Handle(ctx context.Context, ev events.Event) error {
	data, err := ev.Encode()
	if err != nil {
		return err
	}

	name := events.Read(data, "event", "")
	families, ok := eventFamilies[name]
	if !ok {
		return nil
	}

	tenantID := events.Read(data, "tenant_id", "")
	if tenantID == "" {
		h.logWarn("Atom event missing tenant_id, skipping invalidation", "event", name)
		return nil
	}

	var errs []error
	for _, family := range families {
		if err := h.registry.Invalidate(ctx, family, tenantID); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (h *Handler) logWarn(msg string, args ...any) {
	if h.logger != nil {
		h.logger.Warn(msg, args...)
		return
	}

	slog.Warn(msg, args...)
}
