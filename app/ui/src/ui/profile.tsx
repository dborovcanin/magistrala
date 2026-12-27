// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The settings that devices are given: written once, and filled in for each.

import { X } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api/client";
import * as setup from "../api/setup";
import { useApp, useChanged } from "../lib/app";
import { slotsIn, valuesIn } from "../lib/template";
import { Button, Dialog, Field, Problem, useToast } from "./kit";

const DEVICE = "{{ .Bindings.device.ID }}";
const TOPIC = "m/{{ .Vars.workspace }}/c/{{ .Bindings.channel.ID }}";
const FORMATS: [type: setup.ContentType, name: string, example: string][] = [
  ["application/json", "JSON", `{\n  "device": "${DEVICE}",\n  "topic": "${TOPIC}"\n}`],
  ["application/yaml", "YAML", `device: "${DEVICE}"\ntopic: "${TOPIC}"\n`],
  ["application/toml", "TOML", `device = "${DEVICE}"\ntopic = "${TOPIC}"\n`],
  ["text/plain", "Text", `device ${DEVICE}\ntopic ${TOPIC}\n`],
];
const exampleOf = (type: setup.ContentType) => FORMATS.find(([key]) => key === type)?.[2] ?? "";

export function ProfileDialog({ of, onClose }: { of?: setup.Profile; onClose: () => void }) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [name, setName] = useState(of?.name ?? "");
  const [description, setDescription] = useState(of?.description ?? "");
  const [type, setType] = useState<setup.ContentType>(of?.content_type ?? "application/json");
  const [fill, setFill] = useState(of?.content_format !== "raw");
  const [template, setTemplate] = useState(of?.content_template ?? exampleOf("application/json"));
  const [known, setKnown] = useState<setup.Slot[]>(of?.binding_slots ?? []);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const used = fill ? slotsIn(template) : [];
  // Named in the template in a way that isn't seen here.
  const [unseen] = useState(() => {
    const seen = slotsIn(of?.content_template ?? "");
    return (of?.binding_slots ?? []).flatMap(s => (seen.includes(s.name) ? [] : s.name));
  });
  const slots: setup.Slot[] = [
    ...used.map((name): setup.Slot => {
      const type = /channel/i.test(name) ? "channel" : "device";
      return known.find(s => s.name === name) ?? { name, type, required: true };
    }),
    ...known.filter(s => fill && !used.includes(s.name) && unseen.includes(s.name)),
  ];
  const change = (slot: setup.Slot) => setKnown([...known.filter(s => s.name !== slot.name), slot]);
  const values = fill ? valuesIn(template).filter(v => v !== "workspace") : [];

  const save = async () => {
    // One that puts its text in order as JSON, YAML or TOML goes on doing so.
    const same = of && of.content_format !== "raw" && of.content_type === type;
    const profile = {
      name: name.trim(),
      description: description.trim(),
      content_type: type,
      content_format: !fill ? ("raw" as const) : same ? of.content_format : ("go-template" as const),
      content_template: template,
      binding_slots: slots,
    };
    await (of
      ? setup.updateProfile(workspace.id, of.id, profile)
      : setup.createProfile(workspace.id, profile));
    await changed();
    say("Saved");
    onClose();
  };
  return (
    <Dialog wide title={of ? `Edit ${of.name}` : "Write settings"} onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          save().catch(e => {
            setError(e);
            setBusy(false);
          });
        }}
      >
        <div className="two">
          <Field label="Name">
            {p => (
              <input
                {...p}
                className="input"
                required
                value={name}
                placeholder="Water meters"
                onChange={e => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Description (optional)">
            {p => (
              <input
                {...p}
                className="input"
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Format" hint="The device is told it, and what is filled in is checked against it.">
          {p => (
            <select
              {...p}
              className="input"
              value={type}
              onChange={e => {
                const next = e.target.value as setup.ContentType;
                if (template === exampleOf(type)) setTemplate(exampleOf(next));
                setType(next);
              }}
            >
              {FORMATS.map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          )}
        </Field>
        <label className="check">
          <input type="checkbox" checked={fill} onChange={e => setFill(e.target.checked)} />
          <span>
            Fill it in for each device
            <span className="soft" style={{ display: "block" }}>
              Without this, every device is given the text as it stands.
            </span>
          </span>
        </label>
        <Field
          label="What the device gets"
          hint={
            fill
              ? "Write {{ .Bindings.name.ID }} where a device or channel goes, {{ .Vars.name }} for a value of your own, and {{ .Vars.workspace }} for this workspace."
              : undefined
          }
        >
          {p => (
            <textarea
              {...p}
              className="input code"
              rows={10}
              spellCheck={false}
              required
              value={template}
              onChange={e => setTemplate(e.target.value)}
            />
          )}
        </Field>
        {slots.length > 0 && (
          <div className="field">
            <span className="label">To choose for each device</span>
            {slots.map(slot => (
              <div className="row" key={slot.name} style={{ flexWrap: "nowrap" }}>
                <code className="grow cut">{slot.name}</code>
                <select
                  className="input"
                  style={{ width: "auto" }}
                  aria-label={`What ${slot.name} is`}
                  value={slot.type}
                  onChange={e => change({ ...slot, type: e.target.value as setup.Slot["type"] })}
                >
                  <option value="device">A device</option>
                  <option value="channel">A channel</option>
                  {slot.type === "cert" && <option value="cert">A certificate</option>}
                </select>
                <select
                  className="input"
                  style={{ width: "auto" }}
                  aria-label={`Whether ${slot.name} is needed`}
                  value={slot.required ? "yes" : "no"}
                  onChange={e => change({ ...slot, required: e.target.value === "yes" })}
                >
                  <option value="yes">Needed</option>
                  <option value="no">Can be left out</option>
                </select>
                {!used.includes(slot.name) && (
                  <Button
                    icon
                    small
                    look="quiet"
                    aria-label={`Remove ${slot.name}`}
                    onClick={() => setKnown(known.filter(s => s.name !== slot.name))}
                  >
                    <X size={14} />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {values.length > 0 && (
          <p className="soft">You are asked for these when you expect a device: {values.join(", ")}.</p>
        )}
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const TYPES: Record<string, setup.ContentType> = {
  json: "application/json",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
};

export function UploadDialog({ onClose }: { onClose: () => void }) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const send = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    setBusy(true);
    try {
      const type = TYPES[file.name.split(".").at(-1)?.toLowerCase() ?? ""];
      if (!type) throw new ApiError(400, "Choose a file that ends in .json, .yaml or .toml.");
      if (file.size > 1024 * 1024) throw new ApiError(400, "The file is larger than 1 MB.");
      const made = await setup.uploadProfile(workspace.id, await file.text(), type);
      await changed();
      say(`${made.name} added`);
      onClose();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog title="Settings from a file" onClose={onClose}>
      <Field
        label="A JSON, YAML or TOML file"
        hint="With name, description, content_type, content_template and binding_slots in it, as the bootstrap service has them."
      >
        {p => (
          <input
            {...p}
            className="input"
            type="file"
            accept=".json,.yaml,.yml,.toml"
            disabled={busy}
            onChange={e => void send(e.target.files?.[0])}
          />
        )}
      </Field>
      <Problem error={error} />
      <div className="row end">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  );
}
