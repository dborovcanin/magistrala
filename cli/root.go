// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package cli

import (
	"cmp"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	smqsdk "github.com/absmach/magistrala/pkg/sdk"
	"github.com/spf13/cobra"
)

const (
	defAtomURL        = "http://localhost:8080"
	defHTTPAdapterURL = "http://localhost/http"
	cliTimeoutEnv     = "MG_CLI_ATOM_TIMEOUT"
	workspaceEnv      = "MG_WORKSPACE_ID"
	defCLITimeout     = 90 * time.Second
)

// NewRootCmd returns the root command of the Magistrala CLI.
func NewRootCmd() *cobra.Command {
	o := &options{config: atom.LoadConfig(), workspace: env(workspaceEnv, "")}
	o.config.URL = cmp.Or(strings.TrimSpace(o.config.URL), defAtomURL)
	o.config.Timeout = cliTimeout()
	o.config.UserAgent = "magistrala-cli"

	// health is the one command that asks a service of Magistrala, not Atom.
	SetSDK(smqsdk.NewSDK(smqsdk.Config{
		HTTPAdapterURL: env("MG_HTTP_ADAPTER_URL", defHTTPAdapterURL),
	}))

	cmd := &cobra.Command{
		Use:   "magistrala-cli",
		Short: "Magistrala command line client",
		Long:  "Magistrala command line client. People, devices and channels are in Atom, which it calls with your token.",
	}
	flags := cmd.PersistentFlags()
	flags.StringVar(&o.config.URL, "atom-url", o.config.URL, "Atom base URL")
	flags.StringVar(&o.config.Token, "token", o.config.Token, "Atom bearer token")
	flags.StringVarP(&o.workspace, "workspace", "w", o.workspace, "ID of the workspace, where a command needs one")
	flags.BoolVarP(&RawOutput, "raw", "r", RawOutput, "Print JSON on one line")
	flags.Uint64VarP(&Limit, "limit", "l", Limit, "Most items to list")
	flags.Uint64VarP(&Offset, "offset", "o", Offset, "Items to skip in a list")
	flags.StringVarP(&Name, "name", "n", Name, "List only items with this in their name")

	cmd.AddCommand(
		NewHealthCmd(),
		newLoginCmd(o),
		newPasswordCmd(o),
		newWorkspacesCmd(o),
		newUsersCmd(o),
		newDevicesCmd(o),
		newGatewaysCmd(o),
		newDeviceTypesCmd(o),
		newChannelsCmd(o),
		newGroupsCmd(o),
		newTeamsCmd(o),
		newAuthzCmd(o),
	)
	return cmd
}

func cliTimeout() time.Duration {
	raw := env(cliTimeoutEnv, "")
	if timeout, err := time.ParseDuration(raw); err == nil && timeout > 0 {
		return timeout
	}
	if seconds, err := strconv.Atoi(raw); err == nil && seconds > 0 {
		return time.Duration(seconds) * time.Second
	}
	return defCLITimeout
}

func env(key, fallback string) string {
	return cmp.Or(strings.TrimSpace(os.Getenv(key)), fallback)
}
