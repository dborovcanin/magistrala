// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Devices, channels, groups and people from a file.

import { useState } from "react";
import * as atom from "../api/atom";
import { useApp } from "../lib/app";
import { each, type Failure, type Watch, writeEach } from "../lib/batch";
import { csv } from "../lib/csv";
import { type Entry, type ImportField, imported, readYes } from "../lib/entries";
import { addPerson, firstPassword } from "../lib/people";
import { ROLES, rolesFrom } from "../lib/roles";
import { ImportDialog } from "../ui/import";
import { Field } from "../ui/kit";
import { type Option, Picker } from "../ui/picker";
import { useTypeNames } from "./devices";

export const ROUTE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function ImportRecords({
  model,
  what,
  fields,
  onClose,
}: {
  model: "Channel" | "Group";
  what: [string, string];
  fields: ImportField[];
  onClose: () => void;
}) {
  const { workspace } = useApp();
  return (
    <ImportDialog
      what={what}
      fields={fields}
      onClose={onClose}
      send={async (entries, watch) => ({
        failed: await writeEach(
          entries,
          e => ({ op: "create", model, values: e.values }),
          all => atom.write(workspace.id, all),
          watch,
        ),
      })}
    />
  );
}

const channelFields: ImportField[] = [
  { ...imported.name, example: "Telemetry" },
  {
    name: "route",
    title: "Route",
    example: "telemetry",
    read: text => {
      if (!ROUTE.test(text)) throw new Error("small letters, digits, dots and dashes only");
      return text;
    },
  },
  { ...imported.description, example: "What the meters send" },
  { ...imported.tags, example: "water, north" },
  { ...imported.metadata, example: '{"floor": 2}' },
];

export const ImportChannels = ({ onClose }: { onClose: () => void }) => (
  <ImportRecords model="Channel" what={["channel", "channels"]} fields={channelFields} onClose={onClose} />
);

const groupFields: ImportField[] = [
  { ...imported.name, example: "North site" },
  { ...imported.description, example: "Pumps and meters" },
  { ...imported.tags, example: "north" },
  { ...imported.metadata, example: '{"city": "Split"}' },
];

export const ImportGroups = ({ onClose }: { onClose: () => void }) => (
  <ImportRecords model="Group" what={["group", "groups"]} fields={groupFields} onClose={onClose} />
);

/** Devices that are made together, before the next ones are begun. */
const TOGETHER = 60;

interface Made {
  entry: Entry;
  id: string;
  key?: string;
}

/**
 * A device is several things: its identity, its record, its key and what it is
 * connected to. Only the first and the key are made one by one; the rest goes a
 * hundred in one request. What fails half way is taken away again.
 */
async function addDevices(
  tenant: string,
  entries: Entry[],
  { channel, group }: { channel?: string; group?: string },
  { tell, signal }: Watch,
) {
  const failed: Failure<Entry>[] = [];
  const all: Made[] = [];
  for (let from = 0; from < entries.length && !signal?.aborted; from += TOGETHER) {
    let made: Made[] = [];
    const undo = async (wrong: Failure<Made>[]) => {
      made = made.filter(m => !wrong.some(f => f.item === m));
      failed.push(...wrong.map(f => ({ item: f.item.entry, error: f.error })));
      await each(
        wrong.map(f => f.item.id),
        atom.deleteEntity,
      );
    };
    const send = (writes: atom.Write[]) => atom.write(tenant, writes);
    const members = (
      model: atom.Model,
      field: string,
      write: (id: string) => { id: string; member: string },
    ) => writeEach(made, m => ({ op: "members", model, field, ...write(m.id) }), send).then(undo);

    const batch = entries.slice(from, from + TOGETHER);
    failed.push(
      ...(await each(batch, async entry => {
        const { name, external_id } = entry.values as { name: string; external_id?: string };
        const { id } = await atom.createEntity({ kind: "device", name, external_id, tenant_id: tenant });
        made.push({ entry, id });
      })),
    );
    await undo(await each(made, m => atom.addMember(tenant, m.id, [])));
    const record = (m: Made) => {
      const { name, external_id, key, ...values } = m.entry.values;
      return values;
    };
    const described = made.filter(m => Object.keys(record(m)).length);
    await undo(
      await writeEach(described, m => ({ op: "update", model: "Device", id: m.id, values: record(m) }), send),
    );
    if (group) await members("Device", "groups", id => ({ id, member: group }));
    if (channel) {
      await members("Channel", "publishers", member => ({ id: channel, member }));
      await members("Channel", "subscribers", member => ({ id: channel, member }));
    }
    await undo(
      await each(made, async m => {
        m.key = (await atom.createKey(m.id, m.entry.values.key as string | undefined)).key;
      }),
    );
    all.push(...made);
    tell?.(Math.min(from + TOGETHER, entries.length));
  }
  return { failed, all };
}

