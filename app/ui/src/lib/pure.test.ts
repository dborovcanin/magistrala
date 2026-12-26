// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import { written } from "../api/atom";
import { query } from "../api/client";
import { slotsIn } from "./template";
import { roundUp, widgetsOf, widthOf } from "./widgets";

it("writes a query without what is not given", () => {
  expect(query({ a: 1, b: undefined, c: ["x", "y"], d: "" })).toBe("?a=1&c=x&c=y");
  expect(query({})).toBe("");
});

it("finds what a template asks for, once each", () => {
  const template =
    "{{ .Bindings.device.ID }} {{.Bindings.channel.ID}} {{ .Bindings.device.Secret }} {{ .Vars.x }}";
  expect(slotsIn(template)).toEqual(["device", "channel"]);
});

it("reads a layout, and passes over what it doesn't know", () => {
  const line = { type: "line", channel: "telemetry" } as const;
  expect(widgetsOf(JSON.stringify({ widgets: [line, { type: "map" }, null] }))).toEqual([line]);
  expect(widgetsOf({ widgets: [line] })).toEqual([line]);
  expect(widgetsOf("{")).toEqual([]);
  expect(widgetsOf(null)).toEqual([]);
});

it("gives numbers less room than charts", () => {
  expect(widthOf({ type: "value", channel: "a" })).toBe(3);
  expect(widthOf({ type: "line", channel: "a" })).toBe(6);
  expect(widthOf({ type: "value", channel: "a", width: 12 })).toBe(12);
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
