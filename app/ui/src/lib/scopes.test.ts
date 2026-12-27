// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { Scope } from "../api/atom";
import { choiceOf, inWords, isOpen, scopesOf } from "./scopes";

const HERE = "w1";
const scope = (model: string, action: string, record_id?: string, tenant_id = HERE): Scope => ({
  model,
  action,
  tenant_id,
  ...(record_id && { record_id }),
});

describe("scopes of an access token", () => {
  it("are one for each action, and for each record that was chosen", () => {
    const choice = {
      devices: { may: ["read", "update"], only: ["d1", "d2"] },
      groups: { may: ["read"], only: [] },
    };
    expect(scopesOf(choice, HERE)).toEqual([
      scope("Device", "read", "d1"),
      scope("Device", "read", "d2"),
      scope("Device", "update", "d1"),
      scope("Device", "update", "d2"),
      scope("Group", "read"),
    ]);
  });

  it("let new ones be added, whichever were chosen", () => {
    expect(scopesOf({ channels: { may: ["read", "create"], only: ["c1"] } }, HERE)).toEqual([
      scope("Channel", "read", "c1"),
      scope("Channel", "create"),
    ]);
  });

  it("are never for all where only some are wanted, and none is chosen", () => {
    const chosen = { may: ["read_messages", "publish"], only: [], some: true };
    expect(scopesOf({ messages: chosen }, HERE)).toEqual([]);
    expect(isOpen(chosen)).toBe(true);
    expect(isOpen({ ...chosen, only: ["c1"] })).toBe(false);
    expect(isOpen({ ...chosen, some: false })).toBe(false);
    // What is added is new, so there is none to choose.
    expect(isOpen({ ...chosen, may: ["create"] })).toBe(false);
  });

  it("come back as they were chosen", () => {
    const choice = {
      devices: { may: ["read"], only: [] },
      channels: { may: ["read", "create"], only: ["c1"] },
      messages: { may: ["read_messages", "publish"], only: ["c1", "c2"] },
    };
    expect(choiceOf(scopesOf(choice, HERE), HERE)).toEqual({ choice, rest: [] });
  });

  it("are kept where they can't be shown", () => {
    const rest = [
      scope("Device", "read", undefined, "w2"),
      scope("Device", "read", "d1"),
      scope("Device", "update", "d2"),
      scope("Team", "read"),
    ];
    const { choice, rest: left } = choiceOf([...rest, scope("Group", "read")], HERE);
    expect(choice).toEqual({ groups: { may: ["read"], only: [] } });
    expect(left).toEqual(rest);
  });

  it("are said in words", () => {
    const scopes = scopesOf(
      { devices: { may: ["read", "update"], only: ["d1"] }, messages: { may: ["read_messages"], only: [] } },
      HERE,
    );
    expect(inWords([...scopes, scope("Group", "read", undefined, "w2")], HERE)).toEqual([
      "Devices: see, change (1 of them)",
      "Messages: read",
      "Something outside this workspace",
    ]);
  });
});
