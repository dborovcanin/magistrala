// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What devices sent, on a channel's or a device's page: charts, a table, a
// file to keep, and sending a message.

import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw, Send, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import * as msg from "../api/messages";
import { useApp, useChanged, useMay, useRecord } from "../lib/app";
import { choose, MOST_LINES } from "../lib/colours";
import { csv, download } from "../lib/csv";
import {
  FIRST,
  formatOf,
  type Look,
  looksOf,
  type NamedLook,
  narrowed,
  onlyOf,
  withLooks,
} from "../lib/looks";
import {
  type About,
  LIVE,
  label,
  nameOfLine,
  rangeOf,
  SPAN_OPTIONS,
  SPANS,
  type Span,
  useDeviceNames,
  useFull,
  useMessages,
  whole,
} from "../lib/messages";
import { Progress } from "./bulk";
import { Chart } from "./chart";
import { Filters, Looks } from "./filters";
import { JsonTable } from "./json";
import { Badge, Button, Card, Choice, Dialog, Empty, Menu, Problem } from "./kit";
import { Picker } from "./picker";
import { OwnRange } from "./range";
import { SendDialog } from "./send";

/** The most messages that one file gets: more would not fit in most spreadsheets. */
const MOST_SAVED = 200_000;

const fileName = (channel: string) => `${channel}-${new Date().toISOString().slice(0, 16)}`;

/** The named ways to look at a channel, and changing them where the person may. */
export function useLooks(channel: atom.Row<"Channel"> | undefined) {
  const { workspace } = useApp();
  const changed = useChanged();
  const { may } = useMay("Channel", channel?.id);
  const all = useMemo(() => looksOf(channel?.metadata), [channel?.metadata]);
  const save = async (to: NamedLook[]) => {
    const id = channel?.id ?? "";
    // What else is in the extra data may be another by now.
    const now = await atom.get(workspace.id, "Channel", id);
    await atom.update(workspace.id, "Channel", id, { metadata: withLooks(now.metadata, to) });
    await changed();
  };
  return { all, save: may("update") ? save : undefined };
}

