// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Which columns of a list a person wants to see, and in which order.

export type Saved = { field: string; shown: boolean }[];

/** The first column leads to the record, so it stays where it is, and is always shown. */
export function arranged<C extends { field: string }>(columns: C[], saved: Saved) {
  const [first, ...rest] = columns;
  const known = saved.flatMap(s => {
    const column = rest.find(c => c.field === s.field);
    return column ? [{ column, shown: s.shown }] : [];
  });
  // One that was added since they chose is shown last.
  const others = rest.filter(c => !known.some(k => k.column === c));
  return [
    ...(first ? [{ column: first, shown: true }] : []),
    ...known,
    ...others.map(column => ({ column, shown: true })),
  ];
}

/** The same columns, with one a place further on, or back. */
export function moved(all: Saved, field: string, by: 1 | -1): Saved {
  const at = all.findIndex(c => c.field === field);
  const to = at + by;
  const [one, other] = [all[at], all[to]];
  // Not before the first.
  if (!one || !other || to < 1) return all;
  return all.map((c, i) => (i === at ? other : i === to ? one : c));
}

const key = (model: string) => `${model} columns`;

export function savedColumns(model: string): Saved {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(key(model)) ?? "[]");
    return Array.isArray(all) ? all.filter(c => typeof c?.field === "string") : [];
  } catch {
    return [];
  }
}

export const saveColumns = (model: string, all: Saved) =>
  localStorage.setItem(key(model), JSON.stringify(all));
