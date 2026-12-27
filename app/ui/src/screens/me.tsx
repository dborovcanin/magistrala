// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What belongs to the person who is signed in, in every workspace.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CirclePlus,
  Ellipsis,
  Monitor,
  Moon,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import * as atom from "../api/atom";
import { ApiError } from "../api/client";
import { useApp, useMe } from "../lib/app";
import { roleName } from "../lib/roles";
import { inWords } from "../lib/scopes";
import { chooseTheme, chosenTheme, type Theme } from "../lib/theme";
import { Asks } from "../ui/asks";
import { Invited, useInvited } from "../ui/invited";
import { Ago, Badge, Button, Card, Choice, Confirm, Empty, Menu, Problem, useToast } from "../ui/kit";
import { Loaded, Screen } from "../ui/screen";
import { TokenDialog } from "../ui/token";

export function Account() {
  const { me, workspace, is, switchTo } = useApp();
  const client = useQueryClient();
  const say = useToast();
  const [asks, setAsks] = useState<"name" | "email" | "password">();
  const [theme, setTheme] = useState(chosenTheme);
  const person = useMe();
  const invited = useInvited();
  const role = is("admin") ? "admin" : is("operator") ? "operator" : is("viewer") ? "viewer" : "";
  return (
    <Loaded of={person}>
      {p => {
        // Whoever was made in a workspace belongs to it: there, an admin changes the name.
        const own = !p.tenant_id;
        return (
          <Screen id="account" title="Your account">
            <div className="split">
              <div className="stack">
                {Boolean(invited.data?.length) && (
                  <Card title="You are invited" bare>
                    <Invited
                      of={invited.data ?? []}
                      onIn={async id => {
                        await client.invalidateQueries({ queryKey: ["workspaces"] });
                        switchTo(id);
                        say("You are in");
                      }}
                    />
                  </Card>
                )}
                <Tokens />
              </div>
              <div className="stack">
                <Card title="You">
                  <dl className="facts">
                    <Fact name="Name" change={own || is("admin") ? () => setAsks("name") : undefined}>
                      {p.name}
                    </Fact>
                    {own && (
                      <Fact name="Email" change={() => setAsks("email")}>
                        <span className="soft">Not shown here</span>
                      </Fact>
                    )}
                    <Fact name="Password" change={() => setAsks("password")}>
                      <span className="soft">Only you know it</span>
                    </Fact>
                    <Fact name="Role">
                      {roleName([role])} in {workspace.name}
                    </Fact>
                  </dl>
                </Card>
                <Card title="Colours">
                  <Choice<Theme>
                    label="Colours"
                    value={theme}
                    options={[
                      ["light", <Sided key="l" icon={<Sun size={14} />} text="Light" />],
                      ["dark", <Sided key="d" icon={<Moon size={14} />} text="Dark" />],
                      ["system", <Sided key="s" icon={<Monitor size={14} />} text="As this device" />],
                    ]}
                    onChange={t => {
                      chooseTheme(t);
                      setTheme(t);
                    }}
                  />
                </Card>
              </div>
            </div>
            {asks === "name" && (
              <Asks
                title="Your name"
                act="Save"
                fields={[
                  { name: "name", label: "Name", start: p.name, hint: "You may also sign in with it." },
                ]}
                onClose={() => setAsks(undefined)}
                onSend={async ({ name = "" }) => {
                  await atom.updateEntity(me, { name: name.trim() });
                  await client.invalidateQueries();
                  say("Your name is changed");
                }}
              />
            )}
            {asks === "password" && (
              <Asks
                title="Change your password"
                act="Change it"
                about="You are signed out everywhere else."
                fields={[
                  { name: "now", label: "Password now", type: "password", fill: "current-password" },
                  {
                    name: "next",
                    label: "New password",
                    type: "password",
                    fill: "new-password",
                    hint: "At least 8 characters.",
                    least: 8,
                  },
                ]}
                onClose={() => setAsks(undefined)}
                onSend={async ({ now = "", next = "" }) => {
                  await atom.changePassword(now, next);
                  say("Your password is changed");
                  await client.invalidateQueries({ queryKey: ["session"] });
                }}
              />
            )}
            {asks === "email" && (
              <Asks
                title="Change your email"
                act="Send the link"
                about="A link goes to the new address. Once you open it, the new one holds, and you sign in again."
                fields={[
                  { name: "email", label: "New email", type: "email", fill: "email" },
                  { name: "password", label: "Your password", type: "password", fill: "current-password" },
                ]}
                onClose={() => setAsks(undefined)}
                onSend={async ({ email: next = "", password = "" }) => {
                  // Atom wants to know that it is they, by a sign-in of just now.
                  try {
                    await atom.signIn(p.name, password);
                  } catch (e) {
                    if (e instanceof ApiError && e.status === 401)
                      throw new ApiError(400, "The password isn't right.");
                    throw e;
                  }
                  try {
                    await atom.askEmailChange(next.trim());
                  } catch (e) {
                    if (e instanceof ApiError && e.message.includes("no email"))
                      throw new ApiError(
                        400,
                        "Your account was made without an email. Whoever runs this installation can give it one.",
                      );
                    throw e;
                  }
                  say(`A link is on its way to ${next.trim()}`);
                }}
              />
            )}
          </Screen>
        );
      }}
    </Loaded>
  );
}

