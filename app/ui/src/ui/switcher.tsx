// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Which workspace is open, and the way to another.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useState } from "react";
import * as atom from "../api/atom";
import { useApp } from "../lib/app";
import { Menu, Problem } from "./kit";
import { usePaused } from "./list";

/** With more than these, they are found by name. */
const FEW = 8;

export function Switcher({ onSwitch, onNew }: { onSwitch: (id: string) => void; onNew?: () => void }) {
  const { workspace, workspaces } = useApp();
  if (workspaces.length < 2 && !onNew)
    return (
      <div className="switcher">
        <span className="cut">{workspace.name}</span>
      </div>
    );
  return (
    <Menu
      label="Workspace"
      side="full"
      look="switcher"
      button={
        <>
          <span className="cut">{workspace.name}</span> <ChevronsUpDown size={16} />
        </>
      }
    >
      <Others onSwitch={onSwitch} onNew={onNew} />
    </Menu>
  );
}

function Others({ onSwitch, onNew }: { onSwitch: (id: string) => void; onNew?: () => void }) {
  const { me, workspace, workspaces, inAll } = useApp();
  const [text, setText] = useState("");
  const wanted = usePaused(text.trim());
  const found = useQuery({
    queryKey: ["workspaces", me, "named", wanted],
    queryFn: ({ signal }) => atom.workspaces({ q: wanted }, { signal }),
    enabled: Boolean(wanted),
    placeholderData: keepPreviousData,
  });
  const shown = wanted ? (found.data?.items ?? []) : workspaces;
  return (
    <>
      {inAll > FEW && (
        <input
          className="input"
          type="search"
          aria-label="Find a workspace"
          placeholder="Find a workspace"
          // biome-ignore lint/a11y/noAutofocus: they opened the list to find one
          autoFocus
          value={text}
          onChange={e => setText(e.target.value)}
          onClick={e => e.stopPropagation()}
        />
      )}
      <Problem error={wanted && found.error} />
      {shown.map(w => (
        <button type="button" key={w.id} aria-current={w.id === workspace.id} onClick={() => onSwitch(w.id)}>
          <span className="grow">{w.name}</span>
          {w.id === workspace.id && <Check size={14} />}
        </button>
      ))}
      {wanted && found.data?.items.length === 0 && <p className="none">None is called that</p>}
      {!wanted && inAll > workspaces.length && (
        <p className="none">{(inAll - workspaces.length).toLocaleString()} more. Find them by name.</p>
      )}
      {onNew && (
        <button type="button" onClick={onNew}>
          <Plus size={14} /> New workspace
        </button>
      )}
    </>
  );
}
