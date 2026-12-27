// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Whoever is not signed in gets these in place of the page they asked for, and
// that page when they are. So the address stays as it is.

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import * as atom from "../api/atom";
import { ApiError, explain } from "../api/client";
import { SERVICES, signInElsewhere } from "../lib/elsewhere";
import { AccountForm, type Asked } from "../ui/account-form";
import { Door } from "../ui/door";
import { Button, Empty, useToast } from "../ui/kit";

type Way = "sign-in" | "register" | "forgot";

export function SignIn({
  over,
  note,
  onDone,
}: {
  over?: boolean;
  note?: string;
  onDone: () => Promise<void>;
}) {
  const say = useToast();
  const [way, setWay] = useState<Way>("sign-in");
  const [mailed, setMailed] = useState<{ to: string; what: Way }>();
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: atom.publicConfig,
    staleTime: Infinity,
    enabled: !over,
  });
  const go = (to: Way) => {
    setMailed(undefined);
    setWay(to);
  };

  const signIn = async ({ name, password }: Asked) => {
    try {
      await atom.signIn(name, password);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
      // The password was right, but the link in their mail was not opened yet.
      if (e.message.includes("verification required")) {
        if (name.includes("@")) return setMailed({ to: name, what: "register" });
        throw new ApiError(401, "Open the link in your mail first. To get another, sign in with your email.");
      }
      throw new ApiError(
        401,
        "The name or the password isn't right. After several wrong tries, wait 15 minutes.",
      );
    }
    await onDone();
  };
  const register = async ({ name, email, password }: Asked) => {
    await atom.register(name, email, password);
    // Where an address must be confirmed first, this is refused.
    const entered = await atom.signIn(email, password).then(
      () => true,
      () => false,
    );
    if (entered) await onDone();
    else setMailed({ to: email, what: "register" });
  };
  const forgot = async ({ email }: Asked) => {
    await atom.askPasswordReset(email);
    setMailed({ to: email, what: "forgot" });
  };

  const services = config.data?.oauth_providers ?? [];
  const others = services.length > 0 && (
    <div className="stack others">
      <p className="soft">or</p>
      {services.map(name => (
        <Button key={name} onClick={() => signInElsewhere(name)}>
          Go on with {SERVICES[name] ?? name}
        </Button>
      ))}
    </div>
  );

  if (mailed)
    return (
      <Door id="sign-in" title="Look in your mail" heading="">
        <Empty title="Look in your mail">
          <p>
            {mailed.what === "register"
              ? `Your account is there. Open the link sent to ${mailed.to}, then sign in.`
              : `If ${mailed.to} belongs to an account, a link to choose a new password is on its way.`}
          </p>
        </Empty>
        <div className="row between">
          <Button onClick={() => go("sign-in")}>Sign in</Button>
          <Button
            look="quiet"
            onClick={() =>
              (mailed.what === "register" ? atom.resendVerification : atom.askPasswordReset)(mailed.to).then(
                () => say("Sent again"),
                e => say(explain(e), true),
              )
            }
          >
            Send it again
          </Button>
        </div>
      </Door>
    );
  if (way === "register")
    return (
      <Door id="sign-in" title="Make an account">
        <AccountForm
          key={way}
          asks={["username", "email", "new-password"]}
          act="Make an account"
          onSubmit={register}
        />
        {others}
        <p className="ways">
          <button type="button" className="link" onClick={() => go("sign-in")}>
            Have an account? <b>Sign in</b>
          </button>
        </p>
      </Door>
    );
  if (way === "forgot")
    return (
      <Door id="sign-in" title="Forgotten password">
        <p className="lead">Write the email of your account, and get a link to choose a new password.</p>
        <AccountForm key={way} asks={["email"]} act="Send the link" onSubmit={forgot} />
        <p className="ways">
          <button type="button" className="link" onClick={() => go("sign-in")}>
            Back to signing in
          </button>
        </p>
      </Door>
    );
  return (
    <Door id="sign-in" title="Sign in" over={over}>
      {(over || note) && (
        <p className="lead">{note ?? "You were signed out. Sign in to go on where you were."}</p>
      )}
      <AccountForm key={way} asks={["name", "password"]} act="Sign in" onSubmit={signIn} />
      {others}
      {!over && (
        <p className="ways">
          <button type="button" className="link" onClick={() => go("forgot")}>
            Forgot the password?
          </button>
          {config.data?.self_registration_enabled && (
            <button type="button" className="link" onClick={() => go("register")}>
              Not registered? <b>Make an account</b>
            </button>
          )}
        </p>
      )}
    </Door>
  );
}
