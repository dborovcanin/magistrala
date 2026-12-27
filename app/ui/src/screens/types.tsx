// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { CirclePlus, Plus, X } from "lucide-react";
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import { To, useApp, useChanged, useGo, useMay, useRecord, useRecords } from "../lib/app";
import { label } from "../lib/messages";
import {
  calls,
  capabilities,
  type Draft,
  draftOf,
  type Measurement,
  propertiesOf,
  propertyOf,
  range,
  wrongWith,
} from "../lib/properties";
import { common, RecordForm } from "../ui/form";
import { Badge, Button, buttonClass, Card, Empty, State } from "../ui/kit";
import { type Column, RecordList } from "../ui/list";
import { Part } from "../ui/parts";
import { Properties } from "../ui/properties";
import { Loaded, Screen } from "../ui/screen";
import { Times } from "./channels";

const columns: Column<atom.Row<"DeviceType">>[] = [
  { field: "name", title: "Name", sort: true, show: t => t.name },
  { field: "key", title: "Key", sort: true, extra: true, show: t => <span className="mono">{t.key}</span> },
  {
    field: "description",
    title: "Description",
    extra: true,
    show: t => <div className="clip">{t.description}</div>,
  },
  { field: "status", title: "State", show: t => <State of={t.status} /> },
];

export function DeviceTypes() {
  const { is } = useApp();
  return (
    <Screen
      id="device-types"
      title="Device types"
      actions={
        is("operator") && (
          <To className={buttonClass({ look: "main" })} to="/new-device-type" data-action="create">
            <CirclePlus size={16} /> New type
          </To>
        )
      }
    >
      <RecordList
        model="DeviceType"
        columns={columns}
        path={t => `/device-type/${t.id}`}
        search="Find a type"
        empty={
          <Empty title="No device types yet">
            <p>A type says what a kind of device measures, in which units, and which commands it takes.</p>
          </Empty>
        }
      />
    </Screen>
  );
}

export function DeviceType() {
  const { id = "" } = useParams();
  const { is } = useApp();
  const type = useRecord("DeviceType", id);
  const { may, ready } = useMay("DeviceType", id);
  const versions = useRecords("DeviceTypeVersion", {
    filters: [{ field: "deviceType", op: "eq", value: id }],
    sort: { field: "version", desc: true },
  });
  return (
    <Loaded of={type} and={ready}>
      {t => (
        <Screen
          id="device-type"
          title={t.name ?? "Device type"}
          named
          back={["/device-types", "Device types"]}
          beside={
            <span data-field="status">
              <State of={t.status} />
            </span>
          }
          actions={
            may("update") && (
              <To className="button" to={`/edit-device-type/${id}`} data-action="update">
                Edit
              </To>
            )
          }
        >
          <div className="split">
            <Part
              title="Versions"
              model="DeviceTypeVersion"
              items={versions.data && []}
              none=""
              add={
                is("operator") && (
                  <To
                    className={buttonClass({ small: true, look: "quiet" })}
                    data-action="create"
                    to={`/new-device-type-version?type=${id}`}
                  >
                    <Plus size={14} /> New version
                  </To>
                )
              }
            >
              {versions.data?.items.map(v => (
                <Version key={v.id} of={v} />
              ))}
              {versions.data?.items.length === 0 && (
                <Empty tight title="No version yet. Devices are given a version of a type." />
              )}
            </Part>
            <Card title="Details">
              <dl className="facts">
                <dt>Key</dt>
                <dd data-field="key" className="mono">
                  {t.key}
                </dd>
                {t.description && (
                  <>
                    <dt>Description</dt>
                    <dd data-field="description">{t.description}</dd>
                  </>
                )}
                <Times of={t} />
              </dl>
            </Card>
          </div>
        </Screen>
      )}
    </Loaded>
  );
}

