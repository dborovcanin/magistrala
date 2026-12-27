# Magistrala's Atom app

What Magistrala keeps in [Atom](https://github.com/absmach/atom), and who may do
what with it. Atom v2 runs this folder: the models in `schema/*.cedarschema`,
the rules in `schema/*.cedar`.

## Open it

```bash
atom-studio app          # or, in a browser: proton serve app
```

Press **Run**. Atom, Postgres and the demo data start in Docker. After a change
to `seeds/`, **Reset and reseed** loads it anew, and drops what you added by hand;
`proton db reset app` does the same.

## Sign in

Everyone has the password `atom-development`. There are five workspaces:

| Workspace | Try there |
|---|---|
| Riverside Water | sharing: customers, field crews and a site manager; some 340 devices |
| Northwind Energy | two substations and a bakery; some 210 devices |
| Green Valley Farm | devices that take commands; some 170 of them, and the dashboard "Pumps" with switches for them |
| Adria Smart City | size: 2,400 devices, 160 people, 70 channels, and one channel with 1,200 devices; the dashboard "City map" |
| Empty workspace | what a new customer sees |

The people of Riverside Water, one for each way to have access:

| Who | In Riverside Water | Sees |
|---|---|---|
| `ada` | admin | everything, and runs people and teams |
| `otto` | operator | the whole fleet, and runs it |
| `vera` | viewer | the whole fleet, and changes nothing |
| `mila` | guest, manager of North site | the site, and edits its devices and channels |
| `tom` | guest, technician of North site | the site's devices, without readings |
| `carla`, `hugo` | guests, team Hotel Aurora | the hotel's meters |
| `bruno` | guest | the meters of Harbour Mall |
| `gina` | guest | nothing yet |

And elsewhere:

| Workspace | Admin | Operator | Viewer | Guests |
|---|---|---|---|---|
| Northwind Energy | `nora` | `nils` | `vesna` | `petar` the bakery |
| Green Valley Farm | `greta` | `olaf` | `vito` | `gus` the orchard |
| Adria Smart City | `dana` | `leo` | `iris` | `marko` manages the harbour, `petra` street lights by team, `luka` Town Hall, `sana` the air, `bo` nothing |

`max` and `zoe` are in several workspaces, with another role in each:

| Who | Riverside Water | Northwind Energy | Green Valley Farm | Adria Smart City | Empty workspace |
|---|---|---|---|---|---|
| `max` | operator | guest | admin | viewer | |
| `zoe` | | | viewer | admin | admin |

Another 265 people have made-up names, and the same password.

## The UI

`ui/` is Magistrala's UI: React, Vite and TypeScript, with no server of its own.
**Run** in Studio starts it with the rest, and a change in `ui/src` is on the
page at once.

| Where | What |
|---|---|
| `ui/screens.toml` | the plan: the screens, who opens each, what it shows and offers |
| `ui/DESIGN.md`, `ui/src/theme.css` | the look; every colour and size is in the second |
| `ui/src/screens` | one file for each part of the menu |
| `ui/src/ui` | what the screens are made of: lists, forms, charts, sharing |
| `ui/src/api` | all calls, to Atom and to Magistrala's own services |
| `ui/dev` | stands in for those services while developing |

Studio runs only Atom, so the messages in charts are made up there, and marked
as sample data. A device that a switch turns on or off says a moment later that
it did. To develop with real ones, point the UI at a running Magistrala:

```bash
cd app/ui && npm install
MAGISTRALA_URL=http://localhost npm run dev   # http://127.0.0.1:5173
```

A device is on the map where its extra data has a `location`, which is filled in
on its page, or where it says itself that it is, by the measurements `latitude`
and `longitude`. The pictures of the map come from tile.openstreetmap.org, which
is run by volunteers and [not for heavy use](https://operations.osmfoundation.org/policies/tiles/).
To take them from another server, change its address in `ui/src/ui/map.tsx` and
in `ui/nginx.conf`.

After a change:

```bash
cd app/ui && npm run check    # types, lint and tests
proton ui check app           # the plan fits the access rules
proton ui test app            # every screen, as a person of every role
```

When the models change, `proton ui prepare app` writes `ui/app.openapi.json`
anew, and `npm run types` the types from it. `make docker_ui` builds the image
that `docker/docker-compose.yaml` runs behind nginx.

## Check it

```bash
cd app
proton check .           # the models and rules fit together
proton prove .           # access.props.cedar holds for every request
proton test . --sql      # access.tests.toml, on the demo data
proton check . --migrations
```

Three things to know when you write seeds, which `proton seeds .` does not say:

- A person or device with a `tenant` works in that workspace only. For somebody
  who is in several, leave `tenant` out and write the memberships.
- A grant belongs in the same file as the record it is for.
- Proton numbers what `groups = [...]`, `gateways = [...]` and the like make from
  the last record of the file on, and the next file starts there too. "duplicate
  key" while loading means that: let the later file make more records first, or
  write `GroupDevice` records in place of `groups`.

After a change to the models, `proton migrate . --name "what it does"` writes the
next file in `migrations/postgres/`. Those that are there stay as they are:
databases have them.

## The model

- **Roles.** `admin` includes `operator`, which includes `viewer`. A member with
  no role is a guest, such as a customer, and sees only what is shared.
- **Sharing** is a grant on a group, a device or a channel, to a person or a
  team. One on a group covers what is in it, now and later. A device can be in
  several groups.
- **Readings.** `subscribe` is the live feed of a whole channel.
  `read_messages` is history, and on a device it is that device's only. A
  customer gets the second without the first.
- **Gateways** are `GatewayLink` records: transport, never access.
- **Teams** are filled with `TeamMember` records. Atom checks a change to a set
  against the record as it was before, so only a record's own rule can see who
  is added.
- **Not in Atom:** messages and bootstrap enrollments. Their services ask Atom
  about the workspace, channel or device they belong to.
- **Not in Magistrala:** the Rules Engine, alarms and reports. They are services
  of Magistrala EE, and have no models or actions here yet.

## Registering a device

Devices are Atom's own callers, so they are not made with `/app/create`:

1. `POST /entities` with `kind: "device"`, `external_id` and `tenant_id`.
2. `PUT /tenants/{workspace}/members/{device}` with `{"roles": []}`. Without a
   membership the device signs in and is refused everything.
3. `POST /entities/{device}/shared-keys` for its key.
4. `POST /app/members` on the channel's `publishers` or `subscribers`.

The first two take an admin. Atom asks for `update` on the workspace, which also
lets the holder change any service in it, so operators do not have it. They do
the last two.
