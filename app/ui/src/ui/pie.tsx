// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The parts of a whole, as a ring, with what each is beside it.

import { MOST_LINES } from "../lib/colours";
import { colour, figure } from "./chart";

export interface Part {
  key: string;
  name: string;
  value: number;
}

/** Between two parts, in hundredths of the ring. */
const GAP = 0.7;
const OTHERS = "var(--line-strong)";

/** The largest get a part each, and all the others share one. */
function sliced(parts: Part[]): (Part & { fill: string })[] {
  const all = parts.filter(p => p.value > 0).sort((a, b) => b.value - a.value);
  const many = all.length > MOST_LINES;
  const own = many ? all.slice(0, MOST_LINES - 1) : all;
  const rest = all.slice(own.length);
  return [
    ...own.map((p, i) => ({ ...p, fill: colour(i) })),
    ...(rest.length
      ? [
          {
            key: "others",
            name: `${rest.length} others`,
            value: rest.reduce((sum, p) => sum + p.value, 0),
            fill: OTHERS,
          },
        ]
      : []),
  ];
}

export function Pie({ title, parts, unit }: { title: string; parts: Part[]; unit?: string }) {
  const all = sliced(parts);
  const whole = all.reduce((sum, p) => sum + p.value, 0);
  const share = (p: Part) => (p.value / whole) * 100;
  const percent = (p: Part) => `${share(p) < 1 ? "<1" : Math.round(share(p))} %`;
  return (
    <div className="pie">
      <svg viewBox="0 0 100 100" role="img">
        <title>{`${title}: ${all.map(p => `${p.name} ${percent(p)}`).join(", ")}`}</title>
        {all.map((p, i) => {
          const from = all.slice(0, i).reduce((sum, before) => sum + share(before), 0);
          const long = all.length > 1 ? Math.max(share(p) - GAP, 0.4) : 100;
          return (
            <circle
              key={p.key}
              cx={50}
              cy={50}
              r={38}
              pathLength={100}
              strokeDasharray={`${long} 200`}
              strokeDashoffset={-from}
              style={{ stroke: p.fill }}
            >
              <title>{`${p.name}: ${figure(p.value)} ${unit ?? ""}, ${percent(p)}`}</title>
            </circle>
          );
        })}
      </svg>
      <ul>
        {all.map(p => (
          <li key={p.key} className="key">
            <i style={{ background: p.fill }} />
            <span className="cut grow">{p.name}</span>
            <b className="num">
              {figure(p.value)} {unit}
            </b>
            <span className="soft num">{percent(p)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
