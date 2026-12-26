// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { choose, MOST_LINES } from "./colours";

const chart = (...devices: (string | number)[]) => devices.map(d => ({ device: String(d) }));
const shown = (charts: ReturnType<typeof choose>) =>
  charts.map(c => Object.fromEntries(c.map(({ line, place }) => [line.device, place])));

describe("choose", () => {
  it("keeps the place of a device from chart to chart", () => {
    expect(shown(choose([chart("a", "b"), chart("b", "c"), chart("c")]))).toEqual([
      { a: 0, b: 1 },
      { b: 1, c: 0 },
      { c: 0 },
    ]);
  });

  it("never gives two devices of one chart the same place", () => {
    const many = Array.from({ length: 30 }, (_, i) => i);
    const charts = [chart(...many), chart(...many.slice(5)), chart(28, 29), chart(...many)];
    for (const c of choose(charts)) {
      expect(c.length).toBeLessThanOrEqual(MOST_LINES);
      expect(new Set(c.map(l => l.place)).size).toBe(c.length);
    }
  });

  it("shows the same devices where it can", () => {
    const [first, second] = shown(
      choose([chart(1, 2, 3, 4, 5, 6, 7, 8, 9), chart(9, 8, 7, 6, 5, 4, 3, 2, 1)]),
    );
    expect(second).toEqual(first);
  });
});
