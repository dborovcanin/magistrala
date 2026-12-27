// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { Boxes, CirclePlus, Ellipsis, FileUp, Power, PowerOff, Trash2 } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useParams } from "react-router";
import * as atom from "../api/atom";
import { explain } from "../api/client";
import { To, useApp, useChanged, useGo, useMay, useParts, useRecord } from "../lib/app";
import { type Watch, writeEach } from "../lib/batch";
import { looksOf, withLooks } from "../lib/looks";
import { Bulk } from "../ui/bulk";
import { common, type FormField, RecordForm } from "../ui/form";
import {
  Ago,
  Button,
  buttonClass,
  Card,
  Confirm,
  CopyButton,
  Empty,
  Field,
  Menu,
  State,
  Tags,
  useToast,
} from "../ui/kit";
import { type Column, RecordList, useStates } from "../ui/list";
import { Part } from "../ui/parts";
import { type Option, Picker } from "../ui/picker";
import { Readings, useLooks } from "../ui/readings";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { Extra } from "./devices";

const columns: Column<atom.Row<"Channel">>[] = [
  { field: "name", title: "Name", sort: true, show: c => c.name },
  { field: "route", title: "Route", sort: true, show: c => <span className="mono">{c.route}</span> },
  {
    field: "description",
    title: "Description",
    extra: true,
    show: c => <div className="clip">{c.description}</div>,
  },
  { field: "tags", title: "Tags", extra: true, show: c => <Tags of={c.tags} /> },
  { field: "enabled", title: "State", show: c => <State of={c.enabled} /> },
];

const ImportChannels = lazy(async () => ({ default: (await import("./imports")).ImportChannels }));

export function Channels() {
  const { is } = useApp();
  const [importing, setImporting] = useState(false);
  const states = useStates(
    { field: "enabled", op: "eq", value: true },
    { field: "enabled", op: "eq", value: false },
  );
  return (
    <Screen
      id="channels"
      title="Channels"
      actions={
        is("operator") && (
          <>
            <Button onClick={() => setImporting(true)}>
              <FileUp size={16} /> Import
            </Button>
            <To className={buttonClass({ look: "main" })} to="/new-channel" data-action="create">
              <CirclePlus size={16} /> New channel
            </To>
          </>
        )
      }
    >
      <RecordList
        model="Channel"
        columns={columns}
        path={c => `/channel/${c.id}`}
        search="Find by name or tag"
        filters={states.filters}
        controls={states.control}
        bulk={is("operator") ? (rows, done) => <ChannelBulk rows={rows} done={done} /> : undefined}
        empty={
          <Empty title="No channels yet">
            <p>
              {is("operator")
                ? "A channel carries messages from devices that send to it, to those that listen."
                : "Channels that somebody shares with you appear here."}
            </p>
          </Empty>
        }
      />
      {importing && (
        <Suspense>
          <ImportChannels onClose={() => setImporting(false)} />
        </Suspense>
      )}
    </Screen>
  );
}

/** What can be done to several channels at once. */
function ChannelBulk({ rows, done }: { rows: atom.Row<"Channel">[]; done: () => void }) {
  const { workspace } = useApp();
  const [group, setGroup] = useState<Option | null>(null);
  const all = { rows, what: ["channel", "channels"] as [string, string], onDone: done };
  const write = (one: (c: (typeof rows)[number]) => atom.Write) => (chosen: typeof rows, watch: Watch) =>
    writeEach(chosen, one, writes => atom.write(workspace.id, writes), watch);
  const enable = (enabled: boolean) =>
    write(c => ({ op: "update", model: "Channel", id: c.id, values: { enabled } }));
  return (
    <>
      <Bulk
        {...all}
        label="Put in a group"
        icon={Boxes}
        did="put in the group"
        ready={Boolean(group)}
        run={write(c => ({
          op: "members",
          model: "Channel",
          id: c.id,
          field: "groups",
          member: group?.id ?? "",
        }))}
      >
        <Field label="Group" hint="Whoever the group is shared with sees them too.">
          {p => <Picker {...p} kind="group" value={group} onChange={setGroup} />}
        </Field>
      </Bulk>
      <Bulk {...all} label="Enable" icon={Power} did="enabled" run={enable(true)}>
        <p>They carry messages again.</p>
      </Bulk>
      <Bulk {...all} label="Disable" icon={PowerOff} did="disabled" run={enable(false)}>
        <p>Nothing can be sent to them or received from them, until you enable them again.</p>
      </Bulk>
      <Bulk
        {...all}
        label="Delete"
        icon={Trash2}
        did="deleted"
        danger
        run={write(c => ({ op: "delete", model: "Channel", id: c.id }))}
      >
        <p>
          Devices can no longer send to them or listen to them, and nobody can open their messages. This
          cannot be undone.
        </p>
      </Bulk>
    </>
  );
}

