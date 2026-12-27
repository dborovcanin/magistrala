// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a gateway should hear, and what it does: who is silent, and who is heard
// without being known.

import { useQuery } from "@tanstack/react-query";
import { Link2, Plus } from "lucide-react";
import { useState } from "react";
import * as atom from "../api/atom";
import * as msg from "../api/messages";
import { To, useApp, useChanged } from "../lib/app";
import { writeEach } from "../lib/batch";
import { Ago, Button, buttonClass, Card, Problem, useToast } from "./kit";

const DAY = 24 * 3_600_000;
const lately = (): msg.Range => ({ from: Date.now() - DAY, to: Date.now() });

type Heard = Map<string, number>;

/** The latest of what several channels say. */
function latest(all: msg.Heard[][]): Heard {
  const found: Heard = new Map();
  for (const h of all.flat()) if (h.who) found.set(h.who, Math.max(h.at, found.get(h.who) ?? 0));
  return found;
}

export interface Stranger {
  serial: string;
  at: number;
  /** The device of this serial, where there is one. */
  device?: atom.Row<"Device">;
}

/** Asks for some at a time: a gateway may hear thousands. */
async function among<T>(all: string[], ask: (some: string[]) => Promise<{ items: T[] }>): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(all.length / 100) }, (_, i) =>
    ask(all.slice(i * 100, (i + 1) * 100)),
  );
  return (await Promise.all(parts)).flatMap(p => p.items);
}

/** What was heard through a gateway in the last day, by serial, and which of it isn't linked to it. */
export function useRoster(gateway: string, channels: string[], enabled: boolean) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["roster", workspace.id, gateway, channels],
    queryFn: async ({ signal }) => {
      const range = lately();
      const heard = latest(
        await Promise.all(channels.map(c => msg.heardBy(workspace.id, c, gateway, range, signal))),
      );
      const devices = await among([...heard.keys()], values =>
        atom.list(
          workspace.id,
          "Device",
          { filters: [{ field: "external_id", op: "in", values }], limit: 100 },
          { signal },
        ),
      );
      const links = await among(
        devices.map(d => d.id),
        values =>
          atom.list(
            workspace.id,
            "GatewayLink",
            {
              filters: [
                { field: "gateway", op: "eq", value: gateway },
                { field: "device", op: "in", values },
              ],
              limit: 100,
            },
            { signal },
          ),
      );
      const linked = new Set(links.map(l => l.device));
      const strangers = [...heard].flatMap(([serial, at]): Stranger[] => {
        const device = devices.find(d => d.external_id === serial);
        // It may also hear itself, and another gateway is no device behind it.
        if (device && (linked.has(device.id) || device.isGateway)) return [];
        return [{ serial, at, device }];
      });
      return { heard, strangers: strangers.sort((a, b) => b.at - a.at) };
    },
    enabled: enabled && channels.length > 0,
    staleTime: 60_000,
    retry: false,
  });
}

/** When each gateway last sent for a device. */
export function useCarriers(serial: string | null | undefined, channels: string[], enabled: boolean) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["carriers", workspace.id, serial, channels],
    queryFn: async ({ signal }) => {
      const range = lately();
      return latest(
        await Promise.all(channels.map(c => msg.sentFor(workspace.id, c, serial ?? "", range, signal))),
      );
    },
    enabled: enabled && Boolean(serial) && channels.length > 0,
    staleTime: 60_000,
    retry: false,
  });
}

/** Beside a device or gateway: when it was heard, once that is known. */
export function LastHeard({ of, who }: { of?: Heard; who: unknown }) {
  if (!of) return null;
  const at = of.get(String(who));
  return (
    <span className="soft last-heard">
      {at ? <Ago at={at} /> : <span className="silent">Silent for a day</span>}
    </span>
  );
}

const FEW = 10;

/** Those a gateway sends for that aren't linked to it. */
export function Strangers({ gateway, all }: { gateway: string; all: Stranger[] }) {
  const { workspace, is } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [most, setMost] = useState(FEW);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const known = all.flatMap(s => s.device ?? []);
  const link = async (devices: atom.Row<"Device">[]) => {
    setBusy(true);
    setError(undefined);
    const failed = await writeEach(
      devices,
      d => ({ op: "create", model: "GatewayLink", values: { device: d.id, gateway } }),
      writes => atom.write(workspace.id, writes),
    );
    setError(failed[0]?.error);
    await changed();
    setBusy(false);
    if (!failed.length) say(devices.length === 1 ? "Linked" : `${devices.length} linked`);
  };
  if (!all.length) return null;
  return (
    <Card
      title="Heard, but not linked"
      count={all.length}
      bare
      actions={
        is("operator") &&
        known.length > 1 && (
          <Button small look="quiet" busy={busy} onClick={() => link(known)}>
            <Link2 size={14} /> Link all {known.length}
          </Button>
        )
      }
    >
      {Boolean(error) && (
        <div className="in">
          <Problem error={error} />
        </div>
      )}
      <ul className="items">
        {all.slice(0, most).map(s => (
          <li key={s.serial}>
            {s.device ? (
              <To className="cut" to={`/device/${s.device.id}`}>
                {s.device.name}
              </To>
            ) : (
              <span className="cut mono">{s.serial}</span>
            )}
            <span className="soft last-heard">
              <Ago at={s.at} />
            </span>
            {s.device && is("operator") && (
              <Button small look="quiet" busy={busy} onClick={() => s.device && link([s.device])}>
                <Link2 size={14} /> Link
              </Button>
            )}
            {!s.device && is("admin") && (
              <To
                className={buttonClass({ small: true, look: "quiet" })}
                to={`/add-device?serial=${encodeURIComponent(s.serial)}&gateway=${gateway}`}
              >
                <Plus size={14} /> Add
              </To>
            )}
          </li>
        ))}
      </ul>
      {most < all.length && (
        <div className="more">
          <span className="num">
            {most} of {all.length.toLocaleString()}
          </span>
          <Button small look="quiet" onClick={() => setMost(most + 50)}>
            Show more
          </Button>
        </div>
      )}
    </Card>
  );
}
