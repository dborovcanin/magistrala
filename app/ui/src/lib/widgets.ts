// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a dashboard keeps of its charts, in its layout.

import type { Aggregation } from "../api/messages";
import { type Box, COLUMNS, room, settle } from "./grid";
import { SPANS, type Span } from "./messages";

export type WidgetKind =
  | "line"
  | "area"
  | "columns"
  | "bar"
  | "pie"
  | "value"
  | "gauge"
  | "table"
  | "map"
  | "route"
  | "switch"
  | "slider"
  | "count"
  | "list";

/** How wide and high a new one is, and how small it may be made. */
export const SIZES: Record<WidgetKind, { w: number; h: number; least: [w: number, h: number] }> = {
  line: { w: 6, h: 5, least: [3, 3] },
  area: { w: 6, h: 5, least: [3, 3] },
  columns: { w: 6, h: 5, least: [3, 3] },
  bar: { w: 6, h: 5, least: [3, 3] },
  pie: { w: 4, h: 5, least: [3, 3] },
  value: { w: 3, h: 4, least: [2, 2] },
  gauge: { w: 3, h: 4, least: [2, 3] },
  table: { w: 6, h: 5, least: [3, 3] },
  map: { w: 6, h: 6, least: [3, 4] },
  route: { w: 6, h: 6, least: [3, 4] },
  switch: { w: 3, h: 4, least: [2, 3] },
  slider: { w: 3, h: 4, least: [2, 3] },
  count: { w: 3, h: 3, least: [2, 2] },
  list: { w: 6, h: 5, least: [3, 3] },
};

/** Where the messages of a chart come from. */
export interface Source {
  /** Id or route. */
  channel: string;
  measurement?: string;
  /** Serial or id: only this device. */
  device?: string;
}

export const COUNTED = ["Device", "Channel", "Group"] as const;
export type Counted = (typeof COUNTED)[number];

export interface Widget extends Partial<Box>, Source {
  type: WidgetKind;
  title?: string;
  /** Others in the same chart. */
  more?: Source[];
  /** How far back, where that is not as far as the rest of the dashboard. */
  span?: Span;
  /** One number of all that was sent in that time, or in each part of it. */
  of?: Aggregation;
  /** How long each part is: "5 minutes". */
  by?: string;
  /** Of a gauge, and of a slider, that goes by steps. */
  min?: number;
  max?: number;
  step?: number;
  /** Of a switch: the channel its device listens on, where that is another one, by id or route. */
  to?: string;
  subtopic?: string;
  /** What is counted or listed, and only those with this in their name or tags. */
  model?: Counted;
  search?: string;
  /** Of a map: the group whose area is drawn, with its devices. */
  group?: string;
  /** Of twelve columns, where it has no place yet. */
  width?: number;
}

/** They send something to a device. */
export const acts = (type: WidgetKind) => type === "switch" || type === "slider";
/** They are about records, and not about messages. */
export const counts = (type: WidgetKind) => type === "count" || type === "list";
/** They can have several things in them. */
export const joins = (type: WidgetKind) =>
  !acts(type) && !counts(type) && type !== "value" && type !== "gauge";
export const overTime = (type: WidgetKind) => type === "line" || type === "area" || type === "columns";
/** They show one number for each thing. */
export const sums = (type: WidgetKind) => ["bar", "pie", "value", "gauge", "table"].includes(type);

/** Where its messages come from, one after another. */
export function sourcesOf(w: Widget): Source[] {
  // A map of a group needs none.
  if (counts(w.type) || (w.type === "map" && w.group && !w.channel)) return [];
  return [w, ...((joins(w.type) && w.more) || [])];
}

/** Whether there is all that it needs. */
export const complete = (w: Widget) =>
  counts(w.type) ||
  (sourcesOf(w).every(s => s.channel) && (!acts(w.type) || Boolean(w.device && w.measurement)));

function parsed(layout: unknown): { widgets?: unknown } {
  try {
    const value = typeof layout === "string" ? JSON.parse(layout) : layout;
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
const known = (w: Widget | null) => Boolean(w && Object.hasOwn(SIZES, w.type));
const all = (layout: unknown): Widget[] => {
  const { widgets } = parsed(layout);
  return Array.isArray(widgets) ? widgets : [];
};

export const widgetsOf = (layout: unknown) => all(layout).filter(known);

/** The layout with these charts in it. What other programs keep there stays. */
export const layoutWith = (layout: unknown, widgets: Widget[], begins?: Begins) => ({
  ...parsed(layout),
  ...begins,
  widgets: [...widgets, ...all(layout).filter(w => !known(w))],
});

/** What a dashboard begins with: how far back, and how often it looks again, in milliseconds. */
export interface Begins {
  span?: Span;
  follow?: number;
}
export function beginsOf(layout: unknown): Begins {
  const { span, follow } = parsed(layout) as Begins;
  return {
    span: typeof span === "string" && Object.hasOwn(SPANS, span) ? span : undefined,
    follow: typeof follow === "number" && follow >= 1000 ? follow : undefined,
  };
}

const whole = (n: unknown, least: number) => Number.isInteger(n) && (n as number) >= least;

/** Where each is. Those without a place get one after another, in the first room there is. */
export function placed(widgets: Widget[]): Box[] {
  const boxes: Box[] = [];
  for (const { type, x, y, w, h, width } of widgets) {
    const size = SIZES[type];
    const has = whole(x, 0) && whole(y, 0) && whole(w, 1) && whole(h, 1) && Number(x) + Number(w) <= COLUMNS;
    const wide = width ?? (widgets.length === 1 ? COLUMNS : size.w);
    boxes.push(has ? ({ x, y, w, h } as Box) : room(boxes, Math.min(COLUMNS, Math.max(1, wide)), size.h));
  }
  return settle(boxes);
}

/** The next round number, for the end of a scale: 3.2 gives 5, 72 gives 100. */
export function roundUp(value: number): number {
  if (value <= 0) return 1;
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5].find(n => n * size >= value) ?? 10) * size;
}
