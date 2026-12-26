# How Magistrala uses Atom

[Atom](https://github.com/absmach/atom) v2 keeps who is who, what there is, and
who may do what. Magistrala's services move and store messages, and ask Atom.

What Atom keeps for Magistrala is written in [`app/`](../app): the models in
`app/schema/*.cedarschema` and the rules in `app/schema/*.cedar`. Atom runs that
folder as it is. To change a model or a rule, change it there; no service has a
copy. [`app/README.md`](../app/README.md) says how to open and check it.

## Who keeps what

| Atom | Magistrala |
| --- | --- |
| workspaces, people, roles, teams | messages (Timescale or Postgres) |
| devices, their keys, device types, gateways | certificates (OpenBao, and their records) |
| channels, and which devices may publish and subscribe | bootstrap profiles and enrollments |
| groups, and what is shared with whom | |
| dashboards | |

Rules, alarms and reports are kept in neither: their services are part of
Magistrala EE.

| In Magistrala | In Atom |
| --- | --- |
| workspace | tenant |
| person | entity of kind `human` |
| device, gateway | entity of kind `device`, with the fields of the `Device` model |
| channel, group, device type, … | a record of the model of that name |

## Who may do what

| Role in a workspace | May |
| --- | --- |
| `admin` | everything, including people and teams |
| `operator` | run the fleet: devices, channels, groups, dashboards, bootstrap |
| `viewer` | see all of it, and read messages |
| none: a guest | only what is shared with them or their team |

A group, a device or a channel is shared by a grant on it. A grant on a group
covers what is in it.

A device publishes to the channels that list it in `publishers`, and subscribes
to those that list it in `subscribers`. Nothing else gives a device access.

## What a service asks

| When | Service | Question |
| --- | --- | --- |
| a device connects | FluxMQ, over gRPC with mTLS | are the id and key right |
| a message is published or subscribed to | FluxMQ, over gRPC with mTLS | `publish` or `subscribe` on the channel |
| a topic names its workspace by alias, or its channel by route | `fluxmq-auth` | which one is that |
| somebody sends a message from the UI | `fluxmq-auth` | `publish` on the channel, with that person's token |
| somebody reads messages | readers | `read_messages` on the channel or on each device |
| somebody manages bootstrap | `bootstrap` | `manage_enrollments` on the workspace |
| somebody manages certificates | `certs` | the action on the device |

- A service asks with the token of the person where there is one. Its own token
  only lets it ask about others: see `magistrala-service` and
  `magistrala-broker` in `app/schema/platform.cedar`.
- An alias in a topic is looked up in the workspace the device belongs to, so
  the token of `fluxmq-auth` can read the record of any device, though not its
  messages or keys. Only devices can use aliases: people name a workspace by id.
- When Atom does not answer, nothing is allowed. Services answer 503, which is
  not the same as 403.
- Answers are remembered for a short time. Atom announces every change on the
  message broker, and services then forget what they remember, so access ends
  within moments of being taken away.

## Limits on signing in

Atom refuses an identity for 15 minutes after 5 wrong keys or passwords
(`ATOM_LOGIN_FAILURE_LIMIT`, `ATOM_LOGIN_FAILURE_WINDOW_SECS`). This also holds
for a device: whoever knows its id can keep it out by trying wrong keys.
Connections that are already open stay open.

## The services' own identities

`scripts/generate-atom-secrets.sh` gives each service an identity and a token.
See [docker/README.md](../docker/README.md#atom-service-tokens).