function Version({ of: v }: { of: atom.Row<"DeviceTypeVersion"> }) {
  const { is } = useApp();
  const { measurements = [], commands = [] } = capabilities(v.capabilities);
  const properties = propertiesOf(v.capabilities);
  return (
    <div className="in stack" style={{ borderBottom: "1px solid var(--line)", gap: "0.625rem" }}>
      <div className="row">
        <h3>Version {v.version}</h3>
        <State of={v.status} />
        <span className="grow" />
        {is("operator") && (
          <To
            className={buttonClass({ small: true, look: "quiet" })}
            to={`/edit-device-type-version/${v.id}`}
          >
            Change state
          </To>
        )}
      </div>
      {measurements.length > 0 && (
        <div className="tags">
          {measurements.map(m => (
            <Badge key={m.name}>
              {label(m.name)}
              {(m.unit || range(m)) && (
                <span>
                  · {range(m)} {m.unit}
                </span>
              )}
            </Badge>
          ))}
        </div>
      )}
      {commands.map(c => (
        <p key={c.name}>
          <b>{label(c.name)}</b>{" "}
          <span className="soft">
            {c.description} {c.params && `With ${Object.keys(c.params).map(label).join(", ").toLowerCase()}.`}
          </span>
        </p>
      ))}
      {properties.length > 0 && (
        <p>
          <span className="soft">To fill in for each device:</span>{" "}
          {properties.map(p => `${calls(p)}${p.required ? "" : " (optional)"}`).join(", ")}
        </p>
      )}
    </div>
  );
}

const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function NewDeviceType() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  return (
    <Screen id="new-device-type" title="New device type" back={["/device-types", "Device types"]} narrow>
      <Card title="About the type">
        <RecordForm
          fields={[
            { ...common.name, placeholder: "Water meter" },
            {
              name: "key",
              label: "Key",
              required: true,
              placeholder: "water-meter",
              hint: "A short name for programs. It cannot be changed later.",
              check: v => (KEY.test(String(v)) ? undefined : "Small letters, digits, dots and dashes only"),
            },
            common.description,
          ]}
          send="Create type"
          action="create"
          back="/device-types"
          onSend={async values => {
            const { id } = await atom.create(workspace.id, "DeviceType", values);
            await changed();
            go(`/new-device-type-version?type=${id}`, true);
          }}
        />
      </Card>
    </Screen>
  );
}

