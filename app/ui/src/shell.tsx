// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ChartLine,
  Check,
  Cpu,
  KeyRound,
  LogOut,
  Moon,
  Plus,
  RadioTower,
  Sun,
  User,
  Users,
  Workflow,
} from "lucide-react";
import { type ReactNode, Suspense, useState } from "react";
import { NavLink, useLocation } from "react-router";
import * as atom from "./api/atom";
import { type Need, useApp, useTo } from "./lib/app";
import { NewWorkspace, useMayCreateWorkspace } from "./screens/start";
import { Button, Dialog, Field, Menu, Problem, useToast } from "./ui/kit";
import { Waiting } from "./ui/screen";

const PLACES: { path: string; name: string; icon: typeof Cpu; need?: Need; also: RegExp }[] = [
  { path: "/devices", name: "Devices", icon: Cpu, also: /device|group|gateway-link|setup/ },
  { path: "/channels", name: "Channels", icon: RadioTower, also: /channel/ },
  { path: "/dashboards", name: "Dashboards", icon: ChartLine, also: /dashboard/ },
  { path: "/rules", name: "Automation", icon: Workflow, also: /rule|report/ },
  { path: "/people", name: "People", icon: Users, need: "admin", also: /people|team/ },
  { path: "/teams", name: "Teams", icon: Users, need: "operator", also: /team/ },
];

export function Shell({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const { is, me, workspace, workspaces, switchTo } = useApp();
  const to = useTo();
  const at = useLocation().pathname.split("/")[1] ?? "";
  const [asks, setAsks] = useState<"password" | "workspace">();
  const person = useQuery({
    queryKey: ["entity", me],
    queryFn: ({ signal }) => atom.entity(me, { signal }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  // Whoever was made in a workspace is bound to it, and could not use another.
  const mayCreate = useMayCreateWorkspace(person.data?.tenant_id === null);
  const places = PLACES.filter(p => is(p.need ?? "member") && !(p.path === "/teams" && is("admin")));
  return (
    <div className="shell">
      <header className="menu">
        <div className="brand">
          <img src="/icon.svg" alt="" /> <span className="cut extra">Magistrala</span>
        </div>
        <nav aria-label="Main">
          {places.map(p => (
            <NavLink key={p.path} to={to(p.path)} className={p.also.test(at) ? "on" : ""}>
              <p.icon size={17} /> {p.name}
            </NavLink>
          ))}
        </nav>
        <div className="foot">
          {(workspaces.length > 1 || mayCreate) && (
            <Menu
              label="Workspace"
              side="left up"
              className="place"
              button={
                <>
                  <Building2 size={17} /> <span className="cut">{workspace.name}</span>
                </>
              }
            >
              {workspaces.map(w => (
                <button type="button" key={w.id} onClick={() => switchTo(w.id)}>
                  <span className="grow">{w.name}</span>
                  {w.id === workspace.id && <Check size={14} />}
                </button>
              ))}
              {mayCreate && (
                <button type="button" onClick={() => setAsks("workspace")}>
                  <Plus size={14} /> New workspace
                </button>
              )}
            </Menu>
          )}
          <Menu
            label="You"
            side="left up"
            className="who"
            button={
              <>
                <User size={17} /> <span className="cut">{person.data?.name ?? "You"}</span>
              </>
            }
          >
            <Theme />
            <button type="button" onClick={() => setAsks("password")}>
              <KeyRound size={14} /> Change password
            </button>
            <button type="button" onClick={onSignOut}>
              <LogOut size={14} /> Sign out
            </button>
          </Menu>
        </div>
      </header>
      <div className="main">
        <Suspense fallback={<Waiting />}>{children}</Suspense>
      </div>
      {asks === "password" && <Password onClose={() => setAsks(undefined)} />}
      {asks === "workspace" && (
        <NewWorkspace
          onClose={() => setAsks(undefined)}
          onMade={id => {
            setAsks(undefined);
            switchTo(id);
          }}
        />
      )}
    </div>
  );
}

const THEME = "theme";
const system = matchMedia("(prefers-color-scheme: dark)");

/** Light or dark, as the person chose here, or as their system is. */
export function applyTheme() {
  const wanted = localStorage.getItem(THEME) ?? (system.matches ? "dark" : "light");
  document.documentElement.dataset.theme = wanted;
}
system.addEventListener("change", applyTheme);

function Theme() {
  const dark = document.documentElement.dataset.theme === "dark";
  return (
    <button
      type="button"
      onClick={() => {
        localStorage.setItem(THEME, dark ? "light" : "dark");
        applyTheme();
      }}
    >
      {dark ? <Sun size={14} /> : <Moon size={14} />} {dark ? "Light" : "Dark"} colours
    </button>
  );
}

function Password({ onClose }: { onClose: () => void }) {
  const say = useToast();
  const client = useQueryClient();
  const [now, setNow] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Change your password" onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          try {
            await atom.changePassword(now, next);
            say("Your password is changed");
            onClose();
            await client.invalidateQueries({ queryKey: ["session"] });
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
        <Field label="Password now">
          {p => (
            <input
              {...p}
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={now}
              onChange={e => setNow(e.target.value)}
            />
          )}
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          {p => (
            <input
              {...p}
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={next}
              onChange={e => setNext(e.target.value)}
            />
          )}
        </Field>
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy}>
            Change it
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