export function Readings({
  channels,
  device: about,
  publish,
  looks,
  first,
}: {
  channels: { id: string; name: string }[];
  /** Only what is about this device. */
  device?: About;
  publish?: boolean;
  /** The ways to look at the channel that have a name. */
  looks?: { all: NamedLook[]; save?: (all: NamedLook[]) => Promise<unknown> };
  /** The name of the one to begin with. */
  first?: string;
}) {
  const { workspace } = useApp();
  const [channelId, setChannelId] = useState(channels[0]?.id);
  const channel = channels.find(c => c.id === channelId) ?? channels[0];
  const begun = looks?.all.find(l => l.name === first);
  const [at, setAt] = useState(begun?.name);
  const [look, setLook] = useState<Look>(begun?.look ?? FIRST);
  const [filtering, setFiltering] = useState(false);
  // Another one is another form, with nothing left of what was typed.
  const [form, setForm] = useState(0);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [own, setOwn] = useState<msg.Range>();
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => document.visibilityState === "visible" && setNow(Date.now()), LIVE);
    return () => clearInterval(timer);
  }, [live]);

  const { view, span } = look;
  const json = view === "json";
  const one = useRecord("Device", about ? undefined : look.device);
  const device = useMemo(
    () => about ?? (look.device ? { id: look.device, serial: one.data?.external_id } : undefined),
    [about, look.device, one.data],
  );
  const known = Boolean(about) || !look.device || !one.isPending;

  const range = useMemo(() => own ?? rangeOf(span, now), [own, now, span]);
  const only = useMemo(() => onlyOf(look), [look]);
  const recent = useMessages(channel?.id, range, device, only, known && !json);
  const messages = recent.data?.messages ?? [];
  const cut = (recent.data?.total ?? 0) > messages.length;
  const others = useJson(channel?.id, range, device, only, formatOf(look), known && json);
  const name = useDeviceNames(
    [...messages, ...(others.data?.messages ?? [])].flatMap(m => [m.device_id || m.publisher, m.publisher]),
  );

  if (!channel) return null;
  const shown = json ? others : recent;
  const count = shown.data?.messages?.length ?? 0;
  const missing = shown.error instanceof ApiError && shown.error.status >= 500;
  const filters = narrowed(look);
  const spanName = own ? "that time" : SPANS[span].name;
  const change = (to: Partial<Look>) => setLook({ ...look, ...to });
  return (
    <Card
      title="Messages"
      actions={
        <>
          {shown.data?.sample && (
            <span title="Only Atom runs here, so these messages are made up. A running Magistrala shows the real ones.">
              <Badge warn>Sample data</Badge>
            </span>
          )}
          {publish && (
            <Button small onClick={() => setSending(true)}>
              <Send size={13} /> Send
            </Button>
          )}
        </>
      }
    >
      <div className="stack">
        <div className="row">
          {channels.length > 1 && (
            <select
              className="input"
              style={{ width: "auto" }}
              aria-label="Channel"
              value={channel.id}
              onChange={e => setChannelId(e.target.value)}
            >
              {channels.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <Choice<Span | "own">
            label="How far back"
            value={own ? "own" : span}
            options={[...SPAN_OPTIONS, ["own", "From…"]]}
            onChange={s => {
              if (s === "own") {
                setLive(false);
                return setOwn(range);
              }
              setOwn(undefined);
              change({ span: s });
              setNow(Date.now());
            }}
          />
          <Choice
            label="Show as"
            value={view}
            options={[
              ["chart", "Chart"],
              ["table", "Table"],
              ["json", "JSON"],
            ]}
            onChange={v => change({ view: v })}
          />
          {!about && (
            <div className="narrower">
              <Picker
                kind="device"
                aria-label="Only this device"
                placeholder="All devices"
                value={look.device ? { id: look.device, name: one.data?.name ?? "" } : null}
                onChange={o => change({ device: o?.id })}
              />
            </div>
          )}
          <Button aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>
            <SlidersHorizontal size={14} /> Filter {filters > 0 && <Badge>{filters}</Badge>}
          </Button>
          {looks && (
            <Looks
              all={looks.all}
              at={at}
              now={look}
              onSave={looks.save}
              onOpen={to => {
                setAt(to?.name);
                setLook(to?.look ?? FIRST);
                setForm(form + 1);
              }}
            />
          )}
          <div className="row tools">
            {!own && (
              <label className="check soft">
                <input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} /> Follow
              </label>
            )}
            <Button
              small
              icon
              look="quiet"
              aria-label="Load again"
              title="Load again"
              onClick={() => (own ? void shown.refetch() : setNow(Date.now()))}
            >
              <RefreshCw size={14} />
            </Button>
            <Menu label="Save to a file" look="button quiet small icon" button={<Download size={14} />}>
              <button type="button" disabled={!count} onClick={() => setSaving(true)}>
                {(shown.data?.total ?? 0) > count
                  ? `All ${shown.data?.total.toLocaleString()} as CSV`
                  : "Save as CSV"}
              </button>
              {json && (
                <button
                  type="button"
                  disabled={!count}
                  onClick={() =>
                    download(
                      `${fileName(channel.name)}.json`,
                      JSON.stringify(others.data?.messages, null, 2),
                      "application/json",
                    )
                  }
                >
                  The newest {count.toLocaleString()} as JSON
                </button>
              )}
            </Menu>
          </div>
        </div>
        {own && <OwnRange of={own} onChange={setOwn} />}
        {filtering && <Filters key={form} of={look} onChange={setLook} />}
        {shown.isPending ? (
          <span className="wait" style={{ height: "11rem" }} />
        ) : missing ? (
          <Empty tight title="The message store isn't answering, so there is nothing to show now." />
        ) : shown.error ? (
          <Problem error={shown.error} />
        ) : !count ? (
          <Empty
            tight
            title={
              json
                ? `No JSON of the kind “${formatOf(look)}” was sent in ${spanName}.`
                : `Nothing ${filters ? "like that " : ""}was sent in ${spanName}.`
            }
          />
        ) : json ? (
          <JsonTable
            messages={others.data?.messages ?? []}
            total={others.data?.total ?? 0}
            columns={look.columns}
            onColumns={columns => change({ columns })}
            name={name}
          />
        ) : view === "chart" ? (
          <Charts
            channel={channel.id}
            messages={messages}
            cut={cut}
            how={look.of && { of: look.of, by: look.by, only }}
            only={only}
            range={range}
            name={name}
            old={recent.isPlaceholderData}
          />
        ) : (
          <MessageTable
            messages={messages}
            total={recent.data?.total ?? 0}
            name={name}
            one={Boolean(device)}
          />
        )}
      </div>
      {sending && (
        <SendDialog
          channel={channel}
          device={device}
          onClose={() => setSending(false)}
          onSent={() => setTimeout(() => setNow(Date.now()), 1500)}
        />
      )}
      {saving && (
        <SaveDialog
          total={shown.data?.total ?? 0}
          onClose={() => setSaving(false)}
          read={async (tell, signal) => {
            const most = MOST_SAVED;
            const file = `${fileName(channel.name)}.csv`;
            if (json) {
              const who = device?.serial ? { devices: [device.serial] } : { publisher: device?.id };
              const all = await msg.every(
                part =>
                  msg.jsonMessages(
                    workspace.id,
                    channel.id,
                    { ...only, ...who, ...part, format: formatOf(look) },
                    signal,
                  ),
                range,
                most,
                tell,
              );
              const fields = [...new Set(all.flatMap(m => Object.keys(m.payload)))];
              const cell = (v: unknown) =>
                typeof v === "number"
                  ? v
                  : v === undefined
                    ? ""
                    : typeof v === "string"
                      ? v
                      : JSON.stringify(v);
              const rows = all.map(m => [
                new Date(m.time / 1e6).toISOString(),
                name(m.device_id || m.publisher),
                m.device_id ?? "",
                m.subtopic ?? "",
                m.protocol,
                ...fields.map(f => cell(m.payload[f])),
              ]);
              return {
                file,
                text: csv([["Time", "Device", "Serial", "Subtopic", "Protocol", ...fields], ...rows]),
              };
            }
            const all = await whole(workspace.id, channel.id, range, { device, only, most, tell, signal });
            const rows = all.map(m => [
              new Date(m.time / 1e6).toISOString(),
              name(m.device_id || m.publisher),
              m.device_id ?? "",
              msg.measurement(m),
              m.value ?? m.string_value ?? m.data_value ?? String(m.bool_value ?? ""),
              m.unit ?? "",
              m.subtopic ?? "",
              m.protocol,
            ]);
            const head = ["Time", "Device", "Serial", "Measurement", "Value", "Unit", "Subtopic", "Protocol"];
            return { file, text: csv([head, ...rows]) };
          }}
        />
      )}
    </Card>
  );
}

/** Messages of any shape, the newest first. */
function useJson(
  channel: string | undefined,
  range: msg.Range,
  device: About | undefined,
  only: msg.Only,
  format: string,
  enabled: boolean,
) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["json", workspace.id, channel, range, device?.id, device?.serial, only, format],
    queryFn: ({ signal }) => {
      // Those of a device behind a gateway say its serial; others are from the device itself.
      const who = device?.serial ? { devices: [device.serial] } : { publisher: device?.id };
      return msg.jsonMessages(
        workspace.id,
        channel ?? "",
        { ...only, ...who, ...range, format, limit: msg.MOST },
        signal,
      );
    },
    enabled: enabled && Boolean(channel),
    placeholderData: (last, query) => (query?.queryKey[2] === channel ? last : undefined),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
    retry: false,
  });
}

