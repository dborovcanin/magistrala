<!-- proton: begin. `proton ui prepare` writes this part again. -->
# The app's UI

Everything for the UI lives in this folder, `ui/`. The models and access rules
are beside it in `../schema/` and belong to the app, not to the UI: if the UI
seems to need a change there, say so and stop.

## Look and technology

- Built with: React, Vite and TypeScript
- Style: Compact. Dense tables and small controls; for people who work in it all day.
- Layout: Sidebar: a navigation sidebar on the left and the working area beside it.
- Main color, for what people act on: `#0b4a7f`
- Accent color, sparingly: `#0f8f83`
- Background: `#f6f8fa`
- Text: `#111c2b`
- Fonts: Inter for headings, Inter for the rest, bundled with the UI and not loaded from another site; `'Inter', ui-sans-serif, system-ui, sans-serif` where they are missing
- Designed first for a desktop; it must also work on a phone.

From the person: Magistrala's UI. People work in it all day: operators run a fleet of devices and look at what they send. The main screen is Devices. Channels and devices show their messages, as a chart and as a table; these come from Magistrala's own services, not from Atom, and may be missing when only Atom runs.

## The screens

`ui/screens.toml` has each screen's fields and actions. All of these must be there, at these paths:

| Screen            | Path                             | For             | `data-screen`              |
| ----------------- | -------------------------------- | --------------- | -------------------------- |
| Devices           | `/devices`                       | everyone        | `devices`                  |
| Device            | `/device/<id>`                   | everyone        | `device`                   |
| Edit device       | `/edit-device/<id>`              | everyone        | `edit-device`              |
| Add gateway       | `/new-gateway-link`              | admin, operator | `new-gateway-link`         |
| Edit gateway link | `/edit-gateway-link/<id>`        | admin, operator | `edit-gateway-link`        |
| Device types      | `/device-types`                  | everyone        | `device-types`             |
| Device type       | `/device-type/<id>`              | everyone        | `device-type`              |
| New device type   | `/new-device-type`               | admin, operator | `new-device-type`          |
| Edit device type  | `/edit-device-type/<id>`         | admin, operator | `edit-device-type`         |
| New version       | `/new-device-type-version`       | admin, operator | `new-device-type-version`  |
| Edit version      | `/edit-device-type-version/<id>` | admin, operator | `edit-device-type-version` |
| Channels          | `/channels`                      | everyone        | `channels`                 |
| Channel           | `/channel/<id>`                  | everyone        | `channel`                  |
| New channel       | `/new-channel`                   | admin, operator | `new-channel`              |
| Edit channel      | `/edit-channel/<id>`             | everyone        | `edit-channel`             |
| Groups            | `/groups`                        | everyone        | `groups`                   |
| Group             | `/group/<id>`                    | everyone        | `group`                    |
| New group         | `/new-group`                     | admin, operator | `new-group`                |
| Edit group        | `/edit-group/<id>`               | everyone        | `edit-group`               |
| Rules             | `/rules`                         | everyone        | `rules`                    |
| Rule              | `/rule/<id>`                     | everyone        | `rule`                     |
| Reports           | `/reports`                       | everyone        | `reports`                  |
| Report            | `/report/<id>`                   | everyone        | `report`                   |
| Dashboards        | `/dashboards`                    | everyone        | `dashboards`               |
| Dashboard         | `/dashboard/<id>`                | everyone        | `dashboard`                |
| New dashboard     | `/new-dashboard`                 | everyone        | `new-dashboard`            |
| Edit dashboard    | `/edit-dashboard/<id>`           | everyone        | `edit-dashboard`           |
| Teams             | `/teams`                         | admin, operator | `teams`                    |
| Team              | `/team/<id>`                     | admin, operator | `team`                     |
| New team          | `/new-team`                      | admin           | `new-team`                 |
| Add to team       | `/new-team-member`               | admin           | `new-team-member`          |
| Edit team         | `/edit-team/<id>`                | admin           | `edit-team`                |

A person sees a screen when any of their roles is one it is for. `member`
is everyone in the tenant, with a role or without: `my-roles` does not name it.

