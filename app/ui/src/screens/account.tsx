// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What the links in Atom's emails open. The addresses are in docker/.env:
// ATOM_PASSWORD_RESET_REDIRECT, ATOM_EMAIL_VERIFICATION_REDIRECT and
// ATOM_INVITATION_REDIRECT.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { AccountForm } from "../ui/account-form";
import { Door } from "../ui/door";
import { Button, buttonClass, Empty, Problem } from "../ui/kit";

const useToken = () => useSearchParams()[0].get("token") ?? "";

const Home = ({ children }: { children: string }) => (
  <a className={buttonClass({ look: "main" })} href="/">
    {children}
  </a>
);

export function ResetPassword() {
  const token = useToken();
  const [done, setDone] = useState(false);
  return (
    <Door id="reset-password" title="Choose a new password">
      {done ? (
        <Empty title="Your password is changed">
          <Home>Sign in</Home>
        </Empty>
      ) : (
        <>
          <p className="lead">Choose a new password. You are signed out everywhere else.</p>
          <AccountForm
            asks={["new-password"]}
            act="Change the password"
            onSubmit={async ({ password }) => {
              await atom.resetPassword(token, password);
              setDone(true);
            }}
          />
        </>
      )}
    </Door>
  );
}

export function VerifyEmail() {
  const token = useToken();
  // The link holds once, so it is asked once.
  const verified = useQuery({
    queryKey: ["verify-email", token],
    queryFn: () => atom.verifyEmail(token),
    staleTime: Infinity,
    retry: false,
  });
  return (
    <Door id="verify-email" title="Confirm your email">
      {verified.isPending ? (
        <span className="wait" />
      ) : verified.error ? (
        <>
          <Problem error={verified.error} />
          <p className="ways">
            <Home>Go to Magistrala</Home>
          </p>
        </>
      ) : (
        <Empty title="Your email is confirmed">
          <Home>Go on</Home>
        </Empty>
      )}
    </Door>
  );
}

export function AcceptInvitation({ onIn }: { onIn: (workspace: string) => void }) {
  const token = useToken();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <Door id="accept-invitation" title="Join a workspace">
      <p className="lead">You are invited to a workspace. Join it with the account you are signed in to?</p>
      <Problem error={error} />
      <div className="row">
        <Button
          look="main"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            setError(undefined);
            try {
              onIn((await atom.acceptInvitation(token)).tenant_id);
            } catch (e) {
              setError(e);
              setBusy(false);
            }
          }}
        >
          Join
        </Button>
        <a className={buttonClass({})} href="/">
          Not now
        </a>
      </div>
    </Door>
  );
}
