// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Choosing a chart, and what it is about.

import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import * as msg from "../api/messages";
import { useRecord } from "../lib/app";
import { label, nameOfLine, rangeOf, SPANS, type Span, useMessages } from "../lib/messages";
import { TOTALS } from "../lib/totals";
import {
  acts,
  COUNTED,
  type Counted,
  complete,
  counts,
  joins,
  overTime,
  type Source,
  sums,
  type Widget,
  type WidgetKind,
} from "../lib/widgets";
import { Button, Dialog, Field } from "./kit";
import { Picker } from "./picker";
import { KINDS, MODELS, useNamed } from "./widgets";

const HINTS: Partial<Record<WidgetKind, string>> = {
  line: "Choose one, so that all lines are on the same scale.",
  area: "Choose one, so that all are on the same scale.",
  columns: "Choose one, so that all bars are on the same scale.",
  pie: "Choose one: only the same things make a whole.",
  map: "Written beside each device.",
  switch: "What is turned on or off, as the device names it.",
  slider: "What is set, as the device names it.",
};

const chosen = (
  id: string | undefined,
  of: { name?: string | null } | undefined,
  ready: boolean,
  none: string,
) => (id ? { id, name: of?.name ?? (ready ? none : "") } : null);

type Change = (to: Partial<Widget>) => void;

