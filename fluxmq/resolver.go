// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package fluxmq

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/dgraph-io/ristretto/v2"
	"github.com/gofrs/uuid/v5"
)

var (
	// ErrUnknownWorkspace means that a topic names no workspace of the client.
	ErrUnknownWorkspace = errors.New("unknown workspace")
	// ErrUnknownChannel means that a topic names no channel of the workspace.
	ErrUnknownChannel = errors.New("unknown channel")
)

// CacheConfig says how many names are remembered, and for how long. A name
// given to another workspace or channel keeps leading to the old one for TTL.
// That never gives access: the broker asks Atom about the id every time.
type CacheConfig struct {
	NumCounters int64         `env:"NUM_COUNTERS" envDefault:"200000"`
	MaxCost     int64         `env:"MAX_COST"     envDefault:"1048576"`
	BufferItems int64         `env:"BUFFER_ITEMS" envDefault:"64"`
	TTL         time.Duration `env:"TTL"          envDefault:"30s"`
}

// Resolver finds the ids behind the readable names a topic may use: the alias
// of a workspace, and the route of a channel.
type Resolver struct {
	atom  *atom.Client
	ids   *ristretto.Cache[string, string]
	names time.Duration
}

// NewResolver asks Atom as client, which has to be allowed to read workspaces
// and channels, and for aliases the devices that use them.
func NewResolver(client *atom.Client, cfg CacheConfig) (*Resolver, error) {
	ids, err := ristretto.NewCache(&ristretto.Config[string, string]{
		NumCounters: cfg.NumCounters,
		MaxCost:     cfg.MaxCost,
		BufferItems: cfg.BufferItems,
		Cost:        func(id string) int64 { return int64(len(id)) },
	})
	if err != nil {
		return nil, fmt.Errorf("cache of topic names: %w", err)
	}
	return &Resolver{atom: client, ids: ids, names: cfg.TTL}, nil
}

// Resolve returns the ids of a workspace and a channel, each given as its id or
// by name. ClientID is the entity that uses the topic.
func (r *Resolver) Resolve(ctx context.Context, clientID, workspace, channel string) (workspaceID, channelID string, err error) {
	workspaceID, ok := CanonicalID(workspace)
	if !ok {
		workspaceID, err = r.remember(workspace, func() (string, error) { return r.workspaceByAlias(ctx, clientID, workspace) })
		if err != nil {
			return "", "", err
		}
	}
	channelID, ok = CanonicalID(channel)
	if !ok {
		channelID, err = r.remember(workspaceID+"/"+channel, func() (string, error) { return r.channelByRoute(ctx, workspaceID, channel) })
	}
	return workspaceID, channelID, err
}

// remember returns the id kept for a name, or finds it. A name that is not
// found is not remembered, as it may be given a moment later.
func (r *Resolver) remember(name string, find func() (string, error)) (string, error) {
	if id, ok := r.ids.Get(name); ok {
		return id, nil
	}
	id, err := find()
	if err != nil {
		return "", err
	}
	r.ids.SetWithTTL(name, id, 0, r.names)
	return id, nil
}

// workspaceByAlias looks at the client's own workspace only. An alias of any
// other would lead to a refusal anyway.
func (r *Resolver) workspaceByAlias(ctx context.Context, clientID, alias string) (string, error) {
	if _, ok := CanonicalID(clientID); !ok || alias == "" {
		return "", ErrUnknownWorkspace
	}
	client, err := r.atom.GetEntity(ctx, clientID)
	if err != nil {
		return "", unknown(ErrUnknownWorkspace, err)
	}
	if client.TenantID == "" {
		return "", ErrUnknownWorkspace
	}
	workspace, err := r.atom.GetWorkspace(ctx, client.TenantID)
	if err != nil {
		return "", unknown(ErrUnknownWorkspace, err)
	}
	if workspace.Alias != alias {
		return "", ErrUnknownWorkspace
	}
	return workspace.ID, nil
}

func (r *Resolver) channelByRoute(ctx context.Context, workspaceID, route string) (string, error) {
	if route == "" {
		return "", ErrUnknownChannel
	}
	page, err := r.atom.ListChannels(ctx, workspaceID, atom.Query{Filters: []atom.Filter{atom.Equal("route", route)}, Limit: 1})
	if err != nil {
		return "", unknown(ErrUnknownChannel, err)
	}
	if len(page.Items) == 0 {
		return "", ErrUnknownChannel
	}
	return page.Items[0].ID, nil
}

// unknown keeps "Atom did not answer" apart from "there is no such thing".
func unknown(what, err error) error {
	if errors.Is(err, atom.ErrUnavailable) {
		return atom.ErrUnavailable
	}
	return fmt.Errorf("%w: %w", what, err)
}

// CanonicalID returns an id in the one form that messages are stored under, or
// false when s is no id.
func CanonicalID(s string) (string, bool) {
	const length = 36 // Other forms of a UUID may be somebody's route.
	if len(s) != length {
		return "", false
	}
	id, err := uuid.FromString(s)
	return id.String(), err == nil
}