export function ImportDevices({ onClose }: { onClose: () => void }) {
  const { workspace } = useApp();
  const types = useTypeNames();
  const [channel, setChannel] = useState<Option | null>(null);
  const [group, setGroup] = useState<Option | null>(null);
  const fields: ImportField[] = [
    { ...imported.name, example: "Water meter, cellar" },
    { name: "external_id", title: "Serial", also: ["External id"], example: "WM-2026-001" },
    { name: "key", title: "Secret", also: ["Key"], example: "" },
    {
      name: "deviceTypeVersion",
      title: "Type",
      example: types.all[0]?.name ?? "",
      read: text => {
        // "Water Meter v2", or only "Water Meter" for its latest version.
        const lower = text.toLowerCase();
        const usable = types.all.filter(v => v.status === "active").sort((a, b) => b.version - a.version);
        const found =
          usable.find(v => v.name.toLowerCase() === lower) ??
          usable.find(v => v.name.toLowerCase().replace(/ v\d+$/, "") === lower);
        if (!found) throw new Error(`there is no type called ${text}`);
        return found.id;
      },
    },
    { name: "isGateway", title: "Gateway", example: "no", read: readYes },
    { ...imported.tags, example: "water, indoor" },
    { ...imported.metadata, example: '{"floor": 2}' },
  ];
  return (
    <ImportDialog
      what={["device", "devices"]}
      fields={fields}
      about="A device that has no secret in the file gets a new one."
      onClose={onClose}
      send={async (entries, watch) => {
        const { failed, all } = await addDevices(
          workspace.id,
          entries,
          { channel: channel?.id, group: group?.id },
          watch,
        );
        if (!all.length) return { failed };
        const rows = all.map(m => [
          String(m.entry.values.name),
          String(m.entry.values.external_id ?? ""),
          m.id,
          m.key ?? "",
        ]);
        return {
          failed,
          keep: {
            name: "device-keys.csv",
            label: "Save the keys",
            about: "Each device signs in with its id and its key. Keep the file where only you can read it.",
            text: csv([["Name", "Serial", "Id", "Key"], ...rows]),
          },
        };
      }}
    >
      <div className="two">
        <Field label="Channel (optional)" hint="Where all of them send, and what they listen to.">
          {p => <Picker {...p} kind="channel" value={channel} onChange={setChannel} />}
        </Field>
        <Field label="Group (optional)" hint="Where all of them are put.">
          {p => <Picker {...p} kind="group" value={group} onChange={setGroup} />}
        </Field>
      </div>
    </ImportDialog>
  );
}

const peopleFields: ImportField[] = [
  { ...imported.name, also: ["Username"], example: "ada" },
  {
    name: "password",
    title: "Password",
    also: ["Secret"],
    example: "",
    read: text => {
      if (text.length < 8) throw new Error("at least 8 characters");
      return text;
    },
  },
  {
    name: "role",
    title: "Role",
    example: "Viewer",
    read: text => {
      const found = ROLES.find(([key, name]) => [key, name.toLowerCase()].includes(text.toLowerCase()));
      if (!found) throw new Error(`write ${ROLES.map(([, name]) => name).join(", ")}`);
      return found[0];
    },
  },
  { name: "email", title: "Email", example: "ada@example.com" },
];

/** `everywhere`: accounts of no workspace, so without a role. */
export function ImportPeople({ everywhere, onClose }: { everywhere?: boolean; onClose: () => void }) {
  const { workspace } = useApp();
  return (
    <ImportDialog
      what={everywhere ? ["account", "accounts"] : ["person", "people"]}
      fields={everywhere ? peopleFields.filter(f => f.name !== "role") : peopleFields}
      about={
        everywhere
          ? "Whoever has no password in the file gets one. Whoever has an email in it opens the link that is sent there before they sign in. Admins can add them to their workspaces by name."
          : "Whoever has no password in the file gets one, and whoever has no role is a guest. Whoever has an email in it opens the link that is sent there before they sign in."
      }
      onClose={onClose}
      send={async (entries, watch) => {
        const made: string[][] = [];
        const failed = await each(
          entries,
          async ({ values }) => {
            const { name, password, role, email } = values as Record<string, string | undefined>;
            const first = password ?? firstPassword();
            const person = { name: name ?? "", password: first, email, roles: rolesFrom(role ?? "guest") };
            await addPerson(everywhere ? undefined : workspace.id, person);
            made.push([name ?? "", first]);
          },
          watch,
        );
        if (!made.length) return { failed };
        return {
          failed,
          keep: {
            name: "first-passwords.csv",
            label: "Save the passwords",
            about:
              "They sign in with their name and this password. Give each only their own, and ask them to change it.",
            text: csv([["Name", "Password"], ...made]),
          },
        };
      }}
    />
  );
}
