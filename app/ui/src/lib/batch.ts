// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The same thing done to many: what fails is told, and stops nothing else.

import type { Write } from "../api/atom";
import { ApiError } from "../api/client";

export interface Failure<T> {
  item: T;
  error: unknown;
}

export interface Watch {
  /** How many are done, well or not. */
  tell?: (done: number) => void;
  /** Once it is aborted nothing more is begun. */
  signal?: AbortSignal;
}

/** The most writes Atom takes at once. */
const MOST = 100;
const AT_ONCE = 6;
/** Refusals in one batch after which the rest of it goes one by one. */
const PATIENCE = 5;

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

/** Asks again, later each time, where the answer was that there are too many questions. */
async function patiently<T>(act: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await act();
    } catch (error) {
      if (tries === 5 || !(error instanceof ApiError && error.status === 429)) throw error;
      await wait(500 * 2 ** tries);
    }
  }
}

/** Does it to each, a few at a time. */
export async function each<T>(
  items: T[],
  act: (item: T) => Promise<unknown>,
  { tell, signal }: Watch = {},
): Promise<Failure<T>[]> {
  const failed: Failure<T>[] = [];
  let next = 0;
  let done = 0;
  const work = async () => {
    while (next < items.length && !signal?.aborted) {
      const item = items[next++] as T;
      try {
        await patiently(() => act(item));
      } catch (error) {
        failed.push({ item, error });
      }
      tell?.(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, work));
  return failed;
}

/** Which write of a batch was refused, and why, where Atom says it. */
function refused(error: unknown): { at: number; error: ApiError } | undefined {
  if (!(error instanceof ApiError)) return;
  const [, at, why = ""] = /^write (\d+): (.*)$/is.exec(error.message) ?? [];
  if (at === undefined) return;
  return { at: Number(at), error: new ApiError(error.status, why.charAt(0).toUpperCase() + why.slice(1)) };
}

/** Whoever is to be in something, and is in it, is no failure. */
const isIn = (write: Write, error: unknown) =>
  write.op === "members" && !write.remove && error instanceof ApiError && error.status === 409;

/**
 * Writes one for each, a hundred in one request. Atom makes all writes of a
 * request or none, so those it refuses are left out and the rest is sent again.
 */
export async function writeEach<T>(
  items: T[],
  one: (item: T) => Write,
  send: (writes: Write[]) => Promise<unknown>,
  { tell, signal }: Watch = {},
): Promise<Failure<T>[]> {
  const failed: Failure<T>[] = [];
  for (let from = 0; from < items.length && !signal?.aborted; from += MOST) {
    let left = items.slice(from, from + MOST);
    for (let tries = 0; left.length; tries++) {
      try {
        await patiently(() => send(left.map(one)));
        break;
      } catch (error) {
        const wrong = refused(error);
        const item = wrong && left[wrong.at];
        if (wrong && item !== undefined && tries < PATIENCE) {
          if (!isIn(one(item), wrong.error)) failed.push({ item, error: wrong.error });
          left = left.filter(i => i !== item);
          continue;
        }
        // Whether it was made is not known where there was no answer: it is not sent twice.
        const answered = error instanceof ApiError && error.status >= 400 && error.status < 500;
        if (answered && left.length > 1)
          for (const f of await each(left, i => send([one(i)]), { signal })) {
            const why = refused(f.error)?.error ?? f.error;
            if (!isIn(one(f.item), why)) failed.push({ item: f.item, error: why });
          }
        else
          for (const item of left)
            if (!isIn(one(item), wrong?.error ?? error)) failed.push({ item, error: wrong?.error ?? error });
        break;
      }
    }
    tell?.(Math.min(from + MOST, items.length));
  }
  return failed;
}
