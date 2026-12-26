// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a dashboard keeps of its charts, in its layout.

import { type Box, COLUMNS, room, settle } from "./grid";

export type WidgetKind = "line" | "area" | "bar" | "value" | "gauge" | "table" | "map" | "switch";

/** How wide and high a new one is, and how small it may be made. */
export const SIZES: Record<WidgetKind, { w: number; h: number; least: [w: number, h: number] }> = {
  line: { w: 6, h: 5, least: [3, 3] },
  area: { w: 6, h: 5, least: [3, 3] },
  bar: { w: 6, h: 5, least: [3, 3] },
  value: { w: 3, h: 4, least: [2, 2] },
  gauge: { w: 3, h: 4, least: [2, 3] },
  table: { w: 6, h: 5, least: [3, 3] },
  map: { w: 6, h: 6, least: [3, 4] },
  switch: { w: 3, h: 4, least: [2, 3] },
};

export interface Widget extends Partial<Box> {
  type: WidgetKind;
  title?: string;
  /** Id or route. */
  channel: string;
  measurement?: string;
  /** Serial or id: only this device. */
  device?: string;
  /** Of a gauge. */
  min?: number;
  max?: number;
  /** Of a switch: the channel its device listens on, where that is another one, by id or route. */
  to?: string;
  subtopic?: string;
  /** Of twelve columns, where it has no place yet. */
  width?: number;
}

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
export const layoutWith = (layout: unknown, widgets: Widget[]) => ({
  ...parsed(layout),
  widgets: [...widgets, ...all(layout).filter(w => !known(w))],
});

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
