// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useQuery } from "@tanstack/react-query";
import {
  Boxes,
  CirclePlus,
  Ellipsis,
  Eye,
  FileUp,
  KeyRound,
  Plus,
  Power,
  PowerOff,
  Radio,
  RadioTower,
  Trash2,
} from "lucide-react";
import { Fragment, lazy, type ReactNode, Suspense, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { To, useApp, useChanged, useGo, useMay, useParts, useRecord, useRecords } from "../lib/app";
import { each, type Watch, writeEach } from "../lib/batch";
import { dataOf, placeOf, readPlace, withPlace, writtenPlace } from "../lib/places";
import {
  apart,
  asFields,
  fieldsOf,
  propertiesOf,
  saidOf,
  withoutProperties,
  withProperties,
} from "../lib/properties";
import { Bulk } from "../ui/bulk";
import { common, RecordForm } from "../ui/form";
import {
  Ago,
  Badge,
  Button,
  buttonClass,
  Card,
  Choice,
  Confirm,
  CopyButton,
  Dialog,
  Empty,
  Field,
  Menu,
  Problem,
  State,
  Tags,
  useToast,
} from "../ui/kit";
import { type Column, RecordList, useStates } from "../ui/list";
import { Part } from "../ui/parts";
import { type Option, Picker } from "../ui/picker";
import { PlaceMap } from "../ui/place";
import { Readings } from "../ui/readings";
import { LastHeard, Strangers, useCarriers, useRoster } from "../ui/roster";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { Connect } from "./connect";

/** "Water Meter v2", for every version of every type. */
export function useTypeNames() {
  const versions = useRecords("DeviceTypeVersion", { joins: ["deviceType"], limit: 200 });
  const all = (versions.data?.items ?? []).map(v => ({
    id: v.id,
    type: v.deviceType ?? "",
    version: v.version ?? 0,
    status: v.status,
    typeName: String(v["deviceType.name"] ?? "Type"),
    name: `${v["deviceType.name"] ?? "Type"} v${v.version}`,
    properties: propertiesOf(v.capabilities),
  }));
  const one = (id: unknown) => all.find(v => v.id === id);
  return {
    all,
    nameOf: (id?: string | null) => one(id)?.name,
    /** What people write down about a device of this type. */
    asks: (id: unknown) => one(id)?.properties ?? [],
  };
}

type Kind = "all" | "device" | "gateway";
const KINDS: [Kind, string][] = [
  ["all", "All"],
  ["device", "Devices"],
  ["gateway", "Gateways"],
];

const ImportDevices = lazy(async () => ({ default: (await import("./imports")).ImportDevices }));

export function Devices() {
  const { is } = useApp();
  const types = useTypeNames();
  const [importing, setImporting] = useState(false);
  const [params, setParams] = useSearchParams();
  const put = (name: string, value: string) => {
    if (value) params.set(name, value);
    else params.delete(name);
    setParams(params, { replace: true });
  };
  const kind = KINDS.find(([k]) => k === params.get("kind"))?.[0] ?? "all";
  const names = [...new Map(types.all.map(v => [v.type, v.typeName]))].sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  const type = names.find(([id]) => id === params.get("type"))?.[0];
  const states = useStates(
    { field: "status", op: "eq", value: "active" },
    { field: "status", op: "ne", value: "active" },
  );
  const columns: Column<atom.Row<"Device">>[] = [
    {
      field: "name",
      title: "Name",
      sort: true,
      show: d => d.name,
    },
    {
      field: "external_id",
      title: "Serial",
      sort: true,
      show: d => <span className="mono">{d.external_id}</span>,
    },
    { field: "deviceTypeVersion", title: "Type", extra: true, show: d => types.nameOf(d.deviceTypeVersion) },
    {
      field: "isGateway",
      title: "Kind",
      extra: true,
      show: d => (d.isGateway ? <Badge>Gateway</Badge> : <span className="soft">Device</span>),
    },
    { field: "status", title: "State", show: d => <State of={d.status} /> },
    { field: "tags", title: "Tags", extra: true, show: d => <Tags of={d.tags} /> },
  ];
  return (
    <Screen
      id="devices"
      title="Devices"
      actions={
        is("admin") && (
          <>
            <Button onClick={() => setImporting(true)}>
              <FileUp size={16} /> Import
            </Button>
            <To className={buttonClass({ look: "main" })} to="/add-device">
              <CirclePlus size={16} /> Add device
            </To>
          </>
        )
      }
    >
      <RecordList
        model="Device"
        columns={columns}
        path={d => `/device/${d.id}`}
        search="Find by name, serial or tag"
        filters={[
          ...states.filters,
          ...(kind === "all" ? [] : [{ field: "isGateway", op: "eq" as const, value: kind === "gateway" }]),
          ...(type
            ? [
                {
                  field: "deviceTypeVersion",
                  op: "in" as const,
                  values: types.all.filter(v => v.type === type).map(v => v.id),
                },
              ]
            : []),
        ]}
        controls={
          <>
            <Choice
              label="Kind"
              value={kind}
              options={KINDS}
              onChange={k => put("kind", k === "all" ? "" : k)}
            />
            {states.control}
            {names.length > 0 && (
              <select
                className="input narrower"
                aria-label="Type"
                value={type ?? ""}
                onChange={e => put("type", e.target.value)}
              >
                <option value="">Any type</option>
                {names.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </>
        }
        bulk={is("operator") ? (rows, done) => <DeviceBulk rows={rows} done={done} /> : undefined}
        empty={
          <Empty title="No devices yet">
            <p>
              {is("admin")
                ? "Add the first one: you give it a name and a serial, and get the key it signs in with."
                : is("viewer")
                  ? "An admin of the workspace can add them."
                  : "Devices that somebody shares with you appear here."}
            </p>
          </Empty>
        }
      />
      {importing && (
        <Suspense>
          <ImportDevices onClose={() => setImporting(false)} />
        </Suspense>
      )}
    </Screen>
  );
}

/** What can be done to several devices at once. */
function DeviceBulk({ rows, done }: { rows: atom.Row<"Device">[]; done: () => void }) {
  const { workspace, is } = useApp();
  const [channel, setChannel] = useState<Option | null>(null);
  const [group, setGroup] = useState<Option | null>(null);
  const [sends, setSends] = useState(true);
  const [listens, setListens] = useState(true);
  const all = { rows, what: ["device", "devices"] as [string, string], onDone: done };
  const send = (writes: atom.Write[]) => atom.write(workspace.id, writes);
  const connect = async (chosen: typeof rows, { tell, signal }: Watch) => {
    const fields = [sends && "publishers", listens && "subscribers"].filter(f => f !== false);
    const failed = new Map<string, { item: (typeof rows)[number]; error: unknown }>();
    for (const [i, field] of fields.entries()) {
      const before = (i * chosen.length) / fields.length;
      const wrong = await writeEach(
        chosen,
        d => ({ op: "members", model: "Channel", id: channel?.id ?? "", field, member: d.id }),
        send,
        { tell: n => tell?.(Math.round(before + n / fields.length)), signal },
      );
      for (const f of wrong) failed.set(f.item.id, f);
    }
    return [...failed.values()];
  };
  return (
    <>
      <Bulk
        {...all}
        label="Connect"
        icon={Radio}
        did="connected"
        ready={Boolean(channel) && (sends || listens)}
        run={connect}
      >
        <Field label="Channel">
          {p => <Picker {...p} kind="channel" value={channel} onChange={setChannel} />}
        </Field>
        <label className="check">
          <input type="checkbox" checked={sends} onChange={e => setSends(e.target.checked)} />
          They send to it
        </label>
        <label className="check">
          <input type="checkbox" checked={listens} onChange={e => setListens(e.target.checked)} />
          They listen to it
        </label>
      </Bulk>
      <Bulk
        {...all}
        label="Put in a group"
        icon={Boxes}
        did="put in the group"
        ready={Boolean(group)}
        run={(chosen, watch) =>
          writeEach(
            chosen,
            d => ({ op: "members", model: "Device", id: d.id, field: "groups", member: group?.id ?? "" }),
            send,
            watch,
          )
        }
      >
        <Field label="Group" hint="Whoever the group is shared with sees them too.">
          {p => <Picker {...p} kind="group" value={group} onChange={setGroup} />}
        </Field>
      </Bulk>
      {is("admin") && (
        <>
          <Bulk
            {...all}
            label="Enable"
            icon={Power}
            did="enabled"
            run={(chosen, watch) => each(chosen, d => atom.setEnabled(d.id, true), watch)}
          >
            <p>They can connect again.</p>
          </Bulk>
          <Bulk
            {...all}
            label="Disable"
            icon={PowerOff}
            did="disabled"
            run={(chosen, watch) => each(chosen, d => atom.setEnabled(d.id, false), watch)}
          >
            <p>They can no longer connect, until you enable them again. Their settings and messages stay.</p>
          </Bulk>
          <Bulk
            {...all}
            label="Delete"
            icon={Trash2}
            did="deleted"
            danger
            run={(chosen, watch) => each(chosen, d => atom.deleteEntity(d.id), watch)}
          >
            <p>
              The devices and their keys are gone for good, and they can no longer connect. Messages that they
              sent stay on their channels.
            </p>
          </Bulk>
        </>
      )}
    </>
  );
}

export function Device() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const say = useToast();
  const go = useGo();
  const changed = useChanged();
  const device = useRecord("Device", id);
  const at = placeOf(device.data?.metadata);
  const { may, ready } = useMay("Device", id);
  const types = useTypeNames();
  const [asks, setAsks] = useState<"delete" | "disable" | "key">();
  const mine = (field: string): atom.Filter[] => [{ field, op: "eq", value: id }];
  const publishes = useParts("Publisher", { filters: mine("device"), joins: ["channel"] });
  const listens = useParts("Subscriber", { filters: mine("device"), joins: ["channel"] });
  const links = useRecords("GatewayLink", { filters: mine("device"), joins: ["gateway"] });
  const behind = useParts(
    "GatewayLink",
    { filters: mine("gateway"), joins: ["device"] },
    Boolean(device.data?.isGateway),
  );
  const groups = useRecords("GroupDevice", { filters: mine("device"), joins: ["group"] }, is("viewer"));
  const heard = useHeard(device.data, links.data?.items.flatMap(l => l.gateway ?? []) ?? []);
  const where = heard.map(c => c.id);
  const gateway = Boolean(device.data?.isGateway);
  const roster = useRoster(id, where, gateway && is("viewer"));
  const carriers = useCarriers(
    device.data?.external_id,
    where,
    !gateway && Boolean(links.data?.items.length),
  );

  return (
    <Loaded of={device} and={ready && !publishes.isPending && !listens.isPending && !links.isPending}>
      {d => {
        const on = d.status !== "inactive";
        const none = is("viewer") ? "No channel yet" : "None that you can see";
        const connections = (rows: typeof publishes | typeof listens) =>
          rows.items?.map(p => ({
            id: p.channel ?? p.id,
            name: String(p["channel.name"] ?? "A channel you can't see"),
            to: p["channel.name"] ? `/channel/${p.channel}` : undefined,
          }));
        const connect = (field: string, channel: string, gone?: boolean) =>
          atom.setMember(workspace.id, "Channel", channel, field, id, gone);
        return (
          <Screen
            id="device"
            title={d.name ?? "Device"}
            named
            back={["/devices", "Devices"]}
            beside={
              <>
                {d.status && (
                  <span data-field="status">
                    <State of={d.status} />
                  </span>
                )}
                {d.isGateway && (
                  <span data-field="isGateway">
                    <Badge>
                      <RadioTower size={12} /> Gateway
                    </Badge>
                  </span>
                )}
              </>
            }
            actions={
              <>
                {may("update") && (
                  <To className="button" to={`/edit-device/${id}`} data-action="update">
                    Edit
                  </To>
                )}
                {may("manage_access") && is("operator") && (
                  <ShareButton model="Device" id={id} name={d.name ?? "device"} />
                )}
                {may("manage_credentials") && (
                  <Menu label="More" button={<Ellipsis size={16} />}>
                    <button type="button" onClick={() => setAsks("key")}>
                      <KeyRound size={14} /> Keys
                    </button>
                    {is("admin") && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            on
                              ? setAsks("disable")
                              : atom
                                  .setEnabled(id, true)
                                  .then(changed)
                                  .then(() => say("Enabled"))
                          }
                        >
                          <Power size={14} /> {on ? "Disable" : "Enable"}
                        </button>
                        <button type="button" className="danger" onClick={() => setAsks("delete")}>
                          <Trash2 size={14} /> Delete
                        </button>
                      </>
                    )}
                  </Menu>
                )}
              </>
            }
          >
            <div className="split">
              <div className="stack">
                {heard.length > 0 && may("read_messages") ? (
                  <Readings key={id} channels={heard} device={{ id, serial: d.external_id }} />
                ) : (
                  <Card title="Messages">
                    <Empty
                      tight
                      title={
                        is("viewer")
                          ? "It isn't connected to a channel, so there is nothing it could have sent."
                          : may("read_messages")
                            ? "The channels that it sends to aren't shared with you."
                            : "Its messages aren't shared with you."
                      }
                    />
                  </Card>
                )}
                <div className="pair">
                  <Part
                    title="Sends to"
                    model="Publisher"
                    items={connections(publishes)}
                    of={publishes}
                    none={links.data?.items.length ? "Its gateways send for it." : none}
                    add={
                      is("operator")
                        ? { kind: "channel", label: "Connect", on: c => connect("publishers", c) }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? { label: "Disconnect from", on: i => connect("publishers", i.id, true) }
                        : undefined
                    }
                  />
                  <Part
                    title="Listens to"
                    model="Subscriber"
                    items={connections(listens)}
                    of={listens}
                    none={none}
                    add={
                      is("operator")
                        ? { kind: "channel", label: "Connect", on: c => connect("subscribers", c) }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? { label: "Disconnect from", on: i => connect("subscribers", i.id, true) }
                        : undefined
                    }
                  />
                </div>
              </div>
              <div className="stack">
                <Card title="Details">
                  <dl className="facts">
                    <dt>Sign-in name</dt>
                    <dd className="row" style={{ flexWrap: "nowrap", gap: "0.25rem" }}>
                      <span className="mono one-line">{id}</span>
                      <CopyButton text={id} what="the name it signs in with" />
                    </dd>
                    {d.external_id && (
                      <>
                        <dt>Serial</dt>
                        <dd data-field="external_id" className="mono">
                          {d.external_id}
                        </dd>
                      </>
                    )}
                    {d.deviceTypeVersion && (
                      <>
                        <dt>Type</dt>
                        <dd data-field="deviceTypeVersion">
                          <TypeLink version={d.deviceTypeVersion} types={types} />
                        </dd>
                      </>
                    )}
                    {d.tags && (
                      <>
                        <dt>Tags</dt>
                        <dd data-field="tags">
                          <Tags of={d.tags} />
                        </dd>
                      </>
                    )}
                    {saidOf(d.metadata, types.asks(d.deviceTypeVersion)).map(p => (
                      <Fragment key={p.name}>
                        <dt>{p.name}</dt>
                        <dd>{p.text}</dd>
                      </Fragment>
                    ))}
                    <Extra
                      value={withoutProperties(
                        at ? withPlace(d.metadata, undefined) : d.metadata,
                        types.asks(d.deviceTypeVersion),
                      )}
                    />
                    {at && (
                      <>
                        <dt>Location</dt>
                        <dd>{writtenPlace(at)}</dd>
                      </>
                    )}
                  </dl>
                  {at && <PlaceMap at={at} name={d.name ?? "The device"} />}
                </Card>
                {d.isGateway && <Strangers gateway={id} all={roster.data?.strangers ?? []} />}
                {d.isGateway ? (
                  <Part
                    title="Devices it hears"
                    model="GatewayLink"
                    of={behind}
                    items={behind.items?.map(l =>
                      linked(
                        l,
                        "device",
                        <LastHeard of={roster.data?.heard} who={l["device.external_id"]} />,
                      ),
                    )}
                    none="None yet"
                    add={
                      is("operator")
                        ? {
                            kind: "behind",
                            label: "Add",
                            on: x => atom.create(workspace.id, "GatewayLink", { device: x, gateway: id }),
                          }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? {
                            label: "Take away",
                            on: i => atom.remove(workspace.id, "GatewayLink", i.id.split("/")[0] ?? ""),
                          }
                        : undefined
                    }
                  />
                ) : (
                  <Part
                    title="Heard by"
                    model="GatewayLink"
                    items={links.data?.items.map(l =>
                      linked(
                        l,
                        "gateway",
                        <>
                          <LastHeard of={carriers.data} who={l.gateway} />
                          {is("operator") && (
                            <To
                              className={buttonClass({ small: true, look: "quiet" })}
                              to={`/edit-gateway-link/${l.id}`}
                              title="How the gateway reaches it"
                            >
                              Address
                            </To>
                          )}
                        </>,
                      ),
                    )}
                    none={is("viewer") ? "It connects by itself." : none}
                    add={
                      is("operator") ? (
                        <To
                          className={buttonClass({ small: true, look: "quiet" })}
                          data-action="create"
                          to={`/new-gateway-link?device=${id}`}
                        >
                          <Plus size={14} /> Add gateway
                        </To>
                      ) : undefined
                    }
                    take={
                      is("operator")
                        ? {
                            label: "Take away",
                            on: i => atom.remove(workspace.id, "GatewayLink", i.id.split("/")[0] ?? ""),
                          }
                        : undefined
                    }
                  />
                )}
                {is("viewer") && (
                  <Part
                    title="In groups"
                    set="groups"
                    items={groups.data?.items.map(g => ({
                      id: g.group ?? g.id,
                      name: String(g["group.name"] ?? "A group"),
                      to: `/group/${g.group}`,
                    }))}
                    none="In no group"
                    add={
                      is("operator")
                        ? {
                            kind: "group",
                            label: "Add",
                            on: g => atom.setMember(workspace.id, "Device", id, "groups", g),
                          }
                        : undefined
                    }
                    take={
                      is("operator")
                        ? {
                            label: "Take out of",
                            on: i => atom.setMember(workspace.id, "Device", id, "groups", i.id, true),
                          }
                        : undefined
                    }
                  />
                )}
              </div>
            </div>
            {asks === "key" && <Keys id={id} name={d.name ?? "device"} onClose={() => setAsks(undefined)} />}
            {asks === "disable" && (
              <Confirm
                title={`Disable ${d.name}?`}
                act="Disable"
                onClose={() => setAsks(undefined)}
                onAct={() => atom.setEnabled(id, false).then(changed)}
              >
                It can no longer connect, until you enable it again. Its settings and messages stay.
              </Confirm>
            )}
            {asks === "delete" && (
              <Confirm
                title={`Delete ${d.name}?`}
                act="Delete"
                onClose={() => setAsks(undefined)}
                onAct={async () => {
                  await atom.deleteEntity(id);
                  go("/devices");
                  await changed();
                  say("Deleted");
                }}
              >
                The device and its keys are gone for good, and it can no longer connect. Messages that it sent
                stay on their channels.
              </Confirm>
            )}
          </Screen>
        );
      }}
    </Loaded>
  );
}

/** A link's other side. Its item is taken away by the link, not the device. */
function linked(l: atom.Row<"GatewayLink">, side: "device" | "gateway", beside: ReactNode) {
  const name = l[`${side}.name`];
  return {
    id: `${l.id}/${l[side]}`,
    name: String(name ?? "A device you can't see"),
    to: name ? `/device/${l[side]}` : undefined,
    beside,
  };
}

/**
 * The channels where a device can be heard: its own, and those of its gateways.
 * A guest may not see what is connected to what, so they choose among all the
 * channels that are shared with them.
 */
function useHeard(device: atom.Row<"Device"> | undefined, gateways: string[]) {
  const { is } = useApp();
  const ids = device ? [device.id, ...gateways] : [];
  const rows = useRecords(
    "Publisher",
    { filters: [{ field: "device", op: "in", values: ids }], joins: ["channel"] },
    ids.length > 0,
  );
  const none = !is("viewer") && rows.data?.items.length === 0;
  const shared = useRecords("Channel", { sort: { field: "name" }, limit: 50 }, none);
  const found = new Map<string, string>();
  for (const p of rows.data?.items ?? [])
    if (p.channel && p["channel.name"]) found.set(p.channel, String(p["channel.name"]));
  if (none) for (const c of shared.data?.items ?? []) found.set(c.id, c.name ?? "Channel");
  return [...found].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

function TypeLink({ version, types }: { version: string; types: ReturnType<typeof useTypeNames> }) {
  const of = types.all.find(v => v.id === version);
  return of ? <To to={`/device-type/${of.type}`}>{of.name}</To> : <>Unknown</>;
}

/** The person's own data on a record, as a list where it is one. */
export function Extra({ value }: { value: unknown }) {
  const data = typeof value === "string" ? JSON.parse(value) : value;
  if (!data || (typeof data === "object" && !Object.keys(data).length)) return null;
  return (
    <>
      <dt>Extra data</dt>
      <dd data-field="metadata">
        {typeof data === "object" && !Array.isArray(data) ? (
          Object.entries(data).map(([key, v]) => (
            <div key={key}>
              <span className="soft">{key}:</span> {typeof v === "object" ? JSON.stringify(v) : String(v)}
            </div>
          ))
        ) : (
          <code>{JSON.stringify(data)}</code>
        )}
      </dd>
    </>
  );
}

function Keys({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [made, setMade] = useState<string>();
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const keys = useQuery({
    queryKey: ["keys", id],
    queryFn: ({ signal }) => atom.credentials(id, { signal }),
  });
  const active = keys.data?.items.filter(k => k.status === "active" && k.kind === "shared_key") ?? [];
  const run = (act: () => Promise<unknown>) =>
    act()
      .then(() => keys.refetch())
      .catch(setError);
  if (made)
    return (
      <Dialog title={`New key of ${name}`} wide onClose={onClose}>
        <Connect id={id} secret={made} />
      </Dialog>
    );
  return (
    <Dialog title={`Keys of ${name}`} onClose={onClose}>
      <p className="soft">
        A device signs in with its id and any of its keys. To change a key, make a new one, put it on the
        device, then remove the old one. It is written down who looks at a key.
      </p>
      <Problem error={error ?? keys.error} />
      {active.length ? (
        <ul className="items card">
          {active.map(k => (
            <li key={k.id}>
              <KeyRound size={14} />
              {seen[k.id] ? (
                <>
                  <span className="cut mono">{seen[k.id]}</span>
                  <CopyButton text={seen[k.id] ?? ""} what="the key" />
                </>
              ) : (
                <>
                  <span className="cut">
                    Made <Ago at={Date.parse(k.created_at)} />
                  </span>
                  <Button
                    small
                    look="quiet"
                    onClick={() =>
                      run(async () => {
                        const { key } = await atom.revealKey(id, k.id);
                        setSeen(now => ({ ...now, [k.id]: key }));
                      })
                    }
                  >
                    <Eye size={14} /> Show
                  </Button>
                </>
              )}
              <Button small look="danger" onClick={() => run(() => atom.revokeCredential(id, k.id))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        !keys.isPending && <Empty tight title="It has no key, so it cannot connect." />
      )}
      <div className="row end">
        <Button look="main" onClick={() => run(async () => setMade((await atom.createKey(id)).key))}>
          New key
        </Button>
      </div>
    </Dialog>
  );
}

/** The extra data as several fields: where the device is, what its type asks for, and the rest. */
function fieldsIn(metadata: unknown, asked: ReturnType<typeof propertiesOf>) {
  const at = placeOf(metadata);
  return {
    ...asFields(metadata),
    location: at ? writtenPlace(at) : null,
    metadata: withoutProperties(at ? withPlace(metadata, undefined) : metadata, asked),
  };
}

export function EditDevice() {
  const { id = "" } = useParams();
  const { workspace, is } = useApp();
  const go = useGo();
  const changed = useChanged();
  const device = useRecord("Device", id);
  const types = useTypeNames();
  return (
    <Loaded of={device} and={types.all.length > 0 || !device.data?.deviceTypeVersion}>
      {d => (
        <Screen id="edit-device" title={`Edit ${d.name}`} back={[`/device/${id}`, d.name ?? "Device"]} narrow>
          {is("admin") && <NameForm key={d.name} id={id} name={d.name ?? ""} serial={d.external_id ?? ""} />}
          <Card title="Settings">
            <RecordForm
              fields={[
                {
                  name: "deviceTypeVersion",
                  label: "Type",
                  kind: "one",
                  hint: "Says what the device measures and which commands it takes.",
                  options: [
                    ["", "None"],
                    ...types.all
                      .filter(v => v.status === "active" || v.id === d.deviceTypeVersion)
                      .map((v): [string, string] => [v.id, v.name]),
                  ],
                  follow: version => fieldsOf(types.asks(version)),
                },
                {
                  name: "isGateway",
                  label: "It is a gateway",
                  kind: "yes",
                  hint: "It sends messages for devices that can't reach the platform themselves.",
                },
                common.tags,
                {
                  name: "location",
                  label: "Location",
                  kind: "place",
                  hint: "Paste it from a map, or press on this one. Where it says itself, that counts.",
                },
                common.metadata,
              ]}
              from={{ ...d, ...fieldsIn(d.metadata, types.asks(d.deviceTypeVersion)) }}
              send="Save"
              action="update"
              back={`/device/${id}`}
              onSend={async all => {
                const { said, rest } = apart(all);
                const { location: at, ...values } = rest;
                const retyped = "deviceTypeVersion" in values;
                const type = retyped ? values.deviceTypeVersion : d.deviceTypeVersion;
                // All of these are kept in one place.
                if (at !== undefined || "metadata" in values || retyped || Object.keys(said).length) {
                  const before = types.asks(d.deviceTypeVersion);
                  const data = dataOf(d.metadata);
                  const place = at === undefined ? placeOf(data) : readPlace(String(at ?? ""));
                  const own = "metadata" in values ? values.metadata : withoutProperties(data, before);
                  const kept = Object.fromEntries(
                    before.filter(p => p.name in data).map(p => [p.name, data[p.name]]),
                  );
                  values.metadata = withPlace(
                    withProperties({ ...dataOf(own), ...kept }, types.asks(type), said),
                    place,
                  );
                }
                await atom.update(workspace.id, "Device", id, values);
                await changed();
                go(`/device/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

/** A device's name and serial are its identity, which only an admin changes. */
function NameForm({ id, name, serial }: { id: string; name: string; serial: string }) {
  const changed = useChanged();
  const say = useToast();
  const [now, setNow] = useState({ name, serial });
  const [error, setError] = useState<unknown>();
  return (
    <Card title="Identity">
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setError(undefined);
          try {
            await atom.updateEntity(id, { name: now.name.trim(), external_id: now.serial.trim() || null });
            await changed();
            say("Saved");
          } catch (e) {
            setError(e);
          }
        }}
      >
        <Field label="Name">
          {p => (
            <input
              {...p}
              className="input"
              required
              value={now.name}
              onChange={e => setNow({ ...now, name: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Serial (optional)"
          hint="Messages name the device by it, so change it only when the device's own serial changes."
        >
          {p => (
            <input
              {...p}
              className="input mono"
              value={now.serial}
              onChange={e => setNow({ ...now, serial: e.target.value })}
            />
          )}
        </Field>
        <Problem error={error} />
        <div className="row">
          <Button type="submit" disabled={!now.name.trim() || (now.name === name && now.serial === serial)}>
            Save identity
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function AddDevice() {
  const { workspace } = useApp();
  const changed = useChanged();
  const types = useTypeNames();
  const [params] = useSearchParams();
  const serial = params.get("serial");
  const gateway = useRecord("Device", params.get("gateway") ?? undefined);
  const [channel, setChannel] = useState<Option | null>(null);
  const [listens, setListens] = useState(true);
  const [made, setMade] = useState<{ id: string; name: string; key: string; channel?: Option }>();
  if (made)
    return (
      <Screen id="add-device" title={`${made.name} is ready`} back={["/devices", "Devices"]} narrow>
        <Card title="Connect it">
          <Connect id={made.id} secret={made.key} channel={made.channel} />
        </Card>
        <div className="row">
          <To className={buttonClass({ look: "main" })} to={`/device/${made.id}`}>
            Open the device
          </To>
          <Button onClick={() => setMade(undefined)}>Add another</Button>
        </div>
      </Screen>
    );
  return (
    <Screen id="add-device" title="Add a device" back={["/devices", "Devices"]} narrow>
      <Card title="About the device">
        {gateway.data && (
          <p className="soft" style={{ marginBottom: "1.25rem" }}>
            {gateway.data.name} sends for it already, and is linked to it once it is added.
          </p>
        )}
        <RecordForm
          from={{ external_id: serial }}
          fields={[
            { ...common.name, placeholder: "Water meter, cellar" },
            {
              name: "external_id",
              label: "Serial",
              hint: "As it is printed on the device, or as the device names itself in messages.",
            },
            {
              name: "deviceTypeVersion",
              label: "Type",
              kind: "one",
              options: [
                ["", "None"],
                ...types.all.filter(v => v.status === "active").map((v): [string, string] => [v.id, v.name]),
              ],
              follow: version => fieldsOf(types.asks(version)),
            },
            {
              name: "isGateway",
              label: "It is a gateway",
              kind: "yes",
              hint: "It sends messages for devices that can't reach the platform themselves.",
            },
            common.tags,
          ]}
          send="Add device"
          back="/devices"
          onSend={async all => {
            const { said, rest } = apart(all);
            const { name, external_id, ...values } = rest;
            const metadata = withProperties(null, types.asks(values.deviceTypeVersion), said);
            if (metadata) values.metadata = metadata;
            // Several steps, as its identity, its record and its key are kept
            // apart. When one fails there is no half-made device left.
            const entity = await atom.createEntity({
              kind: "device",
              name: String(name),
              external_id: external_id ? String(external_id) : undefined,
              tenant_id: workspace.id,
            });
            try {
              await atom.addMember(workspace.id, entity.id, []);
              await atom.update(workspace.id, "Device", entity.id, values);
              if (channel) {
                await atom.setMember(workspace.id, "Channel", channel.id, "publishers", entity.id);
                if (listens)
                  await atom.setMember(workspace.id, "Channel", channel.id, "subscribers", entity.id);
              }
              if (gateway.data && !values.isGateway)
                await atom.create(workspace.id, "GatewayLink", {
                  device: entity.id,
                  gateway: gateway.data.id,
                });
              const { key } = await atom.createKey(entity.id);
              setMade({ id: entity.id, name: String(name), key, channel: channel ?? undefined });
            } catch (error) {
              await atom.deleteEntity(entity.id).catch(() => {});
              throw error;
            }
            await changed();
          }}
        >
          <Field label="Channel (optional)" hint="Where it sends its messages. You can connect it later too.">
            {props => <Picker {...props} kind="channel" value={channel} onChange={setChannel} />}
          </Field>
          {channel && (
            <label className="check">
              <input type="checkbox" checked={listens} onChange={e => setListens(e.target.checked)} />
              It also listens to this channel
            </label>
          )}
        </RecordForm>
      </Card>
    </Screen>
  );
}
