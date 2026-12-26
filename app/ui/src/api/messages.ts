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

export interface MessageQuery extends Partial<Range> {
  name?: string;
  /** Serials. */
  devices?: string[];
  publisher?: string;
  subtopic?: string;
  limit?: number;
  offset?: number;
  aggregation?: "AVG" | "MIN" | "MAX" | "SUM" | "COUNT";
  interval?: string;
}

export interface MessagePage {
  total: number;
  messages: Message[] | null;
  /** They were made up by the development server. */
  sample: boolean;
}

export const MOST = 1000;
const NANO = 1e6;

export async function messages(
  workspace: string,
  channel: string,
  q: MessageQuery,
  signal?: AbortSignal,
): Promise<MessagePage> {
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

const STEPS: [string, number][] = [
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
): Promise<Line> {
  const page = await messages(
    workspace,
    channel,
    {
      ...range,
      name: line.name,
      ...(line.byserial ? { devices: [line.device] } : { publisher: line.device }),
      ...(line.onoff ? {} : { aggregation: "AVG", interval: step(range) }),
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

/** For a spreadsheet, which must not take a text that starts with = for a formula. */
export function csv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    let text = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map(r => r.map(cell).join(",")).join("\r\n");
}