export function EditDeviceType() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const type = useRecord("DeviceType", id);
  return (
    <Loaded of={type}>
      {t => (
        <Screen
          id="edit-device-type"
          title={`Edit ${t.name}`}
          back={[`/device-type/${id}`, t.name ?? "Type"]}
          narrow
        >
          <Card title="About the type">
            <RecordForm
              fields={[
                common.name,
                common.description,
                {
                  name: "status",
                  label: "State",
                  kind: "one",
                  required: true,
                  hint: "Deprecated: devices keep it, but no new ones should get it.",
                  options: [
                    ["active", "Active"],
                    ["deprecated", "Deprecated"],
                    ["disabled", "Disabled"],
                  ],
                },
              ]}
              from={t}
              send="Save"
              action="update"
              back={`/device-type/${id}`}
              onSend={async values => {
                await atom.update(workspace.id, "DeviceType", id, values);
                await changed();
                go(`/device-type/${id}`);
              }}
            />
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

const STATUS = {
  name: "status",
  label: "State",
  kind: "one",
  required: true,
  hint: "Devices can be given active versions only.",
  options: [
    ["draft", "Draft"],
    ["active", "Active"],
    ["deprecated", "Deprecated"],
  ] as [string, string][],
} as const;

export function NewDeviceTypeVersion() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const wanted = useSearchParams()[0].get("type");
  const types = useRecords("DeviceType", { sort: { field: "name" }, limit: 200 });
  const versions = useRecords("DeviceTypeVersion", { sort: { field: "version", desc: true }, limit: 200 });
  const newest = versions.data?.items.find(v => v.deviceType === wanted);
  const [measures, setMeasures] = useState<Measurement[]>();
  const [asked, setAsked] = useState<Draft[]>();
  const from = capabilities(newest?.capabilities);
  const now = measures ?? from.measurements ?? [{ name: "", type: "number", unit: "", access: "read" }];
  const properties = asked ?? propertiesOf(newest?.capabilities).map(draftOf);
  const back = wanted ? `/device-type/${wanted}` : "/device-types";
  return (
    <Loaded of={types} and={!versions.isPending}>
      {all => (
        <Screen
          id="new-device-type-version"
          title="New version"
          back={[back, all.items.find(t => t.id === wanted)?.name ?? "Device types"]}
          narrow
        >
          <Card title="What devices of this version are like">
            <RecordForm
              fields={[
                {
                  name: "deviceType",
                  label: "Type",
                  kind: "one",
                  required: true,
                  options: [
                    ["", "Choose a type"],
                    ...all.items.map((t): [string, string] => [t.id, t.name ?? ""]),
                  ],
                },
                {
                  name: "version",
                  label: "Version",
                  kind: "number",
                  required: true,
                  check: v =>
                    Number(v) >= 1 && Number.isInteger(Number(v)) ? undefined : "A whole number, from 1",
                },
                STATUS,
              ]}
              from={{ deviceType: wanted, version: (newest?.version ?? 0) + 1, status: "active" }}
              send="Create version"
              action="create"
              back={back}
              onSend={async values => {
                const names = properties.map(p => p.name);
                for (const [i, p] of properties.entries()) {
                  const wrong = wrongWith(
                    p,
                    names.filter((_, n) => n !== i),
                  );
                  if (wrong) throw new ApiError(400, `${wrong}.`);
                }
                const measured = now.filter(m => m.name.trim());
                const odd = measured.find(m => m.min !== undefined && m.max !== undefined && m.min > m.max);
                if (odd) throw new ApiError(400, `The lowest of ${odd.name} is above its highest.`);
                await atom.create(workspace.id, "DeviceTypeVersion", {
                  ...values,
                  capabilities: {
                    ...from,
                    measurements: measured.map(m => ({
                      ...m,
                      name: m.name.trim(),
                      unit: m.unit || undefined,
                      ...(m.type === "number" ? {} : { min: undefined, max: undefined }),
                    })),
                    deviceAttributes: properties.length ? properties.map(propertyOf) : undefined,
                  },
                });
                await changed();
                go(`/device-type/${values.deviceType}`, true);
              }}
            >
              <Measurements value={now} onChange={setMeasures} />
              <Properties value={properties} onChange={setAsked} />
            </RecordForm>
          </Card>
        </Screen>
      )}
    </Loaded>
  );
}

function Measurements({ value, onChange }: { value: Measurement[]; onChange: (v: Measurement[]) => void }) {
  const set = (i: number, change: Partial<Measurement>) =>
    onChange(value.map((m, n) => (n === i ? { ...m, ...change } : m)));
  return (
    <div className="field" data-field="capabilities">
      <span className="label">Measurements</span>
      <span className="hint">
        The names that the device uses in its messages, their units, and the lowest and highest they can be.
      </span>
      {value.map((m, i) => (
        <div className="row measure" key={i}>
          <input
            className="input"
            aria-label={`Name of measurement ${i + 1}`}
            placeholder="flow_rate"
            value={m.name}
            onChange={e => set(i, { name: e.target.value })}
          />
          <input
            className="input"
            style={{ width: "6rem" }}
            aria-label={`Unit of measurement ${i + 1}`}
            placeholder="m3/h"
            value={m.unit ?? ""}
            onChange={e => set(i, { unit: e.target.value })}
          />
          {(["min", "max"] as const).map(end => (
            <input
              key={end}
              className="input"
              type="number"
              step="any"
              style={{ width: "5rem" }}
              aria-label={`${end === "min" ? "Lowest" : "Highest"} of measurement ${i + 1}`}
              placeholder={end === "min" ? "Lowest" : "Highest"}
              disabled={m.type !== "number"}
              value={m.type === "number" ? (m[end] ?? "") : ""}
              onChange={e => set(i, { [end]: e.target.value === "" ? undefined : Number(e.target.value) })}
            />
          ))}
          <select
            className="input"
            style={{ width: "auto" }}
            aria-label={`Kind of measurement ${i + 1}`}
            value={m.type}
            onChange={e => set(i, { type: e.target.value })}
          >
            <option value="number">Number</option>
            <option value="boolean">On or off</option>
            <option value="string">Text</option>
          </select>
          <Button
            icon
            small
            look="quiet"
            aria-label={`Remove measurement ${i + 1}`}
            onClick={() => onChange(value.filter((_, n) => n !== i))}
          >
            <X size={14} />
          </Button>
        </div>
      ))}
      <div>
        <Button
          small
          onClick={() => onChange([...value, { name: "", type: "number", unit: "", access: "read" }])}
        >
          <Plus size={14} /> Add measurement
        </Button>
      </div>
    </div>
  );
}

export function EditDeviceTypeVersion() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const version = useRecord("DeviceTypeVersion", id, ["deviceType"]);
  return (
    <Loaded of={version}>
      {v => {
        const back = `/device-type/${v.deviceType}`;
        return (
          <Screen
            id="edit-device-type-version"
            title={`${v["deviceType.name"]}, version ${v.version}`}
            back={[back, String(v["deviceType.name"])]}
            narrow
          >
            <Card title="State">
              <RecordForm
                fields={[STATUS]}
                from={v}
                send="Save"
                action="update"
                back={back}
                onSend={async values => {
                  await atom.update(workspace.id, "DeviceTypeVersion", id, values);
                  await changed();
                  go(back);
                }}
              />
            </Card>
          </Screen>
        );
      }}
    </Loaded>
  );
}
