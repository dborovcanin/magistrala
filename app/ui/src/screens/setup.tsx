// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// How new devices get their first settings: a device that knows only its
// serial and a secret asks once, and is given everything else.

import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api/client";
import * as setup from "../api/setup";
import { useApp, useChanged } from "../lib/app";
import { slotsIn } from "../lib/template";
import { Button, Card, Confirm, Dialog, Empty, Field, Problem, Snippet, State, useToast } from "../ui/kit";
import { type Option, Picker } from "../ui/picker";
import { Screen } from "../ui/screen";
import { FLEET } from "./devices";

const TEMPLATE = `{
  "device": "{{ .Bindings.device.ID }}",
  "topic": "m/{{ .Vars.workspace }}/c/{{ .Bindings.channel.ID }}"
}`;

export function Setup() {
  const { workspace } = useApp();
  const changed = useChanged();
  const [open, setOpen] = useState<"profile" | "enroll" | setup.Profile>();
  const [gone, setGone] = useState<{ title: string; text: string; act: () => Promise<unknown> }>();
  const [error, setError] = useState<unknown>();
  const profiles = useQuery({
    queryKey: ["profiles", workspace.id],
    queryFn: ({ signal }) => setup.profiles(workspace.id, { signal }),
    retry: false,
  });
  const enrolled = useQuery({
    queryKey: ["enrollments", workspace.id],
    queryFn: ({ signal }) => setup.enrollments(workspace.id, { signal }),
    retry: false,
  });
  const failed = profiles.error ?? enrolled.error;
  const away = failed instanceof ApiError && failed.status >= 500;
  const all = profiles.data?.profiles ?? [];
  const devices = enrolled.data?.configs ?? [];
  return (
    <Screen
      id="setup"
      title="First settings"
      sections={FLEET}
      actions={
        !failed && (
          <Button
            look="main"
            disabled={!all.length}
            title={all.length ? undefined : "Write the settings first"}
            onClick={() => setOpen("enroll")}
          >
            <Plus size={15} /> Expect a device
          </Button>
        )
      }
    >
      <p className="soft">
        A new device that knows only its serial and a secret asks for its settings once, over HTTP, and gets
        its key, its channel and whatever else you write here.
      </p>
      {away ? (
        <div className="card">
          <Empty title="Not running here">
            <p>The bootstrap service gives devices their first settings, and it isn't answering.</p>
          </Empty>
        </div>
      ) : (
        <>
          <Problem error={error ?? failed} />
          <Card title="Devices that may ask" bare>
            {devices.length ? (
              <div className="table">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Serial</th>
                      <th className="extra">Settings</th>
                      <th>State</th>
                      <th>
                        <span className="gone">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map(d => (
                      <tr key={d.id}>
                        <td>{d.name}</td>
                        <td className="mono">{d.external_id}</td>
                        <td className="extra">{all.find(p => p.id === d.profile_id)?.name}</td>
                        <td>
                          <State of={d.status} />
                        </td>
                        <td className="right" style={{ whiteSpace: "nowrap" }}>
                          <Button
                            small
                            look="quiet"
                            onClick={() => {
                              setError(undefined);
                              setup
                                .setEnrolled(workspace.id, d.id, d.status !== "enabled")
                                .then(changed)
                                .catch(setError);
                            }}
                          >
                            {d.status === "enabled" ? "Stop" : "Allow"}
                          </Button>
                          <Button
                            small
                            icon
                            look="quiet"
                            aria-label={`Delete ${d.name}`}
                            onClick={() =>
                              setGone({
                                title: `Delete ${d.name || d.external_id}?`,
                                text: "It can no longer ask for its settings. The device itself stays.",
                                act: () => setup.deleteEnrollment(workspace.id, d.id),
                              })
                            }
                          >
                            <Trash2 size={14} />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty tight title={enrolled.isPending ? "Looking…" : "No device is expected."} />
            )}
          </Card>
          <Card
            title="Settings to give"
            bare
            actions={
              <Button small look="quiet" onClick={() => setOpen("profile")}>
                <Plus size={14} /> Write settings
              </Button>
            }
          >
            {all.length ? (
              <ul className="items">
                {all.map(p => (
                  <li key={p.id}>
                    <span className="cut">
                      <b>{p.name}</b> <span className="soft">{p.description}</span>
                    </span>
                    <Button small look="quiet" onClick={() => setOpen(p)}>
                      Edit
                    </Button>
                    <Button
                      small
                      icon
                      look="quiet"
                      aria-label={`Delete ${p.name}`}
                      onClick={() =>
                        setGone({
                          title: `Delete ${p.name}?`,
                          text: "Devices that would get these settings get none until you choose others.",
                          act: () => setup.deleteProfile(workspace.id, p.id),
                        })
                      }
                    >
                      <Trash2 size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                tight
                title={
                  profiles.isPending ? "Looking…" : "Nothing yet. Write what a new device should be given."
                }
              />
            )}
          </Card>
        </>
      )}
      {(open === "profile" || typeof open === "object") && (
        <ProfileDialog of={typeof open === "object" ? open : undefined} onClose={() => setOpen(undefined)} />
      )}
      {open === "enroll" && <EnrollDialog profiles={all} onClose={() => setOpen(undefined)} />}
      {gone && (
        <Confirm
          title={gone.title}
          act="Delete"
          onClose={() => setGone(undefined)}
          onAct={() => gone.act().then(changed)}
        >
          {gone.text}
        </Confirm>
      )}
    </Screen>
  );
}

function ProfileDialog({ of, onClose }: { of?: setup.Profile; onClose: () => void }) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [name, setName] = useState(of?.name ?? "");
  const [template, setTemplate] = useState(of?.content_template ?? TEMPLATE);
  const [kinds, setKinds] = useState<Record<string, setup.Slot["type"]>>(
    Object.fromEntries((of?.binding_slots ?? []).map(s => [s.name, s.type])),
  );
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const slots = slotsIn(template);
  const kindOf = (slot: string) => kinds[slot] ?? (/channel/i.test(slot) ? "channel" : "device");
  return (
    <Dialog wide title={of ? `Edit ${of.name}` : "Write settings"} onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          const profile = {
            name: name.trim(),
            content_format: "go-template" as const,
            content_type: "application/json",
            content_template: template,
            binding_slots: slots.map(slot => ({ name: slot, type: kindOf(slot), required: true })),
          };
          try {
            await (of
              ? setup.updateProfile(workspace.id, of.id, profile)
              : setup.createProfile(workspace.id, profile));
            await changed();
            say("Saved");
            onClose();
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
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
        <Field
          label="What the device gets"
          hint="Write {{ .Bindings.name.ID }} where a device or channel goes that you choose for each device, and {{ .Vars.workspace }} for this workspace."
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
              <div className="row" key={slot}>
                <code className="grow">{slot}</code>
                <select
                  className="input"
                  style={{ width: "auto" }}
                  aria-label={`What ${slot} is`}
                  value={kindOf(slot)}
                  onChange={e => setKinds({ ...kinds, [slot]: e.target.value as setup.Slot["type"] })}
                >
                  <option value="device">A device</option>
                  <option value="channel">A channel</option>
                </select>
              </div>
            ))}
          </div>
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

const secretFor = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(
    /[+/=]/g,
    c => ({ "+": "-", "/": "_" })[c] ?? "",
  );

function EnrollDialog({ profiles, onClose }: { profiles: setup.Profile[]; onClose: () => void }) {
  const { workspace } = useApp();
  const changed = useChanged();
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [secret] = useState(secretFor);
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "");
  const [chosen, setChosen] = useState<Record<string, Option | null>>({});
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const profile = profiles.find(p => p.id === profileId);
  const slots = profile?.binding_slots ?? [];
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    let made: string | undefined;
    try {
      made = await setup.enroll(workspace.id, {
        name: name.trim(),
        external_id: serial.trim(),
        external_key: secret,
        profile_id: profileId,
        render_context: { workspace: workspace.id },
      });
      const bindings = slots.flatMap(s =>
        chosen[s.name] ? [{ slot: s.name, type: s.type, resource_id: chosen[s.name]?.id ?? "" }] : [],
      );
      if (bindings.length) await setup.bind(workspace.id, made, bindings);
      await setup.setEnrolled(workspace.id, made, true);
      setDone(true);
      await changed();
    } catch (e) {
      // Without its device or channel it would be given nothing useful.
      if (made) await setup.deleteEnrollment(workspace.id, made).catch(() => {});
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <Dialog wide title={`${name} may ask`} onClose={onClose}>
        <p>Put the serial and this secret on the device. The secret isn't shown again.</p>
        <Snippet text={secret} what="the secret" />
        <p>
          The device never sends the secret. It asks the first address for a challenge, answers it at the
          second, and gets its settings encrypted:
        </p>
        <Snippet
          what="the addresses"
          text={["challenges", "configurations"]
            .map(
              step =>
                `POST ${location.origin}/bootstrap/devices/bootstrap/${step}/${encodeURIComponent(serial.trim())}`,
            )
            .join("\n")}
        />
        <p>
          <a
            href="https://github.com/absmach/magistrala/blob/main/bootstrap/README.md#device-bootstrap-flow"
            target="_blank"
            rel="noreferrer"
          >
            How to compute the answer
          </a>
        </p>
        <div className="row end">
          <Button look="main" onClick={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title="Expect a device" onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Name">
          {p => (
            <input {...p} className="input" required value={name} onChange={e => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Serial" hint="What the device says it is when it asks.">
          {p => (
            <input
              {...p}
              className="input mono"
              required
              value={serial}
              onChange={e => setSerial(e.target.value)}
            />
          )}
        </Field>
        <Field label="Settings to give">
          {p => (
            <select {...p} className="input" value={profileId} onChange={e => setProfileId(e.target.value)}>
              {profiles.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {slots.map(s =>
          s.type === "cert" ? null : (
            <Field key={s.name} label={`Its ${s.name}`}>
              {p => (
                <Picker
                  {...p}
                  kind={s.type === "channel" ? "channel" : "device"}
                  value={chosen[s.name] ?? null}
                  onChange={o => setChosen({ ...chosen, [s.name]: o })}
                />
              )}
            </Field>
          ),
        )}
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            look="main"
            busy={busy}
            disabled={slots.some(s => s.required && s.type !== "cert" && !chosen[s.name])}
          >
            Allow it to ask
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
