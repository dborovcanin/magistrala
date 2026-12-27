// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { CirclePlus, Ellipsis, FileUp, ListTree, Plus, Table2, Trash2 } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { To, useApp, useChanged, useGo, useMay, useParts, useRecord } from "../lib/app";
import { writeEach } from "../lib/batch";
import { areaOf, readArea, withArea, writtenArea } from "../lib/places";
import { Bulk } from "../ui/bulk";
import { common, type FormField, RecordForm, type Values } from "../ui/form";
import { Button, buttonClass, Card, Choice, Confirm, Empty, Menu, Tags, useToast } from "../ui/kit";
import { type Column, RecordList } from "../ui/list";
import { Part } from "../ui/parts";
import { AreaMap } from "../ui/place";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { GroupTree } from "../ui/tree";
import { Times } from "./channels";
import { Extra } from "./devices";

const columns: Column<atom.Row<"Group">>[] = [
  { field: "name", title: "Name", sort: true, show: g => g.name },
  { field: "parent", title: "Inside", show: g => g["parent.name"] as string | undefined },
  {
    field: "description",
    title: "Description",
    extra: true,
    show: g => <div className="clip">{g.description}</div>,
  },
  { field: "tags", title: "Tags", extra: true, show: g => <Tags of={g.tags} /> },
];

const ImportGroups = lazy(async () => ({ default: (await import("./imports")).ImportGroups }));

export function Groups() {
  const { workspace, is } = useApp();
  const [importing, setImporting] = useState(false);
  const [shown, setShown] = useState(() => localStorage.getItem("Group as") ?? "table");
  // A guest may be given a group without the one that it is in.
  const choice = is("viewer") && (
    <Choice
      label="Shown as"
      value={shown}
      options={[
        [
          "table",
          <>
            <Table2 size={16} /> Table
          </>,
        ],
        [
          "tree",
          <>
            <ListTree size={16} /> Tree
          </>,
        ],
      ]}
      onChange={as => {
        localStorage.setItem("Group as", as);
        setShown(as);
      }}
    />
  );
  const tree = choice && shown === "tree";
  return (
    <Screen
      id="groups"
      title="Groups"
      actions={
        is("operator") && (
          <>
            <Button onClick={() => setImporting(true)}>
              <FileUp size={16} /> Import
            </Button>
            <To className={buttonClass({ look: "main" })} to="/new-group" data-action="create">
              <CirclePlus size={16} /> New group
            </To>
          </>
        )
      }
    >
      {tree && (
        <>
          <div className="row">{choice}</div>
          <div className="card in">
            <GroupTree />
          </div>
        </>
      )}
      {!tree && (
        <RecordList
          controls={choice}
          model="Group"
          columns={columns}
          joins={["parent"]}
          path={g => `/group/${g.id}`}
          search="Find by name or tag"
          bulk={
            is("operator")
              ? (rows, done) => (
                  <Bulk
                    rows={rows}
                    what={["group", "groups"]}
                    onDone={done}
                    label="Delete"
                    icon={Trash2}
                    did="deleted"
                    danger
                    run={(chosen, watch) =>
                      writeEach(
                        chosen,
                        g => ({ op: "delete", model: "Group", id: g.id }),
                        all => atom.write(workspace.id, all),
                        watch,
                      )
                    }
                  >
                    <p>
                      Whoever the groups were shared with loses what is in them. Their devices and channels
                      stay.
                    </p>
                  </Bulk>
                )
              : undefined
          }
          empty={
            <Empty title="No groups yet">
              <p>
                {is("operator")
                  ? "Put the devices and channels of a site, a building or a customer in a group, and share them all at once."
                  : "Groups that somebody shares with you appear here."}
              </p>
            </Empty>
          }
        />
      )}
      {importing && (
        <Suspense>
          <ImportGroups onClose={() => setImporting(false)} />
        </Suspense>
      )}
    </Screen>
  );
}

