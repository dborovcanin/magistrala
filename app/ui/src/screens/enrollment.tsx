// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// One device that may ask for its first settings: what it gets, and how it asks.

import { useQuery } from "@tanstack/react-query";
import {
  Ellipsis,
  Eye,
  EyeOff,
  FileKey,
  KeyRound,
  Pencil,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { useParams } from "react-router";
import * as setup from "../api/setup";
import { To, useApp, useChanged, useGo } from "../lib/app";
import { askForSettings, canAsk, newSecret } from "../lib/ask";
import { LANGUAGES, type Language, NEEDS, program } from "../lib/ask-code";
import { label } from "../lib/messages";
import { Asks } from "../ui/asks";
import { type Giving, GivingDialog, useProfile } from "../ui/given";
import {
  Ago,
  Button,
  Card,
  Choice,
  Confirm,
  CopyButton,
  Dialog,
  Field,
  Menu,
  Problem,
  Snippet,
  State,
  useToast,
} from "../ui/kit";
import { Loaded, Screen } from "../ui/screen";

type What = "name" | "secret" | "certificates" | "given" | "delete";

export function Enrollment() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const say = useToast();
  const go = useGo();
  const changed = useChanged();
  const [asks, setAsks] = useState<What>();
  const [error, setError] = useState<unknown>();
  const enrolled = useQuery({
    queryKey: ["enrollment", workspace.id, id],
    queryFn: ({ signal }) => setup.enrollment(workspace.id, id, { signal }),
    retry: false,
  });
  const bound = useQuery({
    queryKey: ["bindings", workspace.id, id],
    queryFn: ({ signal }) => setup.bindings(workspace.id, id, { signal }),
    retry: false,
  });
  const close = () => setAsks(undefined);
  /** For dialogs, which show themselves what went wrong. */
  const then = async (run: () => Promise<unknown>, done = "Saved") => {
    await run();
    await changed();
    say(done);
  };
  const give = async (d: setup.Enrollment, { profile, bindings, values, content }: Giving) => {
    if (profile && profile.id !== d.profile_id) await setup.assignProfile(workspace.id, id, profile.id);
    if (bindings.length) await setup.bind(workspace.id, id, bindings);
    await setup.updateEnrollment(workspace.id, id, { render_context: values, content });
  };
  return (
    <Loaded of={enrolled}>
      {d => {
        const name = d.name || d.external_id;
        const on = d.status === "enabled";
        return (
          <Screen
            id="enrollment"
            title={name}
            back={["/setup", "First settings"]}
            beside={<State of={d.status} />}
            actions={
              <>
                <Button
                  onClick={() => {
                    setError(undefined);
                    then(
                      () => setup.setEnrolled(workspace.id, id, !on),
                      on ? `${name} may no longer ask` : `${name} may ask`,
                    ).catch(setError);
                  }}
                >
                  {on ? "Stop it asking" : "Allow it to ask"}
                </Button>
                <Menu label={`More for ${name}`} button={<Ellipsis size={16} />}>
                  <button type="button" onClick={() => setAsks("name")}>
                    <Pencil size={14} /> Change the name
                  </button>
                  <button type="button" onClick={() => setAsks("secret")}>
                    <KeyRound size={14} /> Change the secret
                  </button>
                  <button type="button" onClick={() => setAsks("certificates")}>
                    <FileKey size={14} /> Certificates
                  </button>
                  <button type="button" className="danger" onClick={() => setAsks("delete")}>
                    <Trash2 size={14} /> Delete
                  </button>
                </Menu>
              </>
            }
          >
            <Problem error={error} />
            <div className="split">
              <div className="stack">
                <Gets of={d} bound={bound.data ?? []} error={bound.error} onChange={() => setAsks("given")} />
                <How of={d} />
              </div>
              <Card title="Details">
                <dl className="facts">
                  <dt>Serial</dt>
                  <dd className="mono">{d.external_id}</dd>
                  <dt>Secret</dt>
                  <dd>{d.external_key ? <Secret text={d.external_key} /> : "Can't be read"}</dd>
                  {(d.bootstrap_key_version ?? 1) > 1 && (
                    <>
                      <dt>Secret no.</dt>
                      <dd>{d.bootstrap_key_version}</dd>
                    </>
                  )}
                  <dt>Certificates</dt>
                  <dd>
                    {[d.client_cert && "its own", d.client_key && "its key", d.ca_cert && "the authority's"]
                      .filter(Boolean)
                      .join(", ") || "None"}
                  </dd>
                </dl>
              </Card>
            </div>
            {asks === "name" && (
              <Asks
                title={`Change the name of ${name}`}
                act="Save"
                fields={[{ name: "name", label: "Name", start: d.name }]}
                onClose={close}
                onSend={({ name = "" }) =>
                  then(() => setup.updateEnrollment(workspace.id, id, { name: name.trim() }))
                }
              />
            )}
            {asks === "secret" && (
              <Asks
                title={`Change the secret of ${name}`}
                act="Change it"
                about="The one it has stops working at once. Put the new one on the device before it asks again."
                fields={[
                  {
                    name: "secret",
                    label: "New secret",
                    start: newSecret(),
                    least: 10,
                    hint: "A new one was made for you. You may write your own, of at least 10 characters.",
                  },
                ]}
                onClose={close}
                onSend={({ secret = "" }) =>
                  then(() => setup.updateEnrollment(workspace.id, id, { external_key: secret }), "Changed")
                }
              />
            )}
            {asks === "certificates" && (
              <CertificatesDialog
                of={d}
                onClose={close}
                onSend={all => then(() => setup.setCertificates(workspace.id, id, all))}
              />
            )}
            {asks === "given" && (
              <GivingDialog
                title={`What ${name} gets`}
                act="Save"
                of={d}
                bound={bound.data}
                onClose={close}
                onSend={giving => then(() => give(d, giving))}
              />
            )}
            {asks === "delete" && (
              <Confirm
                title={`Delete ${name}?`}
                act="Delete"
                onClose={close}
                onAct={async () => {
                  await setup.deleteEnrollment(workspace.id, id);
                  go("/setup");
                  await changed();
                  say("Deleted");
                }}
              >
                It can no longer ask for its settings. The device itself stays.
              </Confirm>
            )}
          </Screen>
        );
      }}
    </Loaded>
  );
}

