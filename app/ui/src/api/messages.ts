// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What devices sent. The readers keep it, and the publish proxy takes more.

import { call, query, request } from "./client";

export interface Message {
  channel?: string;
  subtopic?: string;
  /** Id of the device that was connected; a gateway sends for others. */
  publisher: string;
  /** Serial of the device that the message is about, where it says so. */
  device_id?: string;
  protocol: string;
  name?: string;
  unit?: string;
  /** Nanoseconds since 1970. */
  time: number;
  value?: number;
  string_value?: string;
  bool_value?: boolean;
  data_value?: string;
}

export interface Range {
  /** Milliseconds since 1970. */
  from: number;
  to: number;
}

/** How a number, or a text, is compared: "ge" is a text that has it in it. */
export type Comparator = "eq" | "lt" | "le" | "gt" | "ge";
export type Aggregation = "AVG" | "MIN" | "MAX" | "SUM" | "COUNT";

/** Which messages are wanted, beside when they were sent and by whom. */
export interface Only {
  subtopic?: string;
  /** As the device sent it, with what it puts before it. */
  name?: string;
  protocol?: string;
  comparator?: Comparator;
  v?: number;
  vs?: string;
  vb?: "true" | "false";
}

export interface MessageQuery extends Partial<Range>, Only {
  /** Serials. */
  devices?: string[];
  publisher?: string;
  /** Messages that are JSON are kept by the last part of their subtopic. */
  format?: string;
  limit?: number;
  offset?: number;
  aggregation?: Aggregation;
  interval?: string;
}

export interface MessagePage<M = Message> {
  total: number;
  messages: M[] | null;
  /** They were made up by the development server. */
  sample: boolean;
}

export const MOST = 1000;
const NANO = 1e6;

export async function messages<M = Message>(
  workspace: string,
  channel: string,
  q: MessageQuery,
  signal?: AbortSignal,
): Promise<MessagePage<M>> {
  const { devices, from, to, ...rest } = q;
  const answer = await request(
    `/${workspace}/channels/${channel}/messages${query({
      ...rest,
      device_ids: devices,
      from: from && Math.round(from) * NANO,
      to: to && Math.round(to) * NANO,
    })}`,
    { signal },
  );
  return { ...(await answer.json()), sample: answer.headers.has("X-Sample-Data") };
}

/** A message of any shape, not of measurements. */
export interface JsonMessage
  extends Pick<Message, "subtopic" | "publisher" | "device_id" | "protocol" | "time"> {
  payload: Record<string, unknown>;
}

export async function jsonMessages(
  workspace: string,
  channel: string,
  q: MessageQuery & { format: string },
  signal?: AbortSignal,
): Promise<MessagePage<JsonMessage>> {
  type Kept = Omit<JsonMessage, "time"> & { created: number };
  const page = await messages<Kept>(workspace, channel, q, signal);
  return { ...page, messages: (page.messages ?? []).map(({ created, ...m }) => ({ ...m, time: created })) };
}

type Timed = Pick<Message, "time" | "publisher" | "device_id" | "subtopic"> & { name?: string };
const sameAs = (m: Timed) => [m.time, m.publisher, m.device_id, m.name, m.subtopic].join("\n");

/**
 * All that was sent in a while, newest first. Each page is asked for by time,
 * from where the last one ended: the reader would count through all the pages
 * before it otherwise. `most` of them, at the most.
 */
export async function every<M extends Timed>(
  ask: (part: Range & { limit: number; offset: number }) => Promise<{ messages: M[] | null }>,
  range: Range,
  most: number,
  tell?: (n: number) => void,
): Promise<M[]> {
  const found = new Map<string, M>();
  let to = range.to;
  let offset = 0;
  while (found.size < most) {
    const page = (await ask({ from: range.from, to, limit: MOST, offset })).messages ?? [];
    for (const m of page) found.set(sameAs(m), m);
    tell?.(found.size);
    const last = page.at(-1);
    if (!last || page.length < MOST) break;
    // Those of the same millisecond come once more, and are known by then.
    const next = Math.floor(last.time / NANO) + 1;
    offset = next < to ? 0 : offset + MOST;
    to = Math.min(to, next);
  }
  return [...found.values()].slice(0, most);
}

/** Who was heard on a channel, and when last. */
export interface Heard {
  /** The serial of a device, or the id of what sent for it. */
  who: string;
  /** Milliseconds since 1970. */
  at: number;
  count: number;
}

/** The devices that a gateway sent for. */
export async function heardBy(
  workspace: string,
  channel: string,
  gateway: string,
  range: Range,
  signal?: AbortSignal,
) {
  type Answer = { devices: { device_id: string; last_seen: number; message_count: number }[] | null };
  const { devices } = await stats<Answer>(
    workspace,
    channel,
    "devices",
    { publisher: gateway },
    range,
    signal,
  );
  return (devices ?? []).map(d => heard(d.device_id, d.last_seen, d.message_count));
}