### The plan is the least

It comes from the models and the rules: it says what must be there and for
whom, not how it looks or what matters most. That is yours to design.

- Build the product, not a window on its tables. Start from what people come
  to do, and give that the first screen, the most room and the fewest steps.
- The menu holds the two to five places people go. Nothing that only makes
  sense on another record's page belongs there.
- A form may be a page, a dialog, a side panel or editing in place, as long
  as its path opens it.
- If they asked for something the plan has no place for, do not leave it out:
  add it to `screens.toml` (the `ui_check` tool says whether the rules allow
  it), or say before you build what the rules or the API do not offer.
- Lists are tables, unless the content plainly asks for something else: many
  rows on a screen, sorted and compared by column, with the open record beside
  them where that saves a step. A state is a badge. The marks go on whatever
  shows a field.

### On a record's page

- `device` shows who or what is in its `gateways`: list the GatewayLink records, joined for the names.
- `device` lists its Publisher records.
- `device` lists its Subscriber records.
- `device` offers `groups`: add a Group to the Device's `groups` by name, and take one out, with `POST /atom/app/members`. `GET /atom/app/members` has who is in it.
- `device-type` lists its DeviceTypeVersion records.
- `channel` offers `groups`: add a Group to the Channel's `groups` by name, and take one out, with `POST /atom/app/members`. `GET /atom/app/members` has who is in it.
- `channel` offers `publishers`: add a Device to the Channel's `publishers` by name, and take one out, with `POST /atom/app/members`. `GET /atom/app/members` has who is in it.
- `channel` offers `subscribers`: add a Device to the Channel's `subscribers` by name, and take one out, with `POST /atom/app/members`. `GET /atom/app/members` has who is in it.
- `group` lists its Group records, each leading to `/group/<id>`.
- `group` lists its GroupDevice records.
- `group` lists its GroupChannel records.
- `team` shows who or what is in its `members`: list the TeamMember records, joined for the names.

Adding, changing and taking away carry `data-action` too, inside the
`data-part` they are for. Ask `/app/check` per record before offering them.

### Sharing

`share` opens a dialog on the record: who it is shared with, and as what; add
a person or a group by name, change what they may, stop sharing. It is
`/atom/app/grants`. Offer it where `/app/check` allows `manage_access`. Show
people the difference in plain words, not the name of the share. In lists,
show which records are shared with the reader, and by whom: those where the
owner is someone else.

A Device (`device`) is shared as:

- `manager`: may read Device, Subscriber, Publisher; update Device
- `technician`: may read Device, Subscriber, Publisher; update Device
- `viewer`: may read Device

A Channel (`channel`) is shared as:

- `manager`: may read Channel; update Channel
- `publisher`: may read Channel
- `subscriber`: may read Channel
- `viewer`: may read Channel

A Group (`group`) is shared as:

- `manager`: may read Group, GroupChannel, GroupDevice; update Group
- `technician`: may read Group, GroupDevice
- `viewer`: may read Group, GroupChannel, GroupDevice

A Rule (`rule`) is shared as:

- `alarm_handler`: may read Rule
- `rule_editor`: may read Rule; update Rule
- `rule_viewer`: may read Rule

A Report (`report`) is shared as:

- `report_editor`: may read Report; update Report
- `report_viewer`: may read Report

A Dashboard (`dashboard`) is shared as:

- `dashboard_editor`: may read Dashboard; update Dashboard
- `dashboard_viewer`: may read Dashboard

### Search

A list that offers `search` has a search box, marked `data-action="search"`. It
is `search` in `/atom/app/list`, which looks on the server through the text
the models mark for it, where the person may read it: by parts of words, in
any case. Ask for it once typing pauses, not at each key. Where a list will always be short, leave the box out and
take `search` out of `screens.toml`.

A person with no screen open to them at a path gets a page that says so, with
`data-screen="none"`. `/` leads to the main
screen, or to another the person may open.

## Marks

Proton checks the pages in a browser, whatever they are built with, by these
attributes on the elements a person sees:

