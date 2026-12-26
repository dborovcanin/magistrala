// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Turns something on or off, by a message to its device. It shows what the
// device says, and not what was asked of it: a pump that is stuck stays off.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import * as msg from "../api/messages";
import { useApp, useMay } from "../lib/app";
import { type About, nameOfLine, newest } from "../lib/messages";
import { Ago, useToast } from "./kit";

/** How long to look for its answer. */
const PATIENCE = 20_000;
const word = (on: boolean) => (on ? "on" : "off");

export function Toggle({
  title,
  channel,
  to,
  subtopic,
  device,
  measurement,
  last,
  still,
}: {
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
}) {
  const { workspace } = useApp();
  const say = useToast();
  const { may, ready } = useMay("Channel", to);
  const [asked, setAsked] = useState<{ on: boolean; at: number }>();
  const [late, setLate] = useState(false);
  /** What was known when it was last asked. */
  const [before, setBefore] = useState<msg.Point>();
  const isIt = (p?: msg.Point | null) => Boolean(p && Boolean(p[1]) === asked?.on);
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
  const on = waits ? asked.on : Boolean(known?.[1]);
  const press = async () => {
    const next = { on: !on, at: Date.now() };
    setLate(false);
    setBefore(known);
    setAsked(next);
    try {
      await msg.publish(workspace.id, to, {
        subtopic,
        // Not named as the device names itself, or this would pass for its answer.
        payload: [{ ...(device.serial && { bn: `${device.serial}:` }), n: measurement, vb: next.on }],
      });
    } catch (e) {
      setAsked(undefined);
      say(`Not sent. ${e instanceof Error ? e.message : ""}`, true);
    }
  };
  const allowed = may("publish");
  return (
    <div className="toggle">
      <button
        type="button"
        role="switch"
        aria-label={title}
        aria-checked={on}
        className={[waits && "waits", !known && !waits && "unknown"].filter(Boolean).join(" ")}
        disabled={!allowed || still}
        title={ready && !allowed ? "You may see it, but not switch it" : undefined}
        onClick={() => void press()}
      />
      <p aria-live="polite">
        <b>{waits ? `Turning ${word(on)}…` : known ? (on ? "On" : "Off") : "Not known"}</b>
        <br />
        <span className="soft">
          {waits ? (
            "Waiting for its answer"
          ) : asked && late && !isIt(known) ? (
            `Asked to turn ${word(asked.on)}, no answer yet`
          ) : known ? (
            <>
              said so <Ago at={known[0]} />
            </>
          ) : (
            "It said nothing in this time"
          )}
        </span>
      </p>
    </div>
  );
}
