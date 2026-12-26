// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Where the charts of a dashboard are, on a grid that has no empty rows.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const COLUMNS = 12;

const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const free = (box: Box, others: Box[]) => !others.some(o => meets(o, box));

/**
 * Moves all up as far as they go, and down where two are in one place. Whose
 * middle is higher goes first, so one that is moved changes places with
 * another once it is halfway past it. With `was`, that is as they were before:
 * one that is made larger stays, and the others make room. `taking`, one that
 * is moved up or aside, takes the place of what is there or below.
 */
export function settle(boxes: Box[], was = boxes, taking?: number): Box[] {
  const settled = [...boxes];
  const done: Box[] = [];
  const middle = (i: number) => (was[i] as Box).y + (was[i] as Box).h / 2;
  const taker = taking === undefined ? undefined : boxes[taking];
  const first = Math.min(
    ...boxes.flatMap((b, i) =>
      taker && b.y >= taker.y && b.x < taker.x + taker.w && taker.x < b.x + b.w ? middle(i) - 0.1 : [],
    ),
  );
  const order = (i: number) => (i === taking ? first : middle(i));
  for (const [i, wanted] of [...boxes.entries()].sort(([i, a], [n, b]) => order(i) - order(n) || a.x - b.x)) {
    const box = { ...wanted };
    while (!free(box, done)) box.y++;
    while (box.y > 0 && free({ ...box, y: box.y - 1 }, done)) box.y--;
    settled[i] = box;
    done.push(box);
  }
  return settled;
}

/** The first place where there is room for one more. */
export function room(boxes: Box[], w: number, h: number, columns = COLUMNS): Box {
  for (let y = 0; ; y++)
    for (let x = 0; x + w <= columns; x++) {
      const box = { x, y, w, h };
      if (free(box, boxes)) return box;
    }
}

/** From the top left, as they are read. */
export const inOrder = (boxes: Box[]) =>
  [...boxes.keys()].sort((a, b) => {
    const [p, q] = [boxes[a] as Box, boxes[b] as Box];
    return p.y - q.y || p.x - q.x;
  });

/** The same on fewer columns: two beside each other on six, and one on one. */
export function narrowed(boxes: Box[], columns: number): Box[] {
  if (columns >= COLUMNS) return boxes;
  const placed: Box[] = [];
  const result = [...boxes];
  for (const i of inOrder(boxes)) {
    const { w, h } = boxes[i] as Box;
    const box = room(placed, columns === 1 ? 1 : w <= COLUMNS / 3 ? columns / 2 : columns, h, columns);
    placed.push(box);
    result[i] = box;
  }
  return result;
}
