// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A form for a record: its fields, what is wrong with them, and sending it.

import { type ReactNode, useState } from "react";
import type { Model } from "../api/atom";
import { useGo } from "../lib/app";
import { readArea, readPlace } from "../lib/places";
import { Button, Field, Problem } from "./kit";
import { type Kind, type Option, Picker } from "./picker";
import { AreaInput, PlaceInput } from "./place";

export type Values = Record<string, unknown>;

export interface FormField {
  name: string;
  label: string;
  kind?: "text" | "long" | "json" | "yes" | "one" | "number" | "place" | "area" | Kind;
  options?: [value: string, text: string][];
  hint?: ReactNode;
  required?: boolean;
  placeholder?: string;
  /** What is wrong with it, if anything. */
  check?: (value: unknown) => string | undefined;
  most?: number;
  /** Ids of records not to offer. */
  without?: string[];
  /** Only for whoever may change it. */
  shown?: boolean;
  /** Further fields, which follow from what is chosen here. */
  follow?: (value: unknown) => FormField[];
}

/** As it is typed, and as it is sent. */
function typed(field: FormField, value: unknown): unknown {
  if (field.kind === "json")
    return value === null || value === undefined
      ? ""
      : JSON.stringify(typeof value === "string" ? JSON.parse(value) : value, null, 2);
  if (field.kind === "yes") return Boolean(value);
  return value ?? (isPicker(field) ? null : "");
}

const isPicker = (f: FormField): f is FormField & { kind: Kind } =>
  !["text", "long", "json", "yes", "one", "number", "place", "area", undefined].includes(f.kind);

function sent(field: FormField, value: unknown): unknown {
  if (isPicker(field)) return (value as Option | null)?.id ?? null;
  if (field.kind === "yes") return value;
  const text = String(value).trim();
  if (field.kind === "json") return text ? JSON.parse(text) : null;
  if (field.kind === "number") return text ? Number(text) : null;
  return text || null;
}

function wrong(field: FormField, value: unknown): string | undefined {
  const empty = value === null || value === "" || (typeof value === "string" && !value.trim());
  if (empty) return field.required ? `${field.label} is needed` : undefined;
  if (field.kind === "json") {
    try {
      JSON.parse(String(value));
    } catch {
      return 'This is not valid JSON, such as {"floor": 2}';
    }
  }
  if (field.kind === "number" && !Number.isFinite(Number(value))) return "This is not a number";
  if (field.kind === "place" && !readPlace(String(value)))
    return "Write latitude and longitude, such as 43.5081, 16.4402";
  if (field.kind === "area" && !readArea(String(value)))
    return "Choose three corners at least, or write one place and how many metres around it";
  if (field.most && String(value).length > field.most) return `At most ${field.most} characters`;
  return field.check?.(value);
}

export function RecordForm({
  fields: all,
  from = {},
  send,
  action,
  onSend,
  back,
  children,
}: {
  fields: FormField[];
  /** What the fields start with; an {id, name} for a chosen record. */
  from?: Values;
  send: string;
  action?: "create" | "update";
  /** Only what is different is given when a record is changed. */
  onSend: (values: Values) => Promise<unknown>;
  /** Where Cancel leads, or what it does. */
  back: string | (() => void);
  children?: ReactNode;
}) {
  const go = useGo();
  // As it was when the form was opened, whatever others change meanwhile.
  const [start] = useState(from);
  const [typing, setTyping] = useState<Values>({});
  const first = (f: FormField) => typed(f, start[f.name]);
  const now = (f: FormField) => (f.name in typing ? typing[f.name] : first(f));
  const fields = all.filter(f => f.shown !== false).flatMap(f => [f, ...(f.follow?.(now(f)) ?? [])]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const problems = Object.fromEntries(fields.map(f => [f.name, wrong(f, now(f))]));

  const submit = async () => {
    setTried(true);
    if (fields.some(f => problems[f.name])) return;
    const values: Values = {};
    for (const f of fields) {
      const value = sent(f, now(f));
      if (action === "update" ? now(f) !== first(f) : value !== null) values[f.name] = value;
    }
    setBusy(true);
    setError(undefined);
    try {
      await onSend(values);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="form"
      noValidate
      onSubmit={e => {
        e.preventDefault();
        e.stopPropagation();
        void submit();
      }}
    >
      {fields.map(f => {
        const value = now(f);
        const set = (v: unknown) => setTyping(all => ({ ...all, [f.name]: v }));
        // A place, an area and a property are no fields of their own: they are kept in the metadata.
        const inside = f.kind === "place" || f.kind === "area" || f.name.includes(":");
        const field = inside ? undefined : f.name;
        if (f.kind === "yes")
          return (
            <div key={f.name} data-field={field}>
              <label className="check">
                <input type="checkbox" checked={Boolean(value)} onChange={e => set(e.target.checked)} />
                <span>
                  {f.label}
                  {f.hint && (
                    <span className="soft" style={{ display: "block" }}>
                      {f.hint}
                    </span>
                  )}
                </span>
              </label>
            </div>
          );
        return (
          <Field
            key={f.name}
            name={field}
            label={f.required ? f.label : `${f.label} (optional)`}
            hint={f.hint}
            wrong={tried ? problems[f.name] : undefined}
          >
            {props => {
              if (isPicker(f))
                return (
                  <Picker
                    {...props}
                    kind={f.kind}
                    value={value as Option | null}
                    onChange={set}
                    placeholder={f.placeholder}
                    without={f.without}
                  />
                );
              const text = {
                ...props,
                value: String(value),
                placeholder: f.placeholder,
                onChange: (e: { target: { value: string } }) => set(e.target.value),
              };
              if (f.kind === "one")
                return (
                  <select {...text} className="input">
                    {f.options?.map(([v, name]) => (
                      <option key={v} value={v}>
                        {name}
                      </option>
                    ))}
                  </select>
                );
              if (f.kind === "place") return <PlaceInput {...props} value={String(value)} onChange={set} />;
              if (f.kind === "area") return <AreaInput {...props} value={String(value)} onChange={set} />;
              if (f.kind === "long") return <textarea {...text} className="input" rows={3} />;
              if (f.kind === "json")
                return <textarea {...text} className="input code" rows={6} spellCheck={false} />;
              return (
                <input {...text} className="input" inputMode={f.kind === "number" ? "decimal" : undefined} />
              );
            }}
          </Field>
        );
      })}
      {children}
      <Problem error={error} />
      <div className="row">
        <Button type="submit" look="main" busy={busy} data-action={action}>
          {send}
        </Button>
        <Button look="quiet" onClick={() => (typeof back === "string" ? go(back) : back())}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const TAGS = "Words to find it by, with commas between them";
const META = "Anything of your own, as JSON";

/** Fields that many records have. */
export const common = {
  name: { name: "name", label: "Name", required: true, most: 254 } satisfies FormField,
  description: { name: "description", label: "Description", kind: "long", most: 1024 } satisfies FormField,
  tags: { name: "tags", label: "Tags", hint: TAGS, most: 1024 } satisfies FormField,
  metadata: { name: "metadata", label: "Extra data", kind: "json", hint: META } satisfies FormField,
};

export type Editable = Extract<
  Model,
  "Device" | "GatewayLink" | "DeviceType" | "DeviceTypeVersion" | "Channel" | "Group" | "Dashboard" | "Team"
>;