function Secret({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="row" style={{ flexWrap: "nowrap", gap: "0.25rem" }}>
      <span className="mono one-line">{shown ? text : "••••••••"}</span>
      <Button
        icon
        small
        look="quiet"
        aria-label={shown ? "Hide the secret" : "Show the secret"}
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
      </Button>
      <CopyButton text={text} what="the secret" />
    </span>
  );
}

/** What it is given, and a try at being given it. */
function Gets({
  of: d,
  bound,
  error: unread,
  onChange,
}: {
  of: setup.Enrollment;
  bound: setup.Bound[];
  error: unknown;
  onChange: () => void;
}) {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const profile = useProfile(d.profile_id);
  const [given, setGiven] = useState<setup.Given>();
  const [busy, setBusy] = useState<"copy" | "try">();
  const [error, setError] = useState<unknown>();
  const slots = profile.data?.binding_slots ?? [];
  const values = Object.entries(d.render_context ?? {}).filter(([name]) => name !== "workspace");
  const missing = slots.filter(s => s.required && !bound.some(b => b.slot === s.name));
  // The service answers only a device that may ask.
  const asDevice = d.status === "enabled" && Boolean(d.external_key) && canAsk();
  const run = async (what: "copy" | "try", act: () => Promise<unknown>) => {
    setBusy(what);
    setError(undefined);
    await act().catch(setError);
    setBusy(undefined);
  };
  const tryIt = async () => {
    setGiven(undefined);
    if (asDevice) setGiven(await askForSettings(d.external_id, d.external_key ?? ""));
    else if (d.profile_id) setGiven(await setup.preview(workspace.id, d.profile_id, d.id));
    else setGiven({ content_type: "text/plain", content: d.content ?? "" });
  };
  const newest = Math.max(...bound.map(b => Date.parse(b.updated_at ?? "") || 0));
  return (
    <Card
      title="What it gets"
      actions={
        <Button small look="quiet" onClick={onChange}>
          <Pencil size={14} /> Change
        </Button>
      }
    >
      <div className="stack">
        <Problem error={unread} />
        <dl className="facts">
          <dt>Settings</dt>
          <dd>{d.profile_id ? (profile.data?.name ?? (profile.isError ? "Gone" : "…")) : "Its own text"}</dd>
          {bound.map(b => (
            <Named key={b.slot} name={b.slot}>
              {b.type === "cert" ? (
                (b.snapshot?.name ?? "A certificate")
              ) : (
                <To to={`/${b.type}/${b.resource_id}`}>{b.snapshot?.name ?? `A ${b.type}`}</To>
              )}
            </Named>
          ))}
          {values.map(([name, value]) => (
            <Named key={name} name={name}>
              {typeof value === "object" ? JSON.stringify(value) : String(value)}
            </Named>
          ))}
        </dl>
        {missing.length > 0 && (
          <div className="note warn">
            <TriangleAlert size={16} />
            <span>
              It gets nothing until you choose its{" "}
              {missing.map(s => label(s.name).toLowerCase()).join(" and ")}.
            </span>
          </div>
        )}
        {bound.length > 0 && slots.length > 0 && (
          <div className="row">
            <span className="soft grow">
              Names and topics were copied {newest > 0 ? <Ago at={newest} /> : "when they were chosen"}. Copy
              them again after you rename a device or channel.
            </span>
            <Button
              small
              busy={busy === "copy"}
              onClick={() =>
                run("copy", async () => {
                  await setup.refreshBindings(workspace.id, d.id);
                  await changed();
                  say("Copied again");
                })
              }
            >
              <RefreshCw size={14} /> Copy again
            </Button>
          </div>
        )}
        <Problem error={error} />
        <div className="row">
          <Button busy={busy === "try"} onClick={() => run("try", tryIt)}>
            {asDevice ? "Ask as the device" : "See what it would get"}
          </Button>
          {given && (
            <span className="soft">
              {given.content_type}
              {given.client_cert || given.client_key || given.ca_cert ? ", with its certificates" : ""}
            </span>
          )}
        </div>
        {given && <Snippet long text={tidy(given)} what="what it gets" />}
      </div>
    </Card>
  );
}

