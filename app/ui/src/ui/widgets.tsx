// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The charts of a dashboard, and choosing them.

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";
import * as msg from "../api/messages";
import { To, useRecords } from "../lib/app";
import { MOST_LINES } from "../lib/colours";
import {
  about,
  label,
  nameOfLine,
  rangeOf,
  type Span,
  useDeviceNames,
  useFull,
  useMessages,
} from "../lib/messages";
import { KINDS, roundUp, type Widget, type WidgetKind, widthOf } from "../lib/widgets";
import { Chart, figure, said } from "./chart";
import { Ago, Button, Empty } from "./kit";
import { Picker } from "./picker";

/** Finds channels by id or route, all of a page in one question. */
export function useChannels(named: string[]) {
  const all = [...new Set(named.filter(Boolean))].sort();
  const isId = (v: string) => /^[0-9a-f-]{36}$/.test(v);
  const ids = all.filter(isId);
  const routes = all.filter(v => !isId(v));
  const byId = useRecords(
    "Channel",
    { filters: [{ field: "id", op: "in", values: ids }], limit: 100 },
    ids.length > 0,
  );
  const byRoute = useRecords(
    "Channel",
    { filters: [{ field: "route", op: "in", values: routes }], limit: 100 },
    routes.length > 0,
  );
  const found = [...(byId.data?.items ?? []), ...(byRoute.data?.items ?? [])];
  return {
    ready: (!ids.length || !byId.isPending) && (!routes.length || !byRoute.isPending),
    of: (name: string) => found.find(c => c.id === name || c.route === name),
  };
}

const MOST_BARS = 12;

