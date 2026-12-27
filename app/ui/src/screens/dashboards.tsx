// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useQueryClient } from "@tanstack/react-query";
import {
  CirclePlus,
  CopyPlus,
  Download,
  Ellipsis,
  Expand,
  FileUp,
  Pencil,
  Printer,
  RefreshCw,
  SquarePen,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { ApiError, explain } from "../api/client";
import type { Range } from "../api/messages";
import { To, useApp, useChanged, useGo, useMay, useRecord } from "../lib/app";
import { download } from "../lib/csv";
import { readFile, written } from "../lib/dashfile";
import { room } from "../lib/grid";
import { rangeOf, SPAN_OPTIONS, type Span } from "../lib/messages";
import {
  type Begins,
  beginsOf,
  layoutWith,
  placed,
  SIZES,
  sourcesOf,
  type Widget,
  widgetsOf,
} from "../lib/widgets";
import { Canvas } from "../ui/canvas";
import { common, type FormField, RecordForm } from "../ui/form";
import {
  Ago,
  Badge,
  Button,
  buttonClass,
  Card,
  Choice,
  Confirm,
  Empty,
  Menu,
  Problem,
  Tags,
  useToast,
} from "../ui/kit";
import { type Column, RecordList } from "../ui/list";
import { DashboardLink } from "../ui/preview";
import { OwnRange } from "../ui/range";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { WidgetDialog } from "../ui/widget-form";
import { titleOf, useNamed, WidgetView } from "../ui/widgets";

type Row = atom.Row<"Dashboard">;

/** Whoever made it: “You”, or in a sentence “you”. */
function useOwner() {
  const { me } = useApp();
  return (d: Row) => (d.owner === me ? "you" : String(d["owner.name"] ?? "somebody else"));
}
const alone = (who: string) => (who === "you" ? "You" : who === "somebody else" ? "Somebody else" : who);

const Shared = ({ of }: { of?: boolean | null }) => <Badge>{of ? "Whole workspace" : "Private"}</Badge>;

export function Dashboards() {
  const { me } = useApp();
  const owner = useOwner();
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const [leaves, setLeaves] = useState<Row>();
  const columns: Column<Row>[] = [
    { field: "name", title: "Name", sort: true, show: d => d.name },
    { field: "owner", title: "Made by", show: d => alone(owner(d)) },
    { field: "shared", title: "Open to", extra: true, show: d => <Shared of={d.shared} /> },
    {
      field: "description",
      title: "Description",
      extra: true,
      show: d => <div className="clip">{d.description}</div>,
    },
    { field: "tags", title: "Tags", extra: true, show: d => <Tags of={d.tags} /> },
    {
      field: "updatedAt",
      title: "Changed",
      sort: true,
      show: d => <Ago at={d.updatedAt && d.updatedAt * 1000} />,
    },
  ];
  return (
    <Screen
      id="dashboards"
      title="Dashboards"
      actions={
        <>
          <FromFile />
          <To className={buttonClass({ look: "main" })} to="/new-dashboard" data-action="create">
            <CirclePlus size={16} /> New dashboard
          </To>
        </>
      }
    >
      <RecordList
        model="Dashboard"
        columns={columns}
        joins={["owner"]}
        path={d => `/dashboard/${d.id}`}
        search="Find by name or tag"
        filters={whose === "mine" ? [{ field: "owner", op: "eq", value: me }] : []}
        controls={
          <Choice
            label="Whose"
            value={whose}
            options={[
              ["all", "All"],
              ["mine", "Mine"],
            ]}
            onChange={setWhose}
          />
        }
        card={d => (
          <>
            <DashboardLink of={d} />
            <footer>
              {/* An owner may do all of it. What others may is on its page. */}
              {d.owner === me && (
                <>
                  <Button
                    look="quiet"
                    icon
                    aria-label="Delete"
                    title="Delete"
                    data-action="delete"
                    onClick={() => setLeaves(d)}
                  >
                    <Trash2 size={16} />
                  </Button>
                  <To
                    className={buttonClass({ look: "quiet", icon: true })}
                    to={`/dashboard/${d.id}?edit=1`}
                    aria-label="Edit"
                    title="Edit"
                    data-action="update"
                  >
                    <SquarePen size={16} />
                  </To>
                </>
              )}
              <span className="soft cut" data-field="owner">
                By {owner(d)}
              </span>
              <span className="grow" />
              <span data-field="shared">
                <Shared of={d.shared} />
              </span>
            </footer>
          </>
        )}
        empty={
          <Empty title="No dashboards yet">
            <p>Put the charts that you look at every day on one page, and share it with others.</p>
          </Empty>
        }
      />
      {leaves && <Delete dashboard={leaves} onClose={() => setLeaves(undefined)} />}
    </Screen>
  );
}

/** Makes a new dashboard with these charts, and opens it to change it. */
function useMake() {
  const { workspace, me } = useApp();
  const go = useGo();
  const changed = useChanged();
  return async (
    about: { name: string; description?: string | null; tags?: string | null },
    layout: object,
  ) => {
    const { id } = await atom.create(workspace.id, "Dashboard", { ...about, owner: me, layout });
    await changed();
    go(`/dashboard/${id}?edit=1`);
  };
}

/** Makes one of a file that was saved here, or in the UI before this one. */
function FromFile() {
  const make = useMake();
  const say = useToast();
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const read = async (file: File) => {
    setBusy(true);
    try {
      const { widgets, left, ...about } = readFile(await file.text());
      await make(about, { widgets });
      if (left.length) say(`Without ${left.join(", ")}: there is no such chart here`, true);
    } catch (e) {
      say(e instanceof Error ? e.message : "The file can't be read", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input
        ref={pick}
        type="file"
        accept=".json,application/json"
        aria-label="File of a dashboard"
        hidden
        onChange={e => {
          const [file] = e.target.files ?? [];
          if (file) void read(file);
          e.target.value = "";
        }}
      />
      <Button busy={busy} onClick={() => pick.current?.click()}>
        <FileUp size={16} /> From a file
      </Button>
    </>
  );
}

function Delete({ dashboard: d, onClose }: { dashboard: Row; onClose: () => void }) {
  const { workspace } = useApp();
  const go = useGo();
  const say = useToast();
  const changed = useChanged();
  return (
    <Confirm
      title={`Delete ${d.name}?`}
      act="Delete"
      onClose={onClose}
      onAct={async () => {
        await atom.remove(workspace.id, "Dashboard", d.id, d.revision ?? undefined);
        go("/dashboards");
        await changed();
        say("Deleted");
      }}
    >
      It is gone for everybody it is shared with, too. The messages in its charts stay.
    </Confirm>
  );
}

/** Keeps what is done to the charts as it is done, one change after another. */
function useKept(d: Row | undefined) {
  const { workspace } = useApp();
  const client = useQueryClient();
  const [draft, setDraft] = useState<Widget[]>();
  const [error, setError] = useState<unknown>();
  // What the draft was made of. Read again it may have somebody else's changes, which are not to be lost.
  const base = useRef<{ layout: unknown; revision?: number }>(undefined);
  const next = useRef<Widget[]>(undefined);
  const begins = useRef<Begins>(undefined);
  const busy = useRef(false);
  // Once it is read again with all of it in, the draft has done its work.
  useEffect(() => {
    if (busy.current || error || !base.current || (d?.revision ?? 0) < (base.current.revision ?? 0)) return;
    base.current = undefined;
    setDraft(undefined);
  }, [d, error]);

  const keep = async (widgets: Widget[], to?: Begins) => {
    if (!d) return;
    begins.current = { ...begins.current, ...to };
    base.current ??= { layout: d.layout, revision: d.revision ?? undefined };
    next.current = widgets;
    setDraft(widgets);
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    try {
      while (next.current) {
        const { layout, revision }: { layout: unknown; revision?: number } = base.current;
        const now = layoutWith(layout, next.current, begins.current);
        next.current = undefined;
        await atom.update(workspace.id, "Dashboard", d.id, { layout: now }, revision);
        base.current = { layout: now, revision: revision && revision + 1 };
      }
      // Not waited for: what is done meanwhile is to be sent at once.
      void client.invalidateQueries({ predicate: q => q.queryKey.includes("Dashboard") });
    } catch (e) {
      setError(e);
    } finally {
      busy.current = false;
    }
  };
  const conflict = error instanceof ApiError && error.status === 409;
  const again = () => {
    if (!conflict) return void (draft && keep(draft));
    base.current = undefined;
    begins.current = undefined;
    setDraft(undefined);
    setError(undefined);
    void client.invalidateQueries({ predicate: q => q.queryKey.includes("Dashboard") });
  };
  const problem = <Problem error={error} again={again} act={conflict ? "Load it again" : undefined} />;
  return { widgets: draft ?? widgetsOf(d?.layout), keep, problem };
}

const FOLLOW: [number, string][] = [
  [0, "Don't follow"],
  [10_000, "Follow every 10 s"],
  [60_000, "Follow every minute"],
  [300_000, "Follow every 5 min"],
  [1_800_000, "Follow every 30 min"],
];

/** As wide as a page on its side has room for, in the points of a screen. */
const PAPER = 1040;

/** Prints the charts as they stand, in light colours, and no larger than the paper is. */
async function printCanvas(canvas: HTMLElement | null) {
  if (!canvas) return;
  const root = document.documentElement;
  const width = canvas.clientWidth;
  root.dataset.theme = "light";
  root.style.setProperty("--print-width", `${width}px`);
  root.style.setProperty("--print-zoom", String(Math.min(1, PAPER / width)));
  // The charts are drawn again in these colours. What was chosen comes back afterwards.
  await new Promise(done => setTimeout(done, 400));
  print();
}

export function Dashboard() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const owner = useOwner();
  const dashboard = useRecord("Dashboard", id, ["owner"]);
  const { may, ready } = useMay("Dashboard", id);
  const { widgets, keep, problem } = useKept(dashboard.data);
  const make = useMake();
  const say = useToast();
  const channels = useNamed(
    "Channel",
    widgets.flatMap(w => [w.to, ...sourcesOf(w).map(s => s.channel)]),
  );
  const devices = useNamed(
    "Device",
    widgets.flatMap(w => sourcesOf(w).map(s => s.device)),
  );
  const begins = beginsOf(dashboard.data?.layout);
  const [asked, setAsked] = useState<Begins>({});
  const [own, setOwn] = useState<Range>();
  const [now, setNow] = useState(Date.now);
  const span = asked.span ?? begins.span ?? "24h";
  const follow = own ? 0 : (asked.follow ?? begins.follow ?? 0);
  const range = useMemo(() => own ?? rangeOf(span, now), [own, span, now]);
  const [asks, setAsks] = useState<"delete" | "add" | { edit: number } | { take: number }>();
  const canvas = useRef<HTMLElement>(null);
  const editing = params.has("edit") && may("update");
  const boxes = placed(widgets);
  const titles = widgets.map(w => titleOf(w, channels.of(w.channel)?.name));
  const at = typeof asks === "object" ? ("edit" in asks ? asks.edit : asks.take) : -1;
  const chosen = widgets[at];

  // What each chart is about. Made here once: while others are dragged past it, it isn't drawn again.
  const found = widgets.map(w =>
    sourcesOf(w).map(s => ({ channel: channels.of(s.channel), device: devices.of(s.device) })),
  );

  useEffect(() => {
    if (!follow) return;
    const timer = setInterval(() => document.visibilityState === "visible" && setNow(Date.now()), follow);
    return () => clearInterval(timer);
  }, [follow]);

  /** From here on, each has a place of its own. */
  const settled = () => widgets.map(({ width: _, ...w }, i) => ({ ...w, ...boxes[i] }));
  /** Whoever arranges it chooses for everybody. Others look as they like. */
  const begin = (to: Begins) => {
    setAsked({ ...asked, ...to });
    if (editing) void keep(settled(), to);
  };
  const add = (
    <Button look="main" onClick={() => setAsks("add")}>
      <CirclePlus size={16} /> Add chart
    </Button>
  );
  return (
    <Loaded of={dashboard} and={ready}>
      {d => (
        <Screen
          id="dashboard"
          title={d.name ?? "Dashboard"}
          named
          back={["/dashboards", "Dashboards"]}
          actions={
            <>
              {editing && (
                <>
                  {widgets.length > 0 && add}
                  <To className="button" to={`/edit-dashboard/${id}`}>
                    <SquarePen size={16} /> Edit details
                  </To>
                </>
              )}
              {may("update") && (
                <label className="switch" data-action="update" style={{ margin: "0 0.5rem" }}>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={editing}
                    checked={editing}
                    onChange={e => {
                      if (e.target.checked) params.set("edit", "1");
                      else params.delete("edit");
                      setParams(params, { replace: true });
                    }}
                  />
                  Edit mode
                </label>
              )}
              <Button
                look="quiet"
                icon
                aria-label="Load again"
                title="Load again"
                onClick={() => setNow(Date.now())}
              >
                <RefreshCw size={16} />
              </Button>
              <Button
                look="quiet"
                icon
                aria-label="Full screen"
                title="Full screen"
                onClick={() => void canvas.current?.requestFullscreen()}
              >
                <Expand size={16} />
              </Button>
              {may("manage_access") && (
                <ShareButton model="Dashboard" id={id} name={d.name ?? "dashboard"} icon />
              )}
              <span data-action={may("delete") ? "delete" : undefined}>
                <Menu
                  label="More"
                  look={buttonClass({ look: "quiet", icon: true })}
                  button={<Ellipsis size={16} />}
                >
                  <button type="button" onClick={() => void printCanvas(canvas.current)}>
                    <Printer size={14} /> Print, or save as PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const route = (c: string) => channels.of(c)?.route;
                      const serial = (s: string) => devices.of(s)?.external_id;
                      const text = written(d, widgets, route, serial);
                      download(`${d.name ?? "dashboard"}.json`, text, "application/json");
                    }}
                  >
                    <Download size={14} /> Save as a file
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      make(
                        { name: `${d.name}, copy`, description: d.description, tags: d.tags },
                        { ...begins, widgets },
                      ).catch(e => say(explain(e), true))
                    }
                  >
                    <CopyPlus size={14} /> Make a copy
                  </button>
                  {may("delete") && (
                    <button type="button" className="danger" onClick={() => setAsks("delete")}>
                      <Trash2 size={14} /> Delete
                    </button>
                  )}
                </Menu>
              </span>
            </>
          }
        >
          {d.description && <p data-field="description">{d.description}</p>}
          <div className="row soft">
            <Choice<Span | "own">
              label="How far back"
              value={own ? "own" : span}
              options={[...SPAN_OPTIONS, ["own", "From…"]]}
              onChange={s => {
                if (s === "own") return setOwn(range);
                setOwn(undefined);
                setNow(Date.now());
                begin({ span: s });
              }}
            />
            {!own && (
              <select
                className="input"
                style={{ width: "auto" }}
                aria-label="How often to look for new messages"
                value={follow}
                onChange={e => begin({ follow: Number(e.target.value) })}
              >
                {FOLLOW.map(([every, text]) => (
                  <option key={every} value={every}>
                    {text}
                  </option>
                ))}
              </select>
            )}
            {editing && <span>Everybody starts with these.</span>}
            <span className="grow" />
            {d.tags && (
              <span data-field="tags">
                <Tags of={d.tags} strong />
              </span>
            )}
            <span data-field="shared">
              <Shared of={d.shared} />
            </span>
            <span data-field="owner">By {owner(d)}</span>
            {d.updatedAt && (
              <span data-field="updatedAt">
                changed <Ago at={d.updatedAt * 1000} />
              </span>
            )}
          </div>
          {own && <OwnRange of={own} onChange={setOwn} />}
          {problem}
          <div data-field="layout">
            {widgets.length ? (
              channels.ready &&
              devices.ready && (
                <Canvas
                  ref={canvas}
                  boxes={boxes}
                  names={titles}
                  least={i => SIZES[(widgets[i] as Widget).type].least}
                  onChange={
                    editing ? moved => keep(settled().map((w, i) => ({ ...w, ...moved[i] }))) : undefined
                  }
                  over={i => (
                    <>
                      <Button
                        look="quiet"
                        small
                        icon
                        aria-label={`Change ${titles[i]}`}
                        title="Change"
                        onClick={() => setAsks({ edit: i })}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        look="quiet"
                        small
                        icon
                        aria-label={`Take off ${titles[i]}`}
                        title="Take off"
                        onClick={() => setAsks({ take: i })}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </>
                  )}
                >
                  {i => {
                    const w = widgets[i] as Widget;
                    return (
                      <WidgetView
                        widget={w}
                        sources={found[i] ?? []}
                        to={channels.of(w.to)}
                        still={editing}
                        range={range}
                        now={now}
                      />
                    );
                  }}
                </Canvas>
              )
            ) : (
              <div className="canvas" style={{ alignContent: "center" }}>
                <Empty title="Nothing on it yet">{may("update") && add}</Empty>
              </div>
            )}
          </div>
          {asks === "delete" && <Delete dashboard={d} onClose={() => setAsks(undefined)} />}
          {(asks === "add" || (chosen && typeof asks === "object" && "edit" in asks)) && (
            <WidgetDialog
              widget={chosen}
              title={titles[at]}
              channel={widgets.at(-1)?.channel}
              onClose={() => setAsks(undefined)}
              onDone={w => {
                setAsks(undefined);
                const { w: wide, h: high } = SIZES[w.type];
                void keep(
                  chosen ? settled().with(at, w) : [...settled(), { ...w, ...room(boxes, wide, high) }],
                );
              }}
            />
          )}
          {chosen && typeof asks === "object" && "take" in asks && (
            <Confirm
              title={`Take ${titles[at]} off?`}
              act="Take it off"
              onClose={() => setAsks(undefined)}
              onAct={() => keep(settled().toSpliced(at, 1))}
            >
              The chart is gone from this dashboard, for everybody. Its messages stay.
            </Confirm>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

const fields: FormField[] = [
  { ...common.name, placeholder: "Water, north site" },
  common.description,
  common.tags,
];

export function NewDashboard() {
  const { me, workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  return (
    <Screen id="new-dashboard" title="New dashboard" back={["/dashboards", "Dashboards"]} narrow>
      <Card title="About the dashboard">
        <RecordForm
          fields={fields}
          send="Create dashboard"
          action="create"
          back="/dashboards"
          onSend={async values => {
            const { id } = await atom.create(workspace.id, "Dashboard", {
              ...values,
              owner: me,
              layout: { widgets: [] },
            });
            await changed();
            go(`/dashboard/${id}?edit=1`, true);
          }}
        />
      </Card>
    </Screen>
  );
}

export function EditDashboard() {
  const { id = "" } = useParams();
  const { workspace, me, is } = useApp();
  const go = useGo();
  const changed = useChanged();
  const dashboard = useRecord("Dashboard", id);
  return (
    <Loaded of={dashboard}>
      {d => (
        <Screen
          id="edit-dashboard"
          title={`Edit ${d.name}`}
          back={[`/dashboard/${id}`, d.name ?? "Dashboard"]}
          narrow
        >
          <Card title="About the dashboard">
            <RecordForm
              fields={[
                ...fields,
                {
                  name: "shared",
                  label: "Everyone with a role in the workspace can open it",
                  kind: "yes",
                  shown: d.owner === me || is("admin"),
                  hint: "They see only those messages that they may see anyway.",
                },
              ]}
              from={d}
              send="Save"
              action="update"
              back={`/dashboard/${id}`}
              onSend={async values => {
                await atom.update(workspace.id, "Dashboard", id, values, d.revision ?? undefined);
                await changed();
                go(`/dashboard/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}
