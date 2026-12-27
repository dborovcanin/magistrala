// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What one device is given: which settings, and what they are filled in with.

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { ApiError } from "../api/client";
import * as setup from "../api/setup";
import { useApp } from "../lib/app";
import { label } from "../lib/messages";
import { valuesIn } from "../lib/template";
import { Button, Dialog, Field, Problem } from "./kit";
import { type Option, Picker } from "./picker";

export function useProfile(id: string | undefined) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["profile", workspace.id, id],
    queryFn: ({ signal }) => setup.profile(workspace.id, id ?? "", { signal }),
    enabled: Boolean(id),
    retry: false,
  });
}

export interface Giving {
  /** None: it is given its own text. */
  profile?: setup.Profile;
  bindings: setup.Binding[];
  values: Record<string, unknown>;
  content?: string;
}

const text = (value: unknown) =>
  typeof value === "object" && value ? JSON.stringify(value) : String(value ?? "");

export function GivingDialog({
  title,
  act,
  of,
  bound = [],
  ready = true,
  onSend,
  onClose,
  children,
}: {
  title: string;
  act: string;
  /** What it is given now. */
  of?: setup.Enrollment;
  bound?: setup.Bound[];
  ready?: boolean;
  onSend: (giving: Giving) => Promise<unknown>;
  onClose: () => void;
  /** What else is asked for, before these. */
  children?: ReactNode;
}) {
  const { workspace } = useApp();
  const all = useQuery({
    queryKey: ["profiles", workspace.id, "choose"],
    queryFn: ({ signal }) => setup.profiles(workspace.id, { limit: 100 }, { signal }),
  });
  const [wanted, setWanted] = useState(of && (of.profile_id ?? ""));
  const [chosen, setChosen] = useState<Record<string, Option | null>>(() =>
    Object.fromEntries(
      bound.map(b => [b.slot, { id: b.resource_id, name: b.snapshot?.name ?? "The one it has now" }]),
    ),
  );
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [content, setContent] = useState(of?.content ?? "");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const own = useProfile(of?.profile_id);
  const pending = all.isPending || own.isLoading;
  const some = all.data?.items ?? [];
  // The one it has may be further down the list.
  const offered = own.data && !some.some(p => p.id === own.data.id) ? [own.data, ...some] : some;
  const known = wanted === "" || offered.some(p => p.id === wanted);
  const profileId = (known ? wanted : offered[0]?.id) ?? "";
  const profile = offered.find(p => p.id === profileId);
  const slots = (profile?.binding_slots ?? []).filter(s => s.type !== "cert");
  const names = valuesIn(profile?.content_template ?? "").filter(v => v !== "workspace");
  const filled = (name: string) => typed[name] ?? text(of?.render_context?.[name]);

  const send = async () => {
    const values: Record<string, unknown> = { ...of?.render_context, workspace: workspace.id };
    for (const name of names) {
      const now = filled(name).trim();
      if (!now) delete values[name];
      else if (now !== text(values[name])) values[name] = now;
    }
    const bindings = slots.flatMap(s => {
      const resource = chosen[s.name];
      return resource ? [{ slot: s.name, type: s.type, resource_id: resource.id }] : [];
    });
    // A certificate isn't chosen here, and stays: the service forgets what is left out.
    for (const { slot, type, resource_id } of bound)
      if (type === "cert" && profile?.binding_slots?.some(s => s.name === slot))
        bindings.push({ slot, type, resource_id });
    if (!bindings.length && slots.some(s => bound.some(b => b.slot === s.name)))
      throw new ApiError(400, "It has to keep one of its devices or channels at least.");
    await onSend({ profile, bindings, values, content: profile ? undefined : content });
    onClose();
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          send().catch(e => {
            setError(e);
            setBusy(false);
          });
        }}
      >
        {children}
        <Field label="Settings to give">
          {p => (
            <select
              {...p}
              className="input"
              value={profileId}
              disabled={pending}
              onChange={e => setWanted(e.target.value)}
            >
              {offered.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
              {/* Once it has some, it can only be given others. */}
              {!of?.profile_id && <option value="">Written for this device alone</option>}
            </select>
          )}
        </Field>
        {!profileId && !pending && (
          <Field label="What it gets" hint="It is given this text as it stands.">
            {p => (
              <textarea
                {...p}
                className="input code"
                rows={8}
                spellCheck={false}
                required
                value={content}
                onChange={e => setContent(e.target.value)}
              />
            )}
          </Field>
        )}
        {slots.map(s => (
          <Field key={s.name} label={`${label(s.name)}${s.required ? "" : " (optional)"}`}>
            {p => (
              <Picker
                {...p}
                kind={s.type === "channel" ? "channel" : "device"}
                value={chosen[s.name] ?? null}
                onChange={o => setChosen({ ...chosen, [s.name]: o })}
              />
            )}
          </Field>
        ))}
        {names.map(name => {
          const usual = text(profile?.defaults?.[name]);
          return (
            <Field
              key={name}
              label={`${label(name)}${usual ? " (optional)" : ""}`}
              hint={usual ? `${usual}, unless you write another.` : undefined}
            >
              {p => (
                <input
                  {...p}
                  className="input"
                  required={!usual}
                  value={filled(name)}
                  onChange={e => setTyped({ ...typed, [name]: e.target.value })}
                />
              )}
            </Field>
          );
        })}
        <Problem error={error ?? all.error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            look="main"
            busy={busy}
            disabled={!ready || pending || slots.some(s => s.required && !chosen[s.name])}
          >
            {act}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
