// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Sending a message to a channel, as a measurement or as any JSON.

import { useState } from "react";
import * as msg from "../api/messages";
import { useApp } from "../lib/app";
import type { About } from "../lib/messages";
import { Button, Choice, Dialog, Field, Problem, useToast } from "./kit";
import { type Option, Picker } from "./picker";

type Kind = "number" | "text" | "on";

export function SendDialog({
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
  const [shape, setShape] = useState<"fields" | "json">("fields");
  const [now, setNow] = useState({ name: "temperature", unit: "Cel", kind: "number" as Kind, value: "21.5" });
  const [text, setText] = useState('[{"n": "temperature", "u": "Cel", "v": 21.5}]');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  const number = Number(now.value.trim() || Number.NaN);
  const wrong = now.kind === "number" && !Number.isFinite(number) ? "This is not a number" : undefined;
  const measured = [
    {
      n: now.name.trim(),
      u: (now.kind === "number" && now.unit.trim()) || undefined,
      ...(now.kind === "number"
        ? { v: number }
        : now.kind === "text"
          ? { vs: now.value }
          : { vb: now.value === "on" }),
    },
  ];
  let payload: unknown;
  if (shape === "fields") payload = wrong || !now.name.trim() ? undefined : measured;
  else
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
        <Field
          label="Subtopic (optional)"
          hint={
            shape === "json"
              ? "Such as pump/status. JSON of any shape is kept by its last part."
              : "Such as boiler/top"
          }
        >
          {props => (
            <input
              {...props}
              className="input"
              value={subtopic}
              onChange={e => setSubtopic(e.target.value)}
            />
          )}
        </Field>
        <div className="row">
          <Choice
            label="Message"
            value={shape}
            options={[
              ["fields", "A measurement"],
              ["json", "JSON"],
            ]}
            onChange={to => {
              // What was filled in goes on as text.
              if (to === "json" && payload !== undefined) setText(JSON.stringify(payload, null, 2));
              setShape(to);
            }}
          />
        </div>
        {shape === "fields" ? (
          <div className="two">
            <Field label="Measurement" wrong={now.name.trim() ? undefined : "Say what it is"}>
              {p => (
                <input
                  {...p}
                  className="input"
                  value={now.name}
                  onChange={e => setNow({ ...now, name: e.target.value })}
                />
              )}
            </Field>
            <Field label="It is">
              {p => (
                <select
                  {...p}
                  className="input"
                  value={now.kind}
                  onChange={e => {
                    const kind = e.target.value as Kind;
                    setNow({
                      ...now,
                      kind,
                      value: kind === "on" ? "on" : kind === now.kind ? now.value : "",
                    });
                  }}
                >
                  <option value="number">A number</option>
                  <option value="text">A text</option>
                  <option value="on">On or off</option>
                </select>
              )}
            </Field>
            <Field label="Value" wrong={wrong}>
              {p =>
                now.kind === "on" ? (
                  <select
                    {...p}
                    className="input"
                    value={now.value}
                    onChange={e => setNow({ ...now, value: e.target.value })}
                  >
                    <option value="on">On</option>
                    <option value="off">Off</option>
                  </select>
                ) : (
                  <input
                    {...p}
                    className="input"
                    value={now.value}
                    onChange={e => setNow({ ...now, value: e.target.value })}
                  />
                )
              }
            </Field>
            {now.kind === "number" && (
              <Field label="Unit (optional)" hint="Such as Cel, %RH or m3">
                {p => (
                  <input
                    {...p}
                    className="input"
                    value={now.unit}
                    onChange={e => setNow({ ...now, unit: e.target.value })}
                  />
                )}
              </Field>
            )}
          </div>
        ) : (
          <Field
            label="Message"
            wrong={payload === undefined ? "This is not valid JSON" : undefined}
            hint="As SenML, such as this example, it appears in charts."
          >
            {props => (
              <textarea
                {...props}
                className="input code"
                rows={6}
                spellCheck={false}
                value={text}
                onChange={e => setText(e.target.value)}
              />
            )}
          </Field>
        )}
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy} disabled={payload === undefined}>
            Send
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
