// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Making a workspace: the first thing in a new installation, and later from
// the list of workspaces.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import * as atom from "../api/atom";
import { Door } from "../ui/door";
import { Invited, useInvited } from "../ui/invited";
import { Button, Dialog, Empty, Field, Problem, useToast } from "../ui/kit";
import { TYPES } from "./start-types";

export function useMayCreateWorkspace(enabled = true) {
  return useQuery({
    queryKey: ["may-create-workspace"],
    queryFn: ({ signal }) => atom.mayCreateWorkspace({ signal }),
    enabled,
    staleTime: 5 * 60_000,
  }).data;
}

export function WorkspaceForm({ onMade }: { onMade: (id: string) => void }) {
  const client = useQueryClient();
  const say = useToast();
  const [name, setName] = useState("");
  const [types, setTypes] = useState(true);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
          const { id } = await atom.createWorkspace(name.trim());
          const session = await atom.session();
          if (session.session) await atom.addMember(id, session.session.entityId, ["admin"]);
          // They can be made by hand too: the workspace is there without them.
          if (types) await addTypes(id).catch(() => say("The device types could not all be added", true));
          await client.invalidateQueries({ queryKey: ["workspaces"] });
          onMade(id);
        } catch (e) {
          setError(e);
          setBusy(false);
        }
      }}
    >
      <Field label="Name" hint="Such as your company, or a customer that must be kept apart from others.">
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
      <label className="check">
        <input type="checkbox" checked={types} onChange={e => setTypes(e.target.checked)} />
        <span>
          Add some device types
          <span className="soft" style={{ display: "block" }}>
            {TYPES.map(t => t.name).join(", ")}
          </span>
        </span>
      </label>
      <Problem error={error} />
      <div className="row">
        <Button type="submit" look="main" busy={busy}>
          Create workspace
        </Button>
      </div>
    </form>
  );
}

const addTypes = (workspace: string) =>
  Promise.all(
    TYPES.map(async ({ capabilities, ...type }) => {
      const { id } = await atom.create(workspace, "DeviceType", type);
      await atom.create(workspace, "DeviceTypeVersion", { deviceType: id, version: 1, capabilities });
    }),
  );

export function NewWorkspace({ onMade, onClose }: { onMade: (id: string) => void; onClose: () => void }) {
  return (
    <Dialog title="New workspace" onClose={onClose}>
      <WorkspaceForm onMade={onMade} />
    </Dialog>
  );
}

/** Signed in, and in no workspace. */
export function Nowhere({ onMade, onSignOut }: { onMade: (id: string) => void; onSignOut: () => void }) {
  const may = useMayCreateWorkspace();
  const invited = useInvited().data ?? [];
  return (
    <Door id="none" title="Start" heading={may && !invited.length ? "Make your first workspace" : ""}>
      {invited.length > 0 && (
        <>
          <h1>You are invited</h1>
          <Invited of={invited} onIn={onMade} />
          {may && <h1>Or make a workspace of your own</h1>}
        </>
      )}
      {may ? (
        <WorkspaceForm onMade={onMade} />
      ) : (
        may === false &&
        !invited.length && (
          <Empty title="You are in no workspace yet">
            <p>Ask an admin to add you, then load this page again.</p>
          </Empty>
        )
      )}
      <p style={{ marginTop: "1rem" }}>
        <Button look="quiet" small onClick={onSignOut}>
          Sign out
        </Button>
      </p>
    </Door>
  );
}
