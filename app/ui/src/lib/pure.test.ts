// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import { written } from "../api/atom";
import { query } from "../api/client";
import { type Box, narrowed, room, settle } from "./grid";
import { slotsIn, valuesIn } from "./template";
import { beginsOf, layoutWith, placed, roundUp, sourcesOf, type Widget, widgetsOf } from "./widgets";

it("writes a query without what is not given", () => {
  expect(query({ a: 1, b: undefined, c: ["x", "y"], d: "" })).toBe("?a=1&c=x&c=y");
  expect(query({})).toBe("");
});

it("finds what a template asks for, once each", () => {
  const template =
    "{{ .Bindings.device.ID }} {{.Bindings.channel.ID}} {{ .Bindings.device.Secret }} {{ .Vars.x }}";
  expect(slotsIn(template)).toEqual(["device", "channel"]);
  expect(slotsIn('{{ with index .Bindings "spare" }}{{ .ID }}{{ end }}')).toEqual(["spare"]);
  expect(valuesIn('{{ .Vars.workspace }} {{ .Vars.every }} {{ index .Vars "every" }}')).toEqual([
    "workspace",
    "every",
  ]);
});

it("reads a layout, and passes over what it doesn't know", () => {
  const line = { type: "line", channel: "telemetry" } as const;
  expect(widgetsOf(JSON.stringify({ widgets: [line, { type: "radar" }, null] }))).toEqual([line]);
  expect(widgetsOf({ widgets: [line] })).toEqual([line]);
  expect(widgetsOf("{")).toEqual([]);
  expect(widgetsOf(null)).toEqual([]);
});

it("keeps what other programs have in a layout", () => {
  const theirs = { type: "radar", channel: "a" };
  const line: Widget = { type: "line", channel: "telemetry" };
  expect(layoutWith(JSON.stringify({ theirs: 1, widgets: [theirs, line] }), [])).toEqual({
    theirs: 1,
    widgets: [theirs],
  });
  expect(layoutWith("{", [line])).toEqual({ widgets: [line] });
});

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

it("gives charts without a place one after another", () => {
  const of = (type: Widget["type"], more?: Partial<Widget>): Widget => ({ type, channel: "a", ...more });
  expect(placed([of("value"), of("gauge"), of("line", { width: 6 }), of("bar"), of("table")])).toEqual([
    box(0, 0, 3, 4),
    box(3, 0, 3, 4),
    box(6, 0, 6, 5),
    box(0, 4, 6, 5),
    box(6, 5, 6, 5),
  ]);
  // Alone, it has the whole width.
  expect(placed([of("line")])).toEqual([box(0, 0, 12, 5)]);
  expect(placed([of("line", box(2, 0, 4, 3)), of("line", { x: 9, y: 0, w: 9, h: 1 })])).toEqual([
    box(2, 0, 4, 3),
    box(6, 0, 6, 5),
  ]);
});

it("leaves no empty rows, and puts no two in one place", () => {
  expect(settle([box(0, 3, 6, 2), box(6, 1, 6, 2), box(0, 9, 12, 1)])).toEqual([
    box(0, 0, 6, 2),
    box(6, 0, 6, 2),
    box(0, 2, 12, 1),
  ]);
  const settled = [box(0, 0, 3, 5), box(3, 0, 9, 2), box(3, 2, 9, 3)];
  expect(settle(settled)).toEqual(settled);
});

it("changes places with another once halfway past it", () => {
  const below = box(0, 4, 6, 4);
  expect(settle([box(0, 3, 6, 4), below])).toEqual([box(0, 0, 6, 4), below]);
  expect(settle([box(0, 5, 6, 4), below])).toEqual(
    [below, box(0, 0, 6, 4)].map((b, i) => ({ ...b, y: i ? 0 : 4 })),
  );
});

it("gives one that is moved up or aside the place it is put", () => {
  const all = [box(6, 0, 6, 5), box(6, 0, 3, 4), box(9, 0, 3, 4)];
  expect(settle(all, all, 0)).toEqual([box(6, 0, 6, 5), box(6, 5, 3, 4), box(9, 5, 3, 4)]);
  const onto = [box(0, 0, 6, 8), box(0, 4, 6, 2)];
  expect(settle(onto, onto, 1)).toEqual([box(0, 0, 6, 8), box(0, 8, 6, 2)]);
});

it("makes room for one that is made larger", () => {
  const was = [box(0, 0, 3, 4), box(3, 0, 3, 4)];
  expect(settle([box(0, 0, 5, 8), box(3, 0, 3, 4)], was)).toEqual([box(0, 0, 5, 8), box(3, 8, 3, 4)]);
});

it("puts one more where there is room, and all on fewer columns", () => {
  const all = [box(0, 0, 6, 2), box(9, 0, 3, 2), box(0, 2, 12, 3)];
  expect(room(all, 3, 2)).toEqual(box(6, 0, 3, 2));
  expect(room(all, 4, 2)).toEqual(box(0, 5, 4, 2));
  expect(narrowed(all, 1)).toEqual([box(0, 0, 1, 2), box(0, 2, 1, 2), box(0, 4, 1, 3)]);
  expect(narrowed([box(0, 0, 3, 2), box(3, 0, 3, 2), box(6, 0, 6, 4)], 6)).toEqual([
    box(0, 0, 3, 2),
    box(3, 0, 3, 2),
    box(0, 2, 6, 4),
  ]);
});

it("writes JSON as text, and leaves the rest", () => {
  expect(written({ name: "a", on: false, none: null, metadata: { floor: 2 } })).toEqual({
    name: "a",
    on: false,
    none: null,
    metadata: '{"floor":2}',
  });
});

it("ends a scale at a round number", () => {
  expect([3.2, 72, 100, 0.03, 0, 1200].map(roundUp)).toEqual([5, 100, 100, 0.05, 1, 2000]);
});

it("knows where the messages of a chart come from", () => {
  const more = [{ channel: "b" }];
  const from = (w: Partial<Widget>) => sourcesOf({ type: "line", channel: "a", ...w }).map(s => s.channel);
  expect(from({ more })).toEqual(["a", "b"]);
  // One number is of one thing.
  expect(from({ type: "value", more })).toEqual(["a"]);
  expect(from({ type: "count" })).toEqual([]);
  expect(from({ type: "map", channel: "", group: "g" })).toEqual([]);
  expect(from({ type: "map", group: "g" })).toEqual(["a"]);
});

it("reads what a dashboard begins with, where it can be used", () => {
  expect(beginsOf('{"span": "7d", "follow": 30000}')).toEqual({ span: "7d", follow: 30_000 });
  expect(beginsOf({ span: "toString", follow: 5 })).toEqual({ span: undefined, follow: undefined });
  expect(beginsOf(null)).toEqual({ span: undefined, follow: undefined });
});
