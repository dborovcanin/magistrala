// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/absmach/magistrala/cli"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/spf13/cobra"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func executeCommand(t *testing.T, root *cobra.Command, args ...string) string {
	t.Helper()
	out, err := execute(root, args...)
	require.NoError(t, err)
	return out
}

func execute(root *cobra.Command, args ...string) (string, error) {
	// The flags of every command write to the same variables.
	cli.RawOutput, cli.Name, cli.Limit, cli.Offset = false, "", 10, 0
	var out bytes.Buffer
	root.SetOut(&out)
	root.SetErr(&out)
	root.SetArgs(args)
	err := root.Execute()
	return out.String(), err
}

// console runs commands the way a person does, against a stand-in for Atom.
type console struct {
	*testing.T
	server *atomtest.Server
}

func newConsole(t *testing.T) console {
	for _, name := range []string{"ATOM_SERVICE_TOKEN", "ATOM_ADMIN_TOKEN", "MG_WORKSPACE_ID", "MG_CLI_ATOM_TIMEOUT"} {
		t.Setenv(name, "")
	}
	server := atomtest.New(t)
	t.Setenv("ATOM_URL", server.URL)
	return console{t, server}
}

func (c console) try(args ...string) (string, error) {
	return execute(cli.NewRootCmd(), append([]string{"--token", atomtest.AdminToken}, args...)...)
}

func (c console) run(args ...string) map[string]any {
	c.Helper()
	out, err := c.try(args...)
	require.NoError(c, err, "%v", args)
	var answer map[string]any
	require.NoError(c, json.Unmarshal([]byte(out), &answer), out)
	return answer
}

func (c console) create(args ...string) string {
	c.Helper()
	id, _ := c.run(args...)["id"].(string)
	require.NotEmpty(c, id)
	return id
}

// ids are of the items that a command lists.
func (c console) ids(args ...string) []string {
	c.Helper()
	ids := []string{}
	for _, item := range c.run(args...)["items"].([]any) {
		ids = append(ids, item.(map[string]any)["id"].(string))
	}
	return ids
}

func TestDevicesAndChannels(t *testing.T) {
	c := newConsole(t)
	workspace := c.create("workspaces", "create", "Acme", "--alias", "acme")
	assert.Equal(t, "acme", c.run("workspaces", "get", workspace)["alias"])
	assert.Equal(t, []string{workspace}, c.ids("workspaces", "list"))

	meter := c.create("devices", "create", `{"name":"Meter","external_id":"SN-1"}`, workspace)
	hub := c.create("-w", workspace, "devices", "create", `{"name":"Hub","isGateway":true}`)
	assert.ElementsMatch(t, []string{meter, hub}, c.ids("devices", "all", "get", workspace))
	assert.Equal(t, []string{hub}, c.ids("devices", "all", "get", workspace, "--name", "hub"))
	assert.Len(t, c.ids("devices", "all", "get", workspace, "--limit", "1"), 1)
	assert.Equal(t, "SN-1", c.run("devices", meter, "get")["external_id"])

	updated := c.run("devices", meter, "update", `{"tags":"cellar","metadata":{"floor":-1}}`)
	assert.Equal(t, "Meter", updated["name"])
	assert.Equal(t, map[string]any{"floor": -1.0}, updated["metadata"])
	assert.Equal(t, atom.StatusInactive, c.run("devices", meter, "disable")["status"])
	assert.Equal(t, atom.StatusActive, c.run("devices", meter, "enable")["status"])

	key := c.run("devices", meter, "key")["key"].(string)
	assert.NotEmpty(t, c.run("login", meter, key, "--kind", "shared_key")["token"])
	assert.Equal(t, "mine", c.run("devices", meter, "key", "mine")["key"])

	assert.Equal(t, map[string]any{"status": "ok"}, c.run("gateways", "set", meter, hub))
	assert.Equal(t, []string{meter}, c.ids("gateways", hub, "devices", workspace))
	c.run("gateways", "set", meter, "")
	assert.Empty(t, c.ids("gateways", hub, "devices", workspace))

	channel := c.create("channels", "create", workspace, "A & B <lab>", "--route", "lab", "--metadata", `{"days":7}`)
	assert.Equal(t, []string{channel}, c.ids("channels", "list", workspace))
	out, err := c.try("channels", "get", channel, "-w", workspace, "--raw")
	require.NoError(t, err)
	assert.Contains(t, out, `"name":"A & B <lab>"`)
	assert.Equal(t, 1, strings.Count(out, "\n"))

	members := func(field string) []string {
		ids, err := c.server.Client().Members(t.Context(), workspace, atom.ModelChannel, channel, field)
		require.NoError(t, err)
		return ids
	}
	c.run("-w", workspace, "channels", "connect", channel, meter)
	assert.Equal(t, []string{meter}, members(atom.FieldPublishers))
	assert.Equal(t, []string{meter}, members(atom.FieldSubscribers))
	c.run("-w", workspace, "channels", "disconnect", channel, meter, "--subscribe=false")
	assert.Empty(t, members(atom.FieldPublishers))
	assert.Equal(t, []string{meter}, members(atom.FieldSubscribers))

	c.run("devices", meter, "delete")
	assert.Equal(t, []string{hub}, c.ids("devices", "all", "get", workspace))
}