/** Reads all of them, however many pages that takes, and saves the file. */
function SaveDialog({
  total,
  read,
  onClose,
}: {
  total: number;
  read: (tell: (n: number) => void, signal: AbortSignal) => Promise<{ file: string; text: string }>;
  onClose: () => void;
}) {
  const [done, setDone] = useState(0);
  const [error, setError] = useState<unknown>();
  const [tries, setTries] = useState(0);
  const act = useRef({ read, onClose });
  useEffect(() => {
    const stop = new AbortController();
    setError(undefined);
    act.current
      .read(setDone, stop.signal)
      .then(({ file, text }) => {
        if (stop.signal.aborted) return;
        download(file, text);
        act.current.onClose();
      })
      .catch(e => stop.signal.aborted || setError(e));
    return () => stop.abort();
  }, [tries]);
  const all = Math.min(total, MOST_SAVED);
  return (
    <Dialog title="Save as CSV" onClose={onClose}>
      {total > MOST_SAVED && (
        <p>
          The newest {MOST_SAVED.toLocaleString()} of {total.toLocaleString()}: more would not fit in most
          spreadsheets. Choose a shorter time for the others.
        </p>
      )}
      <Problem error={error} again={() => setTries(tries + 1)} />
      <Progress done={Math.min(done, all)} of={all} />
      <div className="row end">
        <Button onClick={onClose}>Stop</Button>
      </div>
    </Dialog>
  );
}