export function WidgetView({
  widget: w,
  channel,
  span,
  now,
  alone,
}: {
  widget: Widget;
  channel?: { id: string; name?: string | null };
  span: Span;
  now: number;
  /** There are no others, so it may have all the room. */
  alone?: boolean;
}) {
  const recent = useMessages(channel?.id, span, now, about(w.device));
  const range = useMemo(() => rangeOf(span, now), [span, now]);
  const all = useMemo(() => {
    const mine = msg.lines(recent.data?.messages ?? []);
    return mine.filter(
      l => (!w.measurement || nameOfLine(l) === w.measurement) && (!w.device || l.device === w.device),
    );
  }, [recent.data, w.measurement, w.device]);
  const cut = (recent.data?.total ?? 0) > (recent.data?.messages.length ?? 0);
  const drawn = all.slice(0, MOST_LINES);
  const full = useFull(channel?.id ?? "", drawn, range, cut && w.type === "line");
  const name = useDeviceNames(all.map(l => l.device));
  const title = w.title || (w.measurement ? label(w.measurement) : (channel?.name ?? "Messages"));
  const unit = all[0]?.unit;
  const room = w.type === "line" ? MOST_LINES : w.type === "bar" ? MOST_BARS : all.length;

  const inside = () => {
    if (!channel) return <Empty tight title="Its channel isn't there, or isn't shared with you." />;
    if (recent.isPending) return <span className="wait" style={{ height: "8rem" }} />;
    if (recent.error) return <Empty tight title="Its messages can't be loaded now." />;
    if (!all.length) return <Empty tight title="No messages in this time." />;
    const latest = all
      .map(l => ({ line: l, last: l.points.at(-1) as msg.Point }))
      .sort((a, b) => b.last[1] - a.last[1]);
    const newest = latest.reduce((a, b) => (b.last[0] > a.last[0] ? b : a));
    switch (w.type) {
      case "line":
        return (
          <Chart
            title={title}
            unit={unit}
            onoff={all[0]?.onoff}
            lines={full.map((l, i) => ({ key: l.key, name: name(l.device), place: i, points: l.points }))}
            range={range}
            height={220}
            old={recent.isPlaceholderData}
          />
        );
      case "bar": {
        const most = Math.max(...latest.map(l => Math.abs(l.last[1]))) || 1;
        return (
          <ul className="bars">
            {latest.slice(0, MOST_BARS).map(({ line, last }) => (
              <li key={line.key} title={new Date(last[0]).toLocaleString()}>
                <span className="cut">{name(line.device)}</span>
                <span className="bar-of">
                  <i style={{ width: `${(Math.abs(last[1]) / most) * 100}%` }} />
                </span>
                <span className="num">{said(last[1], line.onoff)}</span>
              </li>
            ))}
          </ul>
        );
      }
      case "value":
        return (
          <>
            <p className="figure num">
              {said(newest.last[1], newest.line.onoff)} <small className="soft">{unit}</small>
            </p>
            <p className="soft">
              {name(newest.line.device)}, <Ago at={newest.last[0]} />
            </p>
          </>
        );
      case "gauge": {
        const values = newest.line.points.map(p => p[1]);
        const min = w.min ?? Math.min(0, ...values);
        const max = w.max ?? (unit === "%" ? 100 : roundUp(Math.max(...values)));
        const part = Math.min(1, Math.max(0, (newest.last[1] - min) / (max - min || 1)));
        return (
          <>
            <p className="figure num">
              {figure(newest.last[1])} <small className="soft">{unit}</small>
            </p>
            <meter className="gone" min={min} max={max} value={newest.last[1]} aria-label={title} />
            <span className="bar-of tall" aria-hidden="true">
              <i style={{ width: `${part * 100}%` }} />
            </span>
            <p className="row soft num" style={{ justifyContent: "space-between" }}>
              <span>{figure(min)}</span>
              <span>{name(newest.line.device)}</span>
              <span>{figure(max)}</span>
            </p>
          </>
        );
      }
      case "table":
        return (
          <div className="table" style={{ maxHeight: "18rem", overflowY: "auto" }}>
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
  return (
    <section className={`card w${alone && !w.width ? 12 : widthOf(w)}`}>
      <div className="in stack" style={{ gap: "0.5rem" }}>
        {(w.type !== "line" || !all.length) && (
          <div className="row">
            <h3 className="grow">{title}</h3>
            {w.type === "bar" && unit && <span className="soft">{unit}</span>}
          </div>
        )}
        {inside()}
        {channel && (
          <p className="soft from">
            {all.length > room && `${room} of ${all.length} shown, `}
            <To to={`/channel/${channel.id}`}>{channel.name}</To>
            {recent.data?.sample && ", sample data"}
          </p>
        )}
      </div>
    </section>
  );
}

export function WidgetEditor({ value, onChange }: { value: Widget[]; onChange: (value: Widget[]) => void }) {
  const channels = useChannels(value.map(w => w.channel));
  const set = (i: number, change: Partial<Widget>) =>
    onChange(value.map((w, n) => (n === i ? { ...w, ...change } : w)));
  const swap = (i: number, by: number) => {
    const next = [...value];
    const [one] = next.splice(i, 1);
    if (one) next.splice(i + by, 0, one);
    onChange(next);
  };
  return (
    <div className="field" data-field="layout">
      <span className="label">Charts</span>
      {value.map((w, i) => {
        const channel = channels.of(w.channel);
        return (
          <fieldset className="card widget-form" key={i} aria-label={`Chart ${i + 1}`}>
            <div className="row">
              <select
                className="input"
                style={{ width: "auto" }}
                aria-label="Shown as"
                value={w.type}
                onChange={e => set(i, { type: e.target.value as WidgetKind, width: undefined })}
              >
                {Object.entries(KINDS).map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </select>
              <select
                className="input"
                style={{ width: "auto" }}
                aria-label="Width"
                value={widthOf(w)}
                onChange={e => set(i, { width: Number(e.target.value) as Widget["width"] })}
              >
                <option value={3}>A quarter</option>
                <option value={6}>Half</option>
                <option value={12}>Full width</option>
              </select>
              <span className="grow" />
              <Button
                small
                icon
                look="quiet"
                aria-label="Move up"
                disabled={i === 0}
                onClick={() => swap(i, -1)}
              >
                <ArrowUp size={14} />
              </Button>
              <Button
                small
                icon
                look="quiet"
                aria-label="Move down"
                disabled={i === value.length - 1}
                onClick={() => swap(i, 1)}
              >
                <ArrowDown size={14} />
              </Button>
              <Button
                small
                icon
                look="quiet"
                aria-label="Remove chart"
                onClick={() => onChange(value.filter((_, n) => n !== i))}
              >
                <Trash2 size={14} />
              </Button>
            </div>
            <div className="two">
              <Picker
                kind="channel"
                aria-label="Channel"
                placeholder="Channel"
                value={
                  w.channel
                    ? {
                        id: w.channel,
                        name: channel?.name ?? (channels.ready ? "A channel you can't see" : ""),
                      }
                    : null
                }
                onChange={o => set(i, { channel: o?.id ?? "", measurement: undefined })}
              />
              <Measurement
                channel={channel?.id}
                value={w.measurement}
                onChange={measurement => set(i, { measurement })}
              />
              <input
                className="input"
                aria-label="Title"
                placeholder="Title (optional)"
                value={w.title ?? ""}
                onChange={e => set(i, { title: e.target.value || undefined })}
              />
              {w.type === "gauge" && (
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <Edge label="Lowest" value={w.min} onChange={min => set(i, { min })} />
                  <Edge label="Highest" value={w.max} onChange={max => set(i, { max })} />
                </div>
              )}
            </div>
          </fieldset>
        );
      })}
      <div>
        <Button
          small
          onClick={() => onChange([...value, { type: "line", channel: value.at(-1)?.channel ?? "" }])}
        >
          <Plus size={14} /> Add chart
        </Button>
      </div>
    </div>
  );
}

function Edge({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <input
      className="input"
      type="number"
      step="any"
      aria-label={label}
      placeholder={label}
      value={value ?? ""}
      onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
}

const started = Date.now();

/** Offers what the channel had in it lately. */
function Measurement({
  channel,
  value,
  onChange,
}: {
  channel?: string;
  value?: string;
  onChange: (v?: string) => void;
}) {
  const recent = useMessages(channel, "30d", started);
  const names = [...new Set(msg.lines(recent.data?.messages ?? []).map(nameOfLine))];
  if (value && !names.includes(value)) names.push(value);
  return (
    <select
      className="input"
      aria-label="Measurement"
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
