// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Choosing a record by its name.

import { useQuery } from "@tanstack/react-query";
import { useCallback, useId, useState } from "react";
import * as atom from "../api/atom";
import { useApp } from "../lib/app";
import { useAway } from "./kit";
import { usePaused } from "./list";

export interface Option {
  id: string;
  name: string;
  about?: string;
}

type Find = (tenant: string, search: string, signal: AbortSignal) => Promise<Option[]>;

const records =
  (model: "Device" | "Channel" | "Group" | "Team" | "DeviceType", filters?: atom.Filter[]): Find =>
  async (tenant, search, signal) => {
    const page = await atom.list(
      tenant,
      model,
      { search, filters, sort: { field: "name" }, limit: 20 },
      { signal },
    );
    return page.items.map(r => {
      const about = "external_id" in r ? r.external_id : "route" in r ? r.route : undefined;
      return { id: r.id, name: r.name ?? "Unnamed", about: about ? String(about) : undefined };
    });
  };

const FIND = {
  device: records("Device"),
  gateway: records("Device", [{ field: "isGateway", op: "eq", value: true }]),
  behind: records("Device", [{ field: "isGateway", op: "eq", value: false }]),
  channel: records("Channel"),
  group: records("Group"),
  team: records("Team"),
  type: records("DeviceType"),
  person: (tenant: string, search: string, signal: AbortSignal) => atom.people(tenant, search, { signal }),
};

export type Kind = keyof typeof FIND;

/** A box to type a part of a name in, with what matches below it. */
export function Picker({
  kind,
  value,
  onChange,
  without = [],
  placeholder = "Type to find",
  ...input
}: {
  kind: Kind;
  value: Option | null;
  onChange: (value: Option | null) => void;
  /** Ids not to offer. */
  without?: string[];
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const { workspace } = useApp();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const search = usePaused(text.trim());
  const listId = useId();
  const close = useCallback(() => setOpen(false), []);
  // What the arrows lead to stays in sight.
  const chosen = useCallback((e: HTMLElement | null) => e?.scrollIntoView({ block: "nearest" }), []);
  const ref = useAway(open, close);
  const found = useQuery({
    queryKey: ["find", workspace.id, kind, search],
    queryFn: ({ signal }) => (FIND[kind] as Find)(workspace.id, search, signal),
    enabled: open,
  });
  const options = (found.data ?? []).filter(o => !without.includes(o.id));
  const pick = (option: Option | undefined) => {
    if (!option) return;
    onChange(option);
    setText("");
    setOpen(false);
  };
  return (
    <div className="pop" ref={ref}>
      <input
        {...input}
        className="input"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && options[at] ? `${listId}-${at}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={open ? text : (value?.name ?? "")}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={e => {
          setText(e.target.value);
          setOpen(true);
          setAt(0);
          if (!e.target.value) onChange(null);
        }}
        onKeyDown={e => {
          if (e.key === "ArrowDown") setAt(Math.min(at + 1, options.length - 1));
          else if (e.key === "ArrowUp") setAt(Math.max(at - 1, 0));
          else if (e.key === "Enter" && open) {
            e.preventDefault();
            return pick(options[at]);
          } else if (e.key === "Tab") return setOpen(false);
          else return;
          e.preventDefault();
          setOpen(true);
        }}
      />
      {open && (
        <div className="menu-list full" role="listbox" id={listId}>
          {options.map((o, i) => (
            <button
              key={o.id}
              id={`${listId}-${i}`}
              ref={i === at ? chosen : undefined}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              onClick={() => pick(o)}
            >
              <span className="grow">{o.name}</span>
              {o.about && <span className="soft">{o.about}</span>}
            </button>
          ))}
          {!options.length && (
            <div className="none">
              {found.isPending ? "Looking…" : found.error ? "Could not look" : "Nothing found"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