/** What sent for a device, or the device itself. */
export async function sentFor(
  workspace: string,
  channel: string,
  serial: string,
  range: Range,
  signal?: AbortSignal,
) {
  type Answer = { publishers: { publisher: string; last_seen: number; message_count: number }[] | null };
  const of = { device_id: serial };
  const { publishers } = await stats<Answer>(workspace, channel, "publishers", of, range, signal);
  return (publishers ?? []).map(p => heard(p.publisher, p.last_seen, p.message_count));
}

const heard = (who: string, at: number, count: number): Heard => ({ who, at: at / NANO, count });

const stats = <T>(
  workspace: string,
  channel: string,
  what: string,
  of: Record<string, string>,
  { from, to }: Range,
  signal?: AbortSignal,
) => {
  const asked = { ...of, from: Math.round(from) * NANO, to: Math.round(to) * NANO, limit: MOST };
  return call<T>(`/${workspace}/channels/${channel}/${what}${query(asked)}`, { signal });
};

export const publish = (
  workspace: string,
  channel: string,
  message: { device_id?: string; subtopic?: string; payload: unknown },
) => call<void>(`/${workspace}/channels/${channel}/messages`, { body: message });

/** One line of a chart: one measurement of one device. */
export interface Series {
  key: string;
  /** Serial or id of the device it is about. */
  device: string;
  byserial: boolean;
  name: string;
  unit?: string;
  /** It is on or off, and its points are 1 and 0. */
  onoff?: boolean;
}

/** The measurement without the serial that senders put before it. */
export function measurement(m: Pick<Message, "name" | "device_id">): string {
  let name = m.name ?? "";
  if (m.device_id && name.startsWith(m.device_id)) name = name.slice(m.device_id.length);
  return name.replace(/^[:/._-]+/, "").replace(/^.*:(?=.)/, "") || "value";
}

export const seriesOf = (m: Message): Series => ({
  key: `${m.device_id || m.publisher}\n${m.name ?? ""}`,
  device: m.device_id || m.publisher,
  byserial: Boolean(m.device_id),
  name: m.name ?? "",
  unit: m.unit,
  onoff: m.bool_value !== undefined || undefined,
});

export type Point = [at: number, value: number];

export interface Line extends Series {
  points: Point[];
  /** Where it was sent, in a chart that may be of several channels. */
  channel?: string;
}

const number = (m: Message) => m.value ?? (m.bool_value === undefined ? undefined : Number(m.bool_value));

/** The lines in these messages, oldest point first. */
export function lines(all: Message[]): Line[] {
  const found = new Map<string, Line>();
  for (const m of all) {
    const value = number(m);
    if (value === undefined) continue;
    const s = seriesOf(m);
    const line = found.get(s.key) ?? { ...s, points: [] };
    line.points.push([m.time / NANO, value]);
    found.set(s.key, line);
  }
  for (const line of found.values()) line.points.sort((a, b) => a[0] - b[0]);
  return [...found.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export const STEPS: [string, number][] = [
  ["10 seconds", 10],
  ["1 minute", 60],
  ["5 minutes", 300],
  ["15 minutes", 900],
  ["1 hour", 3600],
  ["6 hours", 21600],
  ["1 day", 86400],
];

/** The step that gives a chart a few hundred points. */
export function step({ from, to }: Range): string {
  const wanted = (to - from) / 1000 / 300;
  return (STEPS.find(([, seconds]) => seconds >= wanted) ?? STEPS.at(-1))?.[0] ?? "1 hour";
}

export interface Averaged {
  of?: Aggregation;
  /** Over how long: "5 minutes". */
  by?: string;
  only?: Only;
}

/**
 * A line over the whole range. A long one is averaged by the reader, which
 * averages everything it is asked for into one, so each line is asked alone.
 * On and off have no average: of those, the newest come as they were sent.
 */
export async function averaged(
  workspace: string,
  channel: string,
  line: Series,
  range: Range,
  signal?: AbortSignal,
  { of = "AVG", by = step(range), only }: Averaged = {},
): Promise<Line> {
  const page = await messages(
    workspace,
    channel,
    {
      ...only,
      ...range,
      name: line.name,
      ...(line.byserial ? { devices: [line.device] } : { publisher: line.device }),
      ...(line.onoff ? {} : { aggregation: of, interval: by }),
      limit: MOST,
    },
    signal,
  );
  const points = (page.messages ?? []).flatMap((m): Point[] => {
    const value = number(m);
    return value === undefined ? [] : [[m.time / NANO, value]];
  });
  return { ...line, points: points.sort((a, b) => a[0] - b[0]) };
}

export function shown(m: Message): string {
  if (m.value !== undefined) return m.value.toLocaleString(undefined, { maximumFractionDigits: 3 });
  if (m.bool_value !== undefined) return m.bool_value ? "On" : "Off";
  return m.string_value ?? m.data_value ?? "";
}
