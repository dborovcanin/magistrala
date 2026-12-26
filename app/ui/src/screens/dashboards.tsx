// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { CirclePlus, Ellipsis, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import * as atom from "../api/atom";
import { To, useApp, useChanged, useGo, useMay, useRecord } from "../lib/app";
import { LIVE, SPAN_OPTIONS, type Span } from "../lib/messages";
import { type Widget, widgetsOf } from "../lib/widgets";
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
  Tags,
  useToast,
} from "../ui/kit";
import { type Column, RecordList } from "../ui/list";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { useChannels, WidgetEditor, WidgetView } from "../ui/widgets";

function useOwner() {
  const { me } = useApp();
  return (d: atom.Row<"Dashboard">) => (d.owner === me ? "You" : String(d["owner.name"] ?? "Somebody else"));
}

const Shared = ({ of }: { of?: boolean | null }) =>
  of ? <Badge>Whole workspace</Badge> : <span className="soft">Not everyone</span>;

export function Dashboards() {
  const { me } = useApp();
  const owner = useOwner();
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const columns: Column<atom.Row<"Dashboard">>[] = [
    { field: "name", title: "Name", sort: true, show: d => d.name },
    { field: "owner", title: "Made by", show: owner },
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
        <To className={buttonClass({ look: "main" })} to="/new-dashboard" data-action="create">
          <CirclePlus size={16} /> New dashboard
        </To>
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
        empty={
          <Empty title="No dashboards yet">
            <p>Put the charts that you look at every day on one page, and share it with others.</p>
          </Empty>
        }
      />
    </Screen>
  );
}

export function Dashboard() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const say = useToast();
  const changed = useChanged();
  const owner = useOwner();
  const dashboard = useRecord("Dashboard", id, ["owner"]);
  const { may, ready } = useMay("Dashboard", id);
  const widgets = widgetsOf(dashboard.data?.layout);
  const channels = useChannels(widgets.map(w => w.channel));
  const [span, setSpan] = useState<Span>("24h");
  const [now, setNow] = useState(Date.now);
  const [live, setLive] = useState(false);
  const [asks, setAsks] = useState(false);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => document.visibilityState === "visible" && setNow(Date.now()), LIVE);
    return () => clearInterval(timer);
  }, [live]);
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
              {may("update") && (
                <To className="button" to={`/edit-dashboard/${id}`} data-action="update">
                  Edit
                </To>
              )}
              {may("manage_access") && <ShareButton model="Dashboard" id={id} name={d.name ?? "dashboard"} />}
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
          {d.description && <p data-field="description">{d.description}</p>}
          <div className="row soft">
            <Choice
              label="How far back"
              value={span}
              options={SPAN_OPTIONS}
              onChange={s => {
                setSpan(s);
                setNow(Date.now());
              }}
            />
            <label className="check">
              <input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} /> Follow
            </label>
            <Button
              small
              icon
              look="quiet"
              aria-label="Load again"
              title="Load again"
              onClick={() => setNow(Date.now())}
            >
              <RefreshCw size={14} />
            </Button>
            <span className="grow" />
            <Tagged of={d.tags} />
            <span data-field="shared">
              <Shared of={d.shared} />
            </span>
            <span data-field="owner">By {owner(d) === "You" ? "you" : owner(d)}</span>
            {d.updatedAt && (
              <span data-field="updatedAt">
                changed <Ago at={d.updatedAt * 1000} />
              </span>
            )}
          </div>
          <div data-field="layout">
            {widgets.length ? (
              <div className="widgets">
                {channels.ready &&
                  widgets.map((w, i) => (
                    <WidgetView
                      key={i}
                      widget={w}
                      channel={channels.of(w.channel)}
                      span={span}
                      now={now}
                      alone={widgets.length === 1}
                    />
                  ))}
              </div>
            ) : (
              <div className="card">
                <Empty title="Nothing on it yet">
                  {may("update") && (
                    <To className={buttonClass({ look: "main" })} to={`/edit-dashboard/${id}`}>
                      <CirclePlus size={16} /> Add charts
                    </To>
                  )}
                </Empty>
              </div>
            )}
          </div>
          {asks && (
            <Confirm
              title={`Delete ${d.name}?`}
              act="Delete"
              onClose={() => setAsks(false)}
              onAct={async () => {
                await atom.remove(workspace.id, "Dashboard", id, d.revision ?? undefined);
                go("/dashboards");
                await changed();
                say("Deleted");
              }}
            >
              It is gone for everybody it is shared with, too. The messages in its charts stay.
            </Confirm>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

const Tagged = ({ of }: { of?: string | null }) =>
  of ? (
    <span data-field="tags">
      <Tags of={of} />
    </span>
  ) : null;

const fields: FormField[] = [
  { ...common.name, placeholder: "Water, north site" },
  common.description,
  common.tags,
];
const complete = (all: Widget[]) => all.filter(w => w.channel);

export function NewDashboard() {
  const { me, workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const [widgets, setWidgets] = useState<Widget[]>([{ type: "line", channel: "" }]);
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
              layout: { widgets: complete(widgets) },
            });
            await changed();
            go(`/dashboard/${id}`, true);
          }}
        >
          <WidgetEditor value={widgets} onChange={setWidgets} />
        </RecordForm>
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
  const [edited, setEdited] = useState<Widget[]>();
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
                if (edited) values.layout = { ...layoutOf(d.layout), widgets: complete(edited) };
                await atom.update(workspace.id, "Dashboard", id, values, d.revision ?? undefined);
                await changed();
                go(`/dashboard/${id}`);
              }}
            >
              <WidgetEditor value={edited ?? widgetsOf(d.layout)} onChange={setEdited} />
            </RecordForm>
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

/** What else is kept in it, by other programs. */
function layoutOf(value: unknown): object {
  const layout = typeof value === "string" ? JSON.parse(value) : value;
  return layout && typeof layout === "object" && !Array.isArray(layout) ? layout : {};
}
