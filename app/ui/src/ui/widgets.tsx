// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The charts of a dashboard. What they are about is chosen in `widget-form`.

import {
  ChartArea,
  ChartColumn,
  ChartColumnBig,
  ChartLine,
  ChartPie,
  CircleGauge,
  Hash,
  List,
  MapPinned,
  Route,
  SlidersHorizontal,
  Table2,
  Tally5,
  ToggleRight,
} from "lucide-react";
import { memo, type ReactNode, useMemo } from "react";
import type * as atom from "../api/atom";
import * as msg from "../api/messages";
import { To, useCount, useParts, useRecords } from "../lib/app";
import { MOST_LINES } from "../lib/colours";
import {
  about,
  label,
  nameOf,
  nameOfLine,
  rangeOf,
  SPANS,
  useDevices,
  useFull,
  useSeveral,
  useTotals,
} from "../lib/messages";
import { areaOf, halfOf, moving, type Place, placeOf, routes, writtenPlace } from "../lib/places";
import { barStep, parts, secondsOf, TOTALS } from "../lib/totals";
import {
  acts,
  type Counted,
  complete,
  counts,
  overTime,
  roundUp,
  sourcesOf,
  sums,
  type Widget,
  type WidgetKind,
} from "../lib/widgets";
import { Chart, colour, figure, said } from "./chart";
import { Ago, Empty, Tags } from "./kit";
import type { Drawn, Pin } from "./map";
import { Pie } from "./pie";
import { MapView } from "./place";
import { Slider, Toggle } from "./toggle";

export const KINDS: Record<WidgetKind, { name: string; about: string; icon: typeof Hash }> = {
  line: { name: "Line chart", about: "Values over time", icon: ChartLine },
  area: { name: "Area chart", about: "Amounts over time, from zero", icon: ChartArea },
  columns: { name: "Bars over time", about: "Amounts for each hour or day", icon: ChartColumn },
  bar: { name: "Bar chart", about: "The devices beside each other", icon: ChartColumnBig },
  pie: { name: "Pie chart", about: "How much of the whole each has", icon: ChartPie },
  value: { name: "Value", about: "One number, the latest", icon: Hash },
  gauge: { name: "Gauge", about: "The latest, on a scale", icon: CircleGauge },
  table: { name: "Table", about: "The latest of everything", icon: Table2 },
  map: { name: "Map", about: "Where the devices are", icon: MapPinned },
  route: { name: "Route", about: "Where something went", icon: Route },
  switch: { name: "Switch", about: "Turns something on or off", icon: ToggleRight },
  slider: { name: "Slider", about: "Sets something to a number", icon: SlidersHorizontal },
  count: { name: "Count", about: "How many devices there are", icon: Tally5 },
  list: { name: "List", about: "Devices, channels or groups", icon: List },
};

export const MODELS: Record<Counted, { name: string; path: string }> = {
  Device: { name: "Devices", path: "device" },
  Channel: { name: "Channels", path: "channel" },
  Group: { name: "Groups", path: "group" },
};

export const titleOf = (w: Widget, channel?: string | null) => {
  if (w.title) return w.title;
  if (counts(w.type)) return MODELS[w.model ?? "Device"].name;
  return w.measurement ? label(w.measurement) : (channel ?? KINDS[w.type].name);
};

const OTHER = { Channel: "route", Device: "external_id" } as const;

/** Finds channels by id or route, and devices by id or serial, all of a page in one question. */
export function useNamed<M extends keyof typeof OTHER>(model: M, named: (string | undefined)[]) {
  const all = [...new Set(named.filter(n => n !== undefined && n !== ""))].sort() as string[];
  const isId = (v: string) => /^[0-9a-f-]{36}$/.test(v);
  const ids = all.filter(isId);
  const others = all.filter(v => !isId(v));
  const other = OTHER[model];
  const byId = useRecords(
    model,
    { filters: [{ field: "id", op: "in", values: ids }], limit: 100 },
    ids.length > 0,
  );
  const byOther = useRecords(
    model,
    { filters: [{ field: other, op: "in", values: others }], limit: 100 },
    others.length > 0,
  );
  const found = [...(byId.data?.items ?? []), ...(byOther.data?.items ?? [])];
  return {
    ready: (!ids.length || !byId.isPending) && (!others.length || !byOther.isPending),
    of: (name: string | undefined): atom.Row<M> | undefined =>
      name ? found.find(r => r.id === name || (r as Record<string, unknown>)[other] === name) : undefined,
  };
}

