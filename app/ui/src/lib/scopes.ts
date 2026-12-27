// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What an access token may do: as Atom keeps it, one action on one model, and
// as a person chooses it, by the things there are.

import type { Scope } from "../api/atom";

export interface Part {
  key: string;
  name: string;
  model: string;
  /** Single ones can be chosen, found by this. */
  kind?: "device" | "channel" | "group";
  may: [action: string, name: string][];
}

const ALL: Part["may"] = [
  ["read", "see"],
  ["create", "add"],
  ["update", "change"],
  ["delete", "delete"],
];
const without = (action: string) => ALL.filter(([a]) => a !== action);

export const PARTS: Part[] = [
  // Atom registers devices, and that takes more than a token's rights on them.
  { key: "devices", name: "Devices", model: "Device", kind: "device", may: without("create") },
  { key: "channels", name: "Channels", model: "Channel", kind: "channel", may: ALL },
  {
    key: "messages",
    name: "Messages",
    model: "Channel",
    kind: "channel",
    may: [
      ["read_messages", "read"],
      ["publish", "send"],
      ["subscribe", "listen"],
    ],
  },
  { key: "groups", name: "Groups", model: "Group", kind: "group", may: ALL },
  { key: "types", name: "Device types", model: "DeviceType", may: without("delete") },
  { key: "dashboards", name: "Dashboards", model: "Dashboard", may: ALL },
];

/** The readers ask these too, for whose messages somebody gets of a channel. */
const WITH_READING = ["Device", "Workspace"];
/** The most scopes Atom takes for one token. */
export const MOST = 100;

export interface Chosen {
  may: string[];
  /** The ids of those it is about; none for all of them. */
  only: string[];
  /** Only for the ones in `only`, also while none is chosen yet. */
  some?: boolean;
}
export type Choice = Record<string, Chosen>;

/** Single ones are wanted, and none is chosen: that must not become all of them. */
export const isOpen = ({ may, only, some }: Chosen) =>
  Boolean(some) && !only.length && may.some(a => a !== "create");

export function scopesOf(choice: Choice, workspace: string): Scope[] {
  const scopes: Scope[] = [];
  for (const { key, model } of PARTS) {
    const { may, only, some } = choice[key] ?? { may: [], only: [] };
    for (const action of may) {
      if (some && !only.length && action !== "create") continue;
      const one = { model, action, tenant_id: workspace };
      // What is not there yet can't be chosen.
      if (!only.length || action === "create") scopes.push(one);
      else for (const record_id of only) scopes.push({ ...one, record_id });
      if (action === "read_messages") for (const model of WITH_READING) scopes.push({ ...one, model });
    }
  }
  return scopes;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every(v => b.includes(v));

/** What of it can be chosen here, and the rest, to be kept as it is. */
export function choiceOf(scopes: Scope[], workspace: string): { choice: Choice; rest: Scope[] } {
  const here = scopes.filter(s => s.tenant_id === workspace);
  const choice: Choice = {};
  const known = new Set<Scope>();
  for (const { key, model, kind, may } of PARTS) {
    const mine = here.filter(s => s.model === model && may.some(([a]) => a === s.action));
    if (!mine.length) continue;
    const of = (action: string) => mine.filter(s => s.action === action).map(s => s.record_id ?? "");
    const actions = may.map(([a]) => a).filter(a => of(a).length);
    const sets = actions.map(a => (a === "create" ? [] : of(a))).filter(s => s.length);
    const only = sets[0] ?? [""];
    const all = same(only, [""]);
    // The same ones for every action: another mix was made elsewhere.
    const plain =
      sets.every(s => same(s, only)) &&
      of("create").every(r => !r) &&
      (all || (kind !== undefined && !only.includes("")));
    if (!plain) continue;
    choice[key] = { may: actions, only: all ? [] : only };
    for (const s of mine) known.add(s);
  }
  if (choice.messages?.may.includes("read_messages"))
    for (const s of here)
      if (s.action === "read_messages" && !s.record_id && WITH_READING.includes(s.model)) known.add(s);
  return { choice, rest: scopes.filter(s => !known.has(s)) };
}

/** Such as "Devices: see, change (2 of them)". */
export function inWords(scopes: Scope[], workspace: string): string[] {
  const { choice, rest } = choiceOf(scopes, workspace);
  const said = PARTS.flatMap(({ key, name, may }) => {
    const chosen = choice[key];
    if (!chosen) return [];
    const what = may.filter(([a]) => chosen.may.includes(a)).map(([, said]) => said);
    return `${name}: ${what.join(", ")}${chosen.only.length ? ` (${chosen.only.length} of them)` : ""}`;
  });
  if (rest.some(s => s.tenant_id === workspace)) said.push("More, chosen elsewhere");
  if (rest.some(s => s.tenant_id !== workspace)) said.push("Something outside this workspace");
  return said;
}
