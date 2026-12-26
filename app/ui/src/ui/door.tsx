// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { type ReactNode, useEffect } from "react";

/** A page of its own, outside the menu: signing in and what belongs to it. */
export function Door({
  id,
  title,
  heading = title,
  over,
  children,
}: {
  id: string;
  title: string;
  heading?: string;
  over?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · Magistrala`;
  }, [title]);
  return (
    <main className={`door ${over ? "over" : ""}`} data-screen={id}>
      <div className="card">
        <div className="logo">
          <img src="/logo.svg" alt="Magistrala" />
        </div>
        {heading && <h1>{heading}</h1>}
        {children}
      </div>
    </main>
  );
}
