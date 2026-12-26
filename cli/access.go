// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli

import (
	"fmt"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/spf13/cobra"
)

func newLoginCmd(o *options) *cobra.Command {
	var login atom.LoginRequest
	cmd := &cobra.Command{
		Use:   "login <identifier> <secret>",
		Short: "Sign in, and print a token",
		Args:  cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			cmd.SilenceUsage = true
			login.Identifier, login.Secret = args[0], args[1]
			session, err := atom.NewClient(o.config).Login(cmd.Context(), login)
			if err != nil {
				return err
			}
			return writeOutput(cmd, session)
		},
	}
	cmd.Flags().StringVar(&login.Kind, "kind", password, "credential kind: password, or shared_key for a device")
	cmd.Flags().StringVar(&login.TenantID, "tenant-id", "", "ID of the workspace that the credential belongs to")
	cmd.Flags().StringVar(&login.TenantAlias, "tenant-alias", "", "alias of the workspace that the credential belongs to")
	return cmd
}

func newPasswordCmd(o *options) *cobra.Command {
	cmd := &cobra.Command{Use: password, Short: "Manage your own password"}
	cmd.AddCommand(o.command("change <current_password> <new_password>", "Change your password", cobra.ExactArgs(2),
		func(r request) (any, error) { return nil, r.atom.ChangePassword(r, r.args[0], r.args[1]) }))
	return cmd
}

func newWorkspacesCmd(o *options) *cobra.Command {
	cmd := &cobra.Command{Use: "workspaces", Short: "Manage workspaces and who is in them"}

	var alias string
	create := o.command("create <name>", "Create a workspace, with the default device types", cobra.ExactArgs(1),
		func(r request) (any, error) {
			return r.atom.CreateWorkspace(r, atom.Workspace{Name: r.args[0], Alias: alias})
		})
	create.Flags().StringVar(&alias, "alias", "", "readable name of the workspace in topics")

	cmd.AddCommand(create,
		o.command("list", "List workspaces", cobra.NoArgs, func(r request) (any, error) {
			return r.atom.ListWorkspaces(r, atom.WorkspaceQuery{Q: Name, Limit: Limit, Offset: Offset})
		}),
		o.command("get <workspace_id>", "Get a workspace", cobra.ExactArgs(1), func(r request) (any, error) {
			return r.atom.GetWorkspace(r, r.args[0])
		}),
		o.command("members <workspace_id>", "List the people and devices of a workspace", cobra.ExactArgs(1), func(r request) (any, error) {
			return r.atom.ListWorkspaceMembers(r, r.args[0], atom.WorkspaceQuery{Q: Name, Limit: Limit, Offset: Offset})
		}),
	)
	return cmd
}

func newUsersCmd(o *options) *cobra.Command {
	var role string
	cmd := o.objects("users", "Manage people", `
A new user cannot sign in until they have a password. One that is created with
a workspace joins it with the role of --role.`,
		[]string{create, getAll, get, update, enableVerb, disableVerb, deleteVerb, password, "join", "leave"},
		map[string]operation{
			create: {jsonWorkspaceArgs, func(r request) (any, error) {
				user, err := parseJSON[atom.Entity](r.args[0])
				if err != nil {
					return nil, err
				}
				user.Kind = atom.KindHuman
				created, err := r.atom.CreateEntity(r, user)
				if err != nil || len(r.args) == 1 {
					return created, err
				}
				if err := r.atom.SetMember(r, r.args[1], created.ID, role); err != nil {
					return nil, fmt.Errorf("user %s was created, but did not join the workspace: %w", created.ID, err)
				}
				return created, nil
			}},
			getAll: {"", func(r request) (any, error) {
				return r.atom.ListEntities(r, atom.EntityQuery{Q: Name, Kind: atom.KindHuman, Limit: Limit, Offset: Offset})
			}},
			get: {"", func(r request) (any, error) { return r.atom.GetEntity(r, r.id) }},
			update: {jsonArg, func(r request) (any, error) {
				user, err := parseJSON[atom.Entity](r.args[0])
				if err != nil {
					return nil, err
				}
				return r.atom.UpdateEntity(r, r.id, user)
			}},
			enableVerb:  {"", func(r request) (any, error) { return nil, r.atom.SetEntityEnabled(r, r.id, true) }},
			disableVerb: {"", func(r request) (any, error) { return nil, r.atom.SetEntityEnabled(r, r.id, false) }},
			deleteVerb:  {"", func(r request) (any, error) { return nil, r.atom.DeleteEntity(r, r.id) }},
			password: {"set <new_password>", func(r request) (any, error) {
				if r.args[0] != setVerb {
					return nil, fmt.Errorf("unknown operation: password %s", r.args[0])
				}
				return nil, r.atom.SetPassword(r, r.id, r.args[1])
			}},
			"join": {workspaceArg, func(r request) (any, error) {
				workspace, err := r.workspaceID(0)
				if err != nil {
					return nil, err
				}
				return nil, r.atom.SetMember(r, workspace, r.id, role)
			}},
			"leave": {workspaceArg, func(r request) (any, error) {
				workspace, err := r.workspaceID(0)
				if err != nil {
					return nil, err
				}
				return nil, r.atom.RemoveMember(r, workspace, r.id)
			}},
		})
	cmd.Flags().StringVar(&role, "role", atom.RoleViewer, "role in the workspace: admin, operator or viewer")
	return cmd
}

func newAuthzCmd(o *options) *cobra.Command {
	var object atom.Object
	check := o.command("check <subject_id> <action>", "Ask whether somebody may do something", cobra.ExactArgs(2),
		func(r request) (any, error) {
			workspace, err := r.workspaceID(len(r.args))
			if err != nil {
				return nil, err
			}
			return r.atom.CheckSubject(r, workspace, r.args[0], r.args[1], object)
		})
	check.Flags().StringVar(&object.Model, "model", atom.ModelChannel, "what it is about: Channel, Device, Group, Workspace...")
	check.Flags().StringVar(&object.ID, "id", "", "ID of what it is about")
	_ = check.MarkFlagRequired("id")

	cmd := &cobra.Command{Use: "authz", Short: "Ask about access"}
	cmd.AddCommand(check)
	return cmd
}
