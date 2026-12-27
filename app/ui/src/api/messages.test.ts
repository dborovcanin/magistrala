// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";
import { averaged, every, lines, type Message, measurement, shown, step } from "./messages";

const message = (m: Partial<Message>): Message => ({ publisher: "gw", protocol: "mqtt", time: 0, ...m });

describe("measurement", () => {
  it.each([
    [{ name: "temperature" }, "temperature"],
    [{ name: "WM-1:temperature", device_id: "WM-1" }, "temperature"],
    [{ name: "WM-1temperature", device_id: "WM-1" }, "temperature"],
    [{ name: "urn:dev:mac:0024befffe804ff1:temperature" }, "temperature"],
    [{ name: "WM-1:", device_id: "WM-1" }, "value"],
    [{}, "value"],
  ])("of %o is %s", (m, name) => expect(measurement(m)).toBe(name));
});

describe("lines", () => {
  it("has one for each measurement of each device, oldest point first", () => {
    const found = lines([
      message({ device_id: "a", name: "t", value: 2, time: 2e6 }),
      message({ device_id: "a", name: "t", value: 1, time: 1e6 }),
      message({ device_id: "b", name: "t", value: 5, time: 1e6 }),
      message({ name: "on", bool_value: true, time: 3e6 }),
      message({ device_id: "a", name: "note", string_value: "x" }),
    ]);
    expect(found.map(l => [l.device, l.name, l.points])).toEqual([
      [
        "a",
        "t",
        [
          [1, 1],
          [2, 2],
        ],
      ],
      ["b", "t", [[1, 5]]],
      ["gw", "on", [[3, 1]]],
    ]);
  });
});

describe("averaged", () => {
  afterEach(() => vi.unstubAllGlobals());
  const asked = async (m: Partial<Message>) => {
    const answer = message({ device_id: "a", name: "x", time: 1e6, ...m });
    const fetched = vi.fn(async (_: string) => Response.json({ total: 1, messages: [answer] }));
    vi.stubGlobal("fetch", fetched);
    const [line] = lines([answer]);
    if (!line) throw new Error("no line");
    const { points } = await averaged("w", "c", line, { from: 0, to: 3_600_000 });
    return { points, url: String(fetched.mock.calls[0]?.[0]) };
  };
  it("asks for averages of a number", async () => {
    const { points, url } = await asked({ value: 3 });
    expect(points).toEqual([[1, 3]]);
    expect(url).toContain("aggregation=AVG");
  });
  it("asks for on and off as they were sent", async () => {
    const { points, url } = await asked({ bool_value: true });
    expect(points).toEqual([[1, 1]]);
    expect(url).not.toContain("aggregation");
  });
});

describe("step", () => {
  const hours = (n: number) => step({ from: 0, to: n * 3_600_000 });
  it("gives at most three hundred points", () => {
    expect(hours(0.5)).toBe("10 seconds");
    expect(hours(24)).toBe("5 minutes");
    expect(hours(24 * 30)).toBe("6 hours");
    expect(hours(24 * 3650)).toBe("1 day");
  });
});

describe("every", () => {
  const at = (ms: number, name = "t") => message({ device_id: "a", name, value: 1, time: ms * 1e6 });
  /** A reader that has these, newest first. */
  const reader = (all: Message[]) =>
    vi.fn(async (q: { from: number; to: number; limit: number; offset: number }) => ({
      messages: all
        .filter(m => m.time >= q.from * 1e6 && m.time < q.to * 1e6)
        .slice(q.offset, q.offset + q.limit),
    }));
  const range = { from: 0, to: 10_000 };

  it("reads page after page by time, and has each once", async () => {
    const all = Array.from({ length: 2500 }, (_, i) => at(9999 - i));
    const ask = reader(all);
    expect(await every(ask, range, 1e6)).toEqual(all);
    expect(ask).toHaveBeenCalledTimes(3);
    expect(ask.mock.calls.every(([q]) => q.offset === 0)).toBe(true);
  });
  it("goes on where more than a page was sent at one time", async () => {
    const all = Array.from({ length: 2300 }, (_, i) => at(5000, `t${i}`));
    expect((await every(reader(all), range, 1e6)).length).toBe(2300);
  });
  it("stops at the most that is wanted", async () => {
    const all = Array.from({ length: 5000 }, (_, i) => at(9999 - i));
    const ask = reader(all);
    expect((await every(ask, range, 1500)).length).toBe(1500);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

it("shows any kind of value", () => {
  expect(shown(message({ value: 0 }))).toBe("0");
  expect(shown(message({ bool_value: false }))).toBe("Off");
  expect(shown(message({ string_value: "ok" }))).toBe("ok");
});
