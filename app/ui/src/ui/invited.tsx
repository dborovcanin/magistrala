// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The workspaces that somebody is invited to and has not answered.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import * as atom from "../api/atom";
import { roleName } from "../lib/roles";
import { Ago, Button, Problem } from "./kit";

export function useInvited() {
  return useQuery({
    queryKey: ["my-invitations"],
    queryFn: async ({ signal }) => {
      const { items } = await atom.myInvitations({ signal });
      // Who isn't in it yet may not be told its name.
      const names = await Promise.all(
        items.map(i =>
          atom
            .workspace(i.tenant_id, { signal })
            .then(w => w.name)
            .catch(() => undefined),
        ),
      );
      return items.map((i, n) => ({ ...i, workspace: names[n] }));
    },
    staleTime: 60_000,
  });
}

export function Invited({
  of,
  onIn,
}: {
  of: (atom.Invitation & { workspace?: string })[];
  /** They are in it now. */
  onIn: (workspace: string) => unknown;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<unknown>();
  const answer = async (i: atom.Invitation, said: "accept" | "reject") => {
    setBusy(`${said}${i.id}`);
    setError(undefined);
    try {
      await atom.answerInvitation(i.tenant_id, said);
      await client.invalidateQueries({ queryKey: ["my-invitations"] });
      if (said === "accept") await onIn(i.tenant_id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(undefined);
    }
  };
  return (
    <>
      <Problem error={error} />
      <ul className="items">
        {of.map(i => (
          <li key={i.id}>
            <span className="grow">
              <b>{i.workspace ?? "A workspace"}</b>{" "}
              <span className="soft">
                as {roleName(i.roles).toLowerCase()}, <Ago at={Date.parse(i.created_at)} />
              </span>
            </span>
            <Button
              small
              look="quiet"
              busy={busy === `reject${i.id}`}
              disabled={Boolean(busy)}
              onClick={() => answer(i, "reject")}
            >
              Decline
            </Button>
            <Button
              small
              look="main"
              busy={busy === `accept${i.id}`}
              disabled={Boolean(busy)}
              onClick={() => answer(i, "accept")}
            >
              Join
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
