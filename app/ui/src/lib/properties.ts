// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a device type says about its devices: what they measure, which commands
// they take, and what people write down about each of them, such as where its
// valve is or when it was calibrated. The values are kept in the device's
// metadata, under the property's name.

import { label } from "./messages";
import { type Data, dataOf } from "./places";

export interface Measurement {
  name: string;
  type?: string;
  unit?: string;
  access?: string;
  min?: number;
  max?: number;
  [more: string]: unknown;
}

export interface Command {
  name: string;
  description?: string;
  params?: Record<string, unknown>;
  [more: string]: unknown;
}

export type PropertyType = "string" | "number" | "integer" | "boolean";

export interface Property {
  name: string;
  type: PropertyType;
  label?: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  enum?: (string | number)[];
}

export interface Capabilities {
  measurements?: Measurement[];
  commands?: Command[];
  deviceAttributes?: Property[];
  [more: string]: unknown;
}

export const capabilities = (value: unknown): Capabilities =>
  (typeof value === "string" ? JSON.parse(value) : value) ?? {};

export const propertiesOf = (value: unknown): Property[] => {
  const all = capabilities(value).deviceAttributes;
  // One without a type is a number: so it always was.
  return Array.isArray(all) ? all.filter(p => p?.name).map(p => ({ ...p, type: p.type ?? "number" })) : [];
};

export const calls = (p: Property) => p.label || label(p.name);

const isNumber = (p: Property) => p.type === "number" || p.type === "integer";

/** "0 to 100", "from 0", "up to 100". */
export function range({ min, max }: { min?: number; max?: number }): string {
  if (min !== undefined && max !== undefined) return `${min} to ${max}`;
  if (min !== undefined) return `from ${min}`;
  return max === undefined ? "" : `up to ${max}`;
}

/** A property as it is typed in: the numbers and the choices are still text. */
export interface Draft {
  name: string;
  type: PropertyType;
  label: string;
  description: string;
  placeholder: string;
  required: boolean;
  min: string;
  max: string;
  choices: string;
}

export const draftOf = (p?: Property): Draft => ({
  name: p?.name ?? "",
  type: p?.type ?? "string",
  label: p?.label ?? "",
  description: p?.description ?? "",
  placeholder: p?.placeholder ?? "",
  required: p?.required ?? false,
  min: p?.min === undefined ? "" : String(p.min),
  max: p?.max === undefined ? "" : String(p.max),
  choices: (p?.enum ?? []).join(", "),
});

const choicesOf = (d: Draft) =>
  d.type === "boolean"
    ? []
    : d.choices
        .split(",")
        .map(c => c.trim())
        .filter(Boolean);

/** What is wrong with a property, if anything. `others` are the names of the rest. */
export function wrongWith(d: Draft, others: string[]): string | undefined {
  const name = d.name.trim();
  if (!name) return "A property needs a name";
  if (others.some(o => o.trim() === name)) return `There are two called ${name}`;
  if (d.type !== "number" && d.type !== "integer") return;
  const fits = (text: string) =>
    d.type === "integer" ? Number.isInteger(Number(text)) : Number.isFinite(Number(text));
  const kind = d.type === "integer" ? "whole numbers" : "numbers";
  if (![d.min, d.max].every(b => fits(b))) return `The lowest and highest of ${name} are ${kind}`;
  if (d.min.trim() && d.max.trim() && Number(d.min) > Number(d.max))
    return `The lowest of ${name} is above its highest`;
  if (!choicesOf(d).every(fits)) return `The choices of ${name} are ${kind}`;
}

/** As it is kept, without what was left empty. */
export function propertyOf(d: Draft): Property {
  const p: Property = { name: d.name.trim(), type: d.type };
  if (d.label.trim()) p.label = d.label.trim();
  if (d.description.trim()) p.description = d.description.trim();
  if (d.placeholder.trim()) p.placeholder = d.placeholder.trim();
  if (d.required) p.required = true;
  if (isNumber(p) && d.min.trim()) p.min = Number(d.min);
  if (isNumber(p) && d.max.trim()) p.max = Number(d.max);
  const choices = choicesOf(d);
  if (choices.length) p.enum = isNumber(p) ? choices.map(Number) : choices;
  return p;
}

/** The names of a form's fields that are properties, so that none is taken for another field. */
const MARK = "property:";

/** The metadata as such fields: any of it may be a property once a type is chosen. */
export const asFields = (metadata: unknown): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(dataOf(metadata))
      .filter(([, v]) => typeof v !== "object")
      .map(([name, v]) => [MARK + name, v]),
  );

export function fieldsOf(properties: Property[]) {
  return properties.map(p => {
    const choices: [string, string][] = p.enum?.length
      ? p.enum.map(c => [String(c), String(c)])
      : p.type === "boolean" && !p.required
        ? [
            ["true", "Yes"],
            ["false", "No"],
          ]
        : [];
    const kind: "one" | "yes" | "number" | "text" = choices.length
      ? "one"
      : p.type === "boolean"
        ? "yes"
        : isNumber(p)
          ? "number"
          : "text";
    const limits = isNumber(p) && !p.enum?.length ? range(p) : "";
    return {
      name: MARK + p.name,
      label: calls(p),
      kind,
      required: p.required && kind !== "yes",
      placeholder: p.placeholder,
      hint: [p.description, limits && `${limits[0]?.toUpperCase()}${limits.slice(1)}.`]
        .filter(Boolean)
        .join(" "),
      options: choices.length ? [["", "Not said"] as [string, string], ...choices] : undefined,
      check: (value: unknown) => {
        if (!isNumber(p)) return;
        const n = Number(value);
        if (p.type === "integer" && !Number.isInteger(n)) return "A whole number";
        if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max))
          return `It must be ${range(p)}`;
      },
    };
  });
}

/**
 * Takes what a form sends apart: the properties, and the rest. A property that
 * was emptied is null.
 */
export function apart(values: Record<string, unknown>) {
  const said: Data = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values))
    if (name.startsWith(MARK)) said[name.slice(MARK.length)] = value;
    else rest[name] = value;
  return { said, rest };
}

/** The metadata with the properties in it that a form gave. */
export function withProperties(metadata: unknown, properties: Property[], said: Data): Data | null {
  const data = { ...dataOf(metadata) };
  for (const p of properties) {
    const value = said[p.name];
    if (value === null) delete data[p.name];
    else if (value !== undefined)
      data[p.name] =
        p.type === "boolean" ? value === true || value === "true" : isNumber(p) ? Number(value) : value;
    // It is asked for as a tick, and left without one.
    else if (p.type === "boolean" && p.required && data[p.name] === undefined) data[p.name] = false;
  }
  return Object.keys(data).length ? data : null;
}

/** The metadata without its type's properties, which are shown by themselves. */
export function withoutProperties(metadata: unknown, properties: Property[]): Data | null {
  const names = new Set(properties.map(p => p.name));
  const rest = Object.entries(dataOf(metadata)).filter(
    ([name, v]) => !names.has(name) || typeof v === "object",
  );
  return rest.length ? Object.fromEntries(rest) : null;
}

/** The values that a device has for its type's properties, for people. */
export function saidOf(metadata: unknown, properties: Property[]): { name: string; text: string }[] {
  const data = dataOf(metadata);
  return properties.flatMap(p => {
    const value = data[p.name];
    if (value === undefined || value === null || typeof value === "object") return [];
    return [{ name: calls(p), text: typeof value === "boolean" ? (value ? "Yes" : "No") : String(value) }];
  });
}
