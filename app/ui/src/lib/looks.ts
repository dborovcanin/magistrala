// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// How a channel's messages are looked at: which of them, how far back, and as
// what. A way to look can have a name, and is then there for everybody: it is
// kept with the channel, as `views` in its extra data.

import type { Aggregation, Comparator, Only } from "../api/messages";
import { SPANS, type Span } from "./messages";
import { dataOf } from "./places";

export interface Look {
  view: "chart" | "table" | "json";
  span: Span;
  only: Only;
  /** The id of the one device that is wanted. */
  device?: string;
  /** How a chart sums up what is close together, and over how long. */
  of?: Aggregation;
  by?: string;
  /** Of JSON: the last part of the subtopic, and the fields that are shown. */
  format?: string;
  columns?: string[];
}

export interface NamedLook {
  name: string;
  look: Look;
}

export const FIRST: Look = { view: "chart", span: "24h", only: {} };
/** What JSON messages are kept under where nothing else is said. */
export const JSON_FORMAT = "json";

/** The kind of the JSON messages: a subtopic says it, by its last part. */
export const formatOf = ({ format, only }: Look) => format || only.subtopic?.split("/").at(-1) || JSON_FORMAT;

/** How many of the filters are in use. */
export const narrowed = ({ only, of, view }: Look) =>
  [
    only.subtopic,
    only.protocol,
    ...(view === "json" ? [] : [only.name, only.v ?? only.vs ?? only.vb]),
    view === "chart" && of,
  ].filter(f => f !== undefined && f !== "" && f !== false).length;

/** What is asked of the reader. JSON has no measurements to look for. */
export function onlyOf({ only, view }: Look): Only {
  const { subtopic, protocol, ...measured } = only;
  return view === "json" ? { subtopic, protocol } : { subtopic, protocol, ...measured };
}

export function looksOf(metadata: unknown): NamedLook[] {
  const all = dataOf(metadata).views;
  if (!Array.isArray(all)) return [];
  return all.flatMap((v): NamedLook[] => {
    const { name, look } = (v ?? {}) as Partial<NamedLook>;
    if (typeof name !== "string" || !look || typeof look !== "object") return [];
    const known = ["chart", "table", "json"].includes(look.view) && look.span in SPANS;
    return known ? [{ name, look: { ...look, only: look.only ?? {} } }] : [];
  });
}

/** The extra data with these ways to look in it. What else is in it stays. */
export function withLooks(metadata: unknown, all: NamedLook[]) {
  const { views: _, ...rest } = dataOf(metadata);
  const now = all.length ? { ...rest, views: all } : rest;
  return Object.keys(now).length ? now : null;
}

export type Test = "" | Comparator | "on" | "is" | "has";
export const TESTS: [Test, string][] = [
  ["", "Any value"],
  ["eq", "Exactly"],
  ["gt", "More than"],
  ["ge", "At least"],
  ["lt", "Less than"],
  ["le", "At most"],
  ["on", "Is on"],
  ["is", "Is the text"],
  ["has", "Has the text"],
];

/** The test of a value, as it is chosen and typed. */
export function testOf({ v, vs, vb, comparator }: Only): [test: Test, text: string] {
  if (vb) return ["on", ""];
  if (vs !== undefined) return [comparator === "ge" ? "has" : "is", vs];
  return v === undefined ? ["", ""] : [comparator ?? "eq", String(v)];
}

/** What is wrong with it, where it can't be asked for. */
export function wrongTest([test, text]: [Test, string]): string | undefined {
  if (!["eq", "gt", "ge", "lt", "le"].includes(test) || !text.trim()) return;
  if (!Number.isFinite(Number(text))) return "This is not a number";
  // The reader takes a 0 for no filter at all, and would give everything.
  if (Number(text) === 0) return "0 can't be looked for. Write a number close to it, such as 0.001";
}

export function withTest(only: Only, [test, text]: [Test, string]): Only {
  const { v: _v, vs: _vs, vb: _vb, comparator: _c, ...rest } = only;
  if (test === "on") return { ...rest, vb: "true" };
  if (!test || !text.trim() || wrongTest([test, text])) return rest;
  if (test === "is" || test === "has") return { ...rest, vs: text, comparator: test === "has" ? "ge" : "eq" };
  return { ...rest, v: Number(text), comparator: test };
}
