// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { type ImportField, imported, readTable, readTags, readYes } from "./entries";

const fields: ImportField[] = [
  imported.name,
  { name: "external_id", title: "Serial", also: ["External id"], example: "" },
  { name: "isGateway", title: "Gateway", read: readYes, example: "" },
  imported.tags,
];

describe("a table of records", () => {
  it("finds its columns by any of their names, in any order", () => {
    const { entries, unknown, problem } = readTable("external_id,NAME,Colour\nWM-1,Meter,red\n", fields);
    expect(problem).toBeUndefined();
    expect(unknown).toEqual(["Colour"]);
    expect(entries.map(e => e.values)).toEqual([{ external_id: "WM-1", name: "Meter" }]);
  });

  it("says what is wrong with a line, and where it is", () => {
    const { entries } = readTable('Name,Gateway\n"two\nlines",no\n,yes\nPump,perhaps', fields);
    expect(entries.map(e => [e.at, e.wrong])).toEqual([
      [2, undefined],
      [4, "Name is missing"],
      [5, "Gateway: write yes or no"],
    ]);
  });

  it("can't be used without the column that is needed, or without lines", () => {
    expect(readTable("Serial\nWM-1", fields).problem).toBe("Its first line has no column called Name.");
    expect(readTable("Name\n\n", fields).problem).toBe("It has no lines below the first one.");
    expect(readTable("", fields).problem).toBe("Its first line has no column called Name.");
  });
});

it("reads tags as words, and as the lists of before", () => {
  expect(readTags("water, north")).toBe("water, north");
  expect(readTags('["water", "north, old"]')).toBe("water, north  old");
  expect(() => readTags('["water"')).toThrow("commas");
});
