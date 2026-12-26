// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What devices sent, on a channel's or a device's page: charts, a table, a
// file to keep, and sending a message.

import { Download, RefreshCw, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ApiError } from "../api/client";
import * as msg from "../api/messages";
import { useApp } from "../lib/app";
import { choose, MOST_LINES } from "../lib/colours";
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
} from "../lib/messages";
import { Chart } from "./chart";
import { Badge, Button, Card, Choice, Dialog, Empty, Field, Problem, useToast } from "./kit";
import { type Option, Picker } from "./picker";

export function Readings({
  channels,
  device: about,
  publish,
}: {
  channels: { id: string; name: string }[];
  /** Only what is about this device. */
  device?: About;
  publish?: boolean;
}) {
  const [channelId, setChannelId] = useState(channels[0]?.id);
  const channel = channels.find(c => c.id === channelId) ?? channels[0];
  const [span, setSpan] = useState<Span>("24h");
  const [view, setView] = useState<"chart" | "table">("chart");
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => document.visibilityState === "visible" && setNow(Date.now()), LIVE);
    return () => clearInterval(timer);
  }, [live]);

  const [only, setOnly] = useState<Option | null>(null);
  const device = useMemo(
    () => about ?? (only ? { id: only.id, serial: only.about } : undefined),
    [about, only],
  );

  const range = useMemo(() => rangeOf(span, now), [now, span]);
  const recent = useMessages(channel?.id, span, now, device);
  const messages = recent.data?.messages ?? [];
  const cut = (recent.data?.total ?? 0) > messages.length;
  const name = useDeviceNames(messages.flatMap(m => [m.device_id || m.publisher, m.publisher]));

  if (!channel) return null;
  const save = () => {
    const rows = messages.map(m => [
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
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([msg.csv([head, ...rows])], { type: "text/csv" }));
    link.download = `${channel.name}-${new Date().toISOString().slice(0, 16)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const missing = recent.error instanceof ApiError && recent.error.status >= 500;
  return (
    <Card
      title="Messages"
      actions={
        <>
          {recent.data?.sample && (
            <span title="Only Atom runs here, so these messages are made up. A running Magistrala shows the real ones.">
              <Badge tone="warn" plain>
                Sample data
              </Badge>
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
          <Choice
            label="How far back"
            value={span}
            options={SPAN_OPTIONS}
            onChange={s => {
              setSpan(s);
              setNow(Date.now());
            }}
          />
          <Choice
            label="Show as"
            value={view}
            options={[
              ["chart", "Chart"],
              ["table", "Table"],
            ]}
            onChange={setView}
          />
          {!about && (
            <div className="narrower">
              <Picker
                kind="device"
                aria-label="Only this device"
                placeholder="All devices"
                value={only}
                onChange={setOnly}
              />
            </div>
          )}
          <div className="row tools">
            <label className="check soft">
              <input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} /> Follow
            </label>
            <Button
              small
              icon
              look="quiet"
              aria-label="Load again"
              title="Load again"
              onClick={() => setNow(Date.now())}
            >
              <RefreshCw size={14} />
            </Button>
            <Button
              small
              icon
              look="quiet"
              aria-label="Save as CSV"
              title={cut ? `Save the newest ${messages.length} as CSV` : "Save as CSV"}
              disabled={!messages.length}
              onClick={save}
            >
              <Download size={14} />
            </Button>
          </div>
        </div>
        {recent.isPending ? (
          <span className="wait" style={{ height: "11rem" }} />
        ) : missing ? (
          <Empty tight title="The message store isn't answering, so there is nothing to show now." />
        ) : recent.error ? (
          <Problem error={recent.error} />
        ) : !messages.length ? (
          <Empty tight title={`Nothing was sent in ${SPANS[span].name}.`} />
        ) : view === "chart" ? (
          <Charts
            channel={channel.id}
            messages={messages}
            cut={cut}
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
    </Card>
  );
}

function Charts({
  channel,
  messages,
  cut,
  range,
  name,
  old,
}: {
  channel: string;
  messages: msg.Message[];
  /** There are more than were loaded. */
  cut: boolean;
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
  const [only, setOnly] = useState("");
  const all = measures.map(([key, lines], i) => ({ key, lines: chosen[i] ?? [], count: lines.length }));
  const one = all.filter(m => m.key === only);
  const shown = one.length ? one : all.slice(0, 6);
  const full = useFull(
    channel,
    shown.flatMap(m => m.lines.map(l => l.line)),
    range,
    cut,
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
          value={only}
          onChange={e => setOnly(e.target.value)}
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
      {cut && <p className="soft">Averages over {msg.step(range)}.</p>}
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

function SendDialog({
  channel,
  device,
  onClose,
  onSent,
}: {
  channel: { id: string; name: string };
  device?: About;
  onClose: () => void;
  onSent: () => void;
}) {
  const { workspace } = useApp();
  const say = useToast();
  const [as, setAs] = useState<Option | null>(null);
  const [subtopic, setSubtopic] = useState("");
  const [text, setText] = useState('[{"n": "temperature", "u": "Cel", "v": 21.5}]');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {}
  return (
    <Dialog title={`Send to ${channel.name}`} onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          if (payload === undefined) return;
          setBusy(true);
          setError(undefined);
          try {
            await msg.publish(workspace.id, channel.id, {
              device_id: device?.id ?? as?.id,
              subtopic: subtopic || undefined,
              payload,
            });
            say("Sent");
            onSent();
            onClose();
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
        {!device && (
          <Field
            label="As a device (optional)"
            hint="It must be connected to the channel to send. Leave it out to send as yourself."
          >
            {props => <Picker {...props} kind="device" value={as} onChange={setAs} />}
          </Field>
        )}
        <Field label="Subtopic (optional)" hint="Such as boiler/top">
          {props => (
            <input
              {...props}
              className="input"
              value={subtopic}
              onChange={e => setSubtopic(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Message"
          wrong={payload === undefined ? "This is not valid JSON" : undefined}
          hint="JSON. As SenML, such as this example, it appears in charts."
        >
          {props => (
            <textarea
              {...props}
              className="input code"
              rows={5}
              spellCheck={false}
              value={text}
              onChange={e => setText(e.target.value)}
            />
          )}
        </Field>
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy}>
            Send
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
