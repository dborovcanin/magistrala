// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Where a device is: as `location` in its extra data, or as it says itself.

export interface Place {
  latitude: number;
  longitude: number;
}

type Data = Record<string, unknown>;
const LATITUDE = ["latitude", "lat"];
const LONGITUDE = ["longitude", "lon", "lng"];

const object = (value: unknown): Data =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Data) : {};

/** What is kept as JSON comes as text, or read already. */
export function dataOf(metadata: unknown): Data {
  try {
    return object(typeof metadata === "string" ? JSON.parse(metadata) : metadata);
  } catch {
    return {};
  }
}

function place(latitude: unknown, longitude: unknown): Place | undefined {
  const all = [latitude, longitude].map(v => (typeof v === "number" ? v : Number.parseFloat(String(v))));
  const [a = Number.NaN, b = Number.NaN] = all;
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { latitude: a, longitude: b } : undefined;
}

export function placeOf(metadata: unknown): Place | undefined {
  const at = object(dataOf(metadata).location);
  const one = (names: string[]) => names.map(n => at[n]).find(v => v !== undefined);
  return place(one(LATITUDE), one(LONGITUDE));
}

/** The extra data with this place in it, or with none. What else is in it stays. */
export function withPlace(metadata: unknown, at: Place | undefined): Data | null {
  const { location: _, ...rest } = dataOf(metadata);
  const all = at ? { ...rest, location: at } : rest;
  return Object.keys(all).length ? all : null;
}

/** As maps give it to copy: "43.5081, 16.4402". */
export function readPlace(text: string): Place | undefined {
  const found = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return found ? place(found[1], found[2]) : undefined;
}
/** To a tenth of a metre. */
export const writtenPlace = (p: Place) => [p.latitude, p.longitude].map(v => Number(v.toFixed(6))).join(", ");

/** Where those are that say so themselves, by the device: a truck, a tram. */
export function moving(
  lines: { device: string; name: string; points: [at: number, value: number][] }[],
): Map<string, Place> {
  const said = new Map<string, { latitude?: number; longitude?: number }>();
  for (const { device, name, points } of lines) {
    const value = points.at(-1)?.[1];
    const word = name.toLowerCase();
    const field = LATITUDE.includes(word) ? "latitude" : LONGITUDE.includes(word) ? "longitude" : undefined;
    if (field && value !== undefined) said.set(device, { ...said.get(device), [field]: value });
  }
  const found = new Map<string, Place>();
  for (const [device, p] of said) {
    const at = place(p.latitude, p.longitude);
    if (at) found.set(device, at);
  }
  return found;
}
