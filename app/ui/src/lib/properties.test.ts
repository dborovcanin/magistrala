// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  apart,
  asFields,
  draftOf,
  fieldsOf,
  type Property,
  propertiesOf,
  propertyOf,
  range,
  saidOf,
  withoutProperties,
  withProperties,
  wrongWith,
} from "./properties";

const size: Property = {
  name: "size",
  type: "integer",
  label: "Pipe size",
  required: true,
  min: 10,
  max: 500,
};
const made: Property = { name: "made_of", type: "string", enum: ["plastic", "copper"] };
const indoors: Property = { name: "indoors", type: "boolean" };
const all = [size, made, indoors];

describe("a type's properties", () => {
  it("come from what the type keeps, as text or read already", () => {
    expect(propertiesOf(JSON.stringify({ deviceAttributes: all }))).toEqual(all);
    expect(propertiesOf({ deviceAttributes: [{ name: "depth" }, {}] })).toEqual([
      { name: "depth", type: "number" },
    ]);
    expect(propertiesOf(null)).toEqual([]);
  });

  it("stay the same when they are typed in again", () => {
    for (const p of all) expect(propertyOf(draftOf(p))).toEqual(p);
  });

  it("keep numbers as numbers, and only where they mean something", () => {
    const typed = { ...draftOf(), name: " level ", type: "number" as const, min: "0", choices: "1, 2.5," };
    expect(propertyOf(typed)).toEqual({ name: "level", type: "number", min: 0, enum: [1, 2.5] });
    expect(propertyOf({ ...typed, type: "boolean" })).toEqual({ name: "level", type: "boolean" });
  });

  it("are told what is wrong with them", () => {
    const d = draftOf(size);
    expect(wrongWith(d, ["other"])).toBeUndefined();
    expect(wrongWith(d, ["size "])).toContain("two called size");
    expect(wrongWith({ ...d, name: "" }, [])).toContain("needs a name");
    expect(wrongWith({ ...d, min: "600" }, [])).toContain("above its highest");
    expect(wrongWith({ ...d, max: "1.5" }, [])).toContain("whole numbers");
    expect(wrongWith({ ...d, choices: "20, big" }, [])).toContain("choices of size");
  });

  it("say how far they go", () => {
    expect([range(size), range({ min: 0 }), range({ max: 5 }), range({})]).toEqual([
      "10 to 500",
      "from 0",
      "up to 5",
      "",
    ]);
  });
});

describe("a device's form", () => {
  const [asksSize, asksMade, asksIndoors] = fieldsOf(all);

  it("asks for each in its own way", () => {
    expect([asksSize?.kind, asksMade?.kind, asksIndoors?.kind]).toEqual(["number", "one", "one"]);
    expect(asksSize?.label).toBe("Pipe size");
    expect(asksSize?.hint).toBe("10 to 500.");
    expect(asksSize?.check("5")).toBe("It must be 10 to 500");
    expect(asksSize?.check("20.5")).toBe("A whole number");
    expect(asksSize?.check("20")).toBeUndefined();
    expect(asksMade?.options).toHaveLength(3);
  });

  it("asks for a needed yes or no with a tick", () => {
    expect(fieldsOf([{ ...indoors, required: true }])[0]).toMatchObject({ kind: "yes", required: false });
  });

  it("starts with what the device has, and takes apart what it sends", () => {
    const from = asFields({ size: 50, location: { latitude: 1 } });
    expect(Object.values(from)).toEqual([50]);
    expect(apart({ ...from, tags: "a" })).toEqual({ said: { size: 50 }, rest: { tags: "a" } });
  });
});

describe("a device's metadata", () => {
  it("takes the properties in, each as its kind", () => {
    expect(withProperties({ floor: 2 }, all, { size: 50, made_of: "copper", indoors: "false" })).toEqual({
      floor: 2,
      size: 50,
      made_of: "copper",
      indoors: false,
    });
  });

  it("lets go of one that was emptied, and leaves alone what was not touched", () => {
    expect(withProperties({ size: 50, made_of: "copper" }, all, { made_of: null })).toEqual({ size: 50 });
    expect(withProperties({ made_of: "copper" }, all, { made_of: null })).toBeNull();
  });

  it("says no for a needed yes or no that nobody ticked", () => {
    expect(withProperties(null, [{ ...indoors, required: true }], {})).toEqual({ indoors: false });
  });

  it("shows the properties by name, and the rest apart", () => {
    const data = { size: 50, indoors: true, floor: 2 };
    expect(saidOf(data, all)).toEqual([
      { name: "Pipe size", text: "50" },
      { name: "Indoors", text: "Yes" },
    ]);
    expect(withoutProperties(data, all)).toEqual({ floor: 2 });
    expect(withoutProperties({ size: 50 }, all)).toBeNull();
  });
});
