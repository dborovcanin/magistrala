// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { type ReactNode, useEffect } from "react";

/** A page of its own, outside the menu: signing in and what belongs to it. */
export function Door({
  id,
  title,
  brand = "Magistrala",
  over,
  wide,
  children,
}: {
  id: string;
  title: string;
  brand?: string;
  over?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · Magistrala`;
  }, [title]);
  return (
    <main className={`door ${over ? "over" : ""}`} data-screen={id}>
      <div className={`card ${wide ? "wide" : ""}`}>
        <h1 className="brand">
          <img src="/icon.svg" alt="" /> {brand}
        </h1>
        {children}
      </div>
    </main>
  );
}
