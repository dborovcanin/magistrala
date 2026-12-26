// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// Kinds of entity.
const (
	KindHuman  = "human"
	KindDevice = "device"
)

// Statuses of entities and workspaces.
const (
	StatusActive   = "active"
	StatusInactive = "inactive"
	StatusFrozen   = "frozen"
)

// Attributes are free-form facts about an entity. Access rules never read them.
type Attributes map[string]any

// Entity is whoever can sign in: a person, a device or a service.
type Entity struct {
	ID   string `json:"id,omitempty"`
	Kind string `json:"kind,omitempty"`
	Name string `json:"name,omitempty"`
	// ExternalID is the identifier given outside Atom, such as a serial. It is
	// unique in the workspace and kept exactly as written.
	ExternalID string     `json:"external_id,omitempty"`
	Alias      string     `json:"alias,omitempty"`
	TenantID   string     `json:"tenant_id,omitempty"`
	Status     string     `json:"status,omitempty"`
	Attributes Attributes `json:"attributes,omitempty"`
	CreatedAt  *time.Time `json:"created_at,omitempty"`
	UpdatedAt  *time.Time `json:"updated_at,omitempty"`
}

// EntityQuery selects entities. Empty fields select nothing out.
type EntityQuery struct {
	Q        string
	Kind     string
	TenantID string
	Status   string
	Limit    uint64
	Offset   uint64
}

// CreateEntity makes an entity. A new one belongs to its workspace but is not
// yet a member of it: see SetMember.
func (c *Client) CreateEntity(ctx context.Context, entity Entity) (Entity, error) {
	var out Entity
	err := c.call(ctx, http.MethodPost, "/entities", nil, entity, &out)
	return out, err
}

// GetEntity returns one entity.
func (c *Client) GetEntity(ctx context.Context, id string) (Entity, error) {
	var out Entity
	err := c.call(ctx, http.MethodGet, entityPath(id), nil, nil, &out)
	return out, err
}

// ListEntities lists the entities the caller may read.
func (c *Client) ListEntities(ctx context.Context, q EntityQuery) (Page[Entity], error) {
	query := pageQuery(q.Limit, q.Offset)
	setQuery(query, "q", q.Q)
	setQuery(query, "kind", q.Kind)
	setQuery(query, keyTenant, q.TenantID)
	setQuery(query, keyStatus, q.Status)
	out := Page[Entity]{Items: []Entity{}}
	err := c.call(ctx, http.MethodGet, "/entities", query, nil, &out)
	return out, err
}

// UpdateEntity changes the fields of entity that are set, and only them.
func (c *Client) UpdateEntity(ctx context.Context, id string, entity Entity) (Entity, error) {
	values := map[string]any{}
	setValue(values, keyName, entity.Name)
	setValue(values, "external_id", entity.ExternalID)
	setValue(values, "alias", entity.Alias)
	setValue(values, keyStatus, entity.Status)
	if entity.Attributes != nil {
		values["attributes"] = entity.Attributes
	}
	var out Entity
	err := c.call(ctx, http.MethodPatch, entityPath(id), nil, values, &out)
	return out, err
}

// SetEntityEnabled lets an entity sign in, or stops it from doing so.
func (c *Client) SetEntityEnabled(ctx context.Context, id string, enabled bool) error {
	return c.call(ctx, http.MethodPost, entityPath(id, enabledPath(enabled)), nil, nil, nil)
}

// DeleteEntity removes an entity. Atom keeps it for a while, to be restored.
func (c *Client) DeleteEntity(ctx context.Context, id string) error {
	return c.call(ctx, http.MethodDelete, entityPath(id), nil, nil, nil)
}

// SetPassword sets the password an entity signs in with, in place of any other.
func (c *Client) SetPassword(ctx context.Context, entityID, password string) error {
	return c.call(ctx, http.MethodPut, entityPath(entityID, "password"), nil, map[string]any{"password": password}, nil)
}

// SharedKey is a key a device connects with. Atom shows Key only this once.
type SharedKey struct {
	CredentialID string     `json:"credential_id"`
	Key          string     `json:"key"`
	ExpiresAt    *time.Time `json:"expires_at,omitempty"`
}

// CreateSharedKey gives an entity a key. An empty key lets Atom make one.
func (c *Client) CreateSharedKey(ctx context.Context, entityID, key string) (SharedKey, error) {
	values := map[string]any{}
	setValue(values, "key", key)
	var out SharedKey
	err := c.call(ctx, http.MethodPost, entityPath(entityID, "shared-keys"), nil, values, &out)
	return out, err
}

// LoginRequest is what somebody signs in with. Kind is "password" when empty.
type LoginRequest struct {
	Identifier  string `json:"identifier"`
	Secret      string `json:"secret"`
	Kind        string `json:"kind,omitempty"`
	TenantID    string `json:"tenant_id,omitempty"`
	TenantAlias string `json:"tenant_alias,omitempty"`
}

// LoginResponse is a new session.
type LoginResponse struct {
	Token     string    `json:"token"`
	EntityID  string    `json:"entity_id"`
	SessionID string    `json:"session_id"`
	ExpiresAt time.Time `json:"expires_at"`
}

// Login signs in. It needs no identity.
func (c *Client) Login(ctx context.Context, req LoginRequest) (LoginResponse, error) {
	var out LoginResponse
	err := c.send(ctx, http.MethodPost, "/auth/login", nil, req, &out, "")
	return out, err
}

// ChangePassword changes the caller's own password.
func (c *Client) ChangePassword(ctx context.Context, current, password string) error {
	return c.call(ctx, http.MethodPost, "/auth/password/change", nil, map[string]any{
		"current_password": current, "new_password": password,
	}, nil)
}

// Introspection says whose a token is.
type Introspection struct {
	Active    bool   `json:"active"`
	EntityID  string `json:"entity_id"`
	TenantID  string `json:"tenant_id,omitempty"`
	SessionID string `json:"session_id,omitempty"`
}

// Introspect asks Atom about the caller's own token.
func (c *Client) Introspect(ctx context.Context) (Introspection, error) {
	var out Introspection
	err := c.call(ctx, http.MethodGet, "/auth/introspect", nil, nil, &out)
	return out, err
}

func entityPath(id string, rest ...string) string { return itemPath("/entities", id, rest...) }

func itemPath(base, id string, rest ...string) string {
	path := base + "/" + url.PathEscape(id)
	for _, part := range rest {
		path += "/" + url.PathEscape(part)
	}
	return path
}

func enabledPath(enabled bool) string {
	if enabled {
		return "enable"
	}
	return "disable"
}

func pageQuery(limit, offset uint64) url.Values {
	query := url.Values{}
	if limit > 0 {
		query.Set(keyLimit, strconv.FormatUint(limit, 10))
	}
	if offset > 0 {
		query.Set(keyOffset, strconv.FormatUint(offset, 10))
	}
	return query
}
