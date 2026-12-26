// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import { moving, placeOf, readPlace, withPlace, writtenPlace } from "./places";

const split = { latitude: 43.5081, longitude: 16.4402 };

it("finds where a device is in its extra data", () => {
  expect(placeOf({ location: split })).toEqual(split);
  expect(placeOf('{"floor":2,"location":{"lat":"43.5081","lng":16.4402}}')).toEqual(split);
  expect(placeOf({ location: { latitude: 0, longitude: 0 } })).toEqual({ latitude: 0, longitude: 0 });
  for (const none of [
    null,
    "",
    "{",
    "[]",
    {},
    { location: "Split" },
    { location: { latitude: 95, longitude: 1 } },
  ])
    expect(placeOf(none)).toBeUndefined();
});

it("changes the place, and nothing else", () => {
  expect(withPlace('{"floor":2}', split)).toEqual({ floor: 2, location: split });
  expect(withPlace({ floor: 2, location: split }, undefined)).toEqual({ floor: 2 });
  expect(withPlace({ location: split }, undefined)).toBeNull();
});

it("reads what maps give to copy", () => {
  expect(readPlace("43.5081, 16.4402")).toEqual(split);
  expect(readPlace(" 43.5081 16.4402 ")).toEqual(split);
  expect(readPlace("-33.9,18.4")).toEqual({ latitude: -33.9, longitude: 18.4 });
  for (const wrong of ["", "43.5", "Split", "91, 0", "0, 181", "1, 2, 3"])
    expect(readPlace(wrong)).toBeUndefined();
  expect(writtenPlace({ latitude: 43.50810004, longitude: 16.4402 })).toBe("43.5081, 16.4402");
});

it("follows those that say where they are", () => {
  const line = (device: string, name: string, ...values: number[]) => ({
    device,
    name,
    points: values.map((v, i): [number, number] => [i, v]),
  });
  const at = moving([
    line("tram", "Latitude", 1, 43.5081),
    line("tram", "longitude", 2, 16.4402),
    line("half", "lat", 43),
    line("wrong", "lat", 120),
    line("wrong", "lon", 16),
  ]);
  expect([...at]).toEqual([["tram", split]]);
});
