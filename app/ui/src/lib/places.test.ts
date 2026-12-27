// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { expect, it } from "vitest";
import {
  areaOf,
  moving,
  placeOf,
  readArea,
  readPlace,
  routes,
  withArea,
  withPlace,
  writtenArea,
  writtenPlace,
} from "./places";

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

it("reads an area, as it is kept now and as it was", () => {
  const coordinates: [number, number][] = [
    [43, 16],
    [43, 17],
    [44, 17],
  ];
  const field = { type: "polygon", coordinates } as const;
  expect(areaOf({ perimeter: field })).toEqual(field);
  expect(areaOf(JSON.stringify({ perimeter: { value: field } }))).toEqual(field);
  expect(areaOf({ perimeter: { type: "circle", center: [43, 16], radius: 50 } })).toEqual({
    type: "circle",
    center: [43, 16],
    radius: 50,
  });
  expect(areaOf({ perimeter: { type: "polygon", coordinates: coordinates.slice(1) } })).toBeUndefined();
  expect(areaOf({ perimeter: { type: "circle", center: [95, 0], radius: 5 } })).toBeUndefined();
  expect(areaOf(null)).toBeUndefined();
  expect(withArea({ floor: 2, perimeter: 1 }, field)).toEqual({ floor: 2, perimeter: field });
  expect(withArea({ perimeter: field }, undefined)).toBeNull();
});

it("reads an area as it is typed, and writes it the same", () => {
  const field = "43, 16\n43, 17\n44.5, 17";
  const round = "43.5081, 16.4402, 250";
  expect(readArea(field)).toEqual({
    type: "polygon",
    coordinates: [
      [43, 16],
      [43, 17],
      [44.5, 17],
    ],
  });
  expect(readArea(round)).toEqual({ type: "circle", center: [43.5081, 16.4402], radius: 250 });
  for (const text of [field, round]) {
    const area = readArea(text);
    expect(area && writtenArea(area)).toBe(text);
  }
  const box = {
    type: "rectangle",
    bounds: [
      [43, 16],
      [44, 17],
    ],
  } as const;
  expect(writtenArea(structuredClone(box) as never)).toBe("43, 16\n43, 17\n44, 17\n44, 16");
  for (const wrong of ["", "43, 16", "43, 16\n43, 17", `${field}\nhere`, "43, 16, 0"])
    expect(readArea(wrong)).toBeUndefined();
});

it("puts a way together from halves that were sent at one time", () => {
  const way = routes([
    {
      device: "tram",
      name: "lat",
      points: [
        [20_000, 44],
        [0, 43],
      ],
    },
    {
      device: "tram",
      name: "lng",
      points: [
        [0, 16],
        [21_000, 17],
        [90_000, 18],
      ],
    },
    { device: "tram", name: "speed", points: [[0, 12]] },
    { device: "half", name: "lat", points: [[0, 1]] },
  ]);
  expect([...way]).toEqual([
    [
      "tram",
      [
        { at: 0, place: { latitude: 43, longitude: 16 } },
        { at: 21_000, place: { latitude: 44, longitude: 17 } },
      ],
    ],
  ]);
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
