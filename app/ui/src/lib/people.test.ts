// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { firstPassword, readEmails } from "./people";

describe("addresses to invite", () => {
  it("are read with commas, lines or spaces between them, each once", () => {
    expect(readEmails("ada@example.com, otto@example.com\nvera@mail.example.com;ADA@example.com ")).toEqual({
      good: ["ADA@example.com", "otto@example.com", "vera@mail.example.com"],
      wrong: [],
    });
  });

  it("are found beside names", () => {
    expect(readEmails('"Lovelace, Ada" <ada@example.com>, Otto <otto@example.com>')).toEqual({
      good: ["ada@example.com", "otto@example.com"],
      wrong: [],
    });
  });

  it("are told apart from what is none", () => {
    expect(readEmails("ada@example.com otto@ vera example@com").wrong).toEqual([
      "otto@",
      "vera",
      "example@com",
    ]);
  });
});

it("a first password is long, and another each time", () => {
  const all = Array.from({ length: 50 }, firstPassword);
  expect(new Set(all).size).toBe(50);
  for (const p of all) expect(p).toMatch(/^[a-zA-Z2-9]{14}$/);
});
