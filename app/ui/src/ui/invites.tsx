// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Who was invited to the workspace by email, and what came of it.

import { useState } from "react";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import { useApp, useChanged, useOffsets } from "../lib/app";
import { roleName } from "../lib/roles";
import { Ago, Button, Choice, Empty, Problem, useToast } from "./kit";
import { useEnd } from "./list";

const STATES: [state: atom.InvitationState, name: string, none: string][] = [
  ["pending", "Waiting", "Nobody is waited for"],
  ["accepted", "Joined", "Nobody joined by an invitation yet"],
  ["rejected", "Declined", "Nobody declined"],
  ["revoked", "Taken back", "None was taken back"],
];

/** When it came to be what it is now. */
const since = (i: atom.Invitation) =>
  Date.parse(i.accepted_at ?? i.rejected_at ?? i.revoked_at ?? i.created_at);

export function useInvites(state: atom.InvitationState) {
  const { workspace } = useApp();
  return useOffsets(["invitations", workspace.id, state], (offset, options) =>
    atom.invitations(workspace.id, state, offset, options),
  );
}

export function Invites() {
  const { workspace } = useApp();
  const say = useToast();
  const changed = useChanged();
  const [state, setState] = useState<atom.InvitationState>("pending");
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<unknown>();
  const invites = useInvites(state);
  const end = useEnd(invites);
  const items = invites.data?.pages.flatMap(p => p.items) ?? [];
  const total = invites.data?.pages.at(-1)?.total ?? 0;
  const act = async (i: atom.Invitation, what: string, run: () => Promise<unknown>, done: string) => {
    setBusy(what + i.id);
    setError(undefined);
    try {
      await run();
      say(done);
    } catch (e) {
      const unsent = what === "again" && e instanceof ApiError && e.status >= 500;
      setError(unsent ? new ApiError(400, "The email could not go out. Try it again later.") : e);
    }
    // Atom keeps an invitation whose email could not go out.
    await changed();
    setBusy(undefined);
  };
  return (
    <>
      <div className="row">
        <Choice
          label="Which invitations"
          value={state}
          options={STATES.map(([key, name]) => [key, name])}
          onChange={setState}
        />
      </div>
      <Problem error={error ?? invites.error} />
      <div className="card">
        {invites.isPending ? (
          <div className="in">
            <span className="wait" />
          </div>
        ) : items.length ? (
          <ul className="items">
            {items.map(i => {
              const { invitee_email: email } = i;
              return (
                <li key={i.id}>
                  <span className="grow cut">{email ?? i.invitee_name ?? "Somebody"}</span>
                  <span className="soft">
                    {roleName(i.roles)}, <Ago at={since(i)} />
                  </span>
                  {state === "pending" && (
                    <Button
                      small
                      look="quiet"
                      busy={busy === `back${i.id}`}
                      disabled={Boolean(busy)}
                      onClick={() => act(i, "back", () => atom.uninvite(workspace.id, i.id), "Taken back")}
                    >
                      Take back
                    </Button>
                  )}
                  {state !== "accepted" && email && (
                    <Button
                      small
                      busy={busy === `again${i.id}`}
                      disabled={Boolean(busy)}
                      onClick={() =>
                        act(
                          i,
                          "again",
                          () => atom.invite(workspace.id, email, i.roles),
                          `Another email is on its way to ${email}`,
                        )
                      }
                    >
                      {state === "pending" ? "Send again" : "Invite again"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          !invites.error && <Empty title={STATES.find(([key]) => key === state)?.[2] ?? "None"} tight />
        )}
        {items.length > 0 && (
          <div className="more" ref={end}>
            <span className="num">
              {items.length < total ? `${items.length} of ${total.toLocaleString()}` : `${total} in all`}
            </span>
            {invites.isFetchingNextPage && <span>Loading more…</span>}
          </div>
        )}
      </div>
    </>
  );
}