function Charts({
  channel,
  messages,
  cut,
  how,
  only,
  range,
  name,
  old,
}: {
  channel: string;
  messages: msg.Message[];
  /** There are more than were loaded. */
  cut: boolean;
  /** Summed up, whether there are many or not. */
  how?: msg.Averaged;
  only: msg.Only;
  range: msg.Range;
  name: (who: string) => string;
  old: boolean;
}) {
  const raw = useMemo(() => msg.lines(messages), [messages]);
  // A chart for each measurement: they have different units.
  const measures = useMemo(
    () =>
      [...Map.groupBy(raw, l => `${nameOfLine(l)}\n${l.unit ?? ""}`)].sort(([a], [b]) => a.localeCompare(b)),
    [raw],
  );
  const chosen = useMemo(() => choose(measures.map(([, lines]) => lines)), [measures]);
  const [chosenKey, setChosenKey] = useState("");
  const all = measures.map(([key, lines], i) => ({ key, lines: chosen[i] ?? [], count: lines.length }));
  const one = all.filter(m => m.key === chosenKey);
  const shown = one.length ? one : all.slice(0, 6);
  const full = useFull(
    channel,
    shown.flatMap(m => m.lines.map(l => l.line)),
    range,
    cut || Boolean(how),
    how ?? { only },
  );
  const points = new Map(full.map(l => [l.key, l.points]));
  if (!raw.length)
    return <Empty tight title="These messages have no numbers to draw. The table shows them." />;
  return (
    <>
      {measures.length > 1 && (
        <select
          className="input"
          style={{ width: "auto", justifySelf: "start" }}
          aria-label="Measurement"
          value={chosenKey}
          onChange={e => setChosenKey(e.target.value)}
        >
          <option value="">
            {measures.length > 6 ? `First 6 of ${measures.length} measurements` : "All measurements"}
          </option>
          {measures.map(([key]) => (
            <option key={key} value={key}>
              {label(key.split("\n")[0] ?? "")}
            </option>
          ))}
        </select>
      )}
      <div className={`charts ${shown.length === 1 ? "one" : ""}`}>
        {shown.map(({ key, lines, count }) => {
          const [title = "", unit] = key.split("\n");
          return (
            <div key={key}>
              <Chart
                title={label(title)}
                unit={unit}
                onoff={lines[0]?.line.onoff}
                lines={lines.map(({ line, place }) => ({
                  key: line.key,
                  name: name(line.device),
                  place,
                  points: points.get(line.key) ?? line.points,
                }))}
                range={range}
                height={shown.length === 1 ? 280 : 170}
                old={old}
              />
              {count > MOST_LINES && (
                <p className="soft" style={{ marginTop: "0.375rem" }}>
                  {lines.length} of the {count} heard last. Choose a device above to see it alone.
                </p>
              )}
            </div>
          );
        })}
      </div>
      {(cut || how) && (
        <p className="soft">
          {
            { AVG: "Averages", MIN: "The lowest", MAX: "The highest", SUM: "Sums", COUNT: "How many" }[
              how?.of ?? "AVG"
            ]
          }{" "}
          over {how?.by ?? msg.step(range)}.
        </p>
      )}
    </>
  );
}

function MessageTable({
  messages,
  total,
  name,
  one,
}: {
  messages: msg.Message[];
  total: number;
  name: (who: string) => string;
  one: boolean;
}) {
  const [most, setMost] = useState(100);
  return (
    <div className="card">
      <div className="table" style={{ maxHeight: "32rem", overflowY: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>Time</th>
              {!one && <th>Device</th>}
              <th>Measurement</th>
              <th className="right">Value</th>
              <th className="extra">Subtopic</th>
              <th className="extra">Sent over</th>
            </tr>
          </thead>
          <tbody>
            {messages.slice(0, most).map(m => (
              <tr key={`${m.time}${m.publisher}${m.name}${m.subtopic}`}>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  {new Date(m.time / 1e6).toLocaleString()}
                </td>
                {!one && <td>{name(m.device_id || m.publisher)}</td>}
                <td>{label(msg.measurement(m))}</td>
                <td className="right num">
                  {msg.shown(m)} <span className="soft">{m.unit}</span>
                </td>
                <td className="extra">{m.subtopic}</td>
                <td className="extra soft">{m.protocol.toUpperCase()}</td>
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
  );
}
