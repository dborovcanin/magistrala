// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Who a record is shared with, and as what.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Share2, Users, X } from "lucide-react";
import { useState } from "react";
import * as atom from "../api/atom";
import { useApp, useChanged } from "../lib/app";
import { Button, Choice, Dialog, Empty, Problem } from "./kit";
import { type Option, Picker } from "./picker";

type Way = [template: string, name: string, means: string];

/** The ways to share each kind of record, in plain words. The first is what is offered first. */
const WAYS: Partial<Record<atom.Model, Way[]>> = {
  Device: [
    ["viewer", "Can view", "Sees the device and its messages"],
    ["technician", "Can service", "Also changes its settings, but doesn't see its messages"],
    ["manager", "Can manage", "Sees it, its messages, and changes it"],
  ],
  Channel: [
    ["viewer", "Can view", "Sees the channel and its messages"],
    ["subscriber", "Can listen", "Follows what is sent on it, as it is sent"],
    ["publisher", "Can send", "Sends messages to it"],
    ["manager", "Can manage", "All of these, and changes the channel"],
  ],
  Group: [
    ["viewer", "Can view", "Sees everything in the group, and its messages"],
    ["technician", "Can service", "Sees the devices in it and changes their settings, without messages"],
    ["manager", "Can manage", "Sees and changes everything in it"],
  ],
  Rule: [
    ["rule_viewer", "Can view", "Sees the rule"],
    ["alarm_handler", "Can handle alarms", "Sees the rule and takes care of its alarms"],
    ["rule_editor", "Can edit", "Sees and changes the rule"],
  ],
  Report: [
    ["report_viewer", "Can view", "Sees the report"],
    ["report_editor", "Can edit", "Sees and changes the report"],
  ],
  Dashboard: [
    ["dashboard_viewer", "Can view", "Opens the dashboard"],
    ["dashboard_editor", "Can edit", "Opens and changes the dashboard"],
  ],
};

export function ShareButton({ model, id, name }: { model: atom.Model; id: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-action="share" onClick={() => setOpen(true)}>
        <Share2 size={15} /> Share
      </Button>
      {open && <Sharing model={model} id={id} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sharing({
  model,
  id,
  name,
  onClose,
}: {
  model: atom.Model;
  id: string;
  name: string;
  onClose: () => void;
}) {
  const { workspace, is } = useApp();
  const changed = useChanged();
  const ways = WAYS[model] ?? [];
  const [who, setWho] = useState<"person" | "team">("person");
  const [chosen, setChosen] = useState<Option | null>(null);
  const [way, setWay] = useState(ways[0]?.[0] ?? "");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const shares = useQuery({
    queryKey: ["grants", workspace.id, model, id],
    queryFn: ({ signal }) => atom.grants(workspace.id, model, id, { signal }),
  });
  const items = shares.data?.items ?? [];
  const people = [...new Set(items.flatMap(g => g.principal_id ?? []))].sort();
  const teams = [...new Set(items.flatMap(g => g.group_id ?? []))].sort();
  const names = useQuery({
    queryKey: ["names", workspace.id, "holders", people, teams],
    queryFn: ({ signal }) => atom.names(workspace.id, people, teams, { signal }),
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
  });
  const run = async (act: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await act();
      await changed();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const nameOf = (g: atom.Grant) =>
    names.data?.get(g.principal_id ?? g.group_id ?? "") ??
    (names.isPending ? "…" : g.principal_id ? "Somebody" : "A team");
  return (
    <Dialog title={`Share ${name}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={async e => {
          e.preventDefault();
          if (!chosen) return;
          const to = who === "person" ? { person: chosen.id } : { team: chosen.id };
          if (await run(() => atom.share(workspace.id, model, id, way, to))) setChosen(null);
        }}
      >
        <div className="row">
          {is("operator") && (
            <Choice
              label="With whom"
              value={who}
              options={[
                ["person", "Person"],
                ["team", "Team"],
              ]}
              onChange={w => {
                setWho(w);
                setChosen(null);
              }}
            />
          )}
          <div className="grow" style={{ minWidth: "10rem" }}>
            <Picker
              kind={who}
              aria-label={`Find a ${who}`}
              placeholder={`Find a ${who}`}
              value={chosen}
              onChange={setChosen}
            />
          </div>
          <select
            className="input"
            style={{ width: "auto" }}
            aria-label="As what"
            value={way}
            onChange={e => setWay(e.target.value)}
          >
            {ways.map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
          <Button type="submit" look="main" disabled={!chosen} busy={busy}>
            Share
          </Button>
        </div>
        <p className="soft">{ways.find(([key]) => key === way)?.[2]}.</p>
      </form>
      <Problem error={error ?? shares.error} />
      {items.length ? (
        <ul className="items card">
          {items.map(g => (
            <li key={g.id}>
              {g.group_id && <Users size={14} aria-label="Team" />}
              <span className="cut">{nameOf(g)}</span>
              <span className="soft">{ways.find(([key]) => key === g.grant)?.[1] ?? "Has access"}</span>
              <Button
                small
                icon
                look="quiet"
                aria-label={`Stop sharing with ${nameOf(g)}`}
                title="Stop sharing"
                onClick={() => run(() => atom.unshare(workspace.id, g.id))}
              >
                <X size={14} />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        !shares.isPending && <Empty tight title="Only people with a role in the workspace see it now." />
      )}
    </Dialog>
  );
}
