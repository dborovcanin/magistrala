// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A chart over time: one measurement, a line for each device, or bars.

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Point, Range } from "../api/messages";
import { MOST_LINES } from "../lib/colours";

export interface ChartLine {
  key: string;
  name: string;
  /** Its place among all lines, which keeps its colour when others are hidden. */
  place: number;
  points: Point[];
}

export const colour = (place: number) => `var(--line-${(place % MOST_LINES) + 1})`;

export const figure = (value: number) =>
  value.toLocaleString(undefined, {
    maximumFractionDigits: Math.abs(value) < 10 ? 3 : Math.abs(value) < 1000 ? 1 : 0,
  });

/** What a point says, of a measurement that is a number or that is on or off. */
export const said = (value: number, onoff?: boolean) => (onoff ? (value ? "On" : "Off") : figure(value));

/** How much of its time the bars of one part take. The rest is empty, before the next. */
const FILLED = 0.8;

/**
 * All lines on one row of times, as the chart wants them. Bars of one part of
 * the time, so many seconds long, stand beside each other in it.
 */
function aligned(lines: ChartLine[], bars?: number): uPlot.AlignedData {
  if (!lines.length) return [[]];
  const aside = (i: number) => (bars ? bars * ((1 - FILLED) / 2 + (FILLED * (i + 0.5)) / lines.length) : 0);
  return uPlot.join(
    lines.map(
      (l, i) => [l.points.map(p => p[0] / 1000 + aside(i)), l.points.map(p => p[1])] as uPlot.AlignedData,
    ),
  );
}

interface Tip {
  left: number;
  at: number;
  rows: { line: ChartLine; value: number }[];
}

