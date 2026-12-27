// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The frame of a screen: its name, where it belongs, and what can be done.

import type { UseQueryResult } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { createContext, type ReactNode, use, useEffect } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import { ApiError } from "../api/client";
import { type Need, To, useApp, useRunsPlatform } from "../lib/app";
import { Empty, Problem } from "./kit";

/** Where in the bar above a screen says what it is, and the place of the menu it is in. */
export const Trail = createContext<{ end: HTMLElement | null; place?: string }>({ end: null });

export function Screen({
  id,
  title,
  named,
  beside,
  back,
  actions,
  narrow,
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
  children: ReactNode;
}) {
  const { end, place } = use(Trail);
  const path = useLocation().pathname;
  useEffect(() => {
    document.title = `${title} · Magistrala`;
  }, [title]);
  return (
    <main className={`screen ${narrow ? "narrow" : ""}`} data-screen={id}>
      <div className="head">
        <div className="title">
          <h1>
            <span data-field={named ? "name" : undefined}>{title}</span> {beside}
          </h1>
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
      {end &&
        path !== place &&
        createPortal(
          <>
            {back && back[0] !== place && (
              <>
                <ChevronRight size={14} />
                <To to={back[0]}>{back[1]}</To>
              </>
            )}
            <ChevronRight size={14} />
            {/* "Edit" is enough after the name of what is edited. */}
            <span aria-current="page">{back ? title.replace(` ${back[1]}`, "") : title}</span>
          </>,
          end,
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

/** For a workspace that whoever runs the installation has closed. */
function Shut() {
  const { workspace } = useApp();
  const runs = useRunsPlatform().data;
  return (
    <main className="screen" data-screen="none">
      <Empty title={`${workspace.name} is ${workspace.status === "frozen" ? "frozen" : "disabled"}`}>
        <p>
          Nothing in it is lost, but nobody can work in it for now.{" "}
          {!runs && "Ask whoever runs this installation to open it again."}
        </p>
        {runs && (
          <To className="button" to="/workspaces">
            Go to all workspaces
          </To>
        )}
      </Empty>
    </main>
  );
}

export function Guard({ need, children }: { need: Need; children: ReactNode }) {
  const { is, workspace } = useApp();
  if (need === "anybody") return children;
  if (need === "platform") return <Runners>{children}</Runners>;
  if ((workspace.status ?? "active") !== "active") return <Shut />;
  return is(need) ? children : <Closed />;
}

function Runners({ children }: { children: ReactNode }) {
  const runs = useRunsPlatform();
  if (runs.isPending) return <Waiting />;
  if (runs.error) return <Problem error={runs.error} again={() => void runs.refetch()} />;
  return runs.data ? children : <Closed />;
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
