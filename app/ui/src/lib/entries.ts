// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Records from a table: which column is which field, and what is wrong with a line.

import { type Line, parse } from "./csv";

export interface ImportField {
  name: string;
  /** The heading of its column. */
  title: string;
  /** Other headings it may have. */
  also?: string[];
  required?: boolean;
  /** Throws an Error that says what is wrong with it, for the person. */
  read?: (text: string) => unknown;
  /** For the example. */
  example: string;
}

export interface Entry {
  /** The line of the file. */
  at: number;
  cells: string[];
  values: Record<string, unknown>;
  wrong?: string;
}

export interface Table {
  titles: string[];
  entries: Entry[];
  /** Columns that are nobody's. */
  unknown: string[];
  /** Why none of it can be used. */
  problem?: string;
}

const same = (text: string) => text.toLowerCase().replace(/[\s_-]/g, "");

function entry(line: Line, at: (ImportField | undefined)[]): Entry {
  const values: Record<string, unknown> = {};
  let wrong: string | undefined;
  at.forEach((field, i) => {
    const text = (line.cells[i] ?? "").trim();
    if (!field) return;
    if (!text) {
      if (field.required) wrong ??= `${field.title} is missing`;
      return;
    }
    try {
      values[field.name] = field.read ? field.read(text) : text;
    } catch (error) {
      wrong ??= `${field.title}: ${(error as Error).message}`;
    }
  });
  return { at: line.at, cells: line.cells, values, wrong };
}

export function readTable(text: string, fields: ImportField[]): Table {
  const [head, ...lines] = parse(text);
  const titles = head?.cells.map(c => c.trim()) ?? [];
  const at = titles.map(t => fields.find(f => [f.title, ...(f.also ?? [])].some(n => same(n) === same(t))));
  const missing = fields.filter(f => f.required && !at.includes(f)).map(f => f.title);
  const table = { titles, unknown: titles.filter((t, i) => t && !at[i]) };
  if (missing.length)
    return { ...table, entries: [], problem: `Its first line has no column called ${missing.join(" or ")}.` };
  if (!lines.length) return { ...table, entries: [], problem: "It has no lines below the first one." };
  return { ...table, entries: lines.map(l => entry(l, at)) };
}

/** "a, b", or ["a", "b"] as it was written before. */
export function readTags(text: string): string {
  if (!text.startsWith("[")) return text;
  try {
    const all: unknown = JSON.parse(text);
    if (Array.isArray(all)) return all.map(t => String(t).replaceAll(",", " ").trim()).join(", ");
  } catch {}
  throw new Error("write words with commas between them");
}

export function readData(text: string): unknown {
  try {
    const data: unknown = JSON.parse(text);
    if (data && typeof data === "object") return data;
  } catch {}
  throw new Error('this is not valid JSON, such as {"floor": 2}');
}

export function readYes(text: string): boolean {
  if (/^(yes|true|1|y)$/i.test(text)) return true;
  if (/^(no|false|0|n)$/i.test(text)) return false;
  throw new Error("write yes or no");
}

export const imported = {
  name: {
    name: "name",
    title: "Name",
    required: true,
    example: "",
    read: (text: string) => {
      if (text.length > 254) throw new Error("at most 254 characters");
      return text;
    },
  },
  description: { name: "description", title: "Description", example: "" },
  tags: { name: "tags", title: "Tags", read: readTags, example: "" },
  metadata: { name: "metadata", title: "Metadata", also: ["Extra data"], read: readData, example: "" },
} satisfies Record<string, ImportField>;
