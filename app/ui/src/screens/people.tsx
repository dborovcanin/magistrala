// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Ellipsis, Plus, Trash2, UserMinus } from "lucide-react";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { type Need, To, useApp, useChanged, useGo, useMay, useParts, useRecord } from "../lib/app";
import { common, RecordForm } from "../ui/form";
import {
  Ago,
  Badge,
  Button,
  buttonClass,
  Card,
  Choice,
  Confirm,
  Dialog,
  Empty,
  Field,
  Menu,
  Problem,
  State,
  useToast,
} from "../ui/kit";
import { type Column, RecordList, SearchBox, useEnd, usePaused } from "../ui/list";
import { Part } from "../ui/parts";
import { Loaded, Screen, Waiting } from "../ui/screen";
import { Times } from "./channels";

const SECTIONS: [string, string, Need][] = [
  ["/people", "Members", "admin"],
  ["/teams", "Teams", "operator"],
];

const ROLES: [atom.Role | "guest", string, string][] = [
  ["admin", "Admin", "Everything: people, devices and the workspace itself"],
  ["operator", "Operator", "Runs the devices and channels, and shares them"],
  ["viewer", "Viewer", "Sees all devices and their messages, and changes none"],
  ["guest", "Guest", "Sees only what is shared with them"],
];
const roleOf = (roles: string[] = []) => ROLES.find(([r]) => roles.includes(r))?.[0] ?? "guest";
const rolesFrom = (role: string) => (role === "guest" ? [] : [role]);

