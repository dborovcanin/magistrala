# Magistrala CLI

Manages workspaces, people, devices and channels from a terminal. It calls
Atom's API with your token, so it can do what you can do.

## Build

From the project root:

```bash
make cli
```

The binary is written to `build/cli`.

## Configuration

The CLI works against a local `make run_latest` stack without configuration. Do
not source `docker/.env` for it: the `ATOM_URL` there is only reachable from
inside the Compose network. To use another endpoint or token, set:

| Variable              | Purpose                                             |
| --------------------- | --------------------------------------------------- |
| `ATOM_URL`            | Atom base URL, `http://localhost:8080` by default   |
| `ATOM_SERVICE_TOKEN`  | Bearer token, falling back to `ATOM_ADMIN_TOKEN`    |
| `MG_CLI_ATOM_TIMEOUT` | Request timeout; defaults to `90s` when unset       |

The CLI does not use the services' `ATOM_TIMEOUT`.

The first two also have flags, which win over the environment:

```bash
./build/cli --atom-url http://localhost:8080 --token "$TOKEN" workspaces list
```

These persistent flags apply to every listing command:

| Flag | Purpose |
| --- | --- |
| `-l`, `--limit` | page size, `10` by default |
| `-o`, `--offset` | records to skip |
| `-n`, `--name` | name search, used by `devices all get` and `users all get` |
| `-r`, `--raw` | JSON on one line, for easier parsing |
| `-w`, `--workspace` | ID of the workspace, where a command needs one |

A command that fails says why on standard error and exits with a status other
than 0.

## Login

```bash
./build/cli login admin 12345678
```

Login prints a JSON response and does not store the token. Capture it, here with
[jq](https://jqlang.org/), and pass it to later commands:

```bash
TOKEN=$(./build/cli login admin 12345678 | jq -r .token)
./build/cli --token "$TOKEN" workspaces list
```

Tenant-scoped credentials can pass either a tenant ID or alias:

```bash
./build/cli login user@example.com secret --tenant-id <workspace_id>
./build/cli login user@example.com secret --tenant-alias <workspace_alias>
```

## Password

Authenticated users must provide their current password when changing it:

```bash
./build/cli --token "$ATOM_USER_TOKEN" password change <current_password> <new_password>
```

## Workspaces

A workspace is a tenant in Atom.

```bash
./build/cli workspaces create "Demo Workspace" --alias demo
./build/cli workspaces list --limit 20 --offset 0
./build/cli workspaces get <workspace_id>
```

## Channels

`route` is a readable name to use in topics in place of the id.

```bash
./build/cli channels create <workspace_id> "Measurements" --route measurements
./build/cli channels list <workspace_id>
./build/cli channels get <channel_id> -w <workspace_id>
./build/cli channels connect <channel_id> <device_id> -w <workspace_id>
./build/cli channels disconnect <channel_id> <device_id> -w <workspace_id>
```

## Groups and teams

A group holds devices and channels. A team holds people.

```bash
./build/cli groups create <workspace_id> "Factory Floor"
./build/cli groups list <workspace_id>
./build/cli teams create <workspace_id> "Night shift"
./build/cli teams list <workspace_id>
```

## Authorization

```bash
./build/cli authz check <subject_id> publish --help
```

## Devices, gateways and device types

Register a device, then give it the key that it signs in with. The key is shown
only once.

```bash
./build/cli devices create <JSON_device> <workspace_id>
./build/cli devices all get <workspace_id>
./build/cli devices <device_id> get
./build/cli devices <device_id> update <JSON_string>
./build/cli devices <device_id> enable
./build/cli devices <device_id> disable
./build/cli devices <device_id> delete
./build/cli devices <device_id> key
```

A gateway is a device with `"isGateway": true`; `gateways` manages the
reachability relation between devices and gateways.

```bash
./build/cli gateways set <device_id> <gateway_id1,gateway_id2,...>
./build/cli gateways <gateway_id> devices <workspace_id>
```

In raw mode, successful mutating commands that otherwise print `ok` return a
JSON object:

```json
{"status":"ok"}
```

```bash
./build/cli devicetypes create <JSON_device_type> <workspace_id>
./build/cli devicetypes all get <workspace_id>
./build/cli devicetypes <device_type_id> update <JSON_string>
./build/cli devicetypes <device_type_id> versions
./build/cli devicetypes <device_type_id> create-version <JSON_version>
./build/cli devicetypes <device_type_id> active-version
./build/cli devicetypes <device_type_id> bind <device_id> [version_id]
```

## Users

```bash
./build/cli users create <JSON_user> [workspace_id]
./build/cli users all get [workspace_id]
./build/cli users <user_id> get
./build/cli users <user_id> update <JSON_string>
./build/cli users <user_id> enable
./build/cli users <user_id> disable
./build/cli users <user_id> delete
./build/cli users <user_id> password set <new_password>
```

`workspace_id` is optional: without it, `create` makes a user that belongs to
no workspace and `all get` is not limited to one workspace.

A user is created without a password and cannot log in until one is set:

```bash
./build/cli users create '{"name":"Jane Doe"}' <workspace_id>
./build/cli users <user_id> password set <new_password>
```

## Health

`health` is served by the per-service HTTP APIs rather than by Atom. It covers
the FluxMQ HTTP adapter and reads `MG_HTTP_ADAPTER_URL`, defaulting to the local
Compose nginx route at `http://localhost/http`.

```bash
./build/cli health fluxmq
```

All management commands except `login` and `health` require a bearer token
through `--token`, `ATOM_SERVICE_TOKEN`, or `ATOM_ADMIN_TOKEN`.
