// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"
	"crypto/sha256"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	atomevents "github.com/absmach/magistrala/pkg/atom/events"
	smqauthn "github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/readers"
	"golang.org/x/sync/singleflight"
)

// readAuthzCacheTTL is how long somebody may keep reading a device that is no
// longer shared with them, when no event says so sooner.
const readAuthzCacheTTL = 30 * time.Second

// readAuthorizer decides what a caller may read on a channel. It asks Atom as
// the caller, so the caller's token is all the access this service has.
type readAuthorizer struct {
	authn smqauthn.Authentication
	atom  *atom.Client
	ttl   time.Duration
	now   func() time.Time

	mu         sync.Mutex
	workspaces map[string]*workspaceGrants
}

// workspaceGrants is what callers may read in one workspace. An invalidation
// replaces it as a whole. A load that is under way keeps the old one, which is
// how it finds out that its answer may be out of date already.
type workspaceGrants struct {
	grants map[callerKey]readGrant
	loads  singleflight.Group
}

// callerKey names a caller. A token is part of it because one may allow less
// than its owner is allowed. It is hashed to keep tokens out of memory.
type callerKey struct {
	subject string
	token   [sha256.Size]byte
}

// readGrant is what one caller may read: everything, or the devices in scope.
// The zero value is nothing. Requests share it, and never change it.
type readGrant struct {
	everything bool
	scope      *readers.DeviceScope
	expiresAt  time.Time
}

func newReadAuthorizer(authn smqauthn.Authentication, client *atom.Client) *readAuthorizer {
	return &readAuthorizer{
		authn:      authn,
		atom:       client,
		ttl:        readAuthzCacheTTL,
		now:        time.Now,
		workspaces: make(map[string]*workspaceGrants),
	}
}

var _ atomevents.Invalidator = (*readAuthorizer)(nil)

// Invalidate forgets what is known of a workspace. It takes in every caller,
// as not every event says whom it is about.
func (a *readAuthorizer) Invalidate(_ context.Context, workspace string) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	delete(a.workspaces, workspace)
	return nil
}

// authorize says what the owner of token may read on a channel. It fails when
// they may not read the channel; one who may, and has no device to read there,
// gets a grant that denies everything.
func (a *readAuthorizer) authorize(ctx context.Context, workspace, channel, token string) (readGrant, error) {
	session, err := a.authn.Authenticate(ctx, token)
	if err != nil {
		return readGrant{}, err
	}
	object := atom.Object{Model: atom.ModelChannel, ID: channel}
	if err := a.atom.WithToken(token).Authorize(ctx, workspace, atom.ActionReadMessages, object); err != nil {
		return readGrant{}, err
	}
	grant, err := a.grant(ctx, workspace, session.UserID, token)
	return grant, atom.ServiceError(err)
}

func (a *readAuthorizer) grant(ctx context.Context, workspace, subject, token string) (readGrant, error) {
	key := callerKey{subject: subject, token: sha256.Sum256([]byte(token))}
	for retried := false; ; retried = true {
		known, grant, ok := a.lookup(workspace, key)
		if ok {
			return grant, nil
		}
		// Requests that wait for the same answer share one load, so it must
		// not end with the request that happened to start it.
		loaded, err, _ := known.loads.Do(subject+string(key.token[:]), func() (any, error) {
			return a.load(context.WithoutCancel(ctx), workspace, subject, token)
		})
		if err != nil {
			return readGrant{}, err
		}
		grant = loaded.(readGrant)
		// Something changed while Atom was asked, so ask again rather than
		// serve what may just have been taken away. Once is enough: that
		// answer is newer than the change.
		if a.store(workspace, known, key, grant) || retried {
			return grant, nil
		}
	}
}

func (a *readAuthorizer) lookup(workspace string, key callerKey) (*workspaceGrants, readGrant, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	known, ok := a.workspaces[workspace]
	if !ok {
		known = &workspaceGrants{grants: make(map[callerKey]readGrant)}
		a.workspaces[workspace] = known
	}
	grant, ok := known.grants[key]
	return known, grant, ok && a.now().Before(grant.expiresAt)
}

