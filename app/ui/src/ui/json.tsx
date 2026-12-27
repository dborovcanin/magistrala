// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Messages of any shape: a table of their fields, and one in full.

import { useState } from "react";
import type { JsonMessage } from "../api/messages";
import { Button, Choice, Dialog, Snippet } from "./kit";

const said = (v: unknown) =>
  v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);

/** `status.battery` of a message. */
const field = (of: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((o, key) => (o as Record<string, unknown> | undefined)?.[key], of);

/** The fields that these messages have, with those inside of others as `status.battery`. */
export function fieldsOf(messages: JsonMessage[]): string[] {
  const found = new Set<string>();
  const add = (of: Record<string, unknown>, before: string, deep: number) => {
    for (const [key, v] of Object.entries(of)) {
      const inside = v && typeof v === "object" && !Array.isArray(v) && deep < 2;
      if (inside) add(v as Record<string, unknown>, `${before}${key}.`, deep + 1);
      else found.add(`${before}${key}`);
    }
  };
  for (const m of messages.slice(0, 100)) add(m.payload, "", 0);
  return [...found];
}

const FEW = 6;

export function JsonTable({
  messages,
  total,
  columns,
  onColumns,
  name,
}: {
  messages: JsonMessage[];
  total: number;
  /** The fields that are shown; the first ones where nothing is chosen. */
  columns?: string[];
  onColumns: (columns: string[] | undefined) => void;
  name: (who: string) => string;
}) {
  const [open, setOpen] = useState<JsonMessage>();
  const [most, setMost] = useState(100);
  const all = fieldsOf(messages);
  const shown = columns?.length ? columns : all.slice(0, FEW);
  const offered = [...new Set([...shown, ...all])];
  return (
    <div className="stack">
      {offered.length > 1 && (
        <fieldset className="row fields" aria-label="Fields that are shown">
          {offered.map(f => (
            <label className="check" key={f}>
              <input
                type="checkbox"
                checked={shown.includes(f)}
                onChange={e => {
                  const now = e.target.checked ? [...shown, f] : shown.filter(s => s !== f);
                  onColumns(now.length ? now : undefined);
                }}
              />
              {f}
            </label>
          ))}
        </fieldset>
      )}
      <div className="card">
        <div className="table links" style={{ maxHeight: "32rem", overflowY: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Device</th>
                <th className="extra">Subtopic</th>
                {shown.map(f => (
                  <th key={f}>{f}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {messages.slice(0, most).map((m, i) => (
                <tr key={`${m.time}${m.publisher}${i}`} onClick={() => setOpen(m)}>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="link">
                      {new Date(m.time / 1e6).toLocaleString()}
                    </button>
                  </td>
                  <td>{name(m.device_id || m.publisher)}</td>
                  <td className="extra soft">{m.subtopic}</td>
                  {shown.map(f => (
                    <td key={f}>
                      <div className="clip">{said(field(m.payload, f))}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="more">
          <span className="num">
            The newest {Math.min(most, messages.length).toLocaleString()} of {total.toLocaleString()}
          </span>
          {most < messages.length && (
            <Button small onClick={() => setMost(most + 200)}>
              Show more
            </Button>
          )}
        </div>
      </div>
      {open && (
        <OneMessage
          of={open}
          from={name(open.device_id || open.publisher)}
          onClose={() => setOpen(undefined)}
        />
      )}
    </div>
  );
}

export function OneMessage({
  of,
  from,
  onClose,
}: {
  of: { time: number; payload: unknown };
  from: string;
  onClose: () => void;
}) {
  const [shown, setShown] = useState<"tree" | "text">("tree");
  return (
    <Dialog title={from} wide onClose={onClose}>
      <div className="row">
        <span className="grow soft num">{new Date(of.time / 1e6).toLocaleString()}</span>
        <Choice
          label="Shown as"
          value={shown}
          options={[
            ["tree", "Fields"],
            ["text", "Text"],
          ]}
          onChange={setShown}
        />
      </div>
      {shown === "text" ? (
        <Snippet text={JSON.stringify(of.payload, null, 2)} what="the message" />
      ) : (
        <Json value={of.payload} />
      )}
    </Dialog>
  );
}

/** JSON as fields that open and close. */
export function Json({ value }: { value: unknown }) {
  if (value === null || typeof value !== "object")
    return <span className="mono">{JSON.stringify(value)}</span>;
  return (
    <ul className="json">
      {Object.entries(value).map(([key, v]) => (
        <li key={key}>
          {v && typeof v === "object" ? (
            <details open>
              <summary>
                {key} <span className="soft">{Array.isArray(v) ? `${v.length} of them` : ""}</span>
              </summary>
              <Json value={v} />
            </details>
          ) : (
            <>
              <span className="soft">{key}:</span> <Json value={v} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
