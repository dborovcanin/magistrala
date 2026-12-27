// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import type { Point } from "../api/messages";
import { askedFor, barStep, parts, total, whole } from "./totals";

const MINUTE = 60_000;
const points: Point[] = [
  [0, 4],
  [MINUTE, 8],
  [5 * MINUTE, 3],
];

it("makes one number of many", () => {
  expect((["AVG", "MIN", "MAX", "SUM", "COUNT"] as const).map(of => total(of, points))).toEqual([
    5, 3, 8, 15, 3,
  ]);
  expect(total("SUM", [])).toBeUndefined();
  expect(total("COUNT", [])).toBe(0);
});

it("sums up each part of the time, from round times on", () => {
  expect(parts("SUM", points, 300)).toEqual([
    [0, 12],
    [5 * MINUTE, 3],
  ]);
  expect(parts("COUNT", points.toReversed(), 300)).toEqual([
    [0, 2],
    [5 * MINUTE, 1],
  ]);
});

it("makes a true average of what the reader gives for each part", () => {
  expect(askedFor("AVG")).toEqual(["SUM", "COUNT"]);
  // Two in the first part and one in the other: not (6 + 3) / 2.
  expect(whole("AVG", [parts("SUM", points, 300), parts("COUNT", points, 300)])).toBe(5);
  expect(whole("COUNT", [parts("COUNT", points, 300)])).toBe(3);
  expect(whole("MAX", [parts("MAX", points, 300)])).toBe(8);
  expect(whole("AVG", [[], []])).toBeUndefined();
});

it("chooses steps for a few dozen bars", () => {
  const HOUR = 60 * MINUTE;
  expect([1, 24, 168, 720].map(hours => barStep({ from: 0, to: hours * HOUR }))).toEqual([
    "5 minutes",
    "1 hour",
    "6 hours",
    "1 day",
  ]);
});
