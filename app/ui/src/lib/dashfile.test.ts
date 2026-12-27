// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import { readFile, written } from "./dashfile";
import type { Widget } from "./widgets";

it("writes a file that means the same in another workspace, and reads it again", () => {
  const widgets: Widget[] = [
    { type: "line", channel: "c1", device: "d1", more: [{ channel: "c2" }], x: 0, y: 0, w: 6, h: 5 },
    { type: "count", channel: "", model: "Group" },
  ];
  const routes: Record<string, string> = { c1: "telemetry" };
  const file = written(
    { name: "Water", description: null, tags: "north" },
    widgets,
    id => routes[id],
    id => (id === "d1" ? "WM-1" : undefined),
  );
  expect(readFile(file)).toEqual({
    name: "Water",
    tags: "north",
    description: undefined,
    left: [],
    widgets: [
      {
        type: "line",
        channel: "telemetry",
        device: "WM-1",
        more: [{ channel: "c2" }],
        x: 0,
        y: 0,
        w: 6,
        h: 5,
      },
      { type: "count", channel: "", model: "Group" },
    ],
  });
});

it("reads a dashboard of the UI before this one", () => {
  const old = {
    name: "Farm",
    tags: ["north", "south"],
    layout: {
      lg: [
        { i: "a", x: 3, y: 0, w: 5, h: 3, minW: 3 },
        { i: "b", x: 0, y: 0, w: 3, h: 5 },
      ],
      md: [],
    },
    metadata: {
      widget: {
        a: {
          type: "control",
          title: "Speed",
          chart: {
            type: "slider",
            steps: 10,
            dataSource: {
              channel: { id: "c1" },
              client: { id: "" },
              label: "velocity",
              minValue: 0,
              maxValue: "160",
            },
          },
        },
        b: {
          type: "chart",
          title: "Rain",
          chart: {
            chartType: "bar_chart",
            dataType: { type: "aggregation", method: "sum", interval: "1h" },
            dataSources: [
              { channel: { id: "c1" }, client: { id: "d1" }, valueName: "rain" },
              { channel: { id: "c2" }, valueName: "rain" },
            ],
          },
        },
        c: { type: "card", title: "Alarms", chart: { cardType: "alarm_count" } },
      },
    },
  };
  expect(readFile(JSON.stringify(old))).toEqual({
    name: "Farm",
    description: undefined,
    tags: "north, south",
    left: ["Alarms"],
    widgets: [
      {
        type: "columns",
        title: "Rain",
        channel: "c1",
        device: "d1",
        measurement: "rain",
        more: [{ channel: "c2", measurement: "rain" }],
        of: "SUM",
        x: 0,
        y: 0,
        w: 3,
        h: 5,
      },
      {
        type: "slider",
        title: "Speed",
        channel: "c1",
        measurement: "velocity",
        min: 0,
        max: 160,
        step: 10,
        x: 3,
        y: 0,
        w: 5,
        h: 3,
      },
    ],
  });
});

it("says what is wrong with another file", () => {
  expect(() => readFile("a,b")).toThrow("isn't JSON");
  expect(() => readFile('{"name":"x"}')).toThrow("no charts");
});
