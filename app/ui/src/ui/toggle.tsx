// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Turns something on or off, or sets it to a number, by a message to its
// device. It shows what the device says, and not what was asked of it: a pump
// that is stuck stays off.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import * as msg from "../api/messages";
import { useApp, useMay } from "../lib/app";
import { type About, nameOfLine, newest } from "../lib/messages";
import { figure } from "./chart";
import { Ago, Button, useToast } from "./kit";

/** How long to look for its answer. */
const PATIENCE = 20_000;
const word = (on: boolean) => (on ? "on" : "off");

interface Told {
  title: string;
  /** Where the device says how it is. */
  channel: string;
  /** Where it listens. */
  to: string;
  subtopic?: string;
  device: About;
  measurement: string;
  /** The newest that it said. */
  last?: msg.Point;
  still?: boolean;
}

/** Tells the device a value, and waits until it says that it has it. On and off are 1 and 0. */
function useTold({ channel, to, subtopic, device, measurement, last }: Told, onoff: boolean) {
  const { workspace } = useApp();
  const say = useToast();
  const { may, ready } = useMay("Channel", to);
  const [asked, setAsked] = useState<{ value: number; at: number }>();
  const [late, setLate] = useState(false);
  /** What was known when it was last asked. */
  const [before, setBefore] = useState<msg.Point>();
  const isIt = (p?: msg.Point | null) =>
    Boolean(p && asked && (onoff ? Boolean(p[1]) === Boolean(asked.value) : p[1] === asked.value));
  const answer = useQuery({
    queryKey: ["messages", workspace.id, channel, "answer", device.id, device.serial, measurement, asked?.at],
    queryFn: async ({ signal }) => {
      const range = { from: (asked?.at ?? 0) - 60_000 };
      const { messages } = await newest(workspace.id, channel, range, device, signal);
      return (
        msg
          .lines(messages)
          .find(l => nameOfLine(l) === measurement)
          ?.points.at(-1) ?? null
      );
    },
    enabled: Boolean(asked),
    refetchInterval: q => (late || isIt(q.state.data) ? false : 1500),
    retry: false,
  });
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => clearTimeout(timer);
  }, [asked]);

  let known = last;
  for (const p of [before, answer.data]) if (p && (!known || p[0] > known[0])) known = p;
  const waits = asked && !late && !isIt(known);
  const tell = async (value: number) => {
    setLate(false);
    setBefore(known);
    setAsked({ value, at: Date.now() });
    try {
      await msg.publish(workspace.id, to, {
        subtopic,
        payload: [
          {
            // Not named as the device names itself, or this would pass for its answer.
            ...(device.serial && { bn: `${device.serial}:` }),
            n: measurement,
            ...(onoff ? { vb: Boolean(value) } : { v: value }),
          },
        ],
      });
    } catch (e) {
      setAsked(undefined);
      say(`Not sent. ${e instanceof Error ? e.message : ""}`, true);
    }
  };
  return {
    known,
    /** What it was told and has not said yet, or never did. */
    waits: waits ? asked.value : undefined,
    silent: asked && late && !isIt(known) ? asked.value : undefined,
    tell,
    allowed: may("publish"),
    refused: ready && !may("publish"),
  };
}

type State = ReturnType<typeof useTold>;

/** What is known of it, below its state. */
function Said({ of, asked }: { of: State; asked: string }) {
  if (of.waits !== undefined) return <span className="soft">Waiting for its answer</span>;
  if (of.silent !== undefined) return <span className="soft">{`${asked}, no answer yet`}</span>;
  return (
    <span className="soft">
      {of.known ? (
        <>
          said so <Ago at={of.known[0]} />
        </>
      ) : (
        "It said nothing in this time"
      )}
    </span>
  );
}

export function Toggle(it: Told) {
  const of = useTold(it, true);
  const { known, waits, tell } = of;
  const on = Boolean(waits ?? known?.[1]);
  return (
    <div className="toggle">
      <button
        type="button"
        role="switch"
        aria-label={it.title}
        aria-checked={on}
        className={[waits !== undefined && "waits", !known && waits === undefined && "unknown"]
          .filter(Boolean)
          .join(" ")}
        disabled={!of.allowed || it.still}
        title={of.refused ? "You may see it, but not switch it" : undefined}
        onClick={() => void tell(on ? 0 : 1)}
      />
      <p aria-live="polite">
        <b>{waits !== undefined ? `Turning ${word(on)}…` : known ? (on ? "On" : "Off") : "Not known"}</b>
        <br />
        <Said of={of} asked={`Asked to turn ${word(Boolean(of.silent))}`} />
      </p>
    </div>
  );
}

/** A number that is chosen first, and sent then: on the way there it passes many that nobody wants. */
export function Slider({
  min = 0,
  max = 100,
  step = 1,
  unit,
  ...it
}: Told & { min?: number; max?: number; step?: number; unit?: string }) {
  const of = useTold(it, false);
  const { known, waits, tell } = of;
  const [chosen, setChosen] = useState<number>();
  const now = waits ?? known?.[1];
  const value = chosen ?? now ?? min;
  const written = (v: number) => `${figure(v)} ${unit ?? ""}`.trim();
  return (
    <div className="toggle">
      <p className="figure num">
        {now === undefined && chosen === undefined ? "–" : figure(value)}{" "}
        <small className="soft">{unit}</small>
      </p>
      <div className="slide">
        <input
          type="range"
          aria-label={it.title}
          aria-valuetext={written(value)}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={!of.allowed || it.still}
          title={of.refused ? "You may see it, but not change it" : undefined}
          onChange={e => setChosen(Number(e.target.value))}
        />
        <span className="soft num">{figure(min)}</span>
        <span className="soft num">{figure(max)}</span>
      </div>
      {chosen !== undefined && chosen !== now ? (
        <div className="row">
          <Button
            small
            look="main"
            onClick={() => {
              void tell(chosen);
              setChosen(undefined);
            }}
          >
            Set to {written(chosen)}
          </Button>
          <Button small look="quiet" onClick={() => setChosen(undefined)}>
            Cancel
          </Button>
        </div>
      ) : (
        <p aria-live="polite">
          <Said of={of} asked={`Asked for ${written(of.silent ?? 0)}`} />
        </p>
      )}
    </div>
  );
}
