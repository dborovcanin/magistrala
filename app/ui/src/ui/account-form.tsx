// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button, Field, Problem } from "./kit";

type Ask = "name" | "username" | "email" | "password" | "new-password";
export interface Asked {
  name: string;
  email: string;
  password: string;
}

// The browser's password manager goes by `autoComplete`.
const FIELDS: Record<Ask, { of: keyof Asked; label: string; type: string; fill: string; hint?: string }> = {
  name: { of: "name", label: "Name or email", type: "text", fill: "username" },
  username: { of: "name", label: "Name", type: "text", fill: "nickname", hint: "Others find you by it." },
  email: { of: "email", label: "Email", type: "email", fill: "email" },
  password: { of: "password", label: "Password", type: "password", fill: "current-password" },
  "new-password": {
    of: "password",
    label: "New password",
    type: "password",
    fill: "new-password",
    hint: "At least 8 characters.",
  },
};

export function AccountForm({
  asks,
  act,
  onSubmit,
}: {
  asks: Ask[];
  act: string;
  onSubmit: (asked: Asked) => Promise<void>;
}) {
  const [asked, setAsked] = useState<Asked>({ name: "", email: "", password: "" });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(false);
  return (
    <form
      className="form"
      onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
          await onSubmit({ ...asked, name: asked.name.trim(), email: asked.email.trim() });
        } catch (e) {
          setError(e);
          if (asks.includes("password")) setAsked(a => ({ ...a, password: "" }));
        } finally {
          setBusy(false);
        }
      }}
    >
      {asks.map(ask => {
        const { of, label, type, fill, hint } = FIELDS[ask];
        return (
          <Field key={ask} label={label} hint={hint}>
            {p => {
              const secret = type === "password";
              const input = (
                <input
                  {...p}
                  className="input"
                  type={secret && seen ? "text" : type}
                  name={of === "name" ? "username" : of}
                  autoComplete={fill}
                  required
                  minLength={ask === "new-password" ? 8 : undefined}
                  value={asked[of]}
                  onChange={e => setAsked({ ...asked, [of]: e.target.value })}
                />
              );
              if (!secret) return input;
              const act = seen ? "Hide the password" : "Show the password";
              return (
                <div className="secret">
                  {input}
                  <Button icon aria-label={act} title={act} onClick={() => setSeen(!seen)}>
                    {seen ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                </div>
              );
            }}
          </Field>
        );
      })}
      <Problem error={error} />
      <Button type="submit" look="main" busy={busy}>
        {act}
      </Button>
    </form>
  );
}
