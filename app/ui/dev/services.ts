// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// While developing: Magistrala's own services beside Atom.
//
// With MAGISTRALA_URL everything comes from a running Magistrala, Atom too.
// Without it, as in Atom Studio, only Atom runs. Then this makes up messages
// for the devices that publish to a channel, by the measurements of their type,
// and marks the answer as sample data. Who may read them is still Atom's to say.
// A device that is told to turn something on or off, or to set it, says a moment later that it did.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const MESSAGES = /^\/([0-9a-f-]{36})\/channels\/([0-9a-f-]{36})\/(messages|devices|publishers)$/;
const MINUTE = 60_000;

interface Sender {
  id: string;
  serial: string;
  measurements: { name: string; unit?: string; type?: string; min?: number; max?: number }[];
}

type Json = Record<string, unknown>;

export function services(): Plugin {
  const target = process.env.MAGISTRALA_URL;
  return {
    name: "magistrala-services",
    config: () =>
      target
        ? {
            server: {
              proxy: Object.fromEntries(
                // Atom takes a change only from a page of its own address.
                ["^/atom/", "^/[0-9a-f-]{36}/channels/", "^/bootstrap/", "^/http/", "^/mqtt$"].map(path => [
                  path,
                  { target, changeOrigin: true, ws: path === "^/mqtt$", headers: { origin: target } },
                ]),
              ),
            },
          }
        : {},
    configureServer(server) {
      if (target) return;
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const at = MESSAGES.exec(url.pathname);
        if (at) return void answer(req, res, at.slice(1), url.searchParams).catch(next);
        if (url.pathname.startsWith("/bootstrap/")) return send(res, 503, { message: "not running" });
        next();
      });
    },
  };
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "X-Sample-Data": "1" });
  res.end(JSON.stringify(body));
}

