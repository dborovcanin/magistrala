// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import {
  Boxes,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ContactRound,
  Cpu,
  House,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Moon,
  PanelLeft,
  Radio,
  RadioTower,
  Settings,
  Settings2,
  Sun,
  UserRound,
  Users,
  UsersRound,
} from "lucide-react";
import { type ReactNode, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigationType } from "react-router";
import { type Need, To, useApp, useMe, useRunsPlatform, useTo } from "./lib/app";
import { chooseTheme, isDark } from "./lib/theme";
import { NewWorkspace, useMayCreateWorkspace } from "./screens/start";
import { useInvited } from "./ui/invited";
import { Alone, Button, Menu } from "./ui/kit";
import { Trail, Waiting } from "./ui/screen";
import { Switcher } from "./ui/switcher";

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
      { path: "/workspace", name: "Settings", icon: Settings, need: "admin", at: /^workspace$/ },
    ],
  },
  {
    name: "Operations",
    places: [
      { path: "/groups", name: "Groups", icon: Boxes, at: /group/ },
      { path: "/channels", name: "Channels", icon: Radio, at: /channel/ },
      { path: "/messages", name: "Messages", icon: MessageSquareText, at: /^messages$/ },
    ],
    under: [
      { path: "/devices", name: "Devices", icon: Cpu, at: /device(?!-type)|gateway-link/ },
      { path: "/device-types", name: "Device types", icon: ClipboardList, at: /device-type/ },
      { path: "/setup", name: "First settings", icon: RadioTower, need: "operator", at: /setup/ },
    ],
  },
  {
    name: "Installation",
    places: [
      { path: "/workspaces", name: "All workspaces", icon: Building2, need: "platform", at: /^workspaces$/ },
      { path: "/accounts", name: "All accounts", icon: ContactRound, need: "platform", at: /^accounts$/ },
    ],
  },
];
const PLACES = MENU.flatMap(g => [...g.places, ...(g.under ?? [])]);

const phone = matchMedia("(max-width: 45rem)");
const roleName = (is: ReturnType<typeof useApp>["is"], runs?: boolean) =>
  is("admin")
    ? "Admin"
    : is("operator")
      ? "Operator"
      : is("viewer")
        ? "Viewer"
        : runs
          ? "Runs the installation"
          : "Guest";

export function Shell({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const { is, workspace, bound, switchTo } = useApp();
  const runs = useRunsPlatform().data;
  const to = useTo();
  const path = useLocation().pathname;
  const [making, setMaking] = useState(false);
  const [thin, setThin] = useState(() => localStorage.getItem("menu") === "thin");
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const person = useMe();
  const mayCreate = useMayCreateWorkspace(!bound);
  const name = person.data?.name ?? "You";
  const invited = useInvited().data?.length ?? 0;

  // Another page is read from its top. Back is where they were, which the browser knows.
  const way = useNavigationType();
  const was = useRef(path);
  useLayoutEffect(() => {
    if (was.current !== path && way !== "POP") scrollTo(0, 0);
    was.current = path;
  }, [path, way]);
  // On a phone, the menu is gone once they went somewhere.
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);

  const may = ({ need = "member" }: Place) =>
    need === "platform" ? runs === true : need === "anybody" || is(need);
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
        <Switcher
          // The record that is open isn't in the other one, but its list is there.
          onSwitch={id => switchTo(id, here?.path)}
          onNew={mayCreate ? () => setMaking(true) : undefined}
        />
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
                  <b>{name}</b> <small>{roleName(is, runs)}</small>
                </span>
                <span className={`initial ${invited ? "news" : ""}`}>{name.slice(0, 1)}</span>
              </>
            }
          >
            <To to="/account">
              <UserRound size={14} /> <span className="grow">Your account</span>
              {invited > 0 && <span className="badge warn">{invited} to answer</span>}
            </To>
            <Theme />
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
      {making && (
        <NewWorkspace
          onClose={() => setMaking(false)}
          onMade={id => {
            setMaking(false);
            switchTo(id);
          }}
        />
      )}
    </div>
  );
}

function Theme() {
  const dark = isDark();
  return (
    <button type="button" onClick={() => chooseTheme(dark ? "light" : "dark")}>
      {dark ? <Sun size={14} /> : <Moon size={14} />} {dark ? "Light" : "Dark"} colours
    </button>
  );
}
