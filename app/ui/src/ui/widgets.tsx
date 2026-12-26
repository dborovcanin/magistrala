// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The charts of a dashboard, and choosing them.

import { ChartArea, ChartColumn, ChartLine, CircleGauge, Hash, Table2, ToggleRight } from "lucide-react";
import { memo, useId, useMemo, useState } from "react";
import type * as atom from "../api/atom";
import * as msg from "../api/messages";
import { To, useRecords } from "../lib/app";
import { MOST_LINES } from "../lib/colours";
import {
  about,
  label,
  nameOf,
  nameOfLine,
  rangeOf,
  type Span,
  useDevices,
  useFull,
  useMessages,
} from "../lib/messages";
import { roundUp, type Widget, type WidgetKind } from "../lib/widgets";
import { Chart, figure, said } from "./chart";
import { Ago, Button, Dialog, Empty, Field } from "./kit";
import { Picker } from "./picker";
import { Toggle } from "./toggle";

export const KINDS: Record<WidgetKind, { name: string; about: string; icon: typeof Hash }> = {
  line: { name: "Line chart", about: "Values over time", icon: ChartLine },
  area: { name: "Area chart", about: "Amounts over time, from zero", icon: ChartArea },
  bar: { name: "Bar chart", about: "The latest of each device", icon: ChartColumn },
  value: { name: "Value", about: "One number, the latest", icon: Hash },
  gauge: { name: "Gauge", about: "The latest, on a scale", icon: CircleGauge },
  table: { name: "Table", about: "The latest of everything", icon: Table2 },
  switch: { name: "Switch", about: "Turns something on or off", icon: ToggleRight },
};

export const titleOf = (w: Widget, channel?: string | null) =>
  w.title || (w.measurement ? label(w.measurement) : (channel ?? KINDS[w.type].name));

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

const MOST_BARS = 12;

