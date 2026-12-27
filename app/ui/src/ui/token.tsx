// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Making an access token, and choosing what it may do.

import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import * as atom from "../api/atom";
import { useApp } from "../lib/app";
import { type Choice, type Chosen, choiceOf, isOpen, MOST, PARTS, type Part, scopesOf } from "../lib/scopes";
import { Button, Dialog, Field, Problem, Snippet } from "./kit";
import { type Option, Picker } from "./picker";

const DAY = 86_400_000;
const ENDS: [days: string, text: string][] = [
  ["1", "In a day"],
  ["7", "In a week"],
  ["30", "In 30 days"],
  ["90", "In 90 days"],
  ["365", "In a year"],
  ["on", "On a day of your choice…"],
  ["never", "Never"],
];

/** The end of that day here. */
const endOf = (day: string) => new Date(`${day}T23:59:59`);
const dayOf = (at: number) => new Date(at).toLocaleDateString("sv");

/** The names of all that are chosen in it. */
function useNames(choice: Choice) {
  const { workspace } = useApp();
  const ids = PARTS.flatMap(p => (p.kind ? (choice[p.key]?.only ?? []).map(id => [p.model, id]) : []));
  return useQuery({
    queryKey: ["token-names", workspace.id, ids],
    queryFn: async ({ signal }) => {
      const names = new Map<string, string>();
      for (const model of new Set(ids.map(([m]) => m as "Device" | "Channel" | "Group"))) {
        const values = ids.filter(([m]) => m === model).map(([, id]) => id as string);
        const filters: atom.Filter[] = [{ field: "id", op: "in", values }];
        const { items } = await atom.list(workspace.id, model, { filters, limit: 100 }, { signal });
        for (const r of items) if (r.name) names.set(r.id, r.name);
      }
      return names;
    },
    enabled: ids.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/**
 * A new one, without `of`. With it, what that one may do is changed, or with
 * `anew` another takes its place, as when nobody has the old one any more.
 */
export function TokenDialog({
  of,
  anew,
  onDone,
  onClose,
}: {
  of?: atom.AccessToken;
  anew?: boolean;
  /** Something changed. */
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { workspace } = useApp();
  const [start] = useState(() => choiceOf(of?.scopes ?? [], workspace.id));
  const [choice, setChoice] = useState<Choice>(
    of ? start.choice : { devices: { may: ["read"], only: [] }, channels: { may: ["read"], only: [] } },
  );
  const names = useNames(start.choice);
  const [picked, setPicked] = useState(new Map<string, string>());
  const [name, setName] = useState(of?.name ?? "");
  const [description, setDescription] = useState(of?.description ?? "");
  const [ends, setEnds] = useState("30");
  const [day, setDay] = useState(() => dayOf(Date.now() + 30 * DAY));
  const [made, setMade] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const makes = !of || anew;
  const scopes = [...start.rest, ...scopesOf(choice, workspace.id)];
  const open = PARTS.find(p => isOpen(choice[p.key] ?? { may: [], only: [] }));
  const wrong = open
    ? `Choose at least one ${open.kind} under “${open.name}”.`
    : !scopes.length
      ? "Choose at least one thing it may do."
      : scopes.length > MOST
        ? "That is too much for one token. Choose fewer single ones, or make two tokens."
        : undefined;

  if (made)
    return (
      <Dialog title="Your new token" onClose={onClose}>
        <div className="stack">
          <p>
            Copy it now and keep it like a password: <b>it is shown only this once.</b>
          </p>
          <Snippet text={made} what="the token" />
          <p className="soft">A program sends it with each request, in this header:</p>
          <Snippet text={`Authorization: Bearer ${made}`} what="the header" />
          {Boolean(error) && <p>The old one may still work. Look for it in the list, and revoke it.</p>}
          <Problem error={error} />
          <div className="row end">
            <Button look="main" onClick={onClose}>
              I have copied it
            </Button>
          </div>
        </div>
      </Dialog>
    );

  const submit = async () => {
    if (wrong) return;
    setBusy(true);
    setError(undefined);
    try {
      if (!makes && of) {
        await atom.setScopes(of.credential_id, scopes);
        await onDone();
        return onClose();
      }
      const at = ends === "on" ? endOf(day) : new Date(Date.now() + Number(ends) * DAY);
      const { token } = await atom.createAccessToken({
        name: name.trim(),
        description: description.trim() || undefined,
        expires_at: ends === "never" ? undefined : at.toISOString(),
        scopes,
      });
      // It is shown first: whatever fails after this, they have it.
      setMade(token);
      if (of) await atom.revokeAccessToken(of.credential_id);
      await onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={!of ? "New access token" : anew ? `Make “${of.name}” anew` : `What “${of.name}” may do`}
      wide
      onClose={onClose}
    >
      <form
        className="form"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        {anew && <p>You get a new token, and the old one stops working at once.</p>}
        {makes && (
          <div className="two">
            <Field label="Name" hint="What will use it, such as “Nightly export”.">
              {p => (
                <input
                  {...p}
                  className="input"
                  required
                  maxLength={254}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              )}
            </Field>
            <Field
              label="It ends"
              hint={ends === "never" ? "Then revoke it yourself, once nothing uses it." : undefined}
            >
              {p => (
                <>
                  <select {...p} className="input" value={ends} onChange={e => setEnds(e.target.value)}>
                    {ENDS.map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                  {ends === "on" && (
                    <input
                      className="input"
                      type="date"
                      aria-label="The last day"
                      required
                      min={dayOf(Date.now())}
                      value={day}
                      onChange={e => setDay(e.target.value)}
                    />
                  )}
                </>
              )}
            </Field>
          </div>
        )}
        {makes && (
          <Field label="Description (optional)">
            {p => (
              <input
                {...p}
                className="input"
                maxLength={1024}
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            )}
          </Field>
        )}
        <div>
          <p className="label">What it may do in {workspace.name}</p>
          <p className="soft">Never more than you may yourself.</p>
          <div className="allow">
            {PARTS.map(part => (
              <Allow
                key={part.key}
                part={part}
                chosen={choice[part.key] ?? { may: [], only: [] }}
                nameOf={id => picked.get(id) ?? names.data?.get(id) ?? "One you can't see"}
                onPick={o => setPicked(new Map(picked).set(o.id, o.name))}
                onChange={chosen => setChoice(c => ({ ...c, [part.key]: chosen }))}
              />
            ))}
          </div>
          {start.rest.length > 0 && (
            <p className="soft">It may do more, which was chosen in another place. That stays as it is.</p>
          )}
        </div>
        {wrong && <p className="soft">{wrong}</p>}
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy} disabled={Boolean(wrong)}>
            {!of ? "Make the token" : anew ? "Make it anew" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** One kind of thing: what may be done with all of them, or with some. */
function Allow({
  part,
  chosen: { may, only, some = only.length > 0 },
  nameOf,
  onPick,
  onChange,
}: {
  part: Part;
  chosen: Chosen;
  nameOf: (id: string) => string;
  onPick: (option: Option) => void;
  onChange: (chosen: Chosen) => void;
}) {
  return (
    <fieldset aria-label={part.name}>
      <b>{part.name}</b>
      <div className="row">
        {part.may.map(([action, text]) => (
          <label className="check" key={action}>
            <input
              type="checkbox"
              checked={may.includes(action)}
              onChange={e =>
                onChange({
                  may: e.target.checked ? [...may, action] : may.filter(a => a !== action),
                  only,
                  some,
                })
              }
            />
            {text}
          </label>
        ))}
      </div>
      {part.kind && may.length > 0 && (
        <div className="stack">
          <select
            className="input"
            aria-label={`Which ${part.kind}s`}
            value={some ? "some" : "all"}
            onChange={e => onChange({ may, only: [], some: e.target.value === "some" })}
          >
            <option value="all">All {part.kind}s</option>
            <option value="some">Only some {part.kind}s</option>
          </select>
          {some && (
            <>
              <Picker
                kind={part.kind}
                aria-label={`Add a ${part.kind}`}
                value={null}
                without={only}
                placeholder={only.length ? "And another" : `Which ${part.kind}?`}
                onChange={o => {
                  if (!o) return;
                  onPick(o);
                  onChange({ may, only: [...only, o.id], some });
                }}
              />
              {only.length > 0 && (
                <div className="tags">
                  {only.map(id => (
                    <span className="badge" key={id}>
                      {nameOf(id)}
                      <button
                        type="button"
                        aria-label={`Without ${nameOf(id)}`}
                        onClick={() => onChange({ may, only: only.filter(o => o !== id), some })}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </fieldset>
  );
}
