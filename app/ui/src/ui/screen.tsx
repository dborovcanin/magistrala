// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The frame of a screen: its name, where it belongs, and what can be done.

import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { NavLink } from "react-router";
import { ApiError } from "../api/client";
import { type Need, To, useApp, useTo } from "../lib/app";
import { Empty, Problem } from "./kit";

export function Screen({
  id,
  title,
  named,
  beside,
  back,
  actions,
  narrow,
  sections,
  children,
}: {
  id: string;
  title: string;
  /** The title is the name of the record. */
  named?: boolean;
  /** Next to the title, such as a state. */
  beside?: ReactNode;
  back?: [path: string, name: string];
  actions?: ReactNode;
  narrow?: boolean;
  sections?: [path: string, name: string, Need?][];
  children: ReactNode;
}) {
  const { is } = useApp();
  const to = useTo();
  useEffect(() => {
    document.title = `${title} · Magistrala`;
  }, [title]);
  const shown = sections?.filter(([, , need]) => is(need ?? "member")) ?? [];
  return (
    <main className={`screen ${narrow ? "narrow" : ""}`} data-screen={id}>
      <div className="head">
        <div className="title">
          {back && (
            <To className="crumb row" to={back[0]} style={{ gap: "0.25rem" }}>
              <ArrowLeft size={13} /> {back[1]}
            </To>
          )}
          <h1>
            <span data-field={named ? "name" : undefined}>{title}</span> {beside}
          </h1>
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
      {shown.length > 1 && (
        <nav className="sections" aria-label={title}>
          {shown.map(([path, name]) => (
            <NavLink key={path} to={to(path)} className={({ isActive }) => (isActive ? "on" : "")}>
              {name}
            </NavLink>
          ))}
        </nav>
      )}
      {children}
    </main>
  );
}

/** For a screen that is not for this person, or a record they cannot see. */
export function Closed({ gone }: { gone?: boolean }) {
  return (
    <main className="screen" data-screen="none">
      <Empty title={gone ? "Nothing to see here" : "This page isn't for you"}>
        <p>
          {gone
            ? "It was removed, it is in another workspace, or nobody has shared it with you."
            : "Your role in this workspace doesn't open it. An admin of the workspace can change that."}
        </p>
        <To className="button" to="/">
          Go to the start
        </To>
      </Empty>
    </main>
  );
}

export function Guard({ need, children }: { need: Need; children: ReactNode }) {
  return useApp().is(need) ? children : <Closed />;
}

/** Waits for a record, then shows it; says so when there is none to see. */
export function Loaded<T>({
  of,
  and = true,
  children,
}: {
  of: UseQueryResult<T>;
  /** What else must be known first. */
  and?: boolean;
  children: (record: T) => ReactNode;
}) {
  if (of.data !== undefined && and) return children(of.data);
  if (of.error instanceof ApiError && [400, 403, 404].includes(of.error.status)) return <Closed gone />;
  if (of.error) return <Problem error={of.error} again={() => void of.refetch()} />;
  return <Waiting />;
}

export function Waiting() {
  return (
    <div className="screen" aria-busy="true">
      <span className="wait" style={{ width: "14rem", height: "1.5rem" }} />
      <div className="card">
        <div className="in stack">
          <span className="wait" style={{ width: "60%" }} />
          <span className="wait" />
          <span className="wait" style={{ width: "80%" }} />
        </div>
      </div>
    </div>
  );
}