| Attribute                                                                                              | On                                                                         |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `data-screen="<id>"`                                                                                   | the screen's outermost element, once its data is there (not while loading) |
| `data-field="<name>"`                                                                                  | each field: a list's column heading, a page's value, a form's input        |
| `data-action="create"`, `"update"`, `"delete"`, `"share"`, a set such as `"members"`, or the app's own | the button or link that does it or opens its form                          |
| `data-part="<Model>"`                                                                                  | a list of a model's records on another record's page                       |
| `data-screen="sign-in"`                                                                                | the sign-in page, shown at any path when nobody is signed in               |

Show a field or an action only to the roles the screen names for it (`only`,
`actions`); on a record, also ask `/app/check` before showing `update`,
`delete`, `share` (as `manage_access`), a set (as `update.members`) or the
app's own.

## The API

`app.openapi.json` describes it, with this app's models. Generate the client's
types from it where the language has a generator, and put all calls in one
module. Do not edit the file, and do not reach the database or Atom any other
way.

- The UI and Atom have one address: Atom is under `/atom`, so a list is
  `POST /atom/app/list`. `proton run` sets this up; in production the web
  server forwards `/atom/` to Atom and drops the prefix.
- Code on a server of the UI's own reaches Atom at `$ATOM_URL`, without the
  prefix, and sends the `atom_token` cookie's value as `Authorization: Bearer`.
- **Sign-in** is `POST /atom/auth/login` with `identifier` and `secret`. Atom
  sets HttpOnly cookies, which the browser sends by itself: never store, log
  or pass on the tokens in the answer. `GET /atom/auth/session` says who is
  signed in, `POST /atom/auth/logout` ends it.
- **Staying signed in**: the session's token runs out after a while, often in
  the middle of work. In the one module for all calls, on a 401 send
  `POST /atom/auth/refresh` with no body, then the request again, once. Only
  when the refresh answers 401 show the sign-in page. A refresh works once and
  a second at the same time ends the session, so requests that fail together
  wait for one refresh, and tabs take turns:
  `navigator.locks.request("atom-refresh", …)`. Do not refresh from a server
  of the UI's own. What the person typed is still there after signing in again.
- **The tenant**: `GET /atom/tenants` lists those the person sees, and
  `GET /atom/tenants/<id>/my-roles` their roles there. With several, let them
  switch; `?tenant=<id>` in the address picks one. Send `tenant_id` with every
  `/app` request.
- A field the person may not read is `null`. A 403 means the rules refuse:
  say so in plain words. Show the API's `error` for a 400 next to the form.
  A 409 means it is there already: no failure of theirs.
- References are ids: ask for `joins` to show names, and offer a choice of
  records, never a box for an id. A person who may not read the other record
  gets `null`: show something sensible.
- `preset` fields are set without asking, on a form to change a record too:
  `caller` is the signed-in person's `entityId`, `now` the current time in
  seconds. Where "Who reaches which records" lets a record be created in
  another way, with the field taken from another record, set it as that says.
- Never filter only the page that is loaded: `filters` work on the server. To
  find records by what is kept on them, list that model with a filter and join
  the record.
- Lists are paged: pass the last record as `after`.
- What others must see, or the person on another device, is kept through this
  API, never in the browser's storage. Keep the id of another record, not a
  copy of its name.

## Who reaches which records

Atom decides this on every request. It is here so that
texts, empty lists and forms fit: do not decide it again in the UI.