export function Group() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const go = useGo();
  const say = useToast();
  const changed = useChanged();
  const [asks, setAsks] = useState(false);
  const group = useRecord("Group", id, ["parent"]);
  const { may, ready } = useMay("Group", id);
  const of = (field: string): atom.Filter[] => [{ field, op: "eq", value: id }];
  const inside = useParts("Group", { filters: of("parent"), sort: { field: "name" } });
  const devices = useParts("GroupDevice", { filters: of("group"), joins: ["device"] });
  const channels = useParts("GroupChannel", { filters: of("group"), joins: ["channel"] });
  const edit = is("operator");
  const area = areaOf(group.data?.metadata);
  return (
    <Loaded of={group} and={ready}>
      {g => (
        <Screen
          id="group"
          title={g.name ?? "Group"}
          named
          back={g["parent.name"] ? [`/group/${g.parent}`, String(g["parent.name"])] : ["/groups", "Groups"]}
          actions={
            <>
              {may("update") && (
                <To className="button" to={`/edit-group/${id}`} data-action="update">
                  Edit
                </To>
              )}
              {may("manage_access") && edit && <ShareButton model="Group" id={id} name={g.name ?? "group"} />}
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
            <div className="stack">
              <Part
                title="Devices"
                model="GroupDevice"
                of={devices}
                items={devices.items?.map(d => ({
                  id: d.device ?? d.id,
                  name: String(d["device.name"] ?? "A device you can't see"),
                  to: d["device.name"] ? `/device/${d.device}` : undefined,
                  beside: <span className="mono soft extra">{d["device.external_id"] as string}</span>,
                }))}
                none="No devices in it yet"
                add={
                  edit
                    ? {
                        kind: "device",
                        label: "Add",
                        on: d => atom.setMember(workspace.id, "Device", d, "groups", id),
                      }
                    : undefined
                }
                take={
                  edit
                    ? {
                        label: "Take out",
                        on: i => atom.setMember(workspace.id, "Device", i.id, "groups", id, true),
                      }
                    : undefined
                }
              />
              <Part
                title="Channels"
                model="GroupChannel"
                of={channels}
                items={channels.items?.map(c => ({
                  id: c.channel ?? c.id,
                  name: String(c["channel.name"] ?? "A channel you can't see"),
                  to: c["channel.name"] ? `/channel/${c.channel}` : undefined,
                }))}
                none="No channels in it yet"
                add={
                  edit
                    ? {
                        kind: "channel",
                        label: "Add",
                        on: c => atom.setMember(workspace.id, "Channel", c, "groups", id),
                      }
                    : undefined
                }
                take={
                  edit
                    ? {
                        label: "Take out",
                        on: i => atom.setMember(workspace.id, "Channel", i.id, "groups", id, true),
                      }
                    : undefined
                }
              />
            </div>
            <div className="stack">
              <Card title="Details">
                <dl className="facts">
                  {g.description && (
                    <>
                      <dt>Description</dt>
                      <dd data-field="description">{g.description}</dd>
                    </>
                  )}
                  {g.parent && (
                    <>
                      <dt>Inside</dt>
                      <dd data-field="parent">
                        {g["parent.name"] ? (
                          <To to={`/group/${g.parent}`}>{String(g["parent.name"])}</To>
                        ) : (
                          "A group you can't see"
                        )}
                      </dd>
                    </>
                  )}
                  {g.tags && (
                    <>
                      <dt>Tags</dt>
                      <dd data-field="tags">
                        <Tags of={g.tags} />
                      </dd>
                    </>
                  )}
                  <Extra value={area ? withArea(g.metadata, undefined) : g.metadata} />
                  <Times of={g} />
                </dl>
                {area && <AreaMap area={area} name={g.name ?? "The group"} />}
              </Card>
              <Part
                title="Groups in it"
                model="Group"
                of={inside}
                items={inside.items?.map(i => ({
                  id: i.id,
                  name: i.name ?? "Group",
                  to: `/group/${i.id}`,
                }))}
                none="None"
                add={
                  edit ? (
                    <To
                      className={buttonClass({ small: true, look: "quiet" })}
                      data-action="create"
                      to={`/new-group?parent=${id}`}
                    >
                      <Plus size={14} /> New
                    </To>
                  ) : undefined
                }
              />
            </div>
          </div>
          {asks && (
            <Confirm
              title={`Delete ${g.name}?`}
              act="Delete"
              onClose={() => setAsks(false)}
              onAct={async () => {
                await atom.remove(workspace.id, "Group", id);
                go(g.parent ? `/group/${g.parent}` : "/groups");
                await changed();
                say("Deleted");
              }}
            >
              Whoever the group was shared with loses what is in it. Its devices and channels stay.
            </Confirm>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

const fields: FormField[] = [
  { ...common.name, placeholder: "North site" },
  common.description,
  common.tags,
  {
    name: "area",
    label: "Area",
    kind: "area",
    hint: "Press on the map for each corner. Dashboards draw it, with the devices of the group.",
  },
  common.metadata,
];

function asDrawn(metadata: unknown): Values {
  const area = areaOf(metadata);
  return area ? { area: writtenArea(area), metadata: withArea(metadata, undefined) } : { metadata };
}

/** The area is kept in the extra data, but has a field of its own. */
function withDrawn({ area, ...values }: Values, before?: unknown): Values {
  if (area === undefined && !("metadata" in values)) return values;
  const own = "metadata" in values ? values.metadata : before;
  const now = area === undefined ? areaOf(before) : readArea(String(area ?? ""));
  return { ...values, metadata: now || area !== undefined ? withArea(own, now) : own };
}

export function NewGroup() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const parent = useSearchParams()[0].get("parent") ?? undefined;
  const inside = useRecord("Group", parent);
  return (
    <Loaded
      of={
        inside.fetchStatus === "idle" && !parent ? ({ ...inside, data: null, error: null } as never) : inside
      }
    >
      {(p: atom.Row<"Group"> | null) => (
        <Screen
          id="new-group"
          title="New group"
          back={p ? [`/group/${p.id}`, p.name ?? "Group"] : ["/groups", "Groups"]}
          narrow
        >
          <Card title="About the group">
            <RecordForm
              fields={[
                ...fields.slice(0, 1),
                {
                  name: "parent",
                  label: "Inside",
                  kind: "group",
                  placeholder: "Find a group",
                  hint: "Whoever the outer group is shared with sees this one too.",
                },
                ...fields.slice(1),
              ]}
              from={{ parent: p && { id: p.id, name: p.name } }}
              send="Create group"
              action="create"
              back={p ? `/group/${p.id}` : "/groups"}
              onSend={async values => {
                const { id } = await atom.create(workspace.id, "Group", withDrawn(values));
                await changed();
                go(`/group/${id}`, true);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

export function EditGroup() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const go = useGo();
  const changed = useChanged();
  const group = useRecord("Group", id, ["parent"]);
  return (
    <Loaded of={group}>
      {g => (
        <Screen id="edit-group" title={`Edit ${g.name}`} back={[`/group/${id}`, g.name ?? "Group"]} narrow>
          <Card title="About the group">
            <RecordForm
              fields={[
                ...fields.slice(0, 1),
                {
                  name: "parent",
                  label: "Inside",
                  kind: "group",
                  placeholder: "Find a group",
                  hint: "Whoever the outer group is shared with sees this one, and what is in it. Empty: in no other.",
                  without: [id],
                  // Moving it shares it with others, so a guest who may edit it can't.
                  shown: is("operator"),
                },
                ...fields.slice(1),
              ]}
              from={{
                ...g,
                ...asDrawn(g.metadata),
                parent: g.parent && { id: g.parent, name: g["parent.name"] ?? "A group you can't see" },
              }}
              send="Save"
              action="update"
              back={`/group/${id}`}
              onSend={async values => {
                await atom.update(workspace.id, "Group", id, withDrawn(values, g.metadata));
                await changed();
                go(`/group/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}