func TestDeviceTypes(t *testing.T) {
	c := newConsole(t)
	workspace := c.create("workspaces", "create", "Acme")
	t.Setenv("MG_WORKSPACE_ID", workspace)
	device := c.create("devices", "create", `{"name":"Meter"}`)

	deviceType := c.create("devicetypes", "create", `{"key":"meter","name":"Meter"}`)
	assert.Contains(t, c.ids("devicetypes", "all", "get", "--limit", "100"), deviceType)
	version := c.create("devicetypes", deviceType, "create-version", `{"capabilities":{"measurements":[{"name":"flow","unit":"m3/h"}]}}`)
	assert.Equal(t, version, c.run("devicetypes", deviceType, "active-version")["id"])
	assert.Equal(t, version, c.run("devicetypes", deviceType, "bind", device)["deviceTypeVersion"])

	assert.Equal(t, "deprecated", c.run("devicetypes", deviceType, "update", `{"status":"deprecated"}`)["status"])
	assert.Equal(t, []string{deviceType}, c.ids("devicetypes", "all", "get", "--status", "deprecated"))
	_, err := c.try("devicetypes", deviceType, "bind", device)
	assert.ErrorIs(t, err, atom.ErrDeviceTypeNotBindable)
}

func TestPeople(t *testing.T) {
	c := newConsole(t)
	workspace := c.create("workspaces", "create", "Acme")
	user := c.create("users", "create", `{"name":"Jane"}`, workspace, "--role", "operator")
	other := c.create("users", "create", `{"name":"John"}`)
	assert.ElementsMatch(t, []string{user, other}, c.ids("users", "all", "get"))
	assert.Equal(t, []string{user}, c.ids("workspaces", "members", workspace))

	c.run("users", other, "join", workspace)
	assert.ElementsMatch(t, []string{user, other}, c.ids("workspaces", "members", workspace))
	c.run("users", other, "leave", workspace)
	assert.Equal(t, []string{user}, c.ids("workspaces", "members", workspace))

	c.run("users", user, "password", "set", "first password")
	token := c.run("login", user, "first password")["token"].(string)
	c.run("--token", token, "password", "change", "first password", "second password")
	_, err := c.try("login", user, "first password")
	assert.True(t, atom.IsUnauthenticated(err), "%v", err)
	c.run("login", user, "second password")

	assert.Equal(t, "Jane Doe", c.run("users", user, "update", `{"name":"Jane Doe"}`)["name"])
	c.run("users", user, "disable")
	assert.Equal(t, atom.StatusInactive, c.run("users", user, "get")["status"])
	c.run("users", user, "enable")
	c.run("users", user, "delete")
	assert.Equal(t, []string{other}, c.ids("users", "all", "get"))

	group := c.create("groups", "create", workspace, "Cellar")
	assert.Equal(t, group, c.run("groups", "get", group, "-w", workspace)["id"])
	assert.Equal(t, []string{group}, c.ids("groups", "list", workspace))
	assert.Equal(t, []string{c.create("teams", "create", workspace, "Night shift")}, c.ids("teams", "list", workspace))

	c.server.Allow(other, atom.ActionPublish, atom.ModelChannel, "lab")
	assert.Equal(t, true, c.run("-w", workspace, "authz", "check", other, "publish", "--id", "lab")["allowed"])
	assert.Equal(t, false, c.run("-w", workspace, "authz", "check", other, "read", "--id", "lab", "--model", "Device")["allowed"])
}

func TestMistakes(t *testing.T) {
	c := newConsole(t)
	cases := []struct {
		args []string
		want string
	}{
		{[]string{"devices", "all", "get"}, "workspace is required"},
		{[]string{"channels", "get", "lab"}, "workspace is required"},
		{[]string{"devices", "create"}, "usage: magistrala-cli devices create <JSON> [workspace_id]"},
		{[]string{"devices", "create", "{}", "acme", "extra"}, "usage:"},
		{[]string{"devices", "meter"}, "what to do with meter is missing"},
		{[]string{"devices", "meter", "paint"}, "unknown operation: paint"},
		{[]string{"devices", "create", "{", "acme"}, "invalid JSON"},
		// What version 1 took. Writing the rest of it would look like success.
		{[]string{"devices", "create", `{"name":"Meter","attributes":{"is_gateway":true}}`, "acme"}, `unknown field "attributes"`},
		{[]string{"channels", "create", "acme", "Lab", "--metadata", "{"}, "not valid JSON"},
		{[]string{"-w", "acme", "channels", "connect", "a", "b", "--publish=false", "--subscribe=false"}, "nothing to do"},
		{[]string{"devices", "nobody", "get"}, "no such record"},
	}
	for _, tc := range cases {
		out, err := c.try(tc.args...)
		if assert.ErrorContains(t, err, tc.want, "%v", tc.args) {
			assert.Contains(t, out, "Error: ")
		}
	}

	_, err := execute(cli.NewRootCmd(), "workspaces", "list")
	assert.ErrorContains(t, err, "token is required")
	c.server.Fail(http.StatusBadGateway)
	_, err = c.try("workspaces", "list")
	assert.ErrorIs(t, err, atom.ErrUnavailable)
}

func TestHelp(t *testing.T) {
	c := newConsole(t)
	for _, name := range []string{
		"health", "login", "password", "workspaces", "users", "devices", "gateways",
		"devicetypes", "channels", "groups", "teams", "authz",
	} {
		out, err := c.try(name, "--help")
		require.NoError(t, err)
		assert.Contains(t, out, "magistrala-cli "+name)
	}
	out, err := c.try("devices")
	require.NoError(t, err)
	assert.Contains(t, out, "devices <id> update <JSON>")
	assert.Contains(t, out, "devices all get [workspace_id]")
}