- everyone may read Device where resource is the caller, or granted("viewer"), or granted("technician"), or granted("manager")
- admin may read Device where resource is the caller, or tenant is set, or granted("viewer"), or granted("technician"), or granted("manager")
- operator may read Device where resource is the caller, or tenant is set, or granted("viewer"), or granted("technician"), or granted("manager")
- viewer may read Device where resource is the caller, or tenant is set, or granted("viewer"), or granted("technician"), or granted("manager")
- everyone may update Device where granted("technician"), or granted("manager")
- admin may update Device where tenant is set, or granted("technician"), or granted("manager")
- operator may update Device where tenant is set, or granted("technician"), or granted("manager")
- admin may create GatewayLink where gateway.isGateway and not (device.isGateway)
- operator may create GatewayLink where gateway.isGateway and not (device.isGateway)
- admin may update GatewayLink where gateway.isGateway and not (device.isGateway)
- operator may update GatewayLink where gateway.isGateway and not (device.isGateway)
- everyone may read Channel where granted("publisher"), or granted("subscriber"), or granted("viewer"), or granted("manager")
- everyone may update Channel where granted("manager")
- everyone may read Group where granted("viewer"), or granted("technician"), or granted("manager")
- everyone may update Group where granted("manager")
- everyone may read Rule where granted("rule_viewer"), or granted("rule_editor"), or granted("alarm_handler")
- everyone may read Report where granted("report_viewer"), or granted("report_editor")
- everyone may read Dashboard where owner is the caller, or granted("dashboard_viewer"), or granted("dashboard_editor")
- operator may read Dashboard where owner is the caller, or shared, or granted("dashboard_viewer"), or granted("dashboard_editor")
- viewer may read Dashboard where owner is the caller, or shared, or granted("dashboard_viewer"), or granted("dashboard_editor")
- everyone may create Dashboard where owner is the caller
- everyone may update Dashboard where owner is the caller, or granted("dashboard_editor")
- everyone may delete Dashboard where owner is the caller
- admin may create TeamMember where person is not the caller

## Design

Write `DESIGN.md` here first, for this app and its people: its colours with
what each is for, type sizes, spacing, corners, how lists, forms, buttons,
badges and empty states look, and a few dos and don'ts. If the file is there
already, keep to it, and change it only when the person changes the look.

Its values are in one theme, as CSS variables of the whole page in one
stylesheet, and every colour, size and font is taken from there; no screen has
a colour of its own. `DESIGN.md` names the variables and not their values: the
person changes these by hand in Studio, and the theme is right.

The main values have the same names in every app: `--look-primary` (what people act on), `--look-accent` (the accent, used sparingly), `--look-background` (the page), `--look-text` (text), `--look-radius` (corners), `--look-heading` (the font of headings), `--look-body` (the font of the rest). Declare each once,
with a plain value. Work out the shades that go with a main colour, such as
hover or a soft background, from it with `color-mix()`, so that they follow
when it is changed. Where a library has names of its own, give them the value
of one of these with `var()`.

- One main action per screen stands out. Others are quieter, and dangerous ones
  ask first. An action sits next to what it changes.
- The content is the largest thing on the page: not its labels, dates or
  settings. Leave out what tells the reader nothing.
- Say things as people do: the person's name, "2 hours ago". No ids,
  no names of models or fields, no raw errors.
- Nothing unfinished: no filler text, no button that does nothing, no page that
  is only a title. No other company's name, logo or pictures.

## How to work

1. Read what the person asked for and the plan, and decide for each thing
   asked where in the UI it is done. Then set the project up here, with the
   theme, the sign-in page and the shell. Fill in the commands in `ui.toml`:
   `install`, `dev` (serves on `$PORT`), `check` (types, lint, tests) and
   `build`. Keep the look and technology there as they are.
2. Build the main screen in full first: the others follow its layout and
   share its parts. Then go on one screen at a time, and after each run
   `check` and Proton's `ui_test` tool for that screen
   (`proton ui test .. --screen <id>` in a shell). It opens the screen as a
   person of each role and gives what is wrong, with a picture. Look at the
   picture too, as the person would: is it clear, is it pleasant, does it look
   like one app with the others? Passing the check is not enough.
3. Fix what it finds before the next screen. If a finding looks wrong, say why
   instead of working around it.
4. When all are done, run `ui_test` for all of them. The UI counts as made
   once every screen opened for each of its roles with no problem and nothing in
   `ui/` changed after that: when you change something, run it again. A role
   that nobody has, or that has no record to open, needs a seed. Go through what the
   person asked for once more. Then say in plain words what they can do now,
   what you assumed, and anything asked for that is not there and why.

Handle loading, empty lists and errors on every screen. Labels are tied to
their inputs, everything works from the keyboard, and text has enough
contrast. Add no packages the screens do not need.
<!-- proton: end -->