function Named({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt>{label(name)}</dt>
      <dd>{children}</dd>
    </>
  );
}

function tidy({ content, content_type }: setup.Given): string {
  if (content_type !== "application/json") return content;
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

function How({ of: d }: { of: setup.Enrollment }) {
  const [language, setLanguage] = useState<Language>("python");
  const steps = (["challenges", "configurations"] as const).map(
    step => `POST ${location.origin}${setup.deviceAsks(d.external_id, step)}`,
  );
  return (
    <Card title="How it asks">
      <div className="stack">
        <p>
          The device never sends its secret. It asks the first address for a challenge, answers it at the
          second, and gets its settings encrypted.
        </p>
        <Snippet what="the addresses" text={steps.join("\n")} />
        <div className="row">
          <h3 className="grow">A program that does it</h3>
          <Choice label="Language" value={language} options={LANGUAGES} onChange={setLanguage} />
        </div>
        <p className="soft">
          {NEEDS[language]} It reads the secret from <code>BOOTSTRAP_SECRET</code>.
        </p>
        <Snippet long text={program(language, location.origin, d.external_id)} what="the program" />
      </div>
    </Card>
  );
}

function CertificatesDialog({
  of: d,
  onSend,
  onClose,
}: {
  of: setup.Enrollment;
  onSend: (all: setup.Certificates) => Promise<unknown>;
  onClose: () => void;
}) {
  const [all, setAll] = useState<Required<setup.Certificates>>({
    client_cert: d.client_cert ?? "",
    client_key: d.client_key ?? "",
    ca_cert: d.ca_cert ?? "",
  });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const fields: [keyof setup.Certificates, string][] = [
    ["client_cert", "Its certificate (optional)"],
    ["client_key", "The key of its certificate (optional)"],
    ["ca_cert", "The authority's certificate (optional)"],
  ];
  return (
    <Dialog wide title="Certificates" onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          try {
            await onSend(all);
            onClose();
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
        <p>The device gets them along with its settings, to connect over TLS.</p>
        {fields.map(([name, title]) => (
          <Field key={name} label={title}>
            {p => (
              <textarea
                {...p}
                className="input code"
                rows={4}
                spellCheck={false}
                placeholder="-----BEGIN"
                value={all[name]}
                onChange={e => setAll({ ...all, [name]: e.target.value })}
              />
            )}
          </Field>
        ))}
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
