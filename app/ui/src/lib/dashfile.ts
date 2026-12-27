// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A dashboard as a file, to keep or to make another one of. The files of the
// UI before this one are read, too.

import type { Aggregation } from "../api/messages";
import { type Counted, type Source, type Widget, type WidgetKind, widgetsOf } from "./widgets";

export interface DashboardFile {
  name: string;
  description?: string;
  tags?: string;
  widgets: Widget[];
  /** The names of what this UI has no chart for. */
  left: string[];
}

type Data = Record<string, unknown>;
const object = (v: unknown): Data => (v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const number = (v: unknown) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
/** Without what isn't there, so that the file has only what says something. */
const tidy = <T extends object>(of: T): T =>
  Object.fromEntries(Object.entries(of).filter(([, v]) => v !== undefined)) as T;

/**
 * The text of the file. Channels and devices are in it by their route and
 * serial, where they have one: these mean the same in another workspace.
 */
export function written(
  of: { name?: string | null; description?: string | null; tags?: string | null },
  widgets: Widget[],
  route: (channel: string) => string | null | undefined,
  serial: (device: string) => string | null | undefined,
): string {
  const portable = <S extends Partial<Source>>(s: S): S =>
    tidy({
      ...s,
      channel: s.channel && (route(s.channel) || s.channel),
      device: s.device && (serial(s.device) || s.device),
    });
  const file = {
    name: of.name ?? "Dashboard",
    description: of.description ?? undefined,
    tags: of.tags ?? undefined,
    layout: {
      widgets: widgets.map(w =>
        tidy({ ...portable(w), to: w.to && (route(w.to) || w.to), more: w.more?.map(portable) }),
      ),
    },
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const KINDS: Record<string, WidgetKind> = {
  line_chart: "line",
  area_chart: "area",
  // Its bars stood along the time.
  bar_chart: "columns",
  pie_chart: "pie",
  gauge_chart: "gauge",
  value_card: "value",
  count_card: "count",
  table_card: "list",
  map: "map",
  route_map: "route",
  polygon_map: "map",
  switch: "switch",
  slider: "slider",
};
const MODELS: Record<string, Counted> = {
  device: "Device",
  client: "Device",
  channel: "Channel",
  group: "Group",
};

/** One chart of the UI before this one. */
function before(kept: Data): Widget | undefined {
  const chart = object(kept.chart);
  const type = KINDS[String(chart.chartType ?? chart.cardType ?? chart.type)];
  if (!type) return;
  const sources = [...list(chart.dataSources), chart.dataSource]
    .map(object)
    .filter(s => Object.keys(s).length);
  const [first = {}] = sources;
  const from = (s: Data): Source =>
    tidy({
      channel: text(object(s.channel).id) ?? "",
      device: text(object(s.client).id),
      measurement: text(s.valueName) ?? text(chart.valueName) ?? text(s.label),
    });
  const title = text(kept.title);
  if (type === "count" || type === "list")
    return tidy({
      type,
      title,
      channel: "",
      model: MODELS[String(first.entity)] ?? "Device",
      search: text(first.tags),
    });
  if (type === "map") return tidy({ type, title, channel: "", group: text(object(first.entity).id) });
  const summed = object(chart.dataType);
  const of = String(summed.method ?? "").toUpperCase();
  const more = sources.slice(1).map(from);
  return tidy({
    type,
    title,
    ...from(first),
    more: more.length ? more : undefined,
    of: ["AVG", "MIN", "MAX", "SUM", "COUNT"].includes(of) ? (of as Aggregation) : undefined,
    min: number(first.minValue),
    max: number(first.maxValue),
    step: number(chart.steps),
    subtopic: text(chart.subtopic),
  });
}

/** Reads a file. It throws, in words for people, where it is none of a dashboard. */
export function readFile(content: string): DashboardFile {
  let file: Data;
  try {
    file = object(JSON.parse(content));
  } catch {
    throw new Error("This is not a file of a dashboard: it isn't JSON.");
  }
  const { layout } = file;
  const kept = object(object(file.metadata).widget);
  const old = Object.keys(kept).length > 0;
  if (!old && !Array.isArray(object(layout).widgets))
    throw new Error("This is not a file of a dashboard: it has no charts in it.");
  const about = {
    name: text(file.name) ?? "Dashboard from a file",
    description: text(file.description),
    tags:
      text(file.tags) ??
      (list(file.tags)
        .flatMap(t => text(t) ?? [])
        .join(", ") ||
        undefined),
  };
  if (!old) return { ...about, widgets: widgetsOf(layout), left: [] };
  const boxes = new Map(list(object(layout).lg).map(b => [String(object(b).i), object(b)]));
  const left: string[] = [];
  const widgets = Object.entries(kept).flatMap(([id, one]): Widget[] => {
    const widget = before(object(one));
    if (!widget) {
      left.push(text(object(one).title) ?? "A chart without a title");
      return [];
    }
    const { x, y, w, h } = boxes.get(id) ?? {};
    return [tidy({ ...widget, x: number(x), y: number(y), w: number(w), h: number(h) })];
  });
  // As they stood, from the top.
  widgets.sort((a, b) => (a.y ?? 1e6) - (b.y ?? 1e6) || (a.x ?? 0) - (b.x ?? 0));
  return { ...about, widgets, left };
}
