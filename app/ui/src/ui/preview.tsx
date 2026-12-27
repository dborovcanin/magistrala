// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A small drawing of a dashboard: which charts it has, and where.

import type { Row } from "../api/atom";
import { To } from "../lib/app";
import { placed, type Widget, type WidgetKind, widgetsOf } from "../lib/widgets";
import { Ago, Tags } from "./kit";

/** In a box of 100 by 100, for each kind. */
const SHAPES: Record<WidgetKind, { d: string; line: string; width: number; fill?: string }[]> = {
  line: [
    { d: "M0 60 20 35 40 55 60 20 80 40 100 15", line: "--line-1", width: 1.2 },
    { d: "M0 85 20 70 40 80 60 55 80 75 100 60", line: "--line-3", width: 1.2 },
  ],
  area: [
    { d: "M0 100 0 60 20 35 40 55 60 20 80 40 100 15 100 100", line: "--pale", width: 0, fill: "--pale" },
    { d: "M0 60 20 35 40 55 60 20 80 40 100 15", line: "--line-1", width: 1.2 },
  ],
  bar: [
    { d: "M0 10H95", line: "--line-1", width: 2.4 },
    { d: "M0 50H70", line: "--line-1", width: 2.4 },
    { d: "M0 90H45", line: "--line-1", width: 2.4 },
  ],
  value: [
    { d: "M25 40H75", line: "--ink", width: 4 },
    { d: "M35 80H65", line: "--line-strong", width: 1.4 },
  ],
  gauge: [
    { d: "M15 90A46 60 0 1 1 85 90", line: "--line", width: 3 },
    { d: "M15 90A46 60 0 0 1 62 14", line: "--link", width: 3 },
  ],
  table: [10, 40, 70, 95].map(y => ({
    d: `M0 ${y}H100`,
    line: y === 10 ? "--ink-soft" : "--line-strong",
    width: 1,
  })),
  // Points without a length are round dots.
  map: [
    { d: "M-20 45 25 -10 60 25 120 5", line: "--line", width: 1 },
    { d: "M20 60 20 60", line: "--link", width: 4 },
    { d: "M55 80 55 80", line: "--link", width: 4 },
    { d: "M80 40 80 40", line: "--link", width: 4 },
  ],
  switch: [
    { d: "M35 50H65", line: "--on", width: 9 },
    { d: "M65 50 65 50", line: "--surface", width: 6.5 },
  ],
  columns: [10, 30, 50, 70, 90].map((x, i) => ({
    d: `M${x} 100 ${x} ${[55, 30, 45, 10, 35][i]}`,
    line: "--line-1",
    width: 3,
  })),
  pie: [
    { d: "M50 5A30 45 0 1 1 20 50", line: "--line-1", width: 4 },
    { d: "M20 50A30 45 0 0 1 50 5", line: "--line-3", width: 4 },
  ],
  route: [
    { d: "M5 85 25 40 50 60 75 20", line: "--line-1", width: 1.6 },
    { d: "M75 20 75 20", line: "--link", width: 4 },
  ],
  slider: [
    { d: "M10 50H90", line: "--line-strong", width: 1.6 },
    { d: "M10 50H60", line: "--link", width: 1.6 },
    { d: "M60 50 60 50", line: "--link", width: 5 },
  ],
  count: [{ d: "M25 50H75", line: "--ink", width: 6 }],
  list: [10, 40, 70, 95].map((y, i) => ({
    d: `M0 ${y}H${[70, 90, 60, 80][i]}`,
    line: "--line-strong",
    width: 1.4,
  })),
};

export function Preview({ of }: { of: Widget[] }) {
  const boxes = placed(of);
  return (
    <svg className="preview" viewBox="0 0 124 78" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
      {boxes.map(({ x, y, w, h }, i) => {
        const at = { x: 2 + x * 10, y: 2 + y * 7.5, width: w * 10 - 1.5, height: h * 7.5 - 1.5 };
        const inner = { x: at.x + 5, y: at.y + 7, w: at.width - 10, h: at.height - 13 };
        const shapes = SHAPES[(of[i] as Widget).type];
        return (
          <g key={i}>
            <rect {...at} rx={1.5} />
            {shapes.map(({ d, line, width, fill }) => (
              <path
                key={d}
                d={scaled(d, inner)}
                style={{ stroke: `var(${line})`, strokeWidth: width, fill: fill && `var(${fill})` }}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** A dashboard on a card: what is on it, and what it is about. */
export function DashboardLink({ of: d }: { of: Row<"Dashboard"> }) {
  return (
    <To to={`/dashboard/${d.id}`}>
      <Preview of={widgetsOf(d.layout)} />
      <h2 className="cut" data-field="name">
        {d.name}
      </h2>
      <p className="soft two-lines" data-field="description">
        {d.description}
      </p>
      <p className="row soft" style={{ justifyContent: "center" }}>
        {d.tags && (
          <span data-field="tags">
            <Tags of={d.tags} />
          </span>
        )}
        <span data-field="updatedAt">
          changed <Ago at={d.updatedAt && d.updatedAt * 1000} />
        </span>
      </p>
    </To>
  );
}

/** The path of a shape, from its box of 100 by 100 to this one. The lines keep their width. */
function scaled(d: string, to: { x: number; y: number; w: number; h: number }): string {
  const x = (v: number) => (to.x + (v * to.w) / 100).toFixed(1);
  const y = (v: number) => (to.y + (v * to.h) / 100).toFixed(1);
  return d.replace(/([MHA]|\s|^)([^MHA]+)/g, (_, command, rest) => {
    const n = rest.trim().split(/\s+/).map(Number);
    if (command === "H") return `H${x(n[0])}`;
    if (command === "A")
      return `A${((n[0] * to.w) / 100).toFixed(1)} ${((n[1] * to.h) / 100).toFixed(1)} 0 ${n[3]} ${n[4]} ${x(n[5])} ${y(n[6])}`;
    return `${command}${n.map((v: number, i: number) => (i % 2 ? y(v) : x(v))).join(" ")}`;
  });
}
