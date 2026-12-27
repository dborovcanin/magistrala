// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A workspace's own settings, and for whoever runs the installation, all
// workspaces there are.

import { CirclePlus, Ellipsis, Pencil, ShieldBan, Snowflake, Trash2 } from "lucide-react";
import { useState } from "react";
import * as atom from "../api/atom";
import { useApp, useChanged, useMay, useOffsets } from "../lib/app";
import { roleName } from "../lib/roles";
import { RecordForm } from "../ui/form";
import {
  Ago,
  Button,
  Card,
  Confirm,
  CopyButton,
  Dialog,
  Empty,
  Menu,
  Problem,
  State,
  useToast,
} from "../ui/kit";
import { type Column, Heading, SearchBox, useEnd, usePaused } from "../ui/list";
import { Screen } from "../ui/screen";
import { NewWorkspace } from "./start";

const fields = [
  { name: "name", label: "Name", required: true, most: 254 },
  {
    name: "alias",
    label: "Short name",
    placeholder: "riverside",
    most: 63,
    hint: "Its devices may write it in topics in place of the workspace's long id. Those that do must be told when it changes.",
    check: (v: unknown) =>
      /^[a-z0-9]+(-+[a-z0-9]+)*$/i.test(String(v).trim())
        ? undefined
        : "Letters and digits, with dashes between them",
  },
];

/** `onDone`: after saving, and when they would rather not. */
function About({ of, onDone }: { of: atom.Workspace; onDone?: () => void }) {
  const changed = useChanged();
  const say = useToast();
  return (
    <RecordForm
      fields={fields}
      from={{ name: of.name, alias: of.alias }}
      send="Save"
      action="update"
      back={onDone ?? "/home"}
      onSend={async values => {
        await atom.updateWorkspace(of.id, values);
        await changed();
        say("Saved");
        onDone?.();
      }}
    />
  );
}

export function WorkspaceSettings() {
  const { workspace } = useApp();
  const { may, ready } = useMay("Workspace", workspace.id);
  const { id, name, alias, created_at } = workspace;
  return (
    <Screen id="workspace" title="Workspace settings">
      <div className="split">
        <Card title="About the workspace">
          {ready && !may("update") ? (
            <p>{name}</p>
          ) : (
            // What was saved is what the form begins with.
            <About key={`${name} ${alias}`} of={workspace} />
          )}
        </Card>
        <Card title="For devices and programs">
          <dl className="facts">
            <dt>Id</dt>
            <dd className="row">
              <code className="grow">{id}</code>
              <CopyButton text={id} what="the id" />
            </dd>
            <dt>Topics</dt>
            <dd>
              <code>
                m/{alias ?? id}/c/{"<channel>"}
              </code>
            </dd>
            {created_at && (
              <>
                <dt>Made</dt>
                <dd>
                  <Ago at={Date.parse(created_at)} />
                </dd>
              </>
            )}
          </dl>
        </Card>
      </div>
    </Screen>
  );
}

type Status = "" | "active" | "inactive" | "frozen" | "deleted";
const STATES: [Status, string][] = [
  ["", "Any state"],
  ["active", "Active"],
  ["inactive", "Disabled"],
  ["frozen", "Frozen"],
  ["deleted", "Deleted"],
];
type Row = atom.Workspace & { roles: string[] };
const columns: Column<Row>[] = [
  {
    field: "name",
    title: "Name",
    sort: true,
    show: w => (
      <>
        <b>{w.name}</b> {w.alias && <span className="soft">{w.alias}</span>}
      </>
    ),
  },
  {
    field: "role",
    title: "You are",
    extra: true,
    show: w => (w.roles.length ? roleName(w.roles) : <span className="soft">Not in it</span>),
  },
  { field: "status", title: "State", sort: true, show: w => <State of={w.status} /> },
  {
    field: "created_at",
    title: "Made",
    sort: true,
    extra: true,
    show: w => <Ago at={w.created_at ? Date.parse(w.created_at) : null} />,
  },
];

type What = "edit" | "join" | "inactive" | "frozen" | "delete";

