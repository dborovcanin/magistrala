// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Which lines a chart draws, and in which colour.

/** More lines than this cannot be told apart. */
export const MOST_LINES = 8;

/**
 * At most eight lines for each chart, each with a place from 0 to 7. A device
 * has the same place in every chart it is in, and no two in one chart share
 * one.
 */
export function choose<L extends { device: string }>(charts: L[][]): { line: L; place: number }[][] {
  const places = new Map<string, number>();
  return charts.map(lines => {
    const used = new Set<number>();
    const chosen: { line: L; place: number }[] = [];
    const take = (line: L, place: number) => {
      used.add(place);
      places.set(line.device, place);
      chosen.push({ line, place });
    };
    // First those that have a place already, so that charts show the same devices.
    for (const line of lines) {
      const place = places.get(line.device);
      if (place !== undefined && !used.has(place)) take(line, place);
    }
    for (const line of lines) {
      if (chosen.length === MOST_LINES) break;
      if (places.has(line.device)) continue;
      let place = 0;
      while (used.has(place)) place++;
      take(line, place);
    }
    return chosen;
  });
}
