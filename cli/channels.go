// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli

import (
	"errors"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/spf13/cobra"
)

func newChannelsCmd(o *options) *cobra.Command {
	var channel atom.Channel
	var meta string
	create := o.command("create <workspace_id> <name>", "Create a channel", cobra.ExactArgs(2), func(r request) (any, error) {
		var err error
		if channel.Metadata, err = metadata(meta); err != nil {
			return nil, err
		}
		channel.Workspace, channel.Name = r.args[0], r.args[1]
		return r.atom.CreateChannel(r, channel)
	})
	create.Flags().StringVar(&channel.Route, "route", "", "readable name of the channel in topics")
	create.Flags().StringVar(&channel.Description, "description", "", "what the channel is for")
	create.Flags().StringVar(&channel.Tags, "tags", "", "tags")
	create.Flags().StringVar(&meta, "metadata", "", "more about the channel, as JSON")

	cmd := &cobra.Command{Use: "channels", Short: "Manage channels and the devices connected to them"}
	cmd.AddCommand(create,
		o.command("list [workspace_id]", "List channels", cobra.MaximumNArgs(1), func(r request) (any, error) {
			workspace, err := r.workspaceID(0)
			if err != nil {
				return nil, err
			}
			return r.atom.ListChannels(r, workspace, page())
		}),
		o.command("get <channel_id>", "Get a channel", cobra.ExactArgs(1), inWorkspace(func(r request, workspace string) (any, error) {
			return r.atom.GetChannel(r, workspace, r.args[0])
		})),
		newConnectCmd(o, "connect", "Let a device use a channel", true),
		newConnectCmd(o, "disconnect", "Stop a device from using a channel", false),
	)
	return cmd
}

func newConnectCmd(o *options, name, short string, connected bool) *cobra.Command {
	var publish, subscribe bool
	cmd := o.command(name+" <channel_id> <device_id>", short, cobra.ExactArgs(2), inWorkspace(func(r request, workspace string) (any, error) {
		if !publish && !subscribe {
			return nil, errors.New("nothing to do without --publish and --subscribe")
		}
		if publish {
			if err := r.atom.SetConnection(r, workspace, r.args[0], atom.FieldPublishers, r.args[1], connected); err != nil {
				return nil, err
			}
		}
		if subscribe {
			return nil, r.atom.SetConnection(r, workspace, r.args[0], atom.FieldSubscribers, r.args[1], connected)
		}
		return nil, nil
	}))
	cmd.Flags().BoolVar(&publish, "publish", true, "for publishing")
	cmd.Flags().BoolVar(&subscribe, "subscribe", true, "for subscribing")
	return cmd
}

func newGroupsCmd(o *options) *cobra.Command {
	var group atom.Group
	var meta string
	create := o.command("create <workspace_id> <name>", "Create a group", cobra.ExactArgs(2), func(r request) (any, error) {
		var err error
		if group.Metadata, err = metadata(meta); err != nil {
			return nil, err
		}
		group.Workspace, group.Name = r.args[0], r.args[1]
		return r.atom.CreateGroup(r, group)
	})
	create.Flags().StringVar(&group.Parent, "parent", "", "ID of the group that it is in")
	create.Flags().StringVar(&group.Description, "description", "", "what the group is for")
	create.Flags().StringVar(&group.Tags, "tags", "", "tags")
	create.Flags().StringVar(&meta, "metadata", "", "more about the group, as JSON")

	cmd := &cobra.Command{Use: "groups", Short: "Manage groups of devices and channels"}
	cmd.AddCommand(create,
		o.command("list [workspace_id]", "List groups", cobra.MaximumNArgs(1), func(r request) (any, error) {
			workspace, err := r.workspaceID(0)
			if err != nil {
				return nil, err
			}
			return r.atom.ListGroups(r, workspace, page())
		}),
		o.command("get <group_id>", "Get a group", cobra.ExactArgs(1), inWorkspace(func(r request, workspace string) (any, error) {
			return r.atom.GetGroup(r, workspace, r.args[0])
		})),
	)
	return cmd
}

func newTeamsCmd(o *options) *cobra.Command {
	var team atom.Team
	create := o.command("create <workspace_id> <name>", "Create a team", cobra.ExactArgs(2), func(r request) (any, error) {
		team.Workspace, team.Name = r.args[0], r.args[1]
		return r.atom.CreateTeam(r, team)
	})
	create.Flags().StringVar(&team.Description, "description", "", "what the team is for")

	cmd := &cobra.Command{Use: "teams", Short: "Manage teams of people"}
	cmd.AddCommand(create,
		o.command("list [workspace_id]", "List teams", cobra.MaximumNArgs(1), func(r request) (any, error) {
			workspace, err := r.workspaceID(0)
			if err != nil {
				return nil, err
			}
			return r.atom.ListTeams(r, workspace, page())
		}),
	)
	return cmd
}
