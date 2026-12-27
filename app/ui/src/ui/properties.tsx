// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What people write down about each device of a type: a list of questions,
// which a device's form asks.

import { ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { useState } from "react";
import { type Draft, draftOf, type PropertyType } from "../lib/properties";
import { Button, Field } from "./kit";

const TYPES: [PropertyType, string][] = [
  ["string", "Text"],
  ["number", "Number"],
  ["integer", "Whole number"],
  ["boolean", "Yes or no"],
];

export function Properties({ value, onChange }: { value: Draft[]; onChange: (v: Draft[]) => void }) {
  const [open, setOpen] = useState<number>();
  const set = (i: number, change: Partial<Draft>) =>
    onChange(value.map((p, n) => (n === i ? { ...p, ...change } : p)));
  return (
    <div className="field">
      <span className="label">To fill in for each device (optional)</span>
      <span className="hint">
        What people should know about it, such as the size of its pipe. The device's form asks for these.
      </span>
      {value.map((p, i) => (
        <div key={i} className="stack" style={{ gap: "0.625rem" }}>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              className="input"
              aria-label={`Name of property ${i + 1}`}
              placeholder="pipe_size"
              value={p.name}
              onChange={e => set(i, { name: e.target.value })}
            />
            <select
              className="input"
              style={{ width: "auto" }}
              aria-label={`Kind of property ${i + 1}`}
              value={p.type}
              onChange={e => set(i, { type: e.target.value as PropertyType })}
            >
              {TYPES.map(([type, name]) => (
                <option key={type} value={type}>
                  {name}
                </option>
              ))}
            </select>
            <Button
              icon
              small
              look="quiet"
              aria-expanded={open === i}
              aria-label={`More about property ${i + 1}`}
              title="More about it"
              onClick={() => setOpen(open === i ? undefined : i)}
            >
              {open === i ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </Button>
            <Button
              icon
              small
              look="quiet"
              aria-label={`Remove property ${i + 1}`}
              onClick={() => {
                setOpen(undefined);
                onChange(value.filter((_, n) => n !== i));
              }}
            >
              <X size={14} />
            </Button>
          </div>
          {open === i && <More of={p} onChange={change => set(i, change)} />}
        </div>
      ))}
      <div>
        <Button
          small
          onClick={() => {
            onChange([...value, draftOf()]);
            setOpen(value.length);
          }}
        >
          <Plus size={14} /> Add property
        </Button>
      </div>
    </div>
  );
}

function More({ of: p, onChange }: { of: Draft; onChange: (change: Partial<Draft>) => void }) {
  const number = p.type === "number" || p.type === "integer";
  const text = (name: keyof Draft, label: string, placeholder: string, hint?: string) => (
    <Field label={label} hint={hint}>
      {props => (
        <input
          {...props}
          className="input"
          placeholder={placeholder}
          value={String(p[name])}
          onChange={e => onChange({ [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <div className="aside">
      <label className="check">
        <input
          type="checkbox"
          checked={p.required}
          onChange={e => onChange({ required: e.target.checked })}
        />
        Every device needs it
      </label>
      <div className="two">
        {text("label", "What the form calls it", "Pipe size")}
        {p.type !== "boolean" && text("placeholder", "Example", number ? "50" : "North cellar")}
      </div>
      {text("description", "Explanation", "Inner diameter, in millimetres")}
      {number && (
        <div className="two">
          {text("min", "Lowest", "10")}
          {text("max", "Highest", "500")}
        </div>
      )}
      {p.type !== "boolean" &&
        text(
          "choices",
          "Choices",
          number ? "25, 50, 80" : "plastic, copper, steel",
          "With commas between them. With choices, nothing else can be given.",
        )}
    </div>
  );
}
