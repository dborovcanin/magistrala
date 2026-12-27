// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Which messages of a channel are wanted, and the ways to look that have a name.

import { Bookmark, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type Aggregation, type Only, STEPS } from "../api/messages";
import {
  formatOf,
  type Look,
  type NamedLook,
  TESTS,
  type Test,
  testOf,
  withTest,
  wrongTest,
} from "../lib/looks";
import { Button, Confirm, Dialog, Field, Menu, Problem } from "./kit";
import { usePaused } from "./list";

const WAYS: [string, string][] = [
  ["mqtt", "MQTT"],
  ["http", "HTTP"],
  ["coap", "CoAP"],
  ["ws", "WebSocket"],
];
const SUMS: [Aggregation, string][] = [
  ["AVG", "Average"],
  ["MIN", "Lowest"],
  ["MAX", "Highest"],
  ["SUM", "Sum"],
  ["COUNT", "How many"],
];

/** A box that is only asked for once typing pauses. */
function Typed({ value, onChange, ...input }: { value: string; onChange: (v: string) => void; id: string }) {
  const [text, setText] = useState(value);
  const paused = usePaused(text.trim(), 400);
  useEffect(() => {
    if (paused !== value) onChange(paused);
  }, [paused]);
  return <input {...input} className="input" value={text} onChange={e => setText(e.target.value)} />;
}

export function Filters({ of: look, onChange }: { of: Look; onChange: (look: Look) => void }) {
  const json = look.view === "json";
  const put = (only: Partial<Only>) => onChange({ ...look, only: { ...look.only, ...only } });
  const [test, setTest] = useState(() => testOf(look.only));
  const wrong = wrongTest(test);
  const tried = (now: [Test, string]) => {
    setTest(now);
    onChange({ ...look, only: withTest(look.only, now) });
  };
  const typed = !["", "on", "off"].includes(test[0]);
  return (
    <section className="two filters" aria-label="Filter">
      <Field label="Subtopic" hint="All of it, such as boiler/top">
        {p => (
          <Typed {...p} value={look.only.subtopic ?? ""} onChange={v => put({ subtopic: v || undefined })} />
        )}
      </Field>
      <Field label="Sent over">
        {p => (
          <select
            {...p}
            className="input"
            value={look.only.protocol ?? ""}
            onChange={e => put({ protocol: e.target.value || undefined })}
          >
            <option value="">Anything</option>
            {WAYS.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {json ? (
        <Field label="Kind" hint="JSON messages are kept by the last part of their subtopic.">
          {p => (
            <Typed
              {...p}
              value={formatOf(look)}
              onChange={v => onChange({ ...look, format: v || undefined })}
            />
          )}
        </Field>
      ) : (
        <>
          <Field label="Measurement" hint="As it was sent, with what the device puts before it">
            {p => <Typed {...p} value={look.only.name ?? ""} onChange={v => put({ name: v || undefined })} />}
          </Field>
          <Field label="Value" wrong={wrong}>
            {p => (
              <div className="row" style={{ flexWrap: "nowrap" }}>
                <select
                  {...p}
                  className="input"
                  value={test[0]}
                  onChange={e => tried([e.target.value as Test, test[1]])}
                >
                  {TESTS.map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
                {typed && (
                  <input
                    className="input"
                    aria-label="Compared with"
                    aria-invalid={wrong ? true : undefined}
                    value={test[1]}
                    onChange={e => setTest([test[0], e.target.value])}
                    onBlur={() => tried(test)}
                    onKeyDown={e => e.key === "Enter" && tried(test)}
                  />
                )}
              </div>
            )}
          </Field>
          {look.view === "chart" && (
            <>
              <Field label="Summed up by" hint="Of what was sent close together">
                {p => (
                  <select
                    {...p}
                    className="input"
                    value={look.of ?? ""}
                    onChange={e => onChange({ ...look, of: (e.target.value || undefined) as Aggregation })}
                  >
                    <option value="">Only where there is a lot</option>
                    {SUMS.map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              {look.of && (
                <Field label="Over">
                  {p => (
                    <select
                      {...p}
                      className="input"
                      value={look.by ?? ""}
                      onChange={e => onChange({ ...look, by: e.target.value || undefined })}
                    >
                      <option value="">What fits the time</option>
                      {STEPS.map(([name]) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** The ways to look at a channel that somebody gave a name. */
export function Looks({
  all,
  at,
  now,
  onOpen,
  onSave,
}: {
  all: NamedLook[];
  /** The name of the one that is open. */
  at?: string;
  now: Look;
  onOpen: (one: NamedLook | undefined) => void;
  /** Where the person may change them. */
  onSave?: (all: NamedLook[]) => Promise<unknown>;
}) {
  const [asks, setAsks] = useState<"save" | "delete">();
  const close = () => setAsks(undefined);
  if (!all.length && !onSave) return null;
  const item = (text: string, act: () => void, icon?: ReactNode, danger?: boolean) => (
    <button type="button" className={danger ? "danger" : ""} onClick={act}>
      {icon} <span className="grow">{text}</span>
    </button>
  );
  return (
    <>
      <Menu
        label="Views"
        side="left"
        look="button"
        button={
          <>
            <Bookmark size={14} /> {at ?? "Views"}
          </>
        }
      >
        {all.length > 0 && item("All messages", () => onOpen(undefined))}
        {all.map(v => (
          <button type="button" key={v.name} aria-current={v.name === at} onClick={() => onOpen(v)}>
            <span className="grow">{v.name}</span>
          </button>
        ))}
        {onSave && item("Save this as a view", () => setAsks("save"), <Bookmark size={14} />)}
        {onSave && at && item(`Delete ${at}`, () => setAsks("delete"), <Trash2 size={14} />, true)}
      </Menu>
      {asks === "save" && onSave && (
        <SaveLook
          first={at ?? ""}
          onClose={close}
          onSave={async name => {
            const one = { name, look: now };
            const others = all.filter(v => v.name !== name);
            await onSave(
              others.length < all.length ? all.map(v => (v.name === name ? one : v)) : [...all, one],
            );
            onOpen(one);
            close();
          }}
        />
      )}
      {asks === "delete" && onSave && at && (
        <Confirm
          title={`Delete ${at}?`}
          act="Delete"
          onClose={close}
          onAct={async () => {
            await onSave(all.filter(v => v.name !== at));
            onOpen(undefined);
          }}
        >
          It is gone for everybody who opens this channel. The messages stay.
        </Confirm>
      )}
    </>
  );
}

function SaveLook({
  first,
  onSave,
  onClose,
}: {
  first: string;
  onSave: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState(first);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Save as a view" onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          try {
            await onSave(name.trim());
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
        <Field label="Name" hint="Whoever may open the channel sees it. A view of that name is replaced.">
          {p => (
            <input
              {...p}
              className="input"
              value={name}
              maxLength={64}
              onChange={e => setName(e.target.value)}
            />
          )}
        </Field>
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy} disabled={!name.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
