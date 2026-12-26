// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

// Roles a member holds in a workspace. Each includes the ones after it. A
// member with no role is a guest, who sees only what is shared with them.
const (
	RoleAdmin    = "admin"
	RoleOperator = "operator"
	RoleViewer   = "viewer"
)

// Workspace is a tenant of Atom. Nothing in it is reachable from another one.
type Workspace struct {
	ID   string `json:"id,omitempty"`
	Name string `json:"name,omitempty"`
	// Alias is a readable name to use in topics in place of the id.
	Alias     string     `json:"alias,omitempty"`
	Status    string     `json:"status,omitempty"`
	CreatedAt *time.Time `json:"created_at,omitempty"`
	UpdatedAt *time.Time `json:"updated_at,omitempty"`
}

// WorkspaceQuery selects workspaces. Empty fields select nothing out.
type WorkspaceQuery struct {
	Q      string
	Alias  string
	Status string
	Limit  uint64
	Offset uint64
}

// CreateWorkspace makes a workspace, with the caller as its admin, and gives it
// the default device types.
func (c *Client) CreateWorkspace(ctx context.Context, workspace Workspace) (Workspace, error) {
	var out Workspace
	err := c.call(ctx, http.MethodPost, "/tenants", nil, map[string]any{
		keyName: workspace.Name, "alias": omitEmpty(workspace.Alias),
	}, &out)
	if err != nil {
		return Workspace{}, err
	}
	if err := c.SeedDeviceTypes(ctx, out.ID); err != nil {
		return out, fmt.Errorf("workspace %s was created without its default device types: %w", out.ID, err)
	}
	return out, nil
}

// GetWorkspace returns one workspace.
func (c *Client) GetWorkspace(ctx context.Context, id string) (Workspace, error) {
	var out Workspace
	err := c.call(ctx, http.MethodGet, workspacePath(id), nil, nil, &out)
	return out, err
}

// ListWorkspaces lists the workspaces the caller is a member of. Platform
// administrators see them all.
func (c *Client) ListWorkspaces(ctx context.Context, q WorkspaceQuery) (Page[Workspace], error) {
	query := pageQuery(q.Limit, q.Offset)
	setQuery(query, "q", q.Q)
	setQuery(query, "alias", q.Alias)
	setQuery(query, keyStatus, q.Status)
	out := Page[Workspace]{Items: []Workspace{}}
	err := c.call(ctx, http.MethodGet, "/tenants", query, nil, &out)
	return out, err
}

// UpdateWorkspace changes the name and the alias, where they are set.
func (c *Client) UpdateWorkspace(ctx context.Context, id string, workspace Workspace) (Workspace, error) {
	values := map[string]any{}
	setValue(values, keyName, workspace.Name)
	setValue(values, "alias", workspace.Alias)
	var out Workspace
	err := c.call(ctx, http.MethodPatch, workspacePath(id), nil, values, &out)
	return out, err
}

// SetWorkspaceEnabled opens a workspace, or closes it to all its members. It
// takes a platform administrator.
func (c *Client) SetWorkspaceEnabled(ctx context.Context, id string, enabled bool) error {
	return c.call(ctx, http.MethodPost, workspacePath(id, enabledPath(enabled)), nil, nil, nil)
}

// DeleteWorkspace removes a workspace. It takes a platform administrator.
func (c *Client) DeleteWorkspace(ctx context.Context, id string) error {
	return c.call(ctx, http.MethodDelete, workspacePath(id), nil, nil, nil)
}

// SetMember makes an entity a member of a workspace with exactly these roles.
// With none, it is a guest: enough for a device to use what it is connected to.
func (c *Client) SetMember(ctx context.Context, workspace, entityID string, roles ...string) error {
	if roles == nil {
		roles = []string{}
	}
	return c.call(ctx, http.MethodPut, workspacePath(workspace, "members", entityID), nil, map[string]any{"roles": roles}, nil)
}

// RemoveMember ends a membership, and with it all access to the workspace.
func (c *Client) RemoveMember(ctx context.Context, workspace, entityID string) error {
	return c.call(ctx, http.MethodDelete, workspacePath(workspace, "members", entityID), nil, nil, nil)
}

// ListWorkspaceMembers lists the people and the devices of a workspace.
func (c *Client) ListWorkspaceMembers(ctx context.Context, workspace string, q WorkspaceQuery) (Page[Entity], error) {
	query := pageQuery(q.Limit, q.Offset)
	setQuery(query, "q", q.Q)
	setQuery(query, keyStatus, q.Status)
	out := Page[Entity]{Items: []Entity{}}
	err := c.call(ctx, http.MethodGet, workspacePath(workspace, "members"), query, nil, &out)
	return out, err
}

func workspacePath(id string, rest ...string) string { return itemPath("/tenants", id, rest...) }