export function Chart({
  title,
  unit,
  onoff,
  filled,
  bars,
  lines,
  range,
  height,
  old,
}: {
  title: string;
  unit?: string;
  /** Its points are 1 and 0, for on and off. */
  onoff?: boolean;
  /** Down to zero, below each line. */
  filled?: boolean;
  /** Bars, each for so many seconds. */
  bars?: number;
  lines: ChartLine[];
  range: Range;
  /** Without it, all there is around it. */
  height?: number;
  /** Newer data is on its way. */
  old?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>();
  const [theme, setTheme] = useState(0);
  const data = useMemo(() => aligned(lines, bars), [lines, bars]);
  const current = useRef({ lines, data });
  current.current = { lines, data };
  const fromZero = filled || Boolean(bars);
  const shape = lines.map(l => `${l.key}#${l.place}`).join("|");

  // At once: the browser doesn't wait for it when it prints.
  useEffect(() => {
    const seen = new MutationObserver(() => flushSync(() => setTheme(t => t + 1)));
    seen.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    return () => seen.disconnect();
  }, []);

  // Made again only for other lines, another range or look
  useEffect(() => {
    const at = box.current;
    if (!at) return;
    const css = getComputedStyle(at);
    const ink = (name: string) => {
      const probe = document.createElement("i");
      probe.style.color = name.startsWith("--") ? `var(${name})` : name;
      at.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const soft = ink("--ink-soft");
    const axis: uPlot.Axis = {
      stroke: soft,
      font: `11px ${css.fontFamily}`,
      grid: { stroke: ink("--line"), width: 1 },
      ticks: { show: false },
      border: { show: false },
    };
    const size = () => ({ width: at.clientWidth || 300, height: height ?? (at.clientHeight || 180) });
    const plot = new uPlot(
      {
        ...size(),
        legend: { show: false },
        cursor: { y: false, points: { show: !bars, size: 9, width: 2 }, drag: { x: false, y: false } },
        scales: {
          x: { range: () => [range.from / 1000, range.to / 1000] },
          ...(onoff
            ? { y: { range: () => [-0.1, 1.1] } }
            : fromZero && {
                // What is filled is compared by its height, so the scale has zero in it.
                y: {
                  range: (_, min, max) =>
                    uPlot.rangeNum(Math.min(0, min ?? 0), Math.max(0, max ?? 1), 0.1, true),
                },
              }),
        },
        axes: [
          { ...axis, grid: { show: false }, space: 70 },
          {
            ...axis,
            size: 48,
            space: 34,
            values: (_, all) => all.map(v => said(v, onoff)),
            ...(onoff && { splits: () => [0, 1] }),
          },
        ],
        series: [
          {},
          ...current.current.lines.map((l, _, all) => {
            const stroke = ink(`--line-${(l.place % MOST_LINES) + 1}`);
            return {
              stroke,
              ...(filled && {
                fill: ink(`color-mix(in srgb, ${colour(l.place)} 14%, transparent)`),
                fillTo: 0,
              }),
              width: 2,
              spanGaps: true,
              // It stays as it is until it says otherwise.
              ...(onoff && { paths: uPlot.paths.stepped?.({ align: 1 }) }),
              ...(bars && {
                fill: stroke,
                width: 0,
                paths: uPlot.paths.bars?.({ size: [(FILLED / all.length) * 0.92, 48], radius: 0.12 }),
              }),
              // One point alone makes no line.
              points: {
                show: (_, i) => !bars && (current.current.lines[i - 1]?.points.length ?? 0) < 3,
                size: 8,
                fill: stroke,
              },
            } satisfies uPlot.Series;
          }),
        ],
        hooks: {
          setCursor: [
            u => {
              const i = u.cursor.idx;
              if (i === null || i === undefined || (u.cursor.left ?? -1) < 0) return setTip(undefined);
              const { lines, data } = current.current;
              const time = data[0]?.[i];
              if (time === undefined) return setTip(undefined);
              const at = bars ? Math.floor(time / bars) * bars : time;
              const rows = lines.flatMap((line, n) => {
                const value = bars
                  ? line.points.find(p => Math.floor(p[0] / 1000 / bars) * bars === at)?.[1]
                  : near(data[n + 1] as (number | null)[], i);
                return value === null || value === undefined ? [] : { line, value };
              });
              if (!rows.length) return setTip(undefined);
              rows.sort((a, b) => b.value - a.value);
              setTip({ left: u.valToPos(time, "x") + u.bbox.left / devicePixelRatio, at: at * 1000, rows });
            },
          ],
        },
      },
      current.current.data,
      at,
    );
    const sized = new ResizeObserver(() => plot.setSize(size()));
    sized.observe(at);
    made.current = plot;
    return () => {
      sized.disconnect();
      plot.destroy();
      made.current = undefined;
    };
  }, [shape, range.from, range.to, height, theme, onoff, filled, bars]);

  const made = useRef<uPlot>(undefined);
  useEffect(() => made.current?.setData(data), [data]);

  const last = lines.length === 1 ? lines[0]?.points.at(-1)?.[1] : undefined;
  const right = tip && box.current && tip.left > box.current.clientWidth / 2;
  return (
    <figure className={`chart ${old ? "old" : ""}`} style={{ margin: 0 }}>
      <figcaption className="top">
        <h3>{title}</h3>
        {unit && <span className="soft">{unit}</span>}
        {last !== undefined && <span className="now num">{said(last, onoff)}</span>}
      </figcaption>
      <div
        ref={box}
        className="plot"
        role="img"
        aria-label={`${title}${unit ? ` in ${unit}` : ""} over time. The table has the values.`}
      />
      {tip && (
        <div
          className="tip"
          style={right ? { right: `calc(100% - ${tip.left - 12}px)` } : { left: tip.left + 12 }}
        >
          <div className="soft">
            {bars && "From "}
            {new Date(tip.at).toLocaleString()}
          </div>
          {tip.rows.map(({ line, value }) => (
            <div key={line.key} className="key">
              <i style={{ background: colour(line.place) }} />
              <b className="num">
                {said(value, onoff)} {unit}
              </b>
              <span className="soft">{line.name}</span>
            </div>
          ))}
        </div>
      )}
      {lines.length > 1 && (
        <div className="legend">
          {lines.map(l => (
            <span className="key" key={l.key}>
              <i style={{ background: colour(l.place) }} />
              {l.name}
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

/** Devices don't send at the same moment: the value at `i`, or the one next to it. */
function near(values: (number | null | undefined)[], i: number): number | null {
  for (let away = 0; away < 6; away++) {
    const value = values[i - away] ?? values[i + away];
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