export function Workspaces() {
  const { switchTo, bound } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [text, setText] = useState("");
  const [state, setState] = useState<Status>("");
  const [sort, setSort] = useState<{ field: string; desc?: boolean }>({ field: "name" });
  const [asks, setAsks] = useState<{ of: atom.Workspace; what: What }>();
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(text.trim());
  const found = useOffsets(["all-workspaces", wanted, state, sort], async (offset, options) => {
    const which = state === "deleted" ? { deleted: "deleted" } : { status: state };
    const by = { order: sort.field, dir: sort.desc ? "desc" : "asc" };
    const page = await atom.workspaces({ q: wanted, ...which, ...by, limit: 50, offset }, options);
    const roles = await atom.myRolesIn(
      page.items.map(w => w.id),
      options,
    );
    return { ...page, items: page.items.map((w): Row => ({ ...w, roles: roles.get(w.id) ?? [] })) };
  });
  const end = useEnd(found);
  const rows = found.data?.pages.flatMap(p => p.items) ?? [];
  const total = found.data?.pages.at(-1)?.total ?? 0;
  const close = () => setAsks(undefined);
  /** For dialogs, which show themselves what went wrong. */
  const then = async (run: () => Promise<unknown>, done: string) => {
    await run();
    await changed();
    say(done);
  };
  const act = async (run: () => Promise<unknown>, done: string) => {
    setError(undefined);
    await then(run, done).catch(setError);
  };
  const at = asks?.of;
  return (
    <Screen
      id="workspaces"
      title="All workspaces"
      actions={
        !bound && (
          <Button look="main" onClick={() => setMaking(true)}>
            <CirclePlus size={16} /> New workspace
          </Button>
        )
      }
    >
      <div className="row">
        <SearchBox label="Find by name or short name" value={text} onChange={setText} />
        <select
          className="input narrower"
          aria-label="State"
          value={state}
          onChange={e => setState(e.target.value as Status)}
        >
          {STATES.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Problem error={error} />
      <Problem error={found.error} again={() => void found.refetch()} />
      <div className="card" aria-busy={found.isFetching}>
        {found.isPending ? (
          <div className="in">
            <span className="wait" />
          </div>
        ) : rows.length ? (
          <div className="table" style={{ overflow: "visible" }}>
            <table>
              <thead>
                <tr>
                  {columns.map(c => (
                    <Heading key={c.field} of={c} sort={sort} onSort={setSort} />
                  ))}
                  <th>
                    <span className="gone">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(w => (
                  <tr key={w.id}>
                    {columns.map(c => (
                      <td key={c.field} className={c.extra ? "extra" : ""}>
                        {c.show(w)}
                      </td>
                    ))}
                    <td>
                      <div className="row end" style={{ flexWrap: "nowrap" }}>
                        {w.status === "deleted" ? (
                          <Button
                            small
                            onClick={() => act(() => atom.setWorkspace(w.id, "restore"), `${w.name} is back`)}
                          >
                            Restore
                          </Button>
                        ) : (
                          <>
                            {w.status === "active" ? (
                              (!bound || w.roles.length > 0) && (
                                <Button
                                  small
                                  aria-label={`Open ${w.name}`}
                                  onClick={() =>
                                    w.roles.length ? switchTo(w.id) : setAsks({ of: w, what: "join" })
                                  }
                                >
                                  Open
                                </Button>
                              )
                            ) : (
                              <Button
                                small
                                aria-label={`Enable ${w.name}`}
                                onClick={() =>
                                  act(() => atom.setWorkspace(w.id, "enable"), `${w.name} is enabled`)
                                }
                              >
                                Enable
                              </Button>
                            )}
                            <Menu label={`More for ${w.name}`} button={<Ellipsis size={16} />}>
                              <button type="button" onClick={() => setAsks({ of: w, what: "edit" })}>
                                <Pencil size={14} /> Edit
                              </button>
                              {w.status !== "inactive" && (
                                <button type="button" onClick={() => setAsks({ of: w, what: "inactive" })}>
                                  <ShieldBan size={14} /> Disable
                                </button>
                              )}
                              {w.status !== "frozen" && (
                                <button type="button" onClick={() => setAsks({ of: w, what: "frozen" })}>
                                  <Snowflake size={14} /> Freeze
                                </button>
                              )}
                              <button
                                type="button"
                                className="danger"
                                onClick={() => setAsks({ of: w, what: "delete" })}
                              >
                                <Trash2 size={14} /> Delete
                              </button>
                            </Menu>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !found.error && <Empty title={wanted || state ? "Nothing matches" : "No workspaces yet"} />
        )}
        {rows.length > 0 && (
          <div className="more" ref={end}>
            <span className="num">
              {rows.length < total
                ? `${rows.length.toLocaleString()} of ${total.toLocaleString()}`
                : `${rows.length.toLocaleString()} in all`}
            </span>
            {found.isFetchingNextPage && <span>Loading more…</span>}
          </div>
        )}
      </div>
      {making && <NewWorkspace onClose={() => setMaking(false)} onMade={switchTo} />}
      {at && asks?.what === "edit" && (
        <Dialog title={`Edit ${at.name}`} onClose={close}>
          <About of={at} onDone={close} />
        </Dialog>
      )}
      {at && asks?.what === "join" && <Join of={at} onClose={close} onIn={() => switchTo(at.id)} />}
      {at && asks?.what === "inactive" && (
        <Confirm
          title={`Disable ${at.name}?`}
          act="Disable"
          onClose={close}
          onAct={() => then(() => atom.setWorkspace(at.id, "disable"), `${at.name} is disabled`)}
        >
          Nobody can work in it, and its own people and devices can't sign in, until you enable it again.
          Nothing is deleted.
        </Confirm>
      )}
      {at && asks?.what === "frozen" && (
        <Confirm
          title={`Freeze ${at.name}?`}
          act="Freeze"
          onClose={close}
          onAct={() => then(() => atom.setWorkspace(at.id, "freeze"), `${at.name} is frozen`)}
        >
          It is closed as a disabled one is, and shown as frozen: for one that is only on hold, such as while
          a bill is open. You can enable it again.
        </Confirm>
      )}
      {at && asks?.what === "delete" && (
        <Confirm
          title={`Delete ${at.name}?`}
          act="Delete"
          onClose={close}
          onAct={() => then(() => atom.deleteWorkspace(at.id), `${at.name} is deleted`)}
        >
          Its own people and devices can no longer sign in, and everything in it is gone for everybody. You
          find it under “Deleted”, and can restore it until deleted ones are cleared away.
        </Confirm>
      )}
    </Screen>
  );
}

function Join({ of, onIn, onClose }: { of: atom.Workspace; onIn: () => void; onClose: () => void }) {
  const { me } = useApp();
  const changed = useChanged();
  return (
    <Confirm
      title={`Join ${of.name}?`}
      act="Join as an admin"
      calm
      onClose={onClose}
      onAct={async () => {
        await atom.addMember(of.id, me, ["admin"]);
        await changed();
        onIn();
      }}
    >
      You have no role in it, so you would see next to nothing. As an admin you see and change everything in
      it, and its people see you among them.
    </Confirm>
  );
}
