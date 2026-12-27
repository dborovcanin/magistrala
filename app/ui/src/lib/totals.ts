// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// One number of many: of all that was sent in a while, or of each part of it.

import { type Aggregation, type Point, type Range, STEPS } from "../api/messages";

export const TOTALS: [Aggregation, string][] = [
  ["AVG", "Average"],
  ["MIN", "Lowest"],
  ["MAX", "Highest"],
  ["SUM", "Total"],
  ["COUNT", "How many were sent"],
];

/** What the reader is asked for, so that its parts add up: an average of averages is another one. */
export const askedFor = (of: Aggregation): Aggregation[] => (of === "AVG" ? ["SUM", "COUNT"] : [of]);

export function total(of: Aggregation, points: Point[]): number | undefined {
  if (of === "COUNT") return points.length;
  if (!points.length) return undefined;
  const values = points.map(p => p[1]);
  const sum = () => values.reduce((a, b) => a + b, 0);
  if (of === "SUM") return sum();
  if (of === "AVG") return sum() / values.length;
  return values.reduce((a, b) => (of === "MIN" ? Math.min(a, b) : Math.max(a, b)));
}

/** The whole of what the reader gave for each part, in the order of `askedFor`. */
export function whole(of: Aggregation, [first = [], second = []]: Point[][]): number | undefined {
  if (of !== "AVG") return total(of === "COUNT" ? "SUM" : of, first);
  const count = total("SUM", second);
  return count ? (total("SUM", first) ?? 0) / count : undefined;
}

/** Each part of the time with its number, as the reader would give it. Parts begin at round times. */
export function parts(of: Aggregation, points: Point[], seconds: number): Point[] {
  const found = new Map<number, Point[]>();
  for (const p of points) {
    const at = Math.floor(p[0] / 1000 / seconds) * seconds * 1000;
    const those = found.get(at);
    if (those) those.push(p);
    else found.set(at, [p]);
  }
  return [...found].map(([at, those]): Point => [at, total(of, those) ?? 0]).sort((a, b) => a[0] - b[0]);
}

/** As many seconds as a name of `STEPS` says. */
export const secondsOf = (by: string) => STEPS.find(([name]) => name === by)?.[1] ?? 3600;

/** The step that gives a few dozen bars. */
export function barStep({ from, to }: Range): string {
  const wanted = (to - from) / 1000 / 48;
  return (STEPS.find(([, seconds]) => seconds >= wanted) ?? STEPS.at(-1))?.[0] ?? "1 hour";
}