/** Drawn again only for something new: not while others are dragged past it. */
export const WidgetView = memo(function WidgetView({
  widget: w,
  channel,
  to,
  device,
  still,
  span,
  now,
}: {
  widget: Widget;
  channel?: atom.Row<"Channel">;
  /** Where a switch sends to. */
  to?: atom.Row<"Channel">;
  /** The one it is about, if it is about one. */
  device?: atom.Row<"Device">;
  /** Only to look at, while it is arranged. */
  still?: boolean;
  span: Span;
  now: number;
}) {
  const asked = device ? { id: device.id, serial: device.external_id } : about(w.device);
  const recent = useMessages(channel?.id, span, now, asked);
  const range = useMemo(() => rangeOf(span, now), [span, now]);
  const all = useMemo(() => {
    const mine = [w.device, device?.id, device?.external_id];
    return msg
      .lines(recent.data?.messages ?? [])
      .filter(l => !w.device || mine.includes(l.device))
      .filter(l => !w.measurement || nameOfLine(l) === w.measurement);
  }, [recent.data, w.measurement, w.device, device]);
  const overTime = w.type === "line" || w.type === "area";
  const cut = (recent.data?.total ?? 0) > (recent.data?.messages.length ?? 0);
  const drawn = all.slice(0, MOST_LINES);
  const full = useFull(channel?.id ?? "", drawn, range, cut && overTime);
  const devices = useDevices(all.map(l => l.device));
  const name = (who: string) => nameOf(devices(who), who);
  const title = titleOf(w, channel?.name);
  // With different things in one chart, each says what it is, and in what.
  const several = new Set(all.map(nameOfLine)).size > 1;
  const units = new Set(all.map(l => l.unit));
  const unit = units.size === 1 ? all[0]?.unit : undefined;
  const what = (l: msg.Line) => {
    const of = `${label(nameOfLine(l))}${l.unit && units.size > 1 ? ` (${l.unit})` : ""}`;
    return !several ? name(l.device) : w.device ? of : `${name(l.device)}, ${of}`;
  };
  const room = overTime ? MOST_LINES : w.type === "bar" ? MOST_BARS : all.length;

  const latest = all
    .map(l => ({ line: l, last: l.points.at(-1) as msg.Point }))
    .sort((a, b) => b.last[1] - a.last[1]);
  const newest = latest.reduce<(typeof latest)[0] | undefined>(
    (a, b) => (a && a.last[0] >= b.last[0] ? a : b),
    undefined,
  );

  const inside = () => {
    if (!channel) return <Empty tight title="Its channel isn't there, or isn't shared with you." />;
    if (recent.isPending) return <span className="wait" style={{ height: "100%" }} />;
    if (recent.error) return <Empty tight title="Its messages can't be loaded now." />;
    if (w.type === "switch") {
      if (!asked || (!device && !newest))
        return <Empty tight title="Its device isn't there, or isn't shared with you." />;
      if (w.to && !to) return <Empty tight title="The channel it sends to isn't shared with you." />;
      return (
        <Toggle
          title={title}
          channel={channel.id}
          to={to?.id ?? channel.id}
          subtopic={w.subtopic}
          device={asked}
          measurement={w.measurement ?? "value"}
          last={newest?.last}
          still={still}
        />
      );
    }
    if (!newest) return <Empty tight title="No messages in this time." />;
    switch (w.type) {
      case "line":
      case "area":
        return (
          <Chart
            filled={w.type === "area"}
            title={title}
            unit={unit}
            onoff={all[0]?.onoff}
            lines={full.map((l, i) => ({ key: l.key, name: what(l), place: i, points: l.points }))}
            range={range}
            old={recent.isPlaceholderData}
          />
        );
      case "bar": {
        const most = Math.max(...latest.map(l => Math.abs(l.last[1]))) || 1;
        return (
          <ul className="bars">
            {latest.slice(0, MOST_BARS).map(({ line, last }) => (
              <li key={line.key} title={new Date(last[0]).toLocaleString()}>
                <span className="cut">{what(line)}</span>
                <span className="bar-of">
                  <i style={{ width: `${(Math.abs(last[1]) / most) * 100}%` }} />
                </span>
                <span className="num">
                  {said(last[1], line.onoff)} {units.size > 1 && line.unit}
                </span>
              </li>
            ))}
          </ul>
        );
      }
      case "value":
        return (
          <div className="inside middle">
            <p>
              <b>{name(newest.line.device)}</b>
              <br />
              <span className="soft">
                {several && `${label(nameOfLine(newest.line))}, `}
                <Ago at={newest.last[0]} />
              </span>
            </p>
            <p className="figure num">
              {said(newest.last[1], newest.line.onoff)} <small className="soft">{newest.line.unit}</small>
            </p>
          </div>
        );
      case "gauge": {
        const values = newest.line.points.map(p => p[1]);
        const min = w.min ?? Math.min(0, ...values);
        const max = w.max ?? (newest.line.unit === "%" ? 100 : roundUp(Math.max(...values)));
        return <Arc title={title} value={newest.last[1]} min={min} max={max} unit={newest.line.unit} />;
      }
      case "table":
        return (
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Measurement</th>
                  <th className="right">Latest</th>
                  <th className="extra">Sent</th>
                </tr>
              </thead>
              <tbody>
                {latest.map(({ line, last }) => (
                  <tr key={line.key}>
                    <td>{name(line.device)}</td>
                    <td>{label(nameOfLine(line))}</td>
                    <td className="right num">
                      {said(last[1], line.onoff)} <span className="soft">{line.unit}</span>
                    </td>
                    <td className="extra soft">
                      <Ago at={last[0]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  };
  // Longer than their place, perhaps: then the keys scroll them.
  const scrolls = (w.type === "bar" || w.type === "table") && {
    role: "region",
    tabIndex: 0,
    "aria-label": title,
  };
  return (
    <section className="card widget" inert={still}>
      {(!overTime || !all.length) && (
        <h3>
          <span className="cut">{title}</span>
          {w.type === "bar" && unit && <span className="soft">{unit}</span>}
        </h3>
      )}
      {w.type === "value" && newest ? (
        inside()
      ) : (
        <div className="inside" {...scrolls}>
          {inside()}
        </div>
      )}
      {channel && (
        <p className="soft from cut">
          {all.length > room && `${room} of ${all.length} shown, `}
          {(w.type === "gauge" || w.type === "switch") && newest && `${name(newest.line.device)}, `}
          <To to={`/channel/${channel.id}`}>{channel.name}</To>
          {recent.data?.sample && ", sample data"}
        </p>
      )}
    </section>
  );
});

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

const HINTS: Partial<Record<WidgetKind, string>> = {
  line: "Choose one, so that all lines are on the same scale.",
  area: "Choose one, so that all are on the same scale.",
  switch: "What is turned on or off, as the device names it.",
};

const chosen = (
  id: string | undefined,
  of: { name?: string | null } | undefined,
  ready: boolean,
  none: string,
) => (id ? { id, name: of?.name ?? (ready ? none : "") } : null);

/** Adds a chart, or changes one. */
export function WidgetDialog({
  widget,
  title,
  channel: same,
  onDone,
  onClose,
}: {
  widget?: Widget;
  /** Of the one that is changed. */
  title?: string;
  /** What a new one starts with. */
  channel?: string;
  onDone: (widget: Widget) => void;
  onClose: () => void;
}) {
  const [now, setNow] = useState(widget);
  const channels = useNamed("Channel", [now?.channel, now?.to]);
  const channel = channels.of(now?.channel);
  const devices = useNamed("Device", [now?.device]);
  const set = (change: Partial<Widget>) => setNow(w => w && { ...w, ...change });
  if (!now)
    return (
      <Dialog title="Add a chart" wide onClose={onClose}>
        <div className="kinds">
          {(Object.keys(KINDS) as WidgetKind[]).map(type => {
            const { name, about, icon: Icon } = KINDS[type];
            return (
              <Button key={type} onClick={() => setNow({ type, channel: same ?? "" })}>
                <Icon size={24} />
                <span style={{ textAlign: "start" }}>
                  {name}
                  <br />
                  <small className="soft">{about}</small>
                </span>
              </Button>
            );
          })}
        </div>
      </Dialog>
    );
  return (
    <Dialog title={widget ? `Change ${title}` : `Add: ${KINDS[now.type].name}`} wide onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          onDone(now);
        }}
      >
        <div className="two">
          <Field label="Shown as">
            {p => (
              <select
                {...p}
                className="input"
                value={now.type}
                onChange={e => set({ type: e.target.value as WidgetKind })}
              >
                {Object.entries(KINDS).map(([key, { name, about }]) => (
                  <option key={key} value={key}>
                    {name}: {about.toLowerCase()}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Title (optional)">
            {p => (
              <input
                {...p}
                className="input"
                value={now.title ?? ""}
                onChange={e => set({ title: e.target.value || undefined })}
              />
            )}
          </Field>
          <Field
            label="Channel"
            hint={now.type === "switch" ? "Where the device says whether it is on." : undefined}
          >
            {p => (
              <Picker
                {...p}
                kind="channel"
                value={chosen(now.channel, channel, channels.ready, "A channel you can't see")}
                onChange={o => set({ channel: o?.id ?? "", measurement: undefined, device: undefined })}
              />
            )}
          </Field>
          <Field label={now.type === "switch" ? "Device" : "Device (optional)"}>
            {p => (
              <Picker
                {...p}
                kind="device"
                placeholder={now.type === "switch" ? undefined : "All that send to it"}
                value={chosen(now.device, devices.of(now.device), devices.ready, "A device you can't see")}
                onChange={o => set({ device: o?.id })}
              />
            )}
          </Field>
          <Field label="Measurement" hint={HINTS[now.type]}>
            {p => (
              <Measurement
                {...p}
                channel={channel?.id}
                value={now.measurement}
                onChange={measurement => set({ measurement })}
                onoff={now.type === "switch"}
              />
            )}
          </Field>
          {now.type === "switch" && (
            <>
              <Field
                label="Send to (optional)"
                hint="The channel the device listens on, where that is another."
              >
                {p => (
                  <Picker
                    {...p}
                    kind="channel"
                    value={chosen(now.to, channels.of(now.to), channels.ready, "A channel you can't see")}
                    onChange={o => set({ to: o?.id })}
                  />
                )}
              </Field>
              <Field label="Subtopic (optional)" hint="Such as pump/state">
                {p => (
                  <input
                    {...p}
                    className="input"
                    value={now.subtopic ?? ""}
                    onChange={e => set({ subtopic: e.target.value.trim() || undefined })}
                  />
                )}
              </Field>
            </>
          )}
          {now.type === "gauge" && (
            <>
              <Edge label="Lowest" value={now.min} onChange={min => set({ min })} />
              <Edge label="Highest" value={now.max} onChange={max => set({ max })} />
            </>
          )}
        </div>
        <div className="row">
          <Button
            type="submit"
            look="main"
            disabled={!now.channel || (now.type === "switch" && !(now.device && now.measurement))}
          >
            {widget ? "Change it" : "Add it"}
          </Button>
          <Button look="quiet" onClick={widget ? onClose : () => setNow(undefined)}>
            {widget ? "Cancel" : "Back"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Edge({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <Field label={`${label} (optional)`}>
      {p => (
        <input
          {...p}
          className="input"
          type="number"
          step="any"
          value={value ?? ""}
          onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      )}
    </Field>
  );
}

const started = Date.now();

/** Offers what the channel had in it lately. */
function Measurement({
  channel,
  value,
  onChange,
  onoff,
  ...input
}: {
  id: string;
  channel?: string;
  value?: string;
  onChange: (v?: string) => void;
  /** Only what is on or off, or another name: nobody may have said it yet. */
  onoff?: boolean;
}) {
  const recent = useMessages(channel, "30d", started);
  const list = useId();
  const lines = msg.lines(recent.data?.messages ?? []).filter(l => !onoff || l.onoff);
  const names = [...new Set(lines.map(nameOfLine))];
  if (onoff)
    return (
      <>
        <input
          {...input}
          className="input"
          list={list}
          autoComplete="off"
          value={value ?? ""}
          onChange={e => onChange(e.target.value.trim() || undefined)}
        />
        <datalist id={list}>
          {names.sort().map(n => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </>
    );
  if (value && !names.includes(value)) names.push(value);
  return (
    <select
      {...input}
      className="input"
      value={value ?? ""}
      onChange={e => onChange(e.target.value || undefined)}
    >
      <option value="">{recent.isFetching ? "Looking what it has…" : "Every measurement"}</option>
      {names.sort().map(n => (
        <option key={n} value={n}>
          {label(n)}
        </option>
      ))}
    </select>
  );
}