export function Channel() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const say = useToast();
  const go = useGo();
  const changed = useChanged();
  const channel = useRecord("Channel", id);
  const { may, ready } = useMay("Channel", id);
  const looks = useLooks(channel.data);
  const [asks, setAsks] = useState<"delete" | "disable">();
  const enable = async (enabled: boolean) => {
    await atom.update(workspace.id, "Channel", id, { enabled });
    await changed();
    say(enabled ? "Enabled" : "Disabled");
  };
  const filters: atom.Filter[] = [{ field: "channel", op: "eq", value: id }];
  const senders = useParts("Publisher", { filters, joins: ["device"] });
  const listeners = useParts("Subscriber", { filters, joins: ["device"] });
  const groups = useParts("GroupChannel", { filters, joins: ["group"] }, is("viewer"));
  const devices = (rows: typeof senders | typeof listeners) =>
    rows.items?.map(p => ({
      id: p.device ?? p.id,
      name: String(p["device.name"] ?? "A device you can't see"),
      to: p["device.name"] ? `/device/${p.device}` : undefined,
    }));
  const set = (field: string, member: string, gone?: boolean) =>
    atom.setMember(workspace.id, "Channel", id, field, member, gone);
  return (
    <Loaded of={channel} and={ready}>
      {c => (
        <Screen
          id="channel"
          title={c.name ?? "Channel"}
          named
          back={["/channels", "Channels"]}
          beside={
            <span data-field="enabled">
              <State of={c.enabled} />
            </span>
          }
          actions={
            <>
              {may("update") && (
                <To className="button" to={`/edit-channel/${id}`} data-action="update">
                  Edit
                </To>
              )}
              {may("manage_access") && is("operator") && (
                <ShareButton model="Channel" id={id} name={c.name ?? "channel"} />
              )}
              {may("delete") && (
                <span data-action="delete">
                  <Menu label="More" button={<Ellipsis size={16} />}>
                    <button
                      type="button"
                      onClick={() =>
                        c.enabled ? setAsks("disable") : enable(true).catch(e => say(explain(e), true))
                      }
                    >
                      <Power size={14} /> {c.enabled ? "Disable" : "Enable"}
                    </button>
                    <button type="button" className="danger" onClick={() => setAsks("delete")}>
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
              {may("read_messages") ? (
                <Readings
                  key={id}
                  channels={[{ id, name: c.name ?? "channel" }]}
                  publish={may("publish") && Boolean(c.enabled)}
                  looks={looks}
                />
              ) : (
                <Card title="Messages">
                  <Empty tight title="Its messages aren't shared with you." />
                </Card>
              )}
              {is("viewer") && (
                <div className="pair">
                  <Part
                    title="Devices that send"
                    set="publishers"
                    items={devices(senders)}
                    of={senders}
                    none="No device sends to it yet"
                    add={
                      is("operator")
                        ? { kind: "device", label: "Add", on: d => set("publishers", d) }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? { label: "Take away", on: i => set("publishers", i.id, true) }
                        : undefined
                    }
                  />
                  <Part
                    title="Devices that listen"
                    set="subscribers"
                    items={devices(listeners)}
                    of={listeners}
                    none="No device listens to it yet"
                    add={
                      is("operator")
                        ? { kind: "device", label: "Add", on: d => set("subscribers", d) }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? { label: "Take away", on: i => set("subscribers", i.id, true) }
                        : undefined
                    }
                  />
                </div>
              )}
            </div>
            <div className="stack">
              <Card title="Details">
                <dl className="facts">
                  {c.description && (
                    <>
                      <dt>Description</dt>
                      <dd data-field="description">{c.description}</dd>
                    </>
                  )}
                  {c.route && (
                    <>
                      <dt>Route</dt>
                      <dd data-field="route" className="mono">
                        {c.route}
                      </dd>
                    </>
                  )}
                  <dt>Topic</dt>
                  <dd className="row" style={{ flexWrap: "nowrap", gap: "0.25rem" }}>
                    <span className="mono one-line">
                      m/{workspace.id}/c/{c.route ?? id}
                    </span>
                    <CopyButton text={`m/${workspace.id}/c/${c.route ?? id}`} what="the topic" />
                  </dd>
                  {c.tags && (
                    <>
                      <dt>Tags</dt>
                      <dd data-field="tags">
                        <Tags of={c.tags} />
                      </dd>
                    </>
                  )}
                  <Extra value={withLooks(c.metadata, [])} />
                  <Times of={c} />
                </dl>
              </Card>
              {is("viewer") && (
                <Part
                  title="In groups"
                  set="groups"
                  of={groups}
                  items={groups.items?.map(g => ({
                    id: g.group ?? g.id,
                    name: String(g["group.name"] ?? "A group"),
                    to: `/group/${g.group}`,
                  }))}
                  none="In no group"
                  add={
                    is("operator") ? { kind: "group", label: "Add", on: g => set("groups", g) } : undefined
                  }
                  take={
                    is("operator") ? { label: "Take out of", on: i => set("groups", i.id, true) } : undefined
                  }
                />
              )}
            </div>
          </div>
          {asks === "disable" && (
            <Confirm
              title={`Disable ${c.name}?`}
              act="Disable"
              onClose={() => setAsks(undefined)}
              onAct={() => enable(false)}
            >
              Nothing can be sent to it or received from it, until you enable it again.
            </Confirm>
          )}
          {asks === "delete" && (
            <Confirm
              title={`Delete ${c.name}?`}
              act="Delete"
              onClose={() => setAsks(undefined)}
              onAct={async () => {
                await atom.remove(workspace.id, "Channel", id);
                go("/channels");
                await changed();
                say("Deleted");
              }}
            >
              Devices can no longer send to it or listen to it, and nobody can open its messages. This cannot
              be undone.
            </Confirm>
          )}
        </Screen>
      )}
    </Loaded>
  );
}

/** Atom keeps times in seconds. */
export function Times({ of }: { of: { createdAt?: number | null; updatedAt?: number | null } }) {
  return (
    <>
      {of.createdAt && (
        <>
          <dt>Made</dt>
          <dd data-field="createdAt">
            <Ago at={of.createdAt * 1000} />
          </dd>
        </>
      )}
      {of.updatedAt && (
        <>
          <dt>Changed</dt>
          <dd data-field="updatedAt">
            <Ago at={of.updatedAt * 1000} />
          </dd>
        </>
      )}
    </>
  );
}

const fields: FormField[] = [
  { ...common.name, placeholder: "Telemetry" },
  {
    name: "route",
    label: "Route",
    placeholder: "telemetry",
    hint: "A short name for topics, in place of the channel's id.",
    check: v =>
      /^[a-z0-9][a-z0-9._-]{0,63}$/.test(String(v))
        ? undefined
        : "Small letters, digits, dots and dashes only",
  },
  common.description,
  common.tags,
  common.metadata,
];

export function NewChannel() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  return (
    <Screen id="new-channel" title="New channel" back={["/channels", "Channels"]} narrow>
      <Card title="About the channel">
        <RecordForm
          fields={fields}
          send="Create channel"
          action="create"
          back="/channels"
          onSend={async values => {
            const { id } = await atom.create(workspace.id, "Channel", values);
            await changed();
            go(`/channel/${id}`, true);
          }}
        />
      </Card>
    </Screen>
  );
}

export function EditChannel() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const channel = useRecord("Channel", id);
  return (
    <Loaded of={channel}>
      {c => (
        <Screen
          id="edit-channel"
          title={`Edit ${c.name}`}
          back={[`/channel/${id}`, c.name ?? "Channel"]}
          narrow
        >
          <Card title="About the channel">
            <RecordForm
              fields={[
                ...fields,
                {
                  name: "enabled",
                  label: "It carries messages",
                  kind: "yes",
                  hint: "When off, nothing can be sent to it or received from it.",
                },
              ]}
              from={{ ...c, metadata: withLooks(c.metadata, []) }}
              send="Save"
              action="update"
              back={`/channel/${id}`}
              onSend={async values => {
                // The views of its messages are kept there too.
                if ("metadata" in values) values.metadata = withLooks(values.metadata, looksOf(c.metadata));
                await atom.update(workspace.id, "Channel", id, values);
                await changed();
                go(`/channel/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}
