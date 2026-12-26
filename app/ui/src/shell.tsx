// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ClipboardList,
  Cpu,
  House,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeft,
  Plus,
  Radio,
  RadioTower,
  Settings2,
  Sun,
  Users,
  UsersRound,
} from "lucide-react";
import { type ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router";
import * as atom from "./api/atom";
import { type Need, To, useApp, useTo } from "./lib/app";
import { NewWorkspace, useMayCreateWorkspace } from "./screens/start";
import { Alone, Button, Dialog, Field, Menu, Problem, useToast } from "./ui/kit";
import { Trail, Waiting } from "./ui/screen";

/** `at`: the first part of the address of every screen that belongs to it. */
type Place = { path: string; name: string; icon: typeof Cpu; need?: Need; at: RegExp };
const MENU: { name?: string; places: Place[]; under?: Place[] }[] = [
  {
    places: [
      { path: "/home", name: "Home", icon: House, at: /^home$/ },
      { path: "/dashboards", name: "Dashboards", icon: LayoutDashboard, at: /dashboard/ },
    ],
  },
  {
    name: "Workspace management",
    places: [
      { path: "/people", name: "People", icon: Users, need: "admin", at: /people/ },
      { path: "/teams", name: "Teams", icon: UsersRound, need: "operator", at: /team/ },
    ],
  },
  {
    name: "Operations",
    places: [
      { path: "/groups", name: "Groups", icon: Boxes, at: /group/ },
      { path: "/channels", name: "Channels", icon: Radio, at: /channel/ },
    ],
    under: [
      { path: "/devices", name: "Devices", icon: Cpu, at: /device(?!-type)|gateway-link/ },
      { path: "/device-types", name: "Device types", icon: ClipboardList, at: /device-type/ },
      { path: "/setup", name: "First settings", icon: RadioTower, need: "operator", at: /setup/ },
    ],
  },
];
const PLACES = MENU.flatMap(g => [...g.places, ...(g.under ?? [])]);

const phone = matchMedia("(max-width: 45rem)");
const roleName = (is: (need: Need) => boolean) =>
  is("admin") ? "Admin" : is("operator") ? "Operator" : is("viewer") ? "Viewer" : "Guest";

export function Shell({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const { is, me, workspace, workspaces, switchTo } = useApp();
  const to = useTo();
  const path = useLocation().pathname;
  const [asks, setAsks] = useState<"password" | "workspace">();
  const [thin, setThin] = useState(() => localStorage.getItem("menu") === "thin");
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const person = useQuery({
    queryKey: ["entity", me],
    queryFn: ({ signal }) => atom.entity(me, { signal }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  // Whoever was made in a workspace is bound to it, and could not use another.
  const mayCreate = useMayCreateWorkspace(person.data?.tenant_id === null);
  const name = person.data?.name ?? "You";

  // On a phone, the menu is gone once they went somewhere.
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const may = (p: Place) => is(p.need ?? "member");
  const here = PLACES.find(p => p.at.test(path.split("/")[1] ?? "") && may(p));
  const trail = useMemo(() => ({ end, place: here?.path }), [end, here]);
  const link = (p: Place) => (
    <NavLink
      key={p.path}
      to={to(p.path)}
      className={p === here ? "on" : ""}
      title={thin ? p.name : undefined}
      aria-label={thin ? p.name : undefined}
    >
      <p.icon /> <span className="cut">{p.name}</span>
    </NavLink>
  );
  return (
    <div className={`shell ${thin ? "thin" : ""} ${open ? "open" : ""}`}>
      <aside className="menu" id="menu">
        <To className="brand" to="/">
          <img src="/logo.svg" alt="Magistrala" />
        </To>
        {workspaces.length > 1 || mayCreate ? (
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
        ) : (
          <div className="switcher">
            <span className="cut">{workspace.name}</span>
          </div>
        )}
        <nav aria-label="Main">
          {MENU.map(
            g =>
              (g.under || g.places.some(may)) && (
                <div className="group" key={g.name ?? ""}>
                  {g.name && <p>{g.name}</p>}
                  {g.places.filter(may).map(link)}
                  {g.under && (
                    <details open>
                      <summary title={thin ? "Device management" : undefined}>
                        <Settings2 /> <span className="cut">Device management</span> <ChevronDown />
                      </summary>
                      <div className="under">{g.under.filter(may).map(link)}</div>
                    </details>
                  )}
                </div>
              ),
          )}
        </nav>
      </aside>
      {open && (
        <button type="button" className="shade" aria-label="Close the menu" onClick={() => setOpen(false)} />
      )}
      <div className="work">
        <header className="bar">
          <Button
            look="quiet"
            icon
            aria-label="Menu"
            aria-controls="menu"
            title="Menu"
            onClick={() => {
              if (phone.matches) return setOpen(!open);
              localStorage.setItem("menu", thin ? "" : "thin");
              setThin(!thin);
            }}
          >
            <PanelLeft size={16} />
          </Button>
          <nav className="crumbs" aria-label="Where you are">
            <To to="/" className="extra">
              {workspace.name}
            </To>
            {here && (
              <>
                <ChevronRight size={14} className="extra" />
                {here.path === path ? (
                  <span aria-current="page">{here.name}</span>
                ) : (
                  <To to={here.path}>{here.name}</To>
                )}
              </>
            )}
            <span ref={setEnd} style={{ display: "contents" }} />
          </nav>
          <Menu
            label="You"
            look="you"
            button={
              <>
                <span className="extra">
                  <b>{name}</b> <small>{roleName(is)}</small>
                </span>
                <span className="initial">{name.slice(0, 1)}</span>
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
        </header>
        <div className="main">
          <Trail value={trail}>
            <Alone key={path}>
              <Suspense fallback={<Waiting />}>{children}</Suspense>
            </Alone>
          </Trail>
        </div>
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