// store keeps grant unless the workspace was invalidated since known was read.
func (a *readAuthorizer) store(workspace string, known *workspaceGrants, key callerKey, grant readGrant) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.workspaces[workspace] != known {
		return false
	}
	now := a.now()
	maps.DeleteFunc(known.grants, func(_ callerKey, old readGrant) bool { return !now.Before(old.expiresAt) })
	known.grants[key] = grant
	return true
}

func (a *readAuthorizer) load(ctx context.Context, workspace, subject, token string) (readGrant, error) {
	grant := readGrant{expiresAt: a.now().Add(a.ttl)}
	caller := a.atom.WithToken(token)

	// Members with a role read every device, the ones unknown to Atom too.
	everything, err := caller.Check(ctx, workspace, atom.ActionReadMessages, atom.Object{Model: atom.ModelWorkspace, ID: workspace})
	if err != nil {
		return readGrant{}, err
	}
	if everything {
		grant.everything = true
		return grant, nil
	}

	// Nothing is shared with a device but the channels it is connected to.
	// It reads there what it could have received.
	switch _, err := caller.GetDevice(ctx, workspace, subject); {
	case err == nil:
		grant.everything = true
		return grant, nil
	case !atom.IsNotFound(err):
		return readGrant{}, err
	}

	ids, err := caller.AuthorizedIDs(ctx, workspace, subject, atom.ModelDevice, atom.ActionReadMessages)
	if err != nil {
		return readGrant{}, err
	}
	if len(ids) == 0 {
		return grant, nil
	}
	devices, err := caller.ListDevices(ctx, workspace, atom.Query{})
	if err != nil {
		return readGrant{}, err
	}
	grant.scope = newDeviceScope(ids, devices.Items)
	return grant, nil
}

// newDeviceScope puts together both identities that a message may name a device
// by: its id when it publishes for itself, and its serial when a gateway does.
//
// A device whose record the caller may not see counts as a gateway. That costs
// it a few rows, while the opposite would show what a gateway sends for others.
func newDeviceScope(ids []string, devices []atom.Device) *readers.DeviceScope {
	known := make(map[string]atom.Device, len(devices))
	for _, device := range devices {
		known[device.ID] = device
	}
	scope := &readers.DeviceScope{PublisherIDs: slices.Sorted(slices.Values(ids))}
	for _, id := range scope.PublisherIDs {
		device, ok := known[id]
		if ok && !device.IsGateway {
			scope.SelfPublisherIDs = append(scope.SelfPublisherIDs, id)
		}
		// Every message without a serial would match an empty one.
		if device.ExternalID != "" {
			scope.DeviceIDs = append(scope.DeviceIDs, device.ExternalID)
		}
	}
	slices.Sort(scope.DeviceIDs)
	return scope
}

// narrow limits the filters of a request to what the caller may read. It
// reports false when nothing is left, which has to mean no rows, and never "no
// filter". What was dropped is not reported, as that would reveal what exists.
func (g readGrant) narrow(publishers, deviceIDs []string) (narrowedPublishers, narrowedDeviceIDs []string, ok bool) {
	if g.everything {
		return publishers, deviceIDs, true
	}
	if g.scope == nil || g.scope.Empty() {
		return nil, nil, false
	}
	narrowedPublishers = intersect(publishers, g.scope.PublisherIDs)
	narrowedDeviceIDs = intersect(deviceIDs, g.scope.DeviceIDs)
	if len(publishers) > 0 && len(narrowedPublishers) == 0 || len(deviceIDs) > 0 && len(narrowedDeviceIDs) == 0 {
		return nil, nil, false
	}
	return narrowedPublishers, narrowedDeviceIDs, true
}

// intersect returns the requested values that are in authorized, which is
// sorted, each once.
func intersect(requested, authorized []string) []string {
	var out []string
	for _, id := range requested {
		if _, ok := slices.BinarySearch(authorized, id); ok && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// requestedPublishers returns the publishers a request asks for, which it may
// name one by one or as a list.
func requestedPublishers(pm readers.PageMetadata) []string {
	if pm.Publisher == "" {
		return pm.Publishers
	}
	return append(slices.Clone(pm.Publishers), pm.Publisher)
}
