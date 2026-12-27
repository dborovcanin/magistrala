// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { Write } from "../api/atom";
import { ApiError } from "../api/client";
import { each, writeEach } from "./batch";
import { arranged, moved } from "./columns";
import { csv, parse } from "./csv";

describe("csv", () => {
  it("quotes what would break a row, and keeps numbers", () => {
    expect(
      csv([
        ["a", 'say "x", y'],
        [1.5, -2],
      ]),
    ).toBe('a,"say ""x"", y"\r\n1.5,-2');
  });
  it("lets no text become a formula", () => {
    expect(csv([["=1+1", "@x", "-3"]])).toBe("'=1+1,'@x,'-3");
  });
  it("reads what it wrote", () => {
    const rows = [
      ["Name", "Tags"],
      ['Say "hi"', "a, b"],
      ["-x", "two\nlines"],
    ];
    expect(parse(csv(rows)).map(l => l.cells)).toEqual(rows);
  });
  it("knows the line of each row, and leaves out empty ones", () => {
    expect(parse('\uFEFFName;Tags\r\n\r\n"a\nb";x\r\nc;\r\n')).toEqual([
      { at: 1, cells: ["Name", "Tags"] },
      { at: 3, cells: ["a\nb", "x"] },
      { at: 5, cells: ["c", ""] },
    ]);
  });
});

describe("doing it to many", () => {
  it("goes on after a failure, and tells how far it is", async () => {
    const seen: number[] = [];
    const act = async (n: number) => {
      if (n === 2) throw new Error("no");
    };
    const failed = await each([1, 2, 3], act, { tell: n => seen.push(n) });
    expect(failed.map(f => f.item)).toEqual([2]);
    expect(seen).toEqual([1, 2, 3]);
  });
  it("begins nothing more once it is stopped", async () => {
    const stop = new AbortController();
    const done: number[] = [];
    const act = async (n: number) => {
      done.push(n);
      stop.abort();
    };
    await each(
      Array.from({ length: 50 }, (_, n) => n),
      act,
      { signal: stop.signal },
    );
    expect(done.length).toBeLessThan(10);
  });

  const remove = (id: string): Write => ({ op: "delete", model: "Channel", id });
  const ids = Array.from({ length: 250 }, (_, n) => `c${n}`);

  it("sends a hundred at a time", async () => {
    const sizes: number[] = [];
    const failed = await writeEach(ids, remove, async all => sizes.push(all.length));
    expect(failed).toEqual([]);
    expect(sizes).toEqual([100, 100, 50]);
  });
  it("leaves out what is refused, and makes the rest", async () => {
    const made = new Set<string>();
    const failed = await writeEach(ids, remove, async all => {
      const at = all.findIndex(w => "id" in w && (w.id === "c7" || w.id === "c120"));
      if (at >= 0) throw new ApiError(409, `Write ${at}: other records still refer to this one`);
      for (const w of all) if ("id" in w) made.add(w.id);
    });
    expect(failed.map(f => f.item)).toEqual(["c7", "c120"]);
    expect((failed[0] as { error: Error }).error.message).toBe("Other records still refer to this one");
    expect(made.size).toBe(248);
  });
  it("counts those that are in it already as done", async () => {
    const add = (id: string): Write => ({
      op: "members",
      model: "Device",
      id,
      field: "groups",
      member: "g1",
    });
    const failed = await writeEach(ids.slice(0, 30), add, async all => {
      const at = all.findIndex(w => "id" in w && Number(w.id.slice(1)) % 2 === 0);
      if (at >= 0) throw new ApiError(409, `Write ${at}: already a member`);
    });
    expect(failed).toEqual([]);
  });
  it("finds the forbidden one, which Atom doesn't name", async () => {
    const failed = await writeEach(ids.slice(0, 20), remove, async all => {
      if (all.some(w => "id" in w && w.id === "c3")) throw new ApiError(403, "");
    });
    expect(failed.map(f => f.item)).toEqual(["c3"]);
  });
  it("sends nothing twice that may have been made", async () => {
    let sent = 0;
    const failed = await writeEach(ids.slice(0, 20), remove, async () => {
      sent++;
      throw new ApiError(0, "");
    });
    expect(sent).toBe(1);
    expect(failed.length).toBe(20);
  });
});

describe("columns", () => {
  const all = ["name", "type", "tags", "state"].map(field => ({ field }));
  const fields = (saved: Parameters<typeof arranged>[1]) =>
    arranged(all, saved).map(c => (c.shown ? "" : "-") + c.column.field);
  it("shows all, until something else is chosen", () => {
    expect(fields([])).toEqual(["name", "type", "tags", "state"]);
    expect(
      fields([
        { field: "tags", shown: true },
        { field: "type", shown: false },
        { field: "gone", shown: true },
        { field: "name", shown: false },
      ]),
    ).toEqual(["name", "tags", "-type", "state"]);
  });
  it("moves one, but none before the first", () => {
    const saved = all.map(c => ({ ...c, shown: true }));
    expect(moved(saved, "tags", -1).map(c => c.field)).toEqual(["name", "tags", "type", "state"]);
    expect(moved(saved, "type", -1)).toBe(saved);
    expect(moved(saved, "state", 1)).toBe(saved);
  });
});