async function answer(
  req: IncomingMessage,
  res: ServerResponse,
  [tenant = "", channel = "", what = ""]: string[],
  q: URLSearchParams,
) {
  const token = /(?:^|;\s*)atom_token=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  if (!token) return send(res, 401, { message: "sign in" });
  const ask = async (what: string, body: Json) => {
    const answer = await fetch(`${process.env.ATOM_URL}/app/${what}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ tenant_id: tenant, ...body }),
    });
    if (!answer.ok) throw Object.assign(new Error(what), { status: answer.status });
    return (await answer.json()) as Json;
  };
  const may = async (action: string) =>
    (await ask("check", { model: "Channel", id: channel, action })).allowed === true;
  try {
    if (req.method === "POST") {
      if (!(await may("publish"))) return send(res, 403, {});
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part as Buffer);
      take(JSON.parse(Buffer.concat(parts).toString()).payload);
      return send(res, 202, { status: "accepted" });
    }
    if (!(await may("read_messages"))) return send(res, 403, {});
    const roles = await fetch(`${process.env.ATOM_URL}/tenants/${tenant}/my-roles`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const guest = roles.ok && !((await roles.json()) as { roles: string[] }).roles.length;
    const key = `${token} ${channel}`;
    let known = heard.get(key);
    if (!known || known.until < Date.now()) {
      known = { from: senders(ask, channel, guest), until: Date.now() + MINUTE / 2 };
      heard.set(key, known);
      known.from.catch(() => heard.delete(key));
    }
    if (what === "messages") return send(res, 200, sample(await known.from, channel, q));
    const links = async (field: string, value: string) => {
      const filters = [{ field, op: "eq", value }];
      const page = await ask("list", { model: "GatewayLink", filters, joins: ["device"], limit: 1000 });
      return page.items as Json[];
    };
    if (what === "devices") {
      const behind = await links("gateway", q.get("publisher") ?? "");
      const serials = behind.map(l => l["device.external_id"] as string);
      return send(res, 200, { devices: roster(serials.filter(Boolean)) });
    }
    const serial = q.get("device_id") ?? "";
    const about = (await known.from).find(d => d.serial === serial);
    const gateways = about ? (await links("device", about.id)).map(l => l.gateway as string) : [];
    const publishers = roster(gateways).map(({ device_id, ...r }) => ({ publisher: device_id, ...r }));
    send(res, 200, { publishers });
  } catch (error) {
    send(res, (error as { status?: number }).status ?? 502, {});
  }
}

/** When each was last heard. One in nine is silent, and a gateway hears one that nobody knows. */
function roster(who: string[]) {
  const sum = (text: string) => [...text].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  const heard = who.filter(w => sum(w) % 9 !== 4);
  const last = who.at(-1);
  if (last && !/^[0-9a-f-]{36}$/.test(last)) heard.push(`${last}-NEW`);
  return heard.map(w => ({
    device_id: w,
    last_seen: (Date.now() - (sum(w) % 55) * MINUTE) * 1e6,
    message_count: 20 + (sum(w) % 260),
  }));
}

/** What devices were told, as `serial:measurement`: the last of it. */
const told = new Map<string, { value: boolean | number; at: number }>();
const ANSWER = 2500;

function take(payload: unknown) {
  for (const { bn = "", n = "", vb, v } of Array.isArray(payload) ? payload : []) {
    const value = vb ?? v;
    if (typeof value === "boolean" || typeof value === "number")
      told.set(`${bn}${n}`, { value, at: Date.now() + ANSWER });
  }
}

/** Who was heard a moment ago: a dashboard asks about one channel many times. */
const heard = new Map<string, { from: Promise<Sender[]>; until: number }>();

/**
 * The devices heard on a channel: what publishes to it, and what is behind
 * that. A guest may not see what is connected, so all their meters are heard.
 */
async function senders(
  ask: (what: string, body: Json) => Promise<Json>,
  channel: string,
  guest: boolean,
): Promise<Sender[]> {
  const items = async (body: Json) => {
    const all: Json[] = [];
    for (;;) {
      const after = all.length ? { id: all.at(-1)?.id } : undefined;
      const page = (await ask("list", { ...body, limit: 1000, after })).items as Json[];
      all.push(...page);
      if (page.length < 1000) return all;
    }
  };
  /** Those whose `field` is one of `values`, asked for a part at a time. */
  const among = async (model: string, field: string, values: string[]) => {
    const parts = Array.from({ length: Math.ceil(values.length / 500) }, (_, i) =>
      items({ model, filters: [{ field, op: "in", values: values.slice(i * 500, (i + 1) * 500) }] }),
    );
    return (await Promise.all(parts)).flat();
  };
  const publishers = await items({
    model: "Publisher",
    filters: [{ field: "channel", op: "eq", value: channel }],
  });
  const ids = publishers.map(p => p.device as string);
  if (!ids.length && !guest) return [];
  const [links, versions] = await Promise.all([
    among("GatewayLink", "gateway", ids),
    items({ model: "DeviceTypeVersion" }),
  ]);
  const all = [...new Set([...ids, ...links.map(l => l.device as string)])];
  const devices = all.length
    ? await among("Device", "id", all)
    : await items({ model: "Device", filters: [{ field: "isGateway", op: "eq", value: false }] });
  return devices.map(d => {
    const version = versions.find(v => v.id === d.deviceTypeVersion);
    const said = version?.capabilities;
    const capabilities = (typeof said === "string" ? JSON.parse(said) : said) as Json | undefined;
    return {
      id: d.id as string,
      serial: (d.external_id as string) ?? "",
      measurements: (capabilities?.measurements as Sender["measurements"]) ?? [],
    };
  });
}

function sample(from: Sender[], channel: string, q: URLSearchParams) {
  const now = Date.now();
  const end = Math.min(Number(q.get("to")) / 1e6 || now, now);
  const start = Math.max(Number(q.get("from")) / 1e6 || end - 24 * 60 * MINUTE, end - 400 * 24 * 60 * MINUTE);
  const limit = Number(q.get("limit") ?? 10);
  const offset = Number(q.get("offset") ?? 0);
  const serials = q.getAll("device_ids");
  const subtopic = q.get("subtopic");
  const none = (subtopic && subtopic !== "readings") || (q.get("protocol") && q.get("protocol") !== "mqtt");
  const format = q.get("format");
  if (none && !format) return { total: 0, offset, limit, messages: [] };
  if (format) {
    const publisher = q.get("publisher");
    return shapes(from, { channel, format, serials, publisher, start, end, offset, limit });
  }
  const wanted = from.flatMap(d =>
    (serials.length && !serials.includes(d.serial)) || (q.get("publisher") && q.get("publisher") !== d.id)
      ? []
      : d.measurements
          .filter(m => !q.get("name") || q.get("name") === `${d.serial}:${m.name}`)
          .map(m => ({ d, m })),
  );
  const summed = q.get("aggregation");
  const step = summed ? Math.max(long(q.get("interval") ?? ""), 5 * MINUTE) : 5 * MINUTE;
  const times = Math.floor((end - start) / step);
  const messages = [];
  const message = (one: (typeof wanted)[number], at: number, value: number | boolean) => ({
    channel,
    subtopic: "readings",
    publisher: one.d.id,
    device_id: one.d.serial,
    protocol: "mqtt",
    name: `${one.d.serial}:${one.m.name}`,
    unit: one.m.unit,
    time: at * 1e6,
    ...(typeof value === "boolean" ? { bool_value: value } : { value }),
  });
  for (const one of offset ? [] : wanted) {
    const did = told.get(`${one.d.serial}:${one.m.name}`);
    if (did && did.at >= start && did.at <= end) messages.push(message(one, did.at, did.value));
  }
  for (let i = offset; i < Math.min(offset + limit, times * wanted.length); i++) {
    const one = wanted[i % wanted.length];
    if (!one) break;
    const at = Math.floor(end / step) * step - Math.floor(i / wanted.length) * step;
    const did = told.get(`${one.d.serial}:${one.m.name}`);
    const value = did && did.at <= at ? did.value : reading(one.d.serial, one.m, at);
    messages.push(message(one, at, summed ? together(summed, one.d.serial, one.m, at, step) : value));
  }
  const test = tested(q);
  // Only of what is on this page: enough to see a filter at work.
  return { total: times * wanted.length, offset, limit, messages: test ? messages.filter(test) : messages };
}

/** An interval such as "5 minutes", in milliseconds. */
function long(interval: string): number {
  const [, n = "1", unit = "hour"] = /^(\d+) (second|minute|hour|day)/.exec(interval) ?? [];
  return Number(n) * ({ second: 1000, minute: MINUTE, hour: 60 * MINUTE }[unit] ?? 24 * 60 * MINUTE);
}

/** What was sent in one part of the time, as one number. */
function together(of: string, serial: string, m: Sender["measurements"][number], from: number, step: number) {
  const sent = Math.floor(step / (5 * MINUTE));
  // A day has hundreds: some of them say nearly the same.
  const some = Math.min(sent, 24);
  const values = Array.from({ length: some }, (_, i) => Number(reading(serial, m, from + (i * step) / some)));
  const average = values.reduce((a, b) => a + b, 0) / some;
  const all: Record<string, number> = {
    MIN: Math.min(...values),
    MAX: Math.max(...values),
    SUM: average * sent,
    COUNT: sent,
  };
  return Number((all[of] ?? average).toPrecision(6));
}

function tested(q: URLSearchParams): ((m: { value?: number; bool_value?: boolean }) => boolean) | undefined {
  if (q.has("vb")) return m => m.bool_value === (q.get("vb") === "true");
  if (q.has("vs")) return () => false;
  if (!q.has("v")) return;
  const v = Number(q.get("v"));
  const by: Record<string, (a: number) => boolean> = {
    lt: a => a < v,
    le: a => a <= v,
    gt: a => a > v,
    ge: a => a >= v,
  };
  return m => m.value !== undefined && (by[q.get("comparator") ?? ""] ?? (a => a === v))(m.value);
}

/** What devices say of themselves, once an hour, as JSON. */
function shapes(
  from: Sender[],
  of: {
    channel: string;
    format: string;
    serials: string[];
    publisher: string | null;
    start: number;
    end: number;
    offset: number;
    limit: number;
  },
) {
  const who = from.filter(
    d => (!of.serials.length || of.serials.includes(d.serial)) && (!of.publisher || of.publisher === d.id),
  );
  const hour = 60 * MINUTE;
  const times = of.format === "json" || of.format === "status" ? Math.floor((of.end - of.start) / hour) : 0;
  const total = times * who.length;
  const messages = [];
  for (let i = of.offset; i < Math.min(of.offset + of.limit, total); i++) {
    const d = who[i % who.length];
    if (!d) break;
    const at = Math.floor(of.end / hour) * hour - Math.floor(i / who.length) * hour;
    const battery = reading(d.serial, { name: "battery" }, at);
    messages.push({
      channel: of.channel,
      created: at * 1e6,
      subtopic: of.format,
      publisher: d.id,
      device_id: d.serial,
      protocol: "mqtt",
      payload: {
        state: Number(battery) > 20 ? "ok" : "low battery",
        battery,
        firmware: { version: "2.4.1", slot: "a" },
      },
    });
  }
  return { total, offset: of.offset, limit: of.limit, messages };
}

/** The same for the same device and time, with a day's rhythm, between the least and most of its kind. */
function reading(serial: string, m: Sender["measurements"][number], at: number): number | boolean {
  const sum = [...`${serial}${m.name}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  // Serials that follow each other should not say nearly the same
  const seed = ((sum * 5557) % 9973) / 9973;
  const days = at / (24 * 60 * MINUTE);
  // Most at two in the afternoon, or up to two hours before
  const day = Math.sin((days - 1 / 3) * 2 * Math.PI + seed / 2);
  const noise = (Math.sin(at / MINUTE / 7 + seed * 50) + Math.sin(at / MINUTE / 3.1 + seed * 90)) / 8;
  if (m.type === "boolean") {
    if (/lamp|light/.test(m.name)) return Math.abs((days % 1) - 0.5) > 0.27;
    return Math.sin(Math.floor(at / MINUTE / 95) * 12.9898 + seed * 78.233) > 0;
  }
  const least = m.min ?? 0;
  const span = (m.max ?? 0) - least;
  const value = /total|energy|uptime/.test(m.name)
    ? ((at / (60 * MINUTE)) % 1e5) * (0.4 + seed)
    : /battery/.test(m.name)
      ? 100 - ((days + seed * 60) % 80)
      : /rssi/.test(m.name)
        ? -70 - 15 * seed + 6 * noise
        : /fill|level/.test(m.name) && span > 0
          ? least + span * ((days / 1.5 + seed) % 1)
          : span > 0
            ? least + span * Math.min(1, Math.max(0, 0.35 + 0.3 * seed + day / 4 + noise / 5))
            : (2 + 4 * seed) * (1.4 + day / 2 + noise);
  return Number(value.toPrecision(5));
}
