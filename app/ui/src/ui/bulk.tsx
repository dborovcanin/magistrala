// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Doing the same to several records of a list at once.

import type { Trash2 } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { explain } from "../api/client";
import { useChanged } from "../lib/app";
import type { Failure, Watch } from "../lib/batch";
import { Button, Dialog, useToast } from "./kit";

export const several = (n: number, [one, many]: [string, string]) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function Progress({ done, of }: { done: number; of: number }) {
  return (
    <div className="row" role="status">
      <progress className="grow" value={done} max={of} aria-label="How far it is" />
      <span className="num soft">
        {done.toLocaleString()} of {of.toLocaleString()}
      </span>
    </div>
  );
}

const SHOWN = 8;

/** What failed, and why. */
export function Failures<T>({ of, name }: { of: Failure<T>[]; name: (item: T) => string }) {
  return (
    <div className="note bad" role="alert">
      <ul>
        {of.slice(0, SHOWN).map((f, i) => (
          <li key={i}>
            <b>{name(f.item)}</b>: {explain(f.error)}
          </li>
        ))}
        {of.length > SHOWN && <li>and {(of.length - SHOWN).toLocaleString()} more</li>}
      </ul>
    </div>
  );
}

/** A button over a list, for the chosen rows. It asks first, says how far it is, and what failed. */
export function Bulk<T extends { id: string; name?: string | null }>({
  label,
  icon: Icon,
  rows,
  what,
  act = label,
  did,
  danger,
  ready = true,
  run,
  onDone,
  children,
}: {
  label: string;
  icon: typeof Trash2;
  rows: T[];
  /** One and several of them: "device", "devices". */
  what: [one: string, many: string];
  /** What the button in the dialog says. */
  act?: string;
  /** "deleted" */
  did: string;
  danger?: boolean;
  /** What it needs is chosen. */
  ready?: boolean;
  run: (rows: T[], watch: Watch) => Promise<Failure<T>[]>;
  onDone: () => void;
  children: ReactNode;
}) {
  const say = useToast();
  const changed = useChanged();
  const [left, setLeft] = useState<T[]>();
  const [done, setDone] = useState<number>();
  const [failed, setFailed] = useState<Failure<T>[]>([]);
  const stop = useRef<AbortController>(null);
  const close = () => {
    stop.current?.abort();
    setLeft(undefined);
    setFailed([]);
  };
  const go = async (items: T[]) => {
    const watch = new AbortController();
    stop.current = watch;
    setFailed([]);
    setDone(0);
    const wrong = await run(items, { tell: setDone, signal: watch.signal });
    setDone(undefined);
    await changed();
    if (watch.signal.aborted) return;
    if (wrong.length) {
      setFailed(wrong);
      setLeft(wrong.map(f => f.item));
      return;
    }
    say(`${several(items.length, what)} ${did}`);
    setLeft(undefined);
    onDone();
  };
  return (
    <>
      <Button small look={danger ? "danger" : undefined} onClick={() => setLeft(rows)}>
        <Icon size={14} /> {label}
      </Button>
      {left && (
        <Dialog title={`${label}: ${several(left.length, what)}`} onClose={close}>
          {failed.length ? (
            <>
              <p>This was not done to {several(failed.length, what)}. The rest is done.</p>
              <Failures of={failed} name={r => r.name ?? "Unnamed"} />
            </>
          ) : (
            children
          )}
          {done !== undefined && <Progress done={done} of={left.length} />}
          <div className="row end">
            <Button onClick={close}>{done === undefined ? "Cancel" : "Stop"}</Button>
            <Button
              look={danger ? "danger-main" : "main"}
              busy={done !== undefined}
              disabled={!ready}
              onClick={() => go(left)}
            >
              {failed.length ? "Try these again" : act}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
