// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { FIRST, formatOf, looksOf, narrowed, onlyOf, testOf, withLooks, withTest, wrongTest } from "./looks";

describe("the test of a value", () => {
  it("comes back as it was chosen", () => {
    for (const test of [
      ["gt", "20.5"],
      ["eq", "0"],
      ["is", "open"],
      ["has", "op"],
      ["on", ""],
      ["off", ""],
      ["", ""],
    ] as const)
      expect(testOf(withTest({ subtopic: "a" }, [...test]))).toEqual(test);
  });

  it("takes the place of the one before, and leaves the rest", () => {
    const only = withTest({ subtopic: "a" }, ["gt", "3"]);
    expect(withTest(only, ["is", "open"])).toEqual({ subtopic: "a", vs: "open", comparator: "eq" });
    expect(withTest(only, ["", "3"])).toEqual({ subtopic: "a" });
  });

  it("is left out where the reader can't look for it", () => {
    expect(wrongTest(["gt", "much"])).toBeDefined();
    expect(wrongTest(["eq", "0"])).toBeUndefined();
    expect(withTest({}, ["gt", "much"])).toEqual({});
  });
});

describe("a way to look", () => {
  it("knows the kind of JSON by the last part of the subtopic", () => {
    expect(formatOf(FIRST)).toBe("json");
    expect(formatOf({ ...FIRST, only: { subtopic: "pump/status" } })).toBe("status");
    expect(formatOf({ ...FIRST, only: { subtopic: "pump/status" }, format: "log" })).toBe("log");
  });

  it("looks for no measurement in JSON", () => {
    const look = { ...FIRST, view: "json" as const, only: { subtopic: "a", name: "flow", v: 2 } };
    expect(onlyOf(look)).toEqual({ subtopic: "a", protocol: undefined });
    expect(narrowed(look)).toBe(1);
    expect(narrowed({ ...look, view: "table" })).toBe(3);
    expect(narrowed({ ...look, view: "table", only: { v: 0 } })).toBe(1);
  });

  it("is kept beside what else is in the extra data", () => {
    const flow = { name: "Flow", look: { ...FIRST, view: "table" as const } };
    const kept = withLooks('{"floor": 2}', [flow]);
    expect(kept).toEqual({ floor: 2, views: [flow] });
    expect(looksOf(kept)).toEqual([flow]);
    expect(withLooks(kept, [])).toEqual({ floor: 2 });
    expect(withLooks({ views: [flow] }, [])).toBeNull();
  });

  it("is passed over where it is of something else", () => {
    const wrong = [null, { name: "a" }, { name: "b", look: { view: "radar", span: "24h" } }];
    expect(looksOf({ views: wrong })).toEqual([]);
    expect(looksOf({ views: "all" })).toEqual([]);
  });
});
