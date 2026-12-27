// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Adding many at once, from a file.

import { Download, FileUp } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { explain } from "../api/client";
import { useChanged } from "../lib/app";
import type { Failure, Watch } from "../lib/batch";
import { csv, download } from "../lib/csv";
import { type Entry, type ImportField, readTable, type Table } from "../lib/entries";
import { Failures, Progress, several } from "./bulk";
import { Button, Dialog } from "./kit";

/** More than this in one file is better split. */
const MOST = 20_000;
const SHOWN = 5;

export interface Imported {
  failed: Failure<Entry>[];
  /** What is only known now, and has to be kept. */
  keep?: { name: string; label: string; about: string; text: string };
}

export function ImportDialog({
  what,
  fields,
  about,
  ready = true,
  send,
  onClose,
  children,
}: {
  /** One and several of them: "channel", "channels". */
  what: [one: string, many: string];
  fields: ImportField[];
  about?: ReactNode;
  /** What else is asked for is chosen. */
  ready?: boolean;
  send: (entries: Entry[], watch: Watch) => Promise<Imported>;
  onClose: () => void;
  /** Settings for all of them. */
  children?: ReactNode;
}) {
  const changed = useChanged();
  const [table, setTable] = useState<Table>();
  const [name, setName] = useState("");
  const [done, setDone] = useState<number>();
  const [ended, setEnded] = useState<Imported & { added: number; stopped: boolean }>();
  const [kept, setKept] = useState(false);
  const stop = useRef<AbortController>(null);
  const pick = useRef<HTMLInputElement>(null);
  const good = table?.entries.filter(e => !e.wrong) ?? [];
  const bad = table?.entries.filter(e => e.wrong) ?? [];
  const many = good.length > MOST;

  const read = async (file: File | undefined) => {
    if (!file) return;
    setName(file.name);
    setTable(readTable(await file.text(), fields));
  };
  const go = async () => {
    const watch = new AbortController();
    stop.current = watch;
    let last = 0;
    setDone(0);
    const tell = (n: number) => {
      last = n;
      setDone(n);
    };
    const result = await send(good, { tell, signal: watch.signal });
    setDone(undefined);
    setEnded({ ...result, added: last - result.failed.length, stopped: watch.signal.aborted });
    await changed();
  };
  /** The lines that were not added, with why, to correct and import again. */
  const saveFailed = () => {
    if (!table || !ended) return;
    const lines = [
      ...bad.map(e => [...e.cells, e.wrong ?? ""]),
      ...ended.failed.map(f => [...f.item.cells, explain(f.error)]),
    ];
    download(`${what[1]}-not-added.csv`, csv([[...table.titles, "Problem"], ...lines]));
  };
  const title = `Import ${what[1]}`;

  if (ended) {
    const left = bad.length + ended.failed.length;
    const keep = ended.keep;
    return (
      <Dialog title={title} onClose={onClose}>
        <p>
          {several(ended.added, what)} added.
          {ended.stopped && " You stopped it before the rest."}
          {left > 0 && ` ${several(left, ["line was", "lines were"])} left out.`}
        </p>
        {ended.failed.length > 0 && <Failures of={ended.failed} name={e => `Line ${e.at}`} />}
        {keep && (
          <div className="note">
            <span className="grow">{keep.about}</span>
            <Button
              small
              look="main"
              onClick={() => {
                download(keep.name, keep.text);
                setKept(true);
              }}
            >
              <Download size={14} /> {keep.label}
            </Button>
          </div>
        )}
        <div className="row end">
          {left > 0 && <Button onClick={saveFailed}>Save the lines left out</Button>}
          <Button look={keep && !kept ? undefined : "main"} onClick={onClose}>
            {keep && !kept ? "Close without them" : "Done"}
          </Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      title={title}
      wide
      onClose={() => {
        stop.current?.abort();
        if (done === undefined) onClose();
      }}
    >
      <p>
        A CSV file with a line for each {what[0]}, and the names of the columns in the first line:{" "}
        {fields.map((f, i) => (
          <span key={f.name}>
            {i > 0 && ", "}
            {f.required ? <b>{f.title}</b> : f.title}
          </span>
        ))}
        . Only {fields.find(f => f.required)?.title} has to be there. {about}
      </p>
      <div className="row">
        <input
          ref={pick}
          type="file"
          accept=".csv,text/csv,text/plain"
          hidden
          onChange={e => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          look={table ? undefined : "main"}
          disabled={done !== undefined}
          onClick={() => pick.current?.click()}
        >
          <FileUp size={16} /> {table ? "Choose another file" : "Choose a file"}
        </Button>
        <Button
          look="quiet"
          onClick={() =>
            download(`${what[1]}-example.csv`, csv([fields.map(f => f.title), fields.map(f => f.example)]))
          }
        >
          <Download size={16} /> Save an example
        </Button>
        {name && <span className="soft cut">{name}</span>}
      </div>
      {table?.problem && (
        <div className="note bad" role="alert">
          {table.problem}
        </div>
      )}
      {table && table.unknown.length > 0 && (
        <div className="note warn">Not used, as no field is called that: {table.unknown.join(", ")}</div>
      )}
      {good.length > 0 && (
        <div className="card table">
          <table>
            <thead>
              <tr>
                {table?.titles.map((t, i) => (
                  <th key={i}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {good.slice(0, SHOWN).map(e => (
                <tr key={e.at}>
                  {table?.titles.map((_, i) => (
                    <td key={i}>
                      <div className="clip">{e.cells[i]}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {good.length > SHOWN && (
            <div className="more">and {(good.length - SHOWN).toLocaleString()} more lines</div>
          )}
        </div>
      )}
      {bad.length > 0 && (
        <div className="note bad" role="alert">
          <ul>
            {bad.slice(0, SHOWN).map(e => (
              <li key={e.at}>
                <b>Line {e.at}</b>: {e.wrong}
              </li>
            ))}
            {bad.length > SHOWN && <li>and {(bad.length - SHOWN).toLocaleString()} more</li>}
            <li>{bad.length === 1 ? "It is" : "They are"} left out.</li>
          </ul>
        </div>
      )}
      {many && (
        <div className="note bad" role="alert">
          At most {MOST.toLocaleString()} at once. Split the file.
        </div>
      )}
      {good.length > 0 && children}
      {done !== undefined && <Progress done={done} of={good.length} />}
      <div className="row end">
        <Button onClick={() => (done === undefined ? onClose() : stop.current?.abort())}>
          {done === undefined ? "Cancel" : "Stop"}
        </Button>
        <Button look="main" busy={done !== undefined} disabled={!good.length || many || !ready} onClick={go}>
          Add {good.length ? several(good.length, what) : what[1]}
        </Button>
      </div>
    </Dialog>
  );
}
