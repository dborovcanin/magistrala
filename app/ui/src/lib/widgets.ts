// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a dashboard keeps of its charts, in its layout.

export const KINDS = {
  line: "Lines over time",
  bar: "Bars, latest of each device",
  value: "One number",
  gauge: "Gauge",
  table: "Table",
} as const;
export type WidgetKind = keyof typeof KINDS;

export interface Widget {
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
  /** Of twelve columns. */
  width?: 3 | 6 | 12;
}

export function widgetsOf(layout: unknown): Widget[] {
  try {
    const value = typeof layout === "string" ? JSON.parse(layout) : layout;
    return Array.isArray(value?.widgets) ? value.widgets.filter((w: Widget) => w?.type in KINDS) : [];
  } catch {
    return [];
  }
}

export const widthOf = (w: Widget) => w.width ?? (w.type === "value" || w.type === "gauge" ? 3 : 6);

/** The next round number, for the end of a scale: 3.2 gives 5, 72 gives 100. */
export function roundUp(value: number): number {
  if (value <= 0) return 1;
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5].find(n => n * size >= value) ?? 10) * size;
}
