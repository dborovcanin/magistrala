// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

/** What a template names as `.Bindings.<slot>`. */
export function slotsIn(template: string): string[] {
  return [...new Set([...template.matchAll(/\.Bindings\.([A-Za-z_]\w*)/g)].map(m => m[1] ?? ""))];
}