/** What a source of a chart is about, as far as the person may see it. */
export interface Found {
  channel?: atom.Row<"Channel">;
  device?: atom.Row<"Device">;
}

interface Props {
  widget: Widget;
  /** One for each of its `sourcesOf`. */
  sources: Found[];
  /** Where a switch sends to. */
  to?: atom.Row<"Channel">;
  /** Only to look at, while it is arranged. */
  still?: boolean;
  range: msg.Range;
  /** The end of a chart's own time. */
  now: number;
}

/** Drawn again only for something new: not while others are dragged past it. */
export const WidgetView = memo(function WidgetView(p: Props) {
  if (counts(p.widget.type)) return <Records widget={p.widget} still={p.still} />;
  return complete(p.widget) ? (
    <Messages {...p} />
  ) : (
    <Frame title={titleOf(p.widget)} still={p.still}>
      <Empty tight title="Nothing is chosen for it yet.">
        <p>{p.still ? "C" : "Turn on “Edit mode”, and c"}hange it with the pencil at its corner.</p>
      </Empty>
    </Frame>
  );
});

function Frame({
  title,
  beside,
  still,
  scrolls,
  bare,
  from,
  children,
}: {
  /** Without one, what is in it has its own. */
  title?: string;
  beside?: ReactNode;
  still?: boolean;
  /** Longer than its place, perhaps: then the keys scroll it. */
  scrolls?: string;
  /** What is in it fills it by itself. */
  bare?: boolean;
  /** Where it comes from, below it. */
  from?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card widget" inert={still}>
      {title && (
        <h3>
          <span className="cut">{title}</span>
          {beside && <span className="soft">{beside}</span>}
        </h3>
      )}
      {bare ? (
        children
      ) : (
        <div className="inside" {...(scrolls && { role: "region", tabIndex: 0, "aria-label": scrolls })}>
          {children}
        </div>
      )}
      {from && <p className="soft from cut">{from}</p>}
    </section>
  );
}

const MOST_BARS = 12;
const MOST_ROWS = 60;

interface One {
  line: msg.Line;
  value: number;
  at: number;
  onoff?: boolean;
  unit?: string;
}

