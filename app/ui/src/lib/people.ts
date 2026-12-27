// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// People that somebody else adds to a workspace.

import * as atom from "../api/atom";

/** The addresses in what was typed or pasted, and what in it is none. */
export function readEmails(text: string): { good: string[]; wrong: string[] } {
  const good = new Map<string, string>();
  const wrong: string[] = [];
  // As mail programs write them, too: "Ada" <ada@example.com>, Otto <otto@example.com>
  for (const part of text.replace(/"[^"]*"/g, " ").split(/[\s,;<>]+/)) {
    if (!part) continue;
    if (/^[^@]+@[^@.]+(\.[^@.]+)+$/.test(part)) good.set(part.toLowerCase(), part);
    else wrong.push(part);
  }
  // With an address beside them, the words are a name.
  return { good: [...good.values()], wrong: text.includes("<") ? wrong.filter(w => w.includes("@")) : wrong };
}

/** One to tell somebody, without letters that look alike. */
export function firstPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let made = "";
  while (made.length < 14)
    // The last bytes would make the first letters likelier.
    for (const byte of crypto.getRandomValues(new Uint8Array(32)))
      if (made.length < 14 && byte < 256 - (256 % letters.length)) made += letters[byte % letters.length];
  return made;
}

/**
 * An account of the workspace's own, or of none, with a password to begin with.
 * Half of one is taken away again. With an email, they can sign in once they
 * opened the link that is sent to it, unless Atom is set up to do without.
 */
export async function addPerson(
  tenant: string | undefined,
  person: { name: string; password: string; email?: string; roles: string[] },
) {
  const { name, password, email, roles } = person;
  const { id } = await atom.createEntity({
    kind: "human",
    name,
    tenant_id: tenant,
    attributes: email ? { email } : {},
  });
  try {
    await atom.setPassword(id, password);
    if (tenant) await atom.addMember(tenant, id, roles);
  } catch (e) {
    await atom.deleteEntity(id).catch(() => {});
    throw e;
  }
  if (email) await atom.resendVerification(email).catch(() => {});
}