export function People() {
  const { workspace, me } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [leaves, setLeaves] = useState<atom.Entity>();
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(text.trim());
  const members = useInfiniteQuery({
    queryKey: ["members", workspace.id, wanted],
    queryFn: async ({ pageParam, signal }) => {
      const page = await atom.members(workspace.id, { q: wanted, offset: pageParam }, { signal });
      // Devices and services may be members too, and have their own pages.
      const people = page.items.filter(m => m.kind === "human");
      const ids = people.map(p => p.id);
      return { ...page, people, roles: await atom.rolesOf(workspace.id, ids, { signal }) };
    },
    initialPageParam: 0,
    getNextPageParam: (last, _, offset) =>
      last.items.length && offset + last.items.length < (last.total ?? 0)
        ? offset + last.items.length
        : undefined,
    placeholderData: keepPreviousData,
  });
  const end = useEnd(members);
  const invited = useQuery({
    queryKey: ["invitations", workspace.id],
    queryFn: ({ signal }) => atom.invitations(workspace.id, { signal }),
  });
  const pages = members.data?.pages ?? [];
  // Atom orders them by when they were created: of several made at one moment, as
  // by an import, some may come on two pages, and others on none.
  const people = [
    ...new Map(
      pages.flatMap(p => p.people.map(who => [who.id, { ...who, role: roleOf(p.roles.get(who.id)) }])),
    ).values(),
  ];
  const total = pages.at(-1)?.total ?? 0;
  const change = async (person: atom.Entity, role: string) => {
    setError(undefined);
    try {
      await atom.setRoles(workspace.id, person.id, rolesFrom(role));
      await changed();
      say(`${person.name} is now ${ROLES.find(([r]) => r === role)?.[1].toLowerCase()}`);
    } catch (e) {
      setError(e);
    }
  };
  return (
    <Screen
      id="people"
      title="People"
      sections={SECTIONS}
      actions={
        <Button look="main" onClick={() => setAdding(true)}>
          <Plus size={15} /> Add person
        </Button>
      }
    >
      <div className="row">
        <SearchBox label="Find a person" value={text} onChange={setText} />
      </div>
      <Problem error={error ?? members.error} />
      <div className="card">
        {members.isPending ? (
          <div className="in">
            <span className="wait" />
          </div>
        ) : people.length ? (
          <div className="table" style={{ overflow: "visible" }}>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th className="extra">What they can do</th>
                  <th className="extra">State</th>
                  <th>
                    <span className="gone">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {people.map(p => {
                  const { role } = p;
                  return (
                    <tr key={p.id}>
                      <td>
                        <b>{p.name}</b> {p.id === me && <Badge plain>You</Badge>}
                      </td>
                      <td>
                        <select
                          className="input"
                          style={{ width: "auto" }}
                          aria-label={`Role of ${p.name}`}
                          value={role}
                          disabled={p.id === me}
                          onChange={e => change(p, e.target.value)}
                        >
                          {ROLES.map(([key, name]) => (
                            <option key={key} value={key}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="extra soft">{ROLES.find(([r]) => r === role)?.[2]}</td>
                      <td className="extra">
                        <State of={p.status} />
                      </td>
                      <td className="right">
                        {p.id !== me && (
                          <Button
                            small
                            icon
                            look="quiet"
                            aria-label={`Remove ${p.name}`}
                            title="Remove from the workspace"
                            onClick={() => setLeaves(p)}
                          >
                            <UserMinus size={14} />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          !members.error && <Empty title={wanted ? "Nobody matches" : "Nobody yet"} />
        )}
        {people.length > 0 && (
          <div className="more" ref={end}>
            <span className="num">
              {people.length < total
                ? `${people.length} of ${total.toLocaleString()}`
                : `${people.length} in all`}
              {people.length < total && !members.hasNextPage && ". Find the others by name."}
            </span>
            {members.isFetchingNextPage && <span>Loading more…</span>}
          </div>
        )}
      </div>
      {Boolean(invited.data?.items.length) && (
        <Card title="Invited by email" bare>
          <ul className="items">
            {invited.data?.items.map(i => (
              <li key={i.id}>
                <span className="grow cut">{i.invitee_email ?? i.invitee_name}</span>
                <span className="soft">
                  {ROLES.find(([r]) => r === roleOf(i.roles))?.[1]}, <Ago at={Date.parse(i.created_at)} />
                </span>
                <Button
                  small
                  look="quiet"
                  onClick={async () => {
                    setError(undefined);
                    try {
                      await atom.uninvite(workspace.id, i.id);
                      await changed();
                    } catch (e) {
                      setError(e);
                    }
                  }}
                >
                  Take back
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {adding && <AddPerson onClose={() => setAdding(false)} />}
      {leaves && (
        <Confirm
          title={`Remove ${leaves.name}?`}
          act="Remove"
          onClose={() => setLeaves(undefined)}
          onAct={async () => {
            await atom.removeMember(workspace.id, leaves.id);
            await changed();
            say(`${leaves.name} is out`);
          }}
        >
          They lose their role, and everything shared with them in {workspace.name}. Their account stays, and
          you can add them again.
        </Confirm>
      )}
    </Screen>
  );
}

function AddPerson({ onClose }: { onClose: () => void }) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [way, setWay] = useState<"new" | "mail" | "known">("new");
  const [role, setRole] = useState("viewer");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [known, setKnown] = useState<atom.Person>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(name.trim());
  const found = useQuery({
    queryKey: ["assignable", workspace.id, wanted],
    queryFn: ({ signal }) => atom.assignable(workspace.id, wanted, { signal }),
    enabled: way === "known" && Boolean(wanted),
  });
  const people = found.data?.items.filter(p => p.kind === "human") ?? [];
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (way === "mail") {
        try {
          await atom.invite(workspace.id, email.trim(), rolesFrom(role));
        } catch (e) {
          // Atom keeps the invitation when only its email could not go out.
          await changed();
          throw e;
        }
        await changed();
        say(`${email.trim()} is invited`);
        return onClose();
      }
      if (way === "known") {
        if (known) await atom.addMember(workspace.id, known.id, rolesFrom(role));
      } else {
        const person = await atom.createEntity({ kind: "human", name: name.trim(), tenant_id: workspace.id });
        try {
          await atom.setPassword(person.id, password);
          await atom.addMember(workspace.id, person.id, rolesFrom(role));
        } catch (e) {
          await atom.deleteEntity(person.id).catch(() => {});
          throw e;
        }
      }
      await changed();
      say(`${known?.name ?? name.trim()} is in ${workspace.name}`);
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Add a person" onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <Choice
            label="Who"
            value={way}
            options={[
              ["new", "Somebody new"],
              ["mail", "By email"],
              ["known", "Has an account"],
            ]}
            onChange={w => {
              setWay(w);
              setKnown(undefined);
            }}
          />
        </div>
        {way === "mail" ? (
          <Field label="Email" hint="They get a link to join, and make an account if they have none.">
            {p => (
              <input
                {...p}
                className="input"
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            )}
          </Field>
        ) : way === "new" ? (
          <>
            <Field label="Name" hint="They sign in with it, so nobody else can have the same.">
              {p => (
                <input
                  {...p}
                  className="input"
                  required
                  autoComplete="off"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="First password"
              hint="At least 8 characters. Give it to them yourself; they can change it in the menu under their name."
            >
              {p => (
                <input
                  {...p}
                  className="input"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              )}
            </Field>
          </>
        ) : known ? (
          <div className="row">
            <b className="grow">{known.name}</b>
            <Button small onClick={() => setKnown(undefined)}>
              Someone else
            </Button>
          </div>
        ) : (
          <Field label="Name" hint="Of a person who signs in to another workspace here.">
            {p => (
              <>
                <input
                  {...p}
                  className="input"
                  type="search"
                  autoComplete="off"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
                {wanted && !found.isPending && (
                  <ul className="items card">
                    {people.map(person => (
                      <li key={person.id}>
                        <span className="cut">{person.name}</span>
                        <Button small onClick={() => setKnown(person)}>
                          Choose
                        </Button>
                      </li>
                    ))}
                    {!people.length && <li className="soft">Nobody found that isn't in already</li>}
                  </ul>
                )}
              </>
            )}
          </Field>
        )}
        <Field label="Role" hint={`${ROLES.find(([r]) => r === role)?.[2]}.`}>
          {p => (
            <select {...p} className="input" value={role} onChange={e => setRole(e.target.value)}>
              {ROLES.map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Problem error={error ?? found.error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy} disabled={way === "known" && !known}>
            {way === "mail" ? "Invite" : "Add"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const columns: Column<atom.Row<"Team">>[] = [
  { field: "name", title: "Name", sort: true, show: t => t.name },
  { field: "description", title: "Description", show: t => <div className="clip">{t.description}</div> },
];

export function Teams() {
  const { is } = useApp();
  return (
    <Screen
      id="teams"
      title={is("admin") ? "People" : "Teams"}
      sections={SECTIONS}
      actions={
        is("admin") && (
          <To className={buttonClass({ look: "main" })} to="/new-team" data-action="create">
            <Plus size={15} /> New team
          </To>
        )
      }
    >
      <RecordList
        model="Team"
        columns={columns}
        path={t => `/team/${t.id}`}
        search="Find a team"
        empty={
          <Empty title="No teams yet">
            <p>
              Share devices with a team once, such as everyone at one customer, in place of with each person.
            </p>
          </Empty>
        }
      />
    </Screen>
  );
}

export function Team() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const go = useGo();
  const say = useToast();
  const changed = useChanged();
  const [asks, setAsks] = useState(false);
  const team = useRecord("Team", id);
  const { may, ready } = useMay("Team", id);
  const members = useParts("TeamMember", {
    filters: [{ field: "team", op: "eq", value: id }],
    joins: ["person"],
  });
  return (
    <Loaded of={team} and={ready}>
      {t => (
        <Screen
          id="team"
          title={t.name ?? "Team"}
          named
          back={["/teams", "Teams"]}
          actions={
            <>
              {may("update") && (
                <To className="button" to={`/edit-team/${id}`} data-action="update">
                  Edit
                </To>
              )}
              {may("delete") && (
                <span data-action="delete">
                  <Menu label="More" button={<Ellipsis size={16} />}>
                    <button type="button" className="danger" onClick={() => setAsks(true)}>
                      <Trash2 size={14} /> Delete
                    </button>
                  </Menu>
                </span>
              )}
            </>
          }
        >
          <div className="split">
            <Part
              title="People in it"
              model="TeamMember"
              of={members}
              items={members.items?.map(m => ({
                id: m.id,
                name: String(m["person.name"] ?? "Somebody"),
                beside: m.createdAt ? (
                  <span className="soft">
                    since <Ago at={m.createdAt * 1000} />
                  </span>
                ) : undefined,
              }))}
              none="Nobody yet"
              add={
                is("admin") ? (
                  <To
                    className={buttonClass({ small: true, look: "quiet" })}
                    data-action="create"
                    to={`/new-team-member?team=${id}`}
                  >
                    <Plus size={14} /> Add person
                  </To>
                ) : undefined
              }
              take={
                is("admin")
                  ? { label: "Take out", on: i => atom.remove(workspace.id, "TeamMember", i.id) }
                  : undefined
              }
            />
            <Card title="Details">
              <dl className="facts">
                {t.description && (
                  <>
                    <dt>Description</dt>
                    <dd data-field="description">{t.description}</dd>
                  </>
                )}
                <Times of={t} />
              </dl>
            </Card>
          </div>
          {asks && (
            <Confirm
              title={`Delete ${t.name}?`}
              act="Delete"
              onClose={() => setAsks(false)}
              onAct={async () => {
                // People are taken out first: a team that has some cannot be deleted.
                const filters: atom.Filter[] = [{ field: "team", op: "eq", value: id }];
                for (;;) {
                  const { items } = await atom.list(workspace.id, "TeamMember", { filters, limit: 100 });
                  for (const m of items) await atom.remove(workspace.id, "TeamMember", m.id);
                  if (items.length < 100) break;
                }
                await atom.remove(workspace.id, "Team", id);
                go("/teams");
                await changed();
                say("Deleted");
              }}
            >
              Its people lose what was shared with the team. They stay in the workspace.
            </Confirm>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

const about = [{ ...common.name, placeholder: "Riverside Water" }, common.description];

export function NewTeam() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  return (
    <Screen id="new-team" title="New team" back={["/teams", "Teams"]} narrow>
      <Card title="About the team">
        <RecordForm
          fields={about}
          send="Create team"
          action="create"
          back="/teams"
          onSend={async values => {
            const { id } = await atom.create(workspace.id, "Team", values);
            await changed();
            go(`/team/${id}`, true);
          }}
        />
      </Card>
    </Screen>
  );
}

export function EditTeam() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const team = useRecord("Team", id);
  return (
    <Loaded of={team}>
      {t => (
        <Screen id="edit-team" title={`Edit ${t.name}`} back={[`/team/${id}`, t.name ?? "Team"]} narrow>
          <Card title="About the team">
            <RecordForm
              fields={about}
              from={t}
              send="Save"
              action="update"
              back={`/team/${id}`}
              onSend={async values => {
                await atom.update(workspace.id, "Team", id, values);
                await changed();
                go(`/team/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

export function NewTeamMember() {
  const { workspace, me } = useApp();
  const go = useGo();
  const changed = useChanged();
  const wanted = useSearchParams()[0].get("team") ?? undefined;
  const team = useRecord("Team", wanted);
  if (wanted && team.isPending) return <Waiting />;
  const back = wanted ? `/team/${wanted}` : "/teams";
  return (
    <Screen id="new-team-member" title="Add to a team" back={[back, team.data?.name ?? "Teams"]} narrow>
      <Card title="Who joins which team">
        <RecordForm
          fields={[
            { name: "team", label: "Team", kind: "team", required: true, placeholder: "Find a team" },
            {
              name: "person",
              label: "Person",
              kind: "person",
              required: true,
              placeholder: "Find a person",
              hint: "They get everything that is shared with the team.",
              check: v => ((v as { id: string }).id === me ? "Another admin has to add you" : undefined),
            },
          ]}
          from={{ team: team.data ? { id: team.data.id, name: team.data.name } : null }}
          send="Add"
          action="create"
          back={back}
          onSend={async values => {
            await atom.create(workspace.id, "TeamMember", values);
            await changed();
            go(`/team/${values.team}`, true);
          }}
        />
      </Card>
    </Screen>
  );
}
