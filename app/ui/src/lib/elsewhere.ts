// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Signing in with an account of another service, where Atom is set up for one.
// They leave this page, and come back to /signed-in with a code that holds
// once, and only for the browser that went: it kept a word of its own.

import * as atom from "../api/atom";

/** The services by the names people know. */
export const SERVICES: Record<string, string> = { google: "Google", github: "GitHub", apple: "Apple" };

const BOUND = "signing-in";
const WANTED = "wanted";

export function signInElsewhere(provider: string) {
  // `crypto.randomUUID` is there only over HTTPS and on this computer.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const bound = [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(BOUND, bound);
  sessionStorage.setItem(WANTED, location.pathname + location.search);
  location.assign(atom.signInWith(provider, bound));
}

function take(key: string): string {
  const value = sessionStorage.getItem(key) ?? "";
  sessionStorage.removeItem(key);
  return value;
}

export const takeBound = () => take(BOUND);
/** The page they asked for before they went. Two slashes would lead to another site. */
export const takeWanted = () => take(WANTED).replace(/^\/+/, "/") || "/";
