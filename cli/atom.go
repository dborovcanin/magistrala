// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/spf13/cobra"
)

var (
	errNoToken     = errors.New("token is required; pass --token or set ATOM_ADMIN_TOKEN")
	errNoWorkspace = errors.New("workspace is required; pass --workspace or set MG_WORKSPACE_ID")
)

// options are the settings that every command shares.
type options struct {
	config    atom.Config
	workspace string
}

// request is one command that calls Atom.
type request struct {
	context.Context
	*options
	atom *atom.Client
	// id is of the object that the command is about, where it names one.
	id   string
	args []string
}

// workspaceID is the workspace given as the last argument, or by --workspace.
func (r request) workspaceID(position int) (string, error) {
	if len(r.args) > position && r.args[position] != "" {
		return r.args[position], nil
	}
	if r.workspace == "" {
		return "", errNoWorkspace
	}
	return r.workspace, nil
}

// run calls Atom and prints the answer, or "ok" when there is none.
func (o *options) run(cmd *cobra.Command, id string, args []string, call func(request) (any, error)) error {
	// The arguments were fine, so the usage would only hide what went wrong.
	cmd.SilenceUsage = true
	if o.config.Token == "" {
		return errNoToken
	}
	out, err := call(request{Context: cmd.Context(), options: o, atom: atom.NewClient(o.config), id: id, args: args})
	if err != nil {
		return err
	}
	return writeOutput(cmd, out)
}

// command is a cobra command that calls Atom with its arguments.
func (o *options) command(use, short string, args cobra.PositionalArgs, call func(request) (any, error)) *cobra.Command {
	return &cobra.Command{
		Use: use, Short: short, Args: args,
		RunE: func(cmd *cobra.Command, args []string) error { return o.run(cmd, "", args, call) },
	}
}

// operation is something to do with one object: "devices <id> update <JSON>".
type operation struct {
	// usage has the arguments after the name of the operation. Those in square
	// brackets may be left out.
	usage string
	call  func(request) (any, error)
}

const (
	create = "create"
	all    = "all"
	get    = "get"
	update = "update"

	getAll      = "all get"
	setVerb     = "set"
	bindVerb    = "bind"
	password    = "password"
	deleteVerb  = "delete"
	enableVerb  = "enable"
	disableVerb = "disable"

	jsonArg           = "<JSON>"
	workspaceArg      = "[workspace_id]"
	jsonWorkspaceArgs = "<JSON> [workspace_id]"
)

// objects is a command whose first argument is the object, and whose second is
// the operation. "create" and "all" stand in for an object.
func (o *options) objects(name, short, notes string, order []string, operations map[string]operation) *cobra.Command {
	var usage strings.Builder
	for _, op := range order {
		usage.WriteString("  " + operationUsage(name, op, operations[op]) + "\n")
	}
	return &cobra.Command{
		Use: name, Short: short, Long: short + ".\n\n" + usage.String() + "\n" + strings.TrimSpace(notes),
		RunE: func(cmd *cobra.Command, args []string) error {
			if len(args) == 0 {
				return cmd.Help()
			}
			id, op, rest := "", args[0], args[1:]
			if _, ok := operations[op]; !ok {
				if len(rest) == 0 {
					return fmt.Errorf("what to do with %s is missing", args[0])
				}
				id, op, rest = args[0], rest[0], rest[1:]
				if id == all {
					id, op = "", all+" "+op
				}
			}
			found, ok := operations[op]
			if !ok {
				return fmt.Errorf("unknown operation: %s", op)
			}
			most := len(strings.Fields(found.usage))
			if len(rest) > most || len(rest) < most-strings.Count(found.usage, "[") {
				return fmt.Errorf("usage: %s %s", cmd.Root().Name(), operationUsage(name, op, found))
			}
			return o.run(cmd, id, rest, found.call)
		},
	}
}

func operationUsage(name, op string, operation operation) string {
	object := "<id> "
	if op == create || op == setVerb || strings.HasPrefix(op, all+" ") {
		object = ""
	}
	return strings.TrimSpace(name + " " + object + op + " " + operation.usage)
}

// parseJSON refuses fields that it does not know, as they would be lost.
func parseJSON[T any](text string) (T, error) {
	var out T
	decoder := json.NewDecoder(strings.NewReader(text))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&out); err != nil {
		return out, fmt.Errorf("invalid JSON: %w", err)
	}
	return out, nil
}

// metadata reads a flag that takes JSON.
func metadata(text string) (json.RawMessage, error) {
	if text == "" {
		return nil, nil
	}
	if !json.Valid([]byte(text)) {
		return nil, errors.New("metadata is not valid JSON")
	}
	return json.RawMessage(text), nil
}

// writeOutput prints JSON, on one line with --raw.
func writeOutput(cmd *cobra.Command, value any) error {
	if value == nil {
		value = map[string]string{"status": "ok"}
	}
	encoder := json.NewEncoder(cmd.OutOrStdout())
	encoder.SetEscapeHTML(false)
	if !RawOutput {
		encoder.SetIndent("", "  ")
	}
	return encoder.Encode(value)
}

// page is what the listing flags ask for.
func page() atom.Query { return atom.Query{Search: Name, Limit: Limit, Offset: Offset} }
