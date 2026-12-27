// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { Suspense } from "react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { from, loadScreens } from "./screens";

it("shows a screen at once when its code is there", async () => {
  const Devices = from(async () => ({ Devices: () => <h1>Devices</h1> }), "Devices");
  const Broken = from<"Broken">(() => Promise.reject(new Error("offline")), "Broken");
  const open = (Screen: typeof Devices) =>
    renderToString(
      <Suspense fallback="waiting">
        <Screen />
      </Suspense>,
    );
  expect(open(Devices)).toContain("waiting");
  await loadScreens();
  expect(open(Devices)).toContain("<h1>Devices</h1>");
  expect(open(Devices)).not.toContain("waiting");
  expect(open(Broken)).toContain("waiting");
});
