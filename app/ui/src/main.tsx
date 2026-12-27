// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  type ComponentType,
  lazy,
  type ReactNode,
  StrictMode,
  Suspense,
  useCallback,
  useEffect,
} from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import "@fontsource-variable/inter";
import "./theme.css";
import * as atom from "./api/atom";
import { ApiError } from "./api/client";
import { AppProvider, type Need, useAccess, useApp, useRunsPlatform, useTo } from "./lib/app";
import { from, loadScreens } from "./lib/screens";
import { applyTheme } from "./lib/theme";
import { SignIn } from "./screens/sign-in";
import { Nowhere } from "./screens/start";
import { Shell } from "./shell";
import { Problem, Toasts } from "./ui/kit";
import { Closed, Guard, Waiting } from "./ui/screen";

const home = () => import("./screens/home");
const devices = () => import("./screens/devices");
const channels = () => import("./screens/channels");
const messages = () => import("./screens/messages");
const groups = () => import("./screens/groups");
const types = () => import("./screens/types");
const links = () => import("./screens/links");
const dashboards = () => import("./screens/dashboards");
const people = () => import("./screens/people");
const setup = () => import("./screens/setup");
const enrollment = () => import("./screens/enrollment");
const me = () => import("./screens/me");
const workspaces = () => import("./screens/workspaces");
const accounts = () => import("./screens/accounts");
const account = () => import("./screens/account");

const ResetPassword = from(account, "ResetPassword");
const VerifyEmail = from(account, "VerifyEmail");
const ConfirmEmail = from(account, "ConfirmEmail");
const SignedInWith = from(account, "SignedInWith");
const AcceptInvitation = lazy(async () => ({ default: (await account()).AcceptInvitation }));

const SCREENS: [path: string, need: Need, screen: ComponentType][] = [
  ["/home", "member", from(home, "Home")],
  ["/devices", "member", from(devices, "Devices")],
  ["/device/:id", "member", from(devices, "Device")],
  ["/edit-device/:id", "member", from(devices, "EditDevice")],
  ["/add-device", "admin", from(devices, "AddDevice")],
  ["/setup", "operator", from(setup, "Setup")],
  ["/setup/:id", "operator", from(enrollment, "Enrollment")],
  ["/new-gateway-link", "operator", from(links, "NewGatewayLink")],
  ["/edit-gateway-link/:id", "operator", from(links, "EditGatewayLink")],
  ["/device-types", "member", from(types, "DeviceTypes")],
  ["/device-type/:id", "member", from(types, "DeviceType")],
  ["/new-device-type", "operator", from(types, "NewDeviceType")],
  ["/edit-device-type/:id", "operator", from(types, "EditDeviceType")],
  ["/new-device-type-version", "operator", from(types, "NewDeviceTypeVersion")],
  ["/edit-device-type-version/:id", "operator", from(types, "EditDeviceTypeVersion")],
  ["/channels", "member", from(channels, "Channels")],
  ["/channel/:id", "member", from(channels, "Channel")],
  ["/new-channel", "operator", from(channels, "NewChannel")],
  ["/edit-channel/:id", "member", from(channels, "EditChannel")],
  ["/messages", "member", from(messages, "Messages")],
  ["/groups", "member", from(groups, "Groups")],
  ["/group/:id", "member", from(groups, "Group")],
  ["/new-group", "operator", from(groups, "NewGroup")],
  ["/edit-group/:id", "member", from(groups, "EditGroup")],
  ["/dashboards", "member", from(dashboards, "Dashboards")],
  ["/dashboard/:id", "member", from(dashboards, "Dashboard")],
  ["/new-dashboard", "member", from(dashboards, "NewDashboard")],
  ["/edit-dashboard/:id", "member", from(dashboards, "EditDashboard")],
  ["/people", "admin", from(people, "People")],
  ["/teams", "operator", from(people, "Teams")],
  ["/team/:id", "operator", from(people, "Team")],
  ["/new-team", "admin", from(people, "NewTeam")],
  ["/edit-team/:id", "admin", from(people, "EditTeam")],
  ["/new-team-member", "admin", from(people, "NewTeamMember")],
  ["/account", "anybody", from(me, "Account")],
  ["/workspace", "admin", from(workspaces, "WorkspaceSettings")],
  ["/workspaces", "platform", from(workspaces, "Workspaces")],
  ["/accounts", "platform", from(accounts, "Accounts")],
];

function Start() {
  const to = useTo();
  const guest = !useApp().is("viewer");
  const runs = useRunsPlatform();
  if (guest && runs.isPending) return <Waiting />;
  // Without a role in it, whoever runs the installation has little to do in this workspace.
  return <Navigate to={to(guest && runs.data ? "/workspaces" : "/home")} replace />;
}

const Late = ({ screen }: { screen: ReactNode }) => (
  <Suspense
    fallback={
      <div className="main">
        <Waiting />
      </div>
    }
  >
    {screen}
  </Suspense>
);

function App() {
  const client = useQueryClient();
  const access = useAccess();
  const path = useLocation().pathname;
  const signOut = useCallback(async () => {
    await atom.signOut().catch(() => {});
    client.clear();
    location.assign("/");
  }, [client]);
  const enter = useCallback((id: string) => location.assign(`/?tenant=${id}`), []);
  const signedIn = access.state === "in";
  // Once the first screen has asked for what it shows.
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(loadScreens, 500);
    return () => clearTimeout(timer);
  }, [signedIn]);
  const invited = path === "/invitations/accept";
  // Links from emails, for whoever opens them.
  if (path === "/reset-password") return <Late screen={<ResetPassword />} />;
  if (path === "/verify-email") return <Late screen={<VerifyEmail />} />;
  if (path === "/confirm-email-change") return <Late screen={<ConfirmEmail />} />;
  if (path === "/signed-in") return <Late screen={<SignedInWith />} />;
  if (invited && (signedIn || access.state === "nowhere"))
    return <Late screen={<AcceptInvitation onIn={enter} />} />;
  switch (access.state) {
    case "loading":
      return (
        <div className="main">
          <Waiting />
        </div>
      );
    case "failed":
      return (
        <div className="main">
          <Problem error={access.error} again={access.again} />
        </div>
      );
    case "signed-out":
      return (
        <SignIn
          note={
            invited ? "You are invited to a workspace. Sign in to join it, or make an account." : undefined
          }
          onDone={access.enter}
        />
      );
    case "nowhere":
      return <Nowhere onMade={enter} onSignOut={signOut} />;
  }
  return (
    <AppProvider app={access.app}>
      <Shell onSignOut={signOut}>
        {/* Another record is another page: nothing typed for one stays for the next. */}
        <Routes key={`${access.app.me}${access.app.workspace.id}${path}`}>
          <Route path="/" element={<Start />} />
          {SCREENS.map(([at, need, Screen]) => (
            <Route
              key={at}
              path={at}
              element={
                <Guard need={need}>
                  <Screen />
                </Guard>
              }
            />
          ))}
          <Route path="*" element={<Closed gone />} />
        </Routes>
      </Shell>
      {access.out && <SignIn over onDone={access.enter} />}
    </AppProvider>
  );
}

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // An answer is an answer: only what got none is asked again.
      retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status < 500),
    },
  },
});

applyTheme();
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <Toasts>
            <App />
          </Toasts>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
