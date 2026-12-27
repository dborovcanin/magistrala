// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

/** The names that a template takes from one of its maps: `.Bindings.meter`, or `index .Bindings "meter"`. */
function named(template: string, map: string): string[] {
  const all = template.matchAll(
    new RegExp(`\\.${map}\\.([A-Za-z_]\\w*)|index\\s+\\.${map}\\s+"([^"]+)"`, "g"),
  );
  return [...new Set([...all].map(m => m[1] ?? m[2] ?? ""))];
}

/** What is chosen for each device: `.Bindings.<slot>`. */
export const slotsIn = (template: string) => named(template, "Bindings");

/** What is written for each device: `.Vars.<name>`. */
export const valuesIn = (template: string) => named(template, "Vars");
