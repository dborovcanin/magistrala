// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Everybody who has an account, in whichever workspace, for whoever runs the
// installation.

import { useQuery } from "@tanstack/react-query";
import {
  CirclePlus,
  Crown,
  Ellipsis,
  FileUp,
  KeyRound,
  Mail,
  Pencil,
  ShieldBan,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import * as atom from "../api/atom";
import { useApp, useChanged, useOffsets } from "../lib/app";
import { addPerson } from "../lib/people";
import { roleName } from "../lib/roles";
import { Asks } from "../ui/asks";
import { Ago, Badge, Button, Confirm, Empty, Menu, Problem, State, useToast } from "../ui/kit";
import { type Column, Heading, SearchBox, useEnd, usePaused } from "../ui/list";
import { Screen } from "../ui/screen";

const ImportPeople = lazy(async () => ({ default: (await import("./imports")).ImportPeople }));

type Status = "" | "active" | "inactive" | "suspended" | "deleted";
const STATES: [Status, string][] = [
  ["", "Any state"],
  ["active", "Active"],
  ["inactive", "Disabled"],
  ["suspended", "Suspended"],
  ["deleted", "Deleted"],
];

/** The workspaces somebody is in, by name. */
function In({ id }: { id: string }) {
  const one = useQuery({
    queryKey: ["workspace", id],
    queryFn: ({ signal }) => atom.workspace(id, { signal }),
    staleTime: 5 * 60_000,
  });
  return <>{one.data?.name ?? (one.isError ? "A deleted one" : "…")}</>;
}

type Row = atom.Entity & { in?: atom.Memberships; runs: boolean; you: boolean };
const columns: Column<Row>[] = [
  {
    field: "name",
    title: "Name",
    sort: true,
    show: p => (
      <>
        <b>{p.name}</b> {p.you && <Badge>You</Badge>} {p.runs && <Badge warn>Runs the installation</Badge>}
      </>
    ),
  },
  {
    field: "workspaces",
    title: "Workspaces",
    extra: true,
    show: p =>
      p.in?.items.length ? (
        <>
          {p.in.items.map(m => (
            <div key={m.tenantId}>
              <In id={m.tenantId} /> <span className="soft">{roleName(m.roles)}</span>
            </div>
          ))}
          {p.in.total > p.in.items.length && (
            <span className="soft">and {(p.in.total - p.in.items.length).toLocaleString()} more</span>
          )}
        </>
      ) : (
        <span className="soft">None</span>
      ),
  },
  {
    field: "status",
    title: "State",
    sort: true,
    show: p => <State of={p.deleted_at ? "deleted" : p.status} />,
  },
  {
    field: "created_at",
    title: "Made",
    sort: true,
    extra: true,
    show: p => <Ago at={p.created_at ? Date.parse(p.created_at) : null} />,
  },
];

type What = "name" | "email" | "password" | "runs" | "disable" | "delete";

export function Accounts() {
  const { me } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [text, setText] = useState("");
  const [state, setState] = useState<Status>("");
  const [sort, setSort] = useState<{ field: string; desc?: boolean }>({ field: "name" });
  const [asks, setAsks] = useState<{ of: Row; what: What }>();
  const [making, setMaking] = useState<"one" | "many">();
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(text.trim());
  const runners = useQuery({
    queryKey: ["platform-admins"],
    queryFn: ({ signal }) => atom.platformAdmins({ signal }),
  });
  const found = useOffsets(["accounts", wanted, state, sort], async (offset, options) => {
    const which = state === "deleted" ? { deleted: "deleted" } : { status: state };
    const by = { order: sort.field, dir: sort.desc ? "desc" : "asc" };
    const page = await atom.accounts({ q: wanted, ...which, ...by, limit: 50, offset }, options);
    const places = await atom.workspacesOf(
      page.items.map(p => p.id),
      options,
    );
    return { ...page, places };
  });
  const end = useEnd(found);
  const rows =
    found.data?.pages.flatMap(page =>
      page.items.map(
        (p): Row => ({
          ...p,
          in: page.places.get(p.id),
          runs: runners.data?.includes(p.id) ?? false,
          you: p.id === me,
        }),
      ),
    ) ?? [];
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
      id="accounts"
      title="All accounts"
      actions={
        <>
          <Button onClick={() => setMaking("many")}>
            <FileUp size={16} /> Import
          </Button>
          <Button look="main" onClick={() => setMaking("one")}>
            <CirclePlus size={16} /> New account
          </Button>
        </>
      }
    >
      <div className="row">
        <SearchBox label="Find by name" value={text} onChange={setText} />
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
                {rows.map(p => (
                  <tr key={p.id}>
                    {columns.map(c => (
                      <td key={c.field} className={c.extra ? "extra" : ""}>
                        {c.show(p)}
                      </td>
                    ))}
                    <td className="right">
                      {p.deleted_at ? (
                        <Button
                          small
                          onClick={() => act(() => atom.restoreEntity(p.id), `${p.name} is back`)}
                        >
                          Restore
                        </Button>
                      ) : (
                        // Their own account is on a page of its own.
                        !p.you && (
                          <Menu label={`More for ${p.name}`} button={<Ellipsis size={16} />}>
                            <button type="button" onClick={() => setAsks({ of: p, what: "name" })}>
                              <Pencil size={14} /> Change the name
                            </button>
                            <button type="button" onClick={() => setAsks({ of: p, what: "email" })}>
                              <Mail size={14} /> Change the email
                            </button>
                            <button type="button" onClick={() => setAsks({ of: p, what: "password" })}>
                              <KeyRound size={14} /> Set a new password
                            </button>
                            <button type="button" onClick={() => setAsks({ of: p, what: "runs" })}>
                              <Crown size={14} />{" "}
                              {p.runs
                                ? "Stop them running the installation"
                                : "Let them run the installation"}
                            </button>
                            {p.status === "active" ? (
                              <button type="button" onClick={() => setAsks({ of: p, what: "disable" })}>
                                <ShieldBan size={14} /> Disable
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => act(() => atom.setEnabled(p.id, true), `${p.name} is enabled`)}
                              >
                                <ShieldCheck size={14} /> Enable
                              </button>
                            )}
                            <button
                              type="button"
                              className="danger"
                              onClick={() => setAsks({ of: p, what: "delete" })}
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          </Menu>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !found.error && <Empty title={wanted || state ? "Nobody matches" : "Nobody yet"} />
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
      {making === "many" && (
        <Suspense>
          <ImportPeople everywhere onClose={() => setMaking(undefined)} />
        </Suspense>
      )}
      {making === "one" && (
        <Asks
          title="New account"
          act="Make the account"
          about="It belongs to no workspace: admins can add it to theirs, by its name."
          fields={[
            { name: "name", label: "Name", hint: "They sign in with it, so nobody else can have the same." },
            {
              name: "email",
              label: "Email (optional)",
              type: "email",
              open: true,
              hint: "To sign in with, and to get a new password by. A link is sent to it, which they open first.",
            },
            {
              name: "password",
              label: "First password",
              type: "password",
              fill: "new-password",
              least: 8,
              hint: "At least 8 characters. Give it to them yourself; they can change it under “Your account”.",
            },
          ]}
          onClose={() => setMaking(undefined)}
          onSend={({ name = "", email = "", password = "" }) =>
            then(
              () => addPerson(undefined, { name: name.trim(), email: email.trim(), password, roles: [] }),
              `${name.trim()} has an account`,
            )
          }
        />
      )}
      {at && asks?.what === "name" && (
        <Asks
          title={`Change the name of ${at.name}`}
          act="Save"
          fields={[
            { name: "name", label: "Name", start: at.name, hint: "They sign in with it from then on." },
          ]}
          onClose={close}
          onSend={({ name = "" }) => then(() => atom.updateEntity(at.id, { name: name.trim() }), "Saved")}
        />
      )}
      {at && asks?.what === "email" && (
        <Asks
          title={`Change the email of ${at.name}`}
          act="Save"
          about="It takes the place of the one they have. A link is sent to it, which they open before they sign in again."
          fields={[{ name: "email", label: "New email", type: "email" }]}
          onClose={close}
          onSend={({ email = "" }) =>
            then(async () => {
              await atom.updateEntity(at.id, { attributes: { email: email.trim() } });
              await atom.resendVerification(email.trim());
            }, `A link is on its way to ${email.trim()}`)
          }
        />
      )}
      {at && asks?.what === "password" && (
        <Asks
          title={`A new password for ${at.name}`}
          act="Set it"
          about="The one they have stops working. Give them the new one yourself."
          fields={[
            {
              name: "password",
              label: "New password",
              type: "password",
              fill: "new-password",
              least: 8,
              hint: "At least 8 characters.",
            },
          ]}
          onClose={close}
          onSend={({ password = "" }) =>
            then(() => atom.setPassword(at.id, password), `${at.name} has a new password`)
          }
        />
      )}
      {at && asks?.what === "runs" && (
        <Confirm
          title={
            at.runs ? `Stop ${at.name} running the installation?` : `Let ${at.name} run the installation?`
          }
          act={at.runs ? "Stop" : "Let them"}
          onClose={close}
          onAct={() =>
            then(
              () => atom.setPlatformAdmin(at.id, !at.runs),
              at.runs
                ? `${at.name} no longer runs the installation`
                : `${at.name} runs the installation, too`,
            )
          }
        >
          {at.runs
            ? "They keep their account, and their roles in workspaces."
            : "They can do all that you can here: with every workspace and every account, yours included."}
        </Confirm>
      )}
      {at && asks?.what === "disable" && (
        <Confirm
          title={`Disable ${at.name}?`}
          act="Disable"
          onClose={close}
          onAct={() => then(() => atom.setEnabled(at.id, false), `${at.name} is disabled`)}
        >
          They are signed out, and can't sign in until you enable the account again. Their roles stay.
        </Confirm>
      )}
      {at && asks?.what === "delete" && (
        <Confirm
          title={`Delete the account of ${at.name}?`}
          act="Delete"
          onClose={close}
          onAct={() => then(() => atom.deleteEntity(at.id), `The account of ${at.name} is deleted`)}
        >
          They are signed out of every workspace and can't sign in again. You find the account under
          “Deleted”, and can restore it until deleted ones are cleared away.
        </Confirm>
      )}
    </Screen>
  );
}
