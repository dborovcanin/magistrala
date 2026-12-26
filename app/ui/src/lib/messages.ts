// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The messages of a channel over a while, as charts and tables need them.

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import * as atom from "../api/atom";
import * as msg from "../api/messages";
import { useApp } from "./app";

const HOUR = 3_600_000;
export const SPANS = {
  "1h": { long: HOUR, short: "1 h", name: "the last hour" },
  "24h": { long: 24 * HOUR, short: "24 h", name: "the last 24 hours" },
  "7d": { long: 168 * HOUR, short: "7 days", name: "the last 7 days" },
  "30d": { long: 720 * HOUR, short: "30 days", name: "the last 30 days" },
} as const;
export type Span = keyof typeof SPANS;
export const SPAN_OPTIONS = Object.entries(SPANS).map(([key, s]): [Span, string] => [key as Span, s.short]);
/** How often to look again, when asked to follow. */
export const LIVE = 10_000;

export const rangeOf = (span: Span, now: number): msg.Range => ({ from: now - SPANS[span].long, to: now });

/** The device whose messages are wanted, by either or both. */
export interface About {
  id?: string;
  serial?: string | null;
}

/** Those of a device are the ones that name it, and what it sent itself without saying so. */
export async function newest(
  workspace: string,
  channel: string,
  range: Partial<msg.Range>,
  device: About | undefined,
  signal?: AbortSignal,
) {
  const ask = (who: object) =>
    msg.messages(workspace, channel, { ...range, ...who, limit: msg.MOST }, signal);
  if (!device) {
    const { messages, ...rest } = await ask({});
    return { ...rest, messages: messages ?? [] };
  }
  const [about, own] = await Promise.all([
    device.serial ? ask({ devices: [device.serial] }) : undefined,
    device.id ? ask({ publisher: device.id }) : undefined,
  ]);
  const all = [...(about?.messages ?? []), ...(own?.messages ?? []).filter(m => !m.device_id)];
  return {
    total: Math.max(about?.total ?? 0, all.length),
    messages: all.sort((a, b) => b.time - a.time),
    sample: Boolean(own?.sample || about?.sample),
  };
}

/** The newest messages, at most a thousand, newest first. */
export function useMessages(channel: string | undefined, span: Span, now: number, device?: About) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["messages", workspace.id, channel, span, now, device?.id, device?.serial],
    queryFn: ({ signal }) => newest(workspace.id, channel ?? "", rangeOf(span, now), device, signal),
    enabled: Boolean(channel),
    placeholderData: (last, query) => (query?.queryKey[2] === channel ? last : undefined),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
}

/** The same lines over the whole range, averaged, where only a part of them was loaded. */
export function useFull(channel: string, lines: msg.Line[], range: msg.Range, cut: boolean): msg.Line[] {
  const { workspace } = useApp();
  const found = useQueries({
    queries: (cut ? lines : []).map(line => ({
      queryKey: ["line", workspace.id, channel, line.key, range.from, range.to],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        msg.averaged(workspace.id, channel, line, range, signal),
      staleTime: Infinity,
      gcTime: 60_000,
      retry: false,
    })),
  });
  const full = new Map(found.flatMap(q => (q.data?.points.length ? [[q.data.key, q.data] as const] : [])));
  return lines.map(l => full.get(l.key) ?? l);
}

const isId = (text: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);

/** A device as a chart names it: by its serial, or by its id where it has none. */
export const about = (device: string | undefined): About | undefined =>
  device ? (isId(device) ? { id: device } : { serial: device }) : undefined;

/** Devices by id and by serial, those that the person may see. */
export function useDevices(who: string[]) {
  const { workspace } = useApp();
  const all = [...new Set(who)].sort();
  const ids = all.filter(isId);
  const serials = all.filter(w => !ids.includes(w));
  const found = useQuery({
    queryKey: ["devices", workspace.id, all],
    queryFn: async ({ signal }) => {
      const ask = async (field: string, values: string[]) => {
        if (!values.length) return [];
        const asked = Array.from({ length: Math.ceil(values.length / 100) }, (_, i) => {
          const filters: atom.Filter[] = [{ field, op: "in", values: values.slice(i * 100, (i + 1) * 100) }];
          return atom.list(workspace.id, "Device", { filters, limit: 100 }, { signal });
        });
        return (await Promise.all(asked)).flatMap(page => page.items);
      };
      const devices = new Map<string, atom.Row<"Device">>();
      for (const d of (await Promise.all([ask("id", ids), ask("external_id", serials)])).flat()) {
        devices.set(d.id, d);
        if (d.external_id) devices.set(d.external_id, d);
      }
      return devices;
    },
    enabled: all.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  return useCallback((who: string) => found.data?.get(who), [found.data]);
}

export const nameOf = (device: { name?: string | null } | undefined, who: string) =>
  device?.name ?? (isId(who) ? "A device you can't see" : who);

export function useDeviceNames(who: string[]) {
  const of = useDevices(who);
  return (one: string) => nameOf(of(one), one);
}

/** `flow_rate` as "Flow rate". */
export function label(name: string): string {
  const words = name.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const nameOfLine = (l: msg.Series) =>
  msg.measurement({ name: l.name, device_id: l.byserial ? l.device : undefined });
