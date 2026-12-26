// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"encoding/json"
)

// Ways a device is connected to a channel.
const (
	FieldPublishers  = "publishers"
	FieldSubscribers = "subscribers"
)

// Channel is a path messages take, and what decides who may send them.
type Channel struct {
	ID        string `json:"id,omitempty"`
	Workspace string `json:"workspace,omitempty"`
	Name      string `json:"name,omitempty"`
	// Route is a readable name to use in topics in place of the id.
	Route       string          `json:"route,omitempty"`
	Description string          `json:"description,omitempty"`
	Tags        string          `json:"tags,omitempty"`
	Metadata    json.RawMessage `json:"metadata,omitempty"`
	Enabled     bool            `json:"enabled"`
	CreatedAt   *Timestamp      `json:"createdAt,omitempty"`
	UpdatedAt   *Timestamp      `json:"updatedAt,omitempty"`
}

// CreateChannel makes a channel in its workspace. A new one is always enabled.
func (c *Client) CreateChannel(ctx context.Context, channel Channel) (Channel, error) {
	values := map[string]any{keyName: channel.Name}
	setValue(values, "route", channel.Route)
	setValue(values, "description", channel.Description)
	setValue(values, "tags", channel.Tags)
	if len(channel.Metadata) > 0 {
		values["metadata"] = jsonText(channel.Metadata)
	}
	id, err := c.create(ctx, channel.Workspace, ModelChannel, values)
	if err != nil {
		return Channel{}, err
	}
	return c.GetChannel(ctx, channel.Workspace, id)
}

// GetChannel returns one channel.
func (c *Client) GetChannel(ctx context.Context, workspace, id string) (Channel, error) {
	return Get[Channel](ctx, c, workspace, ModelChannel, id)
}

// ListChannels lists the channels of a workspace the caller may read.
func (c *Client) ListChannels(ctx context.Context, workspace string, q Query) (Page[Channel], error) {
	return List[Channel](ctx, c, workspace, ModelChannel, q)
}

// SetConnection connects a device to a channel in one direction, which is
// FieldPublishers or FieldSubscribers, or disconnects it.
func (c *Client) SetConnection(ctx context.Context, workspace, channelID, field, deviceID string, connected bool) error {
	_, err := c.Write(ctx, workspace, AddMember(ModelChannel, channelID, field, deviceID, !connected))
	if connected && IsConflict(err) {
		return nil
	}
	return err
}

// Group is a set of devices and channels to share as one.
type Group struct {
	ID          string          `json:"id,omitempty"`
	Workspace   string          `json:"workspace,omitempty"`
	Parent      string          `json:"parent,omitempty"`
	Name        string          `json:"name,omitempty"`
	Description string          `json:"description,omitempty"`
	Tags        string          `json:"tags,omitempty"`
	Metadata    json.RawMessage `json:"metadata,omitempty"`
	CreatedAt   *Timestamp      `json:"createdAt,omitempty"`
	UpdatedAt   *Timestamp      `json:"updatedAt,omitempty"`
}

// CreateGroup makes a group in its workspace.
func (c *Client) CreateGroup(ctx context.Context, group Group) (Group, error) {
	values := map[string]any{keyName: group.Name}
	setValue(values, "parent", group.Parent)
	setValue(values, "description", group.Description)
	setValue(values, "tags", group.Tags)
	if len(group.Metadata) > 0 {
		values["metadata"] = jsonText(group.Metadata)
	}
	id, err := c.create(ctx, group.Workspace, ModelGroup, values)
	if err != nil {
		return Group{}, err
	}
	return c.GetGroup(ctx, group.Workspace, id)
}

// GetGroup returns one group.
func (c *Client) GetGroup(ctx context.Context, workspace, id string) (Group, error) {
	return Get[Group](ctx, c, workspace, ModelGroup, id)
}

// ListGroups lists the groups of a workspace the caller may read.
func (c *Client) ListGroups(ctx context.Context, workspace string, q Query) (Page[Group], error) {
	return List[Group](ctx, c, workspace, ModelGroup, q)
}

// Team is people who are given the same things.
type Team struct {
	ID          string     `json:"id,omitempty"`
	Workspace   string     `json:"workspace,omitempty"`
	Name        string     `json:"name,omitempty"`
	Description string     `json:"description,omitempty"`
	CreatedAt   *Timestamp `json:"createdAt,omitempty"`
}

// CreateTeam makes a team in its workspace.
func (c *Client) CreateTeam(ctx context.Context, team Team) (Team, error) {
	values := map[string]any{keyName: team.Name}
	setValue(values, "description", team.Description)
	id, err := c.create(ctx, team.Workspace, ModelTeam, values)
	if err != nil {
		return Team{}, err
	}
	return Get[Team](ctx, c, team.Workspace, ModelTeam, id)
}

// ListTeams lists the teams of a workspace the caller may read.
func (c *Client) ListTeams(ctx context.Context, workspace string, q Query) (Page[Team], error) {
	return List[Team](ctx, c, workspace, ModelTeam, q)
}
