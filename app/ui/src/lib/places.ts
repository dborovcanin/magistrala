// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Where a device is: as `location` in its extra data, or as it says itself.

export interface Place {
  latitude: number;
  longitude: number;
}

export type Data = Record<string, unknown>;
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

/** The outline of a place: a field, a building. */
export type Area =
  | { type: "polygon"; coordinates: [number, number][] }
  | { type: "circle"; center: [number, number]; radius: number }
  | { type: "rectangle"; bounds: [[number, number], [number, number]] };

/** The corners in a list of pairs, those that are places. */
const corners = (all: unknown): [number, number][] =>
  (Array.isArray(all) ? all : []).flatMap((pair): [number, number][] => {
    const at = Array.isArray(pair) ? place(pair[0], pair[1]) : undefined;
    return at ? [[at.latitude, at.longitude]] : [];
  });

/** The area in the extra data, as `perimeter`: that is where Magistrala always had it. */
export function areaOf(metadata: unknown): Area | undefined {
  const kept = object(dataOf(metadata).perimeter);
  const { type, coordinates, center, radius, bounds } = kept.value ? object(kept.value) : kept;
  const edge = corners(coordinates);
  if (type === "polygon") return edge.length > 2 ? { type, coordinates: edge } : undefined;
  const [middle] = corners([center]);
  if (type === "circle") {
    const far = Number(radius);
    return middle && far > 0 ? { type, center: middle, radius: far } : undefined;
  }
  const [a, b] = corners(bounds);
  return type === "rectangle" && a && b ? { type, bounds: [a, b] } : undefined;
}

/** The extra data with this area in it, or with none. What else is in it stays. */
export function withArea(metadata: unknown, area: Area | undefined): Data | null {
  const { perimeter: _, ...rest } = dataOf(metadata);
  const all = area ? { ...rest, perimeter: area } : rest;
  return Object.keys(all).length ? all : null;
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

/** A corner on each line, or one place with how far it reaches, in metres: "43.5081, 16.4402, 250". */
export function readArea(text: string): Area | undefined {
  const lines = text.split("\n").filter(l => l.trim());
  const [, middle = "", far] = /^(.+[,;\s])\s*(\d+(?:\.\d+)?)\s*$/.exec(lines[0] ?? "") ?? [];
  const at = lines.length === 1 && readPlace(middle.replace(/[,;\s]+$/, ""));
  if (at && Number(far) > 0)
    return { type: "circle", center: [at.latitude, at.longitude], radius: Number(far) };
  const coordinates = lines.flatMap((l): [number, number][] => {
    const corner = readPlace(l);
    return corner ? [[corner.latitude, corner.longitude]] : [];
  });
  return coordinates.length > 2 && coordinates.length === lines.length
    ? { type: "polygon", coordinates }
    : undefined;
}
export function writtenArea(area: Area): string {
  const line = ([latitude, longitude]: [number, number]) => writtenPlace({ latitude, longitude });
  if (area.type === "circle") return `${line(area.center)}, ${area.radius}`;
  if (area.type === "polygon") return area.coordinates.map(line).join("\n");
  const [[a, b], [c, d]] = area.bounds;
  return (
    [
      [a, b],
      [a, d],
      [c, d],
      [c, b],
    ] as [number, number][]
  )
    .map(line)
    .join("\n");
}

interface Said {
  device: string;
  name: string;
  points: [at: number, value: number][];
}

/** Which half of a place a measurement is, if it is one. */
export function halfOf(name: string): keyof Place | undefined {
  const word = name.toLowerCase();
  return LATITUDE.includes(word) ? "latitude" : LONGITUDE.includes(word) ? "longitude" : undefined;
}

/** Both halves of a place are sent together, or almost. */
const TOGETHER = 5000;

/** Where each that says so has been, the oldest first. */
export function routes(lines: Said[]): Map<string, { at: number; place: Place }[]> {
  const said = new Map<string, { at: number; half: keyof Place; value: number }[]>();
  for (const { device, name, points } of lines) {
    const half = halfOf(name);
    if (!half) continue;
    const all = said.get(device) ?? [];
    for (const [at, value] of points) all.push({ at, half, value });
    said.set(device, all);
  }
  const found = new Map<string, { at: number; place: Place }[]>();
  for (const [device, all] of said) {
    const way: { at: number; place: Place }[] = [];
    const last: Partial<Record<keyof Place, { at: number; value: number }>> = {};
    for (const { at, half, value } of all.sort((a, b) => a.at - b.at)) {
      last[half] = { at, value };
      const { latitude, longitude } = last;
      if (!latitude || !longitude || Math.abs(latitude.at - longitude.at) > TOGETHER) continue;
      const here = place(latitude.value, longitude.value);
      // Each half is used once.
      last.latitude = undefined;
      last.longitude = undefined;
      if (here) way.push({ at, place: here });
    }
    if (way.length) found.set(device, way);
  }
  return found;
}

/** Where those are that say so themselves, by the device: a truck, a tram. */
export function moving(lines: Said[]): Map<string, Place> {
  const said = new Map<string, { latitude?: number; longitude?: number }>();
  for (const { device, name, points } of lines) {
    const value = points.at(-1)?.[1];
    const field = halfOf(name);
    if (field && value !== undefined) said.set(device, { ...said.get(device), [field]: value });
  }
  const found = new Map<string, Place>();
  for (const [device, p] of said) {
    const at = place(p.latitude, p.longitude);
    if (at) found.set(device, at);
  }
  return found;
}
