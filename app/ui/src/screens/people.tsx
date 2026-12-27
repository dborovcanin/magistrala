// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useQuery } from "@tanstack/react-query";
import { CirclePlus, Ellipsis, FileUp, Plus, Trash2, UserMinus } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import { To, useApp, useChanged, useGo, useMay, useOffsets, useParts, useRecord } from "../lib/app";
import { each, type Failure } from "../lib/batch";
import { addPerson, readEmails } from "../lib/people";
import { ROLES, roleOf, rolesFrom } from "../lib/roles";
import { Failures, Progress, several } from "../ui/bulk";
import { common, RecordForm } from "../ui/form";
import { Invites, useInvites } from "../ui/invites";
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

const ImportPeople = lazy(async () => ({ default: (await import("./imports")).ImportPeople }));

export function People() {
  const { workspace, me } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [show, setShow] = useState<"in" | "invited">("in");
  const [leaves, setLeaves] = useState<atom.Entity>();
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(text.trim());
  const members = useOffsets(["members", workspace.id, wanted], async (offset, options) => {
    const page = await atom.members(workspace.id, { q: wanted, offset }, options);
    // Devices and services may be members too, and have their own pages.
    const people = page.items.filter(m => m.kind === "human");
    const ids = people.map(p => p.id);
    return { ...page, people, roles: await atom.rolesOf(workspace.id, ids, options) };
  });
  const end = useEnd(members);
  const waiting = useInvites("pending").data?.pages[0]?.total;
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
      actions={
        <>
          <Button onClick={() => setImporting(true)}>
            <FileUp size={16} /> Import
          </Button>
          <Button look="main" onClick={() => setAdding(true)}>
            <CirclePlus size={16} /> Add people
          </Button>
        </>
      }
    >
      <div className="row">
        <Choice
          label="Who"
          value={show}
          options={[
            ["in", "In the workspace"],
            ["invited", waiting ? `Invited (${waiting.toLocaleString()})` : "Invited"],
          ]}
          onChange={setShow}
        />
        {show === "in" && <SearchBox label="Find a person" value={text} onChange={setText} />}
      </div>
      <Problem error={error ?? members.error} />
      {show === "invited" && <Invites />}
      <div className="card" hidden={show !== "in"}>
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
                        <b>{p.name}</b> {p.id === me && <Badge>You</Badge>}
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
      {adding && <AddPeople onClose={() => setAdding(false)} />}
      {importing && (
        <Suspense>
          <ImportPeople onClose={() => setImporting(false)} />
        </Suspense>
      )}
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

const UNSENT = new ApiError(400, "Invited, but the email could not go out. Send it again under “Invited”.");

function AddPeople({ onClose }: { onClose: () => void }) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [way, setWay] = useState<"new" | "mail" | "known">("new");
  const [role, setRole] = useState("viewer");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [emails, setEmails] = useState("");
  const [done, setDone] = useState<number>();
  const [failed, setFailed] = useState<Failure<string>[]>([]);
  const stop = useRef<AbortController>(null);
  const [known, setKnown] = useState<atom.Person>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(name.trim());
  const found = useQuery({
    queryKey: ["assignable", workspace.id, wanted],
    queryFn: ({ signal }) => atom.assignable(workspace.id, wanted, { signal }),
    enabled: way === "known" && wanted.length > 2,
  });
  const people = found.data?.items.filter(p => p.kind === "human") ?? [];
  const mail = readEmails(emails);
  const inviteAll = async () => {
    const watch = new AbortController();
    stop.current = watch;
    setFailed([]);
    setDone(0);
    const invite = (to: string) => atom.invite(workspace.id, to, rolesFrom(role));
    const wrong = await each(mail.good, invite, { tell: setDone, signal: watch.signal });
    setDone(undefined);
    // Atom keeps an invitation whose email could not go out.
    await changed();
    if (watch.signal.aborted) return;
    if (!wrong.length) {
      say(mail.good.length === 1 ? `${mail.good[0]} is invited` : `${mail.good.length} people are invited`);
      return onClose();
    }
    const kept = await atom.invitations(workspace.id, "pending", 0).catch(() => undefined);
    const mails = new Set(kept?.items.map(i => i.invitee_email?.toLowerCase()));
    setFailed(wrong.map(f => (mails.has(f.item.toLowerCase()) ? { ...f, error: UNSENT } : f)));
    setEmails(wrong.map(f => f.item).join("\n"));
    setBusy(false);
  };
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    if (way === "mail") return inviteAll();
    try {
      if (way === "known") {
        if (known) await atom.addMember(workspace.id, known.id, rolesFrom(role));
      } else await addPerson(workspace.id, { name: name.trim(), password, roles: rolesFrom(role) });
      await changed();
      say(`${known?.name ?? name.trim()} is in ${workspace.name}`);
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Add people"
      onClose={() => {
        stop.current?.abort();
        onClose();
      }}
    >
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
          <Field
            label="Emails"
            hint="One, or several with commas or lines between them. They get a link to join, and make an account if they have none."
            wrong={mail.wrong.length ? `No email address: ${mail.wrong.slice(0, 5).join(", ")}` : undefined}
          >
            {p => (
              <textarea
                {...p}
                className="input"
                rows={4}
                required
                autoComplete="off"
                spellCheck={false}
                value={emails}
                onChange={e => setEmails(e.target.value)}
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
              hint="At least 8 characters. Give it to them yourself; they can change it under “Your account”."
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
          <Field label="Name" hint="Of a person who has an account here: three letters of it, or more.">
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
                {wanted.length > 2 && !found.isPending && (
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
        {failed.length > 0 && <Failures of={failed} name={to => to} />}
        {done !== undefined && mail.good.length > 1 && <Progress done={done} of={mail.good.length} />}
        <Problem error={error ?? found.error} />
        <div className="row end">
          <Button
            onClick={() => {
              stop.current?.abort();
              onClose();
            }}
          >
            {done === undefined ? "Cancel" : "Stop"}
          </Button>
          <Button
            type="submit"
            look="main"
            busy={busy}
            disabled={way === "mail" ? !mail.good.length || mail.wrong.length > 0 : way === "known" && !known}
          >
            {way !== "mail"
              ? "Add"
              : mail.good.length > 1
                ? `Invite ${several(mail.good.length, ["person", "people"])}`
                : "Invite"}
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
      title="Teams"
      actions={
        is("admin") && (
          <To className={buttonClass({ look: "main" })} to="/new-team" data-action="create">
            <CirclePlus size={16} /> New team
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
