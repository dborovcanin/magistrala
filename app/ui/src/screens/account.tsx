// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What the links in Atom's emails open, and where signing in with an account of
// another service comes back to. The addresses are in docker/.env:
// ATOM_PASSWORD_RESET_REDIRECT, ATOM_EMAIL_VERIFICATION_REDIRECT,
// ATOM_EMAIL_CHANGE_REDIRECT, ATOM_INVITATION_REDIRECT, and
// ATOM_OAUTH_SUCCESS_REDIRECT and ATOM_OAUTH_ERROR_REDIRECT.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import { takeBound, takeWanted } from "../lib/elsewhere";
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

export function ConfirmEmail() {
  const token = useToken();
  const changed = useQuery({
    queryKey: ["confirm-email", token],
    queryFn: async () => {
      await atom.confirmEmailChange(token);
      return true;
    },
    staleTime: Infinity,
    retry: false,
  });
  return (
    <Door id="confirm-email" title="Your new email">
      {changed.isPending ? (
        <span className="wait" />
      ) : changed.error ? (
        <>
          <Problem error={changed.error} />
          <p className="ways">
            <Home>Go to Magistrala</Home>
          </p>
        </>
      ) : (
        <Empty title="Your email is changed">
          <p>You are signed out everywhere. Sign in with the new address.</p>
          <Home>Sign in</Home>
        </Empty>
      )}
    </Door>
  );
}

const UNCONFIRMED =
  "There is an account with this email already, and the email isn't confirmed. Sign in with its password first.";

export function SignedInWith() {
  const [params] = useSearchParams();
  const code = params.get("code");
  const entered = useQuery({
    queryKey: ["signed-in-with", code],
    queryFn: async () => {
      if (!code) {
        const unconfirmed = params.get("error_code") === "email_verification_required";
        throw new ApiError(
          400,
          unconfirmed ? UNCONFIRMED : "That didn't work. Try again, or use your name and password.",
        );
      }
      await atom.endSignInWith(code, takeBound());
      location.replace(takeWanted());
      return true;
    },
    staleTime: Infinity,
    retry: false,
  });
  return (
    <Door id="signed-in" title="Signing in">
      {entered.error ? (
        <>
          <Problem error={entered.error} />
          <p className="ways">
            <Home>Back to signing in</Home>
          </p>
        </>
      ) : (
        <span className="wait" />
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