/** Adds a chart, or changes one. */
export function WidgetDialog({
  widget,
  title,
  channel: same,
  onDone,
  onClose,
}: {
  widget?: Widget;
  /** Of the one that is changed. */
  title?: string;
  /** What a new one starts with. */
  channel?: string;
  onDone: (widget: Widget) => void;
  onClose: () => void;
}) {
  const [now, setNow] = useState(widget);
  const set: Change = change => setNow(w => w && { ...w, ...change });
  if (!now)
    return (
      <Dialog title="Add a chart" wide onClose={onClose}>
        <div className="kinds">
          {(Object.keys(KINDS) as WidgetKind[]).map(type => {
            const { name, about, icon: Icon } = KINDS[type];
            return (
              <Button key={type} onClick={() => setNow({ type, channel: counts(type) ? "" : (same ?? "") })}>
                <Icon size={24} />
                <span style={{ textAlign: "start" }}>
                  {name}
                  <br />
                  <small className="soft">{about}</small>
                </span>
              </Button>
            );
          })}
        </div>
      </Dialog>
    );
  return (
    <Dialog title={widget ? `Change ${title}` : `Add: ${KINDS[now.type].name}`} wide onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          onDone(joins(now.type) ? now : { ...now, more: undefined });
        }}
      >
        <div className="two">
          <Field label="Shown as">
            {p => (
              <select
                {...p}
                className="input"
                value={now.type}
                onChange={e => set({ type: e.target.value as WidgetKind })}
              >
                {Object.entries(KINDS).map(([key, { name, about }]) => (
                  <option key={key} value={key}>
                    {name}: {about.toLowerCase()}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Title (optional)">
            {p => (
              <input
                {...p}
                className="input"
                value={now.title ?? ""}
                onChange={e => set({ title: e.target.value || undefined })}
              />
            )}
          </Field>
        </div>
        {counts(now.type) ? <Which of={now} set={set} /> : <Sources of={now} set={set} />}
        {!counts(now.type) && !acts(now.type) && <Time of={now} set={set} />}
        {(now.type === "gauge" || now.type === "slider") && (
          <div className="two">
            <Edge label="Lowest" value={now.min} onChange={min => set({ min })} />
            <Edge label="Highest" value={now.max} onChange={max => set({ max })} />
            {now.type === "slider" && (
              <Edge label="Steps of" value={now.step} onChange={step => set({ step })} />
            )}
          </div>
        )}
        <div className="row">
          <Button type="submit" look="main" disabled={!complete(now)}>
            {widget ? "Change it" : "Add it"}
          </Button>
          <Button look="quiet" onClick={widget ? onClose : () => setNow(undefined)}>
            {widget ? "Cancel" : "Back"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** What is counted or listed. */
function Which({ of: w, set }: { of: Widget; set: Change }) {
  return (
    <div className="two">
      <Field label="Of what">
        {p => (
          <select
            {...p}
            className="input"
            value={w.model ?? "Device"}
            onChange={e => set({ model: e.target.value as Counted })}
          >
            {COUNTED.map(m => (
              <option key={m} value={m}>
                {MODELS[m].name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Only those with (optional)" hint="A word in their name or tags, such as pump">
        {p => (
          <input
            {...p}
            className="input"
            value={w.search ?? ""}
            onChange={e => set({ search: e.target.value.trimStart() || undefined })}
          />
        )}
      </Field>
    </div>
  );
}

/** Where its messages come from: one channel, or several things beside each other. */
function Sources({ of: w, set }: { of: Widget; set: Change }) {
  const more = (joins(w.type) && w.more) || [];
  const all: Source[] = [w, ...more];
  const channels = useNamed("Channel", [w.to, ...all.map(s => s.channel)]);
  const devices = useNamed(
    "Device",
    all.map(s => s.device),
  );
  const group = useRecord("Group", w.type === "map" ? w.group : undefined);
  const change = (i: number, to: Partial<Source>) =>
    set(i ? { more: more.map((s, n) => (n === i - 1 ? { ...s, ...to } : s)) } : to);
  const one = acts(w.type);
  return (
    <>
      {all.map((s, i) => {
        const channel = channels.of(s.channel);
        const about = i ? ` ${i + 1}` : "";
        return (
          <fieldset className="source" key={i} aria-label={`What is shown${about}`}>
            <Field
              label={`Channel${w.type === "map" && !i ? " (optional with a group)" : ""}`}
              hint={one ? "Where the device says how it is." : undefined}
            >
              {p => (
                <Picker
                  {...p}
                  kind="channel"
                  value={chosen(s.channel, channel, channels.ready, "A channel you can't see")}
                  onChange={o =>
                    change(i, { channel: o?.id ?? "", measurement: undefined, device: undefined })
                  }
                />
              )}
            </Field>
            <Field label={one ? "Device" : "Device (optional)"}>
              {p => (
                <Picker
                  {...p}
                  kind="device"
                  placeholder={one ? undefined : "All that send to it"}
                  value={chosen(s.device, devices.of(s.device), devices.ready, "A device you can't see")}
                  onChange={o => change(i, { device: o?.id })}
                />
              )}
            </Field>
            {w.type !== "route" && (
              <Field label="Measurement" hint={i ? undefined : HINTS[w.type]}>
                {p => (
                  <Measurement
                    {...p}
                    channel={channel?.id}
                    value={s.measurement}
                    onChange={measurement => change(i, { measurement })}
                    typed={one}
                    onoff={w.type === "switch"}
                  />
                )}
              </Field>
            )}
            {i > 0 && (
              <Button
                small
                icon
                look="quiet"
                aria-label={`Leave out${about}`}
                title="Leave it out"
                onClick={() => set({ more: more.toSpliced(i - 1, 1) })}
              >
                <Trash2 size={14} />
              </Button>
            )}
          </fieldset>
        );
      })}
      {joins(w.type) && w.channel && (
        <div className="row">
          <Button
            small
            onClick={() => {
              const { channel, measurement } = all.at(-1) ?? w;
              set({ more: [...more, { channel, measurement }] });
            }}
          >
            <Plus size={14} /> Add another device or channel
          </Button>
        </div>
      )}
      {one && (
        <div className="two">
          <Field label="Send to (optional)" hint="The channel the device listens on, where that is another.">
            {p => (
              <Picker
                {...p}
                kind="channel"
                value={chosen(w.to, channels.of(w.to), channels.ready, "A channel you can't see")}
                onChange={o => set({ to: o?.id })}
              />
            )}
          </Field>
          <Field label="Subtopic (optional)" hint="Such as pump/state">
            {p => (
              <input
                {...p}
                className="input"
                value={w.subtopic ?? ""}
                onChange={e => set({ subtopic: e.target.value.trim() || undefined })}
              />
            )}
          </Field>
        </div>
      )}
      {w.type === "map" && (
        <Field
          label="Group (optional)"
          hint="Its area is drawn on the map. Without a channel, its devices are shown where they are."
        >
          {p => (
            <Picker
              {...p}
              kind="group"
              value={chosen(w.group, group.data, !group.isPending, "A group you can't see")}
              onChange={o => set({ group: o?.id })}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** How far back it looks, and what it makes of all that was sent in that time. */
function Time({ of: w, set }: { of: Widget; set: Change }) {
  const bars = w.type === "columns";
  return (
    <div className="two">
      <Field label="How far back">
        {p => (
          <select
            {...p}
            className="input"
            value={w.span ?? ""}
            onChange={e => set({ span: (e.target.value || undefined) as Span | undefined })}
          >
            <option value="">As far as the dashboard</option>
            {Object.entries(SPANS).map(([key, { name }]) => (
              <option key={key} value={key}>
                Always {name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {(sums(w.type) || overTime(w.type)) && (
        <Field label={bars ? "Each bar is" : overTime(w.type) ? "Each point is" : "The number is"}>
          {p => (
            <select
              {...p}
              className="input"
              value={w.of ?? (bars ? "AVG" : "")}
              onChange={e => set({ of: (e.target.value || undefined) as msg.Aggregation | undefined })}
            >
              {!bars && <option value="">{overTime(w.type) ? "What was sent" : "The latest"}</option>}
              {TOTALS.map(([of, name]) => (
                <option key={of} value={of}>
                  {of === "COUNT" ? "How many messages" : `The ${name.toLowerCase()}`}
                  {overTime(w.type) ? " of a while" : " of that time"}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      {overTime(w.type) && (bars || w.of) && (
        <Field label="A while is">
          {p => (
            <select
              {...p}
              className="input"
              value={w.by ?? ""}
              onChange={e => set({ by: e.target.value || undefined })}
            >
              <option value="">As fits the chart</option>
              {msg.STEPS.map(([name]) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </div>
  );
}

function Edge({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <Field label={`${label} (optional)`}>
      {p => (
        <input
          {...p}
          className="input"
          type="number"
          step="any"
          value={value ?? ""}
          onChange={e => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      )}
    </Field>
  );
}

const LATELY = rangeOf("30d", Date.now());

/** Offers what the channel had in it lately. */
function Measurement({
  channel,
  value,
  onChange,
  typed,
  onoff,
  ...input
}: {
  id: string;
  channel?: string;
  value?: string;
  onChange: (v?: string) => void;
  /** It may be another name: nobody may have said it yet. */
  typed?: boolean;
  /** Only what is on or off. */
  onoff?: boolean;
}) {
  const recent = useMessages(channel, LATELY);
  const list = useId();
  const lines = msg
    .lines(recent.data?.messages ?? [])
    .filter(l => !typed || Boolean(l.onoff) === Boolean(onoff));
  const names = [...new Set(lines.map(nameOfLine))];
  if (typed)
    return (
      <>
        <input
          {...input}
          className="input"
          list={list}
          autoComplete="off"
          value={value ?? ""}
          onChange={e => onChange(e.target.value.trim() || undefined)}
        />
        <datalist id={list}>
          {names.sort().map(n => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </>
    );
  if (value && !names.includes(value)) names.push(value);
  return (
    <select
      {...input}
      className="input"
      value={value ?? ""}
      onChange={e => onChange(e.target.value || undefined)}
    >
      <option value="">{recent.isFetching ? "Looking what it has…" : "Every measurement"}</option>
      {names.sort().map(n => (
        <option key={n} value={n}>
          {label(n)}
        </option>
      ))}
    </select>
  );
}
