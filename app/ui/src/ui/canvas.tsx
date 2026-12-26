// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The grid of a dashboard: charts are dragged to their place, and made larger
// at their corner, with the mouse, a finger or the keyboard.

import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Box, COLUMNS, inOrder, narrowed, settle } from "../lib/grid";

const ROW = 70; // 60 and the 10 between two, as in the theme
const between = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

interface Held {
  i: number;
  what: "move" | "size";
  from: { x: number; y: number };
  by: { x: number; y: number };
}

export function Canvas({
  ref,
  boxes,
  least,
  names,
  onChange,
  over,
  children,
}: {
  ref?: Ref<HTMLElement>;
  boxes: Box[];
  /** The smallest that each may be. */
  least: (i: number) => [w: number, h: number];
  names: string[];
  /** They can be moved. */
  onChange?: (boxes: Box[]) => void;
  /** What lies over one of them while they can be moved. */
  over: (i: number) => ReactNode;
  children: (i: number) => ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => box.current as HTMLElement);
  const [width, setWidth] = useState(0);
  const [held, setHeld] = useState<Held>();
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const seen = new ResizeObserver(([e]) => setWidth(e?.contentRect.width ?? 0));
    setWidth(at.clientWidth - 20);
    seen.observe(at);
    return () => seen.disconnect();
  }, []);
  const columns = width >= 760 ? COLUMNS : width >= 480 ? 6 : 1;
  const edit = columns === COLUMNS ? onChange : undefined;
  const column = (width + 10) / columns;

  /** All of them, with one moved or made larger by so many columns and rows. */
  const changed = (i: number, what: Held["what"], x: number, y: number) => {
    const old = boxes[i] as Box;
    const [w, h] = least(i);
    return boxes.with(
      i,
      what === "move"
        ? { ...old, x: between(old.x + x, 0, COLUMNS - old.w), y: Math.max(0, old.y + y) }
        : { ...old, w: between(old.w + x, w, COLUMNS - old.x), h: between(old.h + y, h, 20) },
    );
  };
  const wanted =
    held && changed(held.i, held.what, Math.round(held.by.x / column), Math.round(held.by.y / ROW));
  const settled = (all: Box[], i: number, what: Held["what"]) =>
    what === "size"
      ? settle(all, boxes)
      : settle(all, all, (all[i] as Box).y <= (boxes[i] as Box).y ? i : undefined);
  const shown = wanted
    ? settled(wanted, held.i, held.what)
    : columns === COLUMNS
      ? boxes
      : narrowed(boxes, columns);

  const take = (e: PointerEvent, i: number) => {
    const on = e.target as Element;
    const corner = on.closest(".corner");
    // With a finger one scrolls, but for the title and the corner.
    if (e.button || on.closest("button") || (e.pointerType === "touch" && !corner && !on.closest(".grip")))
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeld({ i, what: corner ? "size" : "move", from: { x: e.pageX, y: e.pageY }, by: { x: 0, y: 0 } });
  };
  const drag = (e: PointerEvent) => {
    if (!held) return;
    setHeld({ ...held, by: { x: e.pageX - held.from.x, y: e.pageY - held.from.y } });
    if (e.clientY > innerHeight - 50) scrollBy(0, 14);
    if (e.clientY < 50) scrollBy(0, -14);
  };
  const drop = () => {
    if (wanted && shown.some((b, n) => !same(b, boxes[n]))) edit?.(shown);
    setHeld(undefined);
  };
  const key = (e: KeyboardEvent, i: number) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step || e.target !== e.currentTarget) return;
    e.preventDefault();
    const [x = 0, y = 0] = step;
    const what = e.shiftKey ? "size" : "move";
    // Down past the next one takes more than a step: go on until something changes.
    for (let n = 1; n <= 20; n++) {
      const next = settled(changed(i, what, x * n, y * n), i, what);
      if (next.some((b, at) => !same(b, boxes[at]))) {
        edit?.(next);
        // In another order on the page now, it may have lost the focus.
        const it = e.currentTarget as HTMLElement;
        requestAnimationFrame(() => it.focus());
        return;
      }
    }
  };

  const place = (b: Box) => ({
    gridArea: `${b.y + 1} / ${b.x + 1} / span ${b.h} / span ${b.w}`,
  });
  return (
    <section
      ref={box}
      className="canvas"
      aria-label="Charts"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {width > 0 &&
        inOrder(boxes).map(i => {
          const mine = held?.i === i;
          const moves = mine && held.what === "move";
          return (
            <div
              key={i}
              className={`cell ${mine ? "held" : ""}`}
              style={{
                ...place((moves ? boxes[i] : shown[i]) as Box),
                translate: moves ? `${held.by.x}px ${held.by.y}px` : undefined,
              }}
              {...(edit && {
                role: "group",
                tabIndex: 0,
                "aria-label": `${names[i]}: arrow keys move it, with Shift they change its size`,
                onPointerDown: e => take(e, i),
                onPointerMove: drag,
                onPointerUp: drop,
                onPointerCancel: () => setHeld(undefined),
                onKeyDown: e => key(e, i),
              })}
            >
              {children(i)}
              {onChange && !held && <div className="over-it">{over(i)}</div>}
              {edit && (
                <>
                  <span className="grip" />
                  <span className="corner" />
                </>
              )}
            </div>
          );
        })}
      {held?.what === "move" && <div className="goal" style={place(shown[held.i] as Box)} />}
    </section>
  );
}

const same = (a: Box, b?: Box) => a.x === b?.x && a.y === b.y && a.w === b.w && a.h === b.h;