function Messages({ widget: w, sources, to, still, range: shared, now }: Props) {
  const range = useMemo(() => (w.span ? rangeOf(w.span, now) : shared), [w.span, now, shared]);
  const asked = useMemo(
    () =>
      sourcesOf(w).map((s, i) => {
        const { channel, device } = sources[i] ?? {};
        return {
          channel: channel?.id,
          device: device ? { id: device.id, serial: device.external_id } : about(s.device),
        };
      }),
    [w, sources],
  );
  const recent = useSeveral(asked, range);
  /** All that came, and the part of it that is wanted. */
  const { every, all } = useMemo(() => {
    const from = sourcesOf(w);
    const every = from.flatMap((s, i) => {
      const { channel, device } = sources[i] ?? {};
      const mine = [s.device, device?.id, device?.external_id];
      return msg
        .lines(recent.data[i]?.messages ?? [])
        .filter(l => !s.device || mine.includes(l.device))
        .map(l => ({
          ...l,
          channel: channel?.id,
          // The same device may be in several channels.
          key: from.length > 1 ? `${i}\n${l.key}` : l.key,
          wanted: !s.measurement || nameOfLine(l) === s.measurement,
        }));
    });
    return { every, all: every.filter(l => l.wanted) };
  }, [recent.data, w, sources]);
  const cut = recent.data.some(r => (r?.total ?? 0) > (r?.messages.length ?? 0));

  // Over time
  const how = useMemo(() => {
    if (w.type === "columns") return { of: w.of ?? "AVG", by: w.by ?? barStep(range) };
    return w.of || w.by ? { of: w.of ?? "AVG", by: w.by ?? msg.step(range) } : undefined;
  }, [w.type, w.of, w.by, range]);
  const drawn = useMemo(() => {
    if (w.type === "route") return every.filter(l => halfOf(nameOfLine(l))).slice(0, 2 * MOST_LINES);
    return overTime(w.type) ? all.slice(0, MOST_LINES) : [];
  }, [w.type, every, all]);
  const loaded = useFull("", drawn, range, cut, how);
  // Those that are here in full are summed up here, without asking again.
  const full = loaded.map((l, i) =>
    how && l === drawn[i] && (!l.onoff || w.type === "columns")
      ? { ...l, points: parts(how.of, l.points, secondsOf(how.by)) }
      : l,
  );

  // One number of each, the largest first
  const lastOf = (l: msg.Line) => l.points.at(-1) as msg.Point;
  const latest = all.toSorted((a, b) => lastOf(b)[1] - lastOf(a)[1]);
  const newest = all.length ? all.reduce((a, b) => (lastOf(a)[0] >= lastOf(b)[0] ? a : b)) : undefined;
  const single = w.type === "value" || w.type === "gauge" || acts(w.type);
  const most = w.type === "bar" ? MOST_BARS : MOST_ROWS;
  const counted = single ? all.filter(l => l === newest) : latest.slice(0, most);
  const totalOf = useTotals(counted, range, cut, sums(w.type) ? w.of : undefined);
  const ones = counted
    .map((line): One => {
      const [at, last] = lastOf(line);
      const value = totalOf(line);
      if (value === undefined) return { line, value: last, at, onoff: line.onoff, unit: line.unit };
      return { line, value, at, unit: w.of === "COUNT" ? undefined : line.unit };
    })
    .sort((a, b) => b.value - a.value);

  const devices = useDevices(every.map(l => l.device));
  const name = (who: string) => nameOf(devices(who), who);
  const channel = sources[0]?.channel;
  const title = titleOf(w, channel?.name);
  // With different things in one chart, each says what it is, and in what.
  const several = new Set(all.map(nameOfLine)).size > 1;
  const units = new Set(all.map(l => (w.of === "COUNT" ? undefined : l.unit)));
  const unit = units.size === 1 ? [...units][0] : undefined;
  const sameDevice = new Set(all.map(l => l.device)).size === 1;
  const what = (l: msg.Line) => {
    const of = `${label(nameOfLine(l))}${l.unit && units.size > 1 ? ` (${l.unit})` : ""}`;
    return !several ? name(l.device) : sameDevice ? of : `${name(l.device)}, ${of}`;
  };
  const totalName = w.of && TOTALS.find(([of]) => of === w.of)?.[1];

  const placed = useMap(w, every, all, devices, unit, units.size);
  const { ways, last: ends } = useMemo(() => wayOf(w.type === "route" ? full : []), [w.type, full]);
  const route = useMemo(() => {
    const drawn = [...ways].map(
      ([who, way], i): Drawn => ({ key: who, name: name(who), way, colour: colour(i) }),
    );
    const pins = [...ends].map(([who, end]): Pin => ({ key: who, at: end.place, name: name(who) }));
    return { drawn, pins };
  }, [ways, ends, devices]);

  const inside = () => {
    if (sources.length && sources.every(s => !s.channel))
      return <Empty tight title="Its channel isn't there, or isn't shared with you." />;
    if (recent.isPending) return <span className="wait" style={{ height: "100%" }} />;
    if (recent.error) return <Empty tight title="Its messages can't be loaded now." />;
    if (acts(w.type)) {
      const who = asked[0];
      if (!who?.device || (!sources[0]?.device && !newest))
        return <Empty tight title="Its device isn't there, or isn't shared with you." />;
      if (w.to && !to) return <Empty tight title="The channel it sends to isn't shared with you." />;
      const it = {
        title,
        channel: who.channel ?? "",
        to: to?.id ?? who.channel ?? "",
        subtopic: w.subtopic,
        device: who.device,
        measurement: w.measurement ?? "value",
        last: newest && lastOf(newest),
        still,
      };
      return w.type === "switch" ? (
        <Toggle {...it} />
      ) : (
        <Slider {...it} min={w.min} max={w.max} step={w.step} unit={newest?.unit} />
      );
    }
    if (w.type === "map") {
      if (placed.pins.length || placed.drawn.length)
        return (
          <MapView
            label={title}
            pins={placed.pins}
            drawn={placed.drawn}
            scale={placed.scale}
            about={key =>
              key.split("\n").map(who => <Known key={who} who={who} it={devices(who)} of={latest} />)
            }
          />
        );
      if (!newest && channel) return <Empty tight title="No messages in this time." />;
      return (
        <Empty tight title="None of its devices says where it is.">
          <p>Put it under “Location”, where a device is edited.</p>
        </Empty>
      );
    }
    if (w.type === "route")
      return route.pins.length ? (
        <MapView
          label={title}
          pins={route.pins}
          drawn={route.drawn}
          about={who => (
            <>
              <Known who={who} it={devices(who)} of={[]} />
              <span className="soft">
                was here <Ago at={ends.get(who)?.at} />
              </span>
            </>
          )}
        />
      ) : (
        <Empty tight title="Nothing said where it was in this time.">
          <p>A device says it with two measurements, latitude and longitude.</p>
        </Empty>
      );
    const first = ones[0];
    if (!newest || !first) return <Empty tight title="No messages in this time." />;
    switch (w.type) {
      case "line":
      case "area":
      case "columns":
        return (
          <Chart
            filled={w.type === "area"}
            bars={w.type === "columns" && how ? secondsOf(how.by) : undefined}
            title={title}
            unit={unit}
            onoff={w.type !== "columns" && all[0]?.onoff}
            lines={full.map((l, i) => ({ key: l.key, name: what(l), place: i, points: l.points }))}
            range={range}
            old={recent.isOld}
          />
        );
      case "bar": {
        const top = Math.max(...ones.map(o => Math.abs(o.value))) || 1;
        return (
          <ul className="bars">
            {ones.map(o => (
              <li key={o.line.key} title={new Date(o.at).toLocaleString()}>
                <span className="cut">{what(o.line)}</span>
                <span className="bar-of">
                  <i style={{ width: `${(Math.abs(o.value) / top) * 100}%` }} />
                </span>
                <span className="num">
                  {said(o.value, o.onoff)} {units.size > 1 && o.unit}
                </span>
              </li>
            ))}
          </ul>
        );
      }
      case "pie":
        return ones.some(o => o.value > 0) ? (
          <Pie
            title={title}
            unit={unit}
            parts={ones.map(o => ({ key: o.line.key, name: what(o.line), value: o.value }))}
          />
        ) : (
          <Empty tight title="There is nothing above zero to share out." />
        );
      case "value":
        return (
          <div className="inside middle">
            <p>
              <b>{name(first.line.device)}</b>
              <br />
              <span className="soft">
                {several && `${label(nameOfLine(first.line))}, `}
                {totalName ? totalName.toLowerCase() : <Ago at={first.at} />}
              </span>
            </p>
            <p className="figure num">
              {said(first.value, first.onoff)} <small className="soft">{first.unit}</small>
            </p>
          </div>
        );
      case "gauge": {
        const values = [first.value, ...first.line.points.map(p => p[1])];
        const min = w.min ?? Math.min(0, ...values);
        const max = w.max ?? (first.unit === "%" ? 100 : roundUp(Math.max(...values)));
        return <Arc title={title} value={first.value} min={min} max={max} unit={first.unit} />;
      }
      case "table":
        return (
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Measurement</th>
                  <th className="right">{totalName ?? "Latest"}</th>
                  <th className="extra">Sent</th>
                </tr>
              </thead>
              <tbody>
                {ones.map(o => (
                  <tr key={o.line.key}>
                    <td>{name(o.line.device)}</td>
                    <td>{label(nameOfLine(o.line))}</td>
                    <td className="right num">
                      {said(o.value, o.onoff)} <span className="soft">{o.unit}</span>
                    </td>
                    <td className="extra soft">
                      <Ago at={o.at} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  };

  const room = overTime(w.type) ? drawn.length : single ? all.length : ones.length;
  const own = overTime(w.type) && all.length > 0;
  const notes = [
    !["map", "route"].includes(w.type) && all.length > room && `${room} of ${all.length} shown`,
    placed.nowhere > 0 && placed.pins.length > 0 && `${placed.nowhere} without a location`,
    (w.type === "gauge" || acts(w.type)) && newest && name(newest.device),
    totalName && w.type !== "value" && w.type !== "table" && totalName.toLowerCase(),
    w.span && SPANS[w.span].name,
  ].filter(Boolean);
  const channels = [
    ...new Map(sources.flatMap(s => (s.channel ? [[s.channel.id, s.channel] as const] : []))),
  ];
  return (
    <Frame
      title={own ? undefined : title}
      beside={w.type === "bar" && unit}
      still={still}
      scrolls={w.type === "bar" || w.type === "table" ? title : undefined}
      bare={w.type === "value" && Boolean(newest)}
      from={
        channels.length > 0 && (
          <>
            {notes.length > 0 && `${notes.join(", ")}, `}
            {channels.map(([id, c], i) => (
              <span key={id}>
                {i > 0 && ", "}
                <To to={`/channel/${id}`}>{c.name}</To>
              </span>
            ))}
            {recent.data.some(r => r?.sample) && ", sample data"}
          </>
        )
      }
    >
      {inside()}
    </Frame>
  );
}

/** One device of a map, and what it said last. */
function Known({ who, it, of }: { who: string; it?: atom.Row<"Device">; of: msg.Line[] }) {
  return (
    <div>
      <b>{it ? <To to={`/device/${it.id}`}>{it.name}</To> : nameOf(it, who)}</b>
      {of
        .filter(l => l.device === who)
        .map(l => {
          const [at, value] = l.points.at(-1) as msg.Point;
          return (
            <div key={l.key}>
              {label(nameOfLine(l))}: {said(value, l.onoff)} {l.unit}{" "}
              <span className="soft">
                <Ago at={at} />
              </span>
            </div>
          );
        })}
    </div>
  );
}

function wayOf(lines: msg.Line[]) {
  const found = routes(lines.map(l => ({ device: l.device, name: nameOfLine(l), points: l.points })));
  const all = [...found].slice(0, MOST_LINES);
  return {
    ways: new Map(all.map(([who, way]) => [who, way.map(w => w.place)])),
    last: new Map(all.flatMap(([who, way]) => way.slice(-1).map(end => [who, end] as const))),
  };
}

type Devices = ReturnType<typeof useDevices>;
const NOBODY: atom.Row<"Device">[] = [];

/** What a map of the latest has on it: a point for each place, and the area of a group. */
function useMap(w: Widget, every: msg.Line[], all: msg.Line[], devices: Devices, unit?: string, units = 1) {
  const group = w.type === "map" ? w.group : undefined;
  const { drawn, inside } = useArea(group, !w.channel);
  const placed = useMemo((): { pins: Pin[]; scale?: [string, string] } => {
    if (w.type !== "map") return { pins: [] };
    if (!w.channel)
      return {
        pins: inside.flatMap((d): Pin[] => {
          const at = placeOf(d.metadata);
          return at ? [{ key: d.id, at, name: d.name ?? "A device" }] : [];
        }),
      };
    const places = moving(every.map(l => ({ device: l.device, name: nameOfLine(l), points: l.points })));
    const newestOf = new Map<string, { line: msg.Line; last: msg.Point }>();
    for (const line of all) {
      const last = line.points.at(-1);
      if (last && last[0] >= (newestOf.get(line.device)?.last[0] ?? 0))
        newestOf.set(line.device, { line, last });
    }
    // Those in one place, as in one building, are one point on the map.
    const spots = new Map<string, { at: Place; those: { line: msg.Line; last: msg.Point }[] }>();
    for (const [who, one] of newestOf) {
      const at = places.get(who) ?? placeOf(devices(who)?.metadata);
      if (!at) continue;
      const spot = spots.get(writtenPlace(at)) ?? { at, those: [] };
      spot.those.push(one);
      spots.set(writtenPlace(at), spot);
    }
    const shown = [...spots.values()];
    const values = shown.flatMap(s => s.those.map(one => one.last[1]));
    const [least, most] = [Math.min(...values), Math.max(...values)];
    const amounts = Boolean(w.measurement) && units === 1 && !all[0]?.onoff && most > least;
    const inUnit = (v: number) => `${said(v)} ${unit ?? ""}`.trim();
    return {
      scale: amounts ? [said(least), inUnit(most)] : undefined,
      pins: shown.map(({ at, those }): Pin => {
        const top = those.reduce((a, b) => (b.last[1] > a.last[1] ? b : a));
        const more = those.length > 1 ? ` (+${those.length - 1})` : "";
        return {
          key: those.map(one => one.line.device).join("\n"),
          at,
          name: those.map(one => nameOf(devices(one.line.device), one.line.device)).join(", "),
          says: w.measurement && `${top.line.onoff ? said(top.last[1], true) : inUnit(top.last[1])}${more}`,
          off: Boolean(w.measurement && top.line.onoff && !top.last[1]),
          part: amounts ? (top.last[1] - least) / (most - least) : undefined,
        };
      }),
    };
  }, [every, all, devices, inside, w.type, w.channel, w.measurement, unit, units]);
  const located = placed.pins.reduce((n, p) => n + p.key.split("\n").length, 0);
  const known = w.channel ? new Set(all.map(l => l.device)).size : inside.length;
  return { ...placed, drawn, nowhere: w.type === "map" ? known - located : 0 };
}

/** The outline of a group and of those right inside it, and the devices in it where they are wanted. */
function useArea(group: string | undefined, wantsDevices: boolean) {
  const has = Boolean(group);
  const own = useRecords("Group", { filters: [{ field: "id", op: "eq", value: group }], limit: 1 }, has);
  const parts = useRecords(
    "Group",
    { filters: [{ field: "parent", op: "eq", value: group }], limit: 100 },
    has,
  );
  const links = useRecords(
    "GroupDevice",
    { filters: [{ field: "group", op: "eq", value: group }], limit: 500 },
    has && wantsDevices,
  );
  const ids = useMemo(() => (links.data?.items ?? []).flatMap(l => l.device ?? []), [links.data]);
  const devices = useDevices(ids);
  const drawn = useMemo(
    () =>
      [...(own.data?.items ?? []), ...(parts.data?.items ?? [])].flatMap((g, i): Drawn[] => {
        const area = areaOf(g.metadata);
        return area ? [{ key: g.id, name: g.name ?? "A group", area, colour: colour(i) }] : [];
      }),
    [own.data, parts.data],
  );
  const inside = useMemo(() => (ids.length ? ids.flatMap(id => devices(id) ?? []) : NOBODY), [ids, devices]);
  return { drawn, inside };
}

/** How many records there are, or which. */
function Records({ widget: w, still }: { widget: Widget; still?: boolean }) {
  const model = w.model ?? "Device";
  const { name, path } = MODELS[model];
  const counting = w.type === "count";
  const q = { search: w.search };
  const count = useCount(model, q, counting);
  const list = useParts<Counted>(model, { ...q, sort: { field: "name" } }, !counting);
  const title = titleOf(w);
  const from = (
    <>
      {w.search && `With “${w.search}”, `}
      <To to={`/${path}s${w.search ? `?q=${encodeURIComponent(w.search)}` : ""}`}>
        all {name.toLowerCase()}
      </To>
    </>
  );
  if (counting)
    return (
      <Frame title={title} still={still} from={from} bare>
        <div className="inside middle">
          <p className="figure num">
            {count === undefined ? <span className="soft">…</span> : (count?.toLocaleString() ?? "Many")}
          </p>
        </div>
      </Frame>
    );
  return (
    <Frame title={title} still={still} from={from} scrolls={title}>
      {list.isPending ? (
        <span className="wait" style={{ height: "100%" }} />
      ) : !list.items?.length ? (
        <Empty tight title={list.error ? "They can't be loaded now." : "There are none."} />
      ) : (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th className="extra">Tags</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map(r => (
                <tr key={r.id}>
                  <td>
                    <To to={`/${path}/${r.id}`}>{r.name}</To>
                  </td>
                  <td className="extra">
                    <Tags of={r.tags} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.more && (
            <button type="button" className="button quiet small" disabled={list.busy} onClick={list.more}>
              Show more
            </button>
          )}
        </div>
      )}
    </Frame>
  );
}

/** Three quarters of a circle, filled as far as the value is on the scale. */
function Arc(p: { title: string; value: number; min: number; max: number; unit?: string }) {
  const part = Math.min(1, Math.max(0, (p.value - p.min) / (p.max - p.min || 1)));
  const arc = "M21.7 78.3A40 40 0 1 1 78.3 78.3";
  return (
    <svg className="arc" viewBox="0 0 100 92" role="img">
      <title>{`${p.title}: ${figure(p.value)} ${p.unit ?? ""}, from ${figure(p.min)} to ${figure(p.max)}`}</title>
      <path d={arc} style={{ stroke: "var(--line)" }} />
      <path
        d={arc}
        pathLength={100}
        strokeDasharray={`${part * 100} 200`}
        style={{ stroke: "var(--link)" }}
      />
      <text x={50} y={55}>
        {figure(p.value)}
      </text>
      <text x={50} y={67} className="soft">
        {p.unit}
      </text>
      <text x={22} y={91} className="soft">
        {figure(p.min)}
      </text>
      <text x={78} y={91} className="soft">
        {figure(p.max)}
      </text>
    </svg>
  );
}