const Sided = ({ icon, text }: { icon: ReactNode; text: string }) => (
  <>
    {icon} {text}
  </>
);

function Fact({ name, change, children }: { name: string; change?: () => void; children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd className="row">
        <span className="grow">{children}</span>
        {change && (
          <Button
            small
            icon
            look="quiet"
            aria-label={`Change your ${name.toLowerCase()}`}
            title={`Change your ${name.toLowerCase()}`}
            onClick={change}
          >
            <Pencil size={14} />
          </Button>
        )}
      </dd>
    </>
  );
}

/** For programs that act for this person. */
function Tokens() {
  const { workspace } = useApp();
  const say = useToast();
  const client = useQueryClient();
  const tokens = useQuery({
    queryKey: ["access-tokens"],
    queryFn: ({ signal }) => atom.accessTokens({ signal }),
  });
  const [asks, setAsks] = useState<{ of?: atom.AccessToken; what: "new" | "may" | "anew" | "revoke" }>();
  const items = tokens.data?.items ?? [];
  const total = tokens.data?.total ?? 0;
  const close = () => setAsks(undefined);
  const changed = () => client.invalidateQueries({ queryKey: ["access-tokens"] });
  return (
    <Card
      title="Access tokens"
      count={tokens.data?.total}
      bare
      actions={
        <Button small onClick={() => setAsks({ what: "new" })}>
          <CirclePlus size={14} /> New token
        </Button>
      }
    >
      <Problem error={tokens.error} again={() => void tokens.refetch()} />
      {tokens.isPending ? (
        <div className="in">
          <span className="wait" />
        </div>
      ) : items.length ? (
        <div className="table" style={{ overflow: "visible" }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th className="extra">What it may do</th>
                <th>Ends</th>
                <th className="extra">Used</th>
                <th>
                  <span className="gone">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map(t => {
                const ends = t.expires_at ? Date.parse(t.expires_at) : undefined;
                return (
                  <tr key={t.credential_id}>
                    <td>
                      <b>{t.name}</b>
                      {t.description && <div className="soft">{t.description}</div>}
                    </td>
                    <td className="extra">
                      {t.scoped ? (
                        inWords(t.scopes, workspace.id).map(line => <div key={line}>{line}</div>)
                      ) : (
                        <Badge warn>All that you may</Badge>
                      )}
                    </td>
                    <td>
                      {!ends ? (
                        <Badge warn>Never</Badge>
                      ) : ends < Date.now() ? (
                        <Badge warn>Ended</Badge>
                      ) : (
                        <Ago at={ends} />
                      )}
                    </td>
                    <td className="extra">
                      {t.last_used_at ? (
                        <Ago at={Date.parse(t.last_used_at)} />
                      ) : (
                        <span className="soft">Not yet</span>
                      )}
                    </td>
                    <td className="right">
                      <Menu label={`More for ${t.name}`} button={<Ellipsis size={16} />}>
                        {t.scoped && (
                          <button type="button" onClick={() => setAsks({ of: t, what: "may" })}>
                            <ShieldCheck size={14} /> What it may do
                          </button>
                        )}
                        {t.scoped && (
                          <button type="button" onClick={() => setAsks({ of: t, what: "anew" })}>
                            <RefreshCw size={14} /> Make it anew
                          </button>
                        )}
                        <button
                          type="button"
                          className="danger"
                          onClick={() => setAsks({ of: t, what: "revoke" })}
                        >
                          <Trash2 size={14} /> Revoke
                        </button>
                      </Menu>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        !tokens.error && (
          <Empty title="No access tokens" tight>
            <p>
              A script or another program can act for you with one. You choose what it may do, and can revoke
              it at any time.
            </p>
          </Empty>
        )
      )}
      {items.length < total && (
        <div className="more">
          <span className="num">
            {items.length} of {total.toLocaleString()}. Revoke some to see the others.
          </span>
        </div>
      )}
      {asks && asks.what !== "revoke" && (
        <TokenDialog of={asks.of} anew={asks.what === "anew"} onDone={changed} onClose={close} />
      )}
      {asks?.what === "revoke" && asks.of && (
        <Confirm
          title={`Revoke ${asks.of.name}?`}
          act="Revoke"
          onClose={close}
          onAct={async () => {
            if (asks.of) await atom.revokeAccessToken(asks.of.credential_id);
            await changed();
            say("Revoked");
          }}
        >
          Whatever uses it stops working at once.
        </Confirm>
      )}
    </Card>
  );
}
