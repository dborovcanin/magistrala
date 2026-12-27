// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Light or dark, as the person chose here, or as their system is.

const KEY = "theme";
const system = matchMedia("(prefers-color-scheme: dark)");

export type Theme = "light" | "dark" | "system";

export const chosenTheme = () => (localStorage.getItem(KEY) as Theme | null) ?? "system";
export const isDark = () => document.documentElement.dataset.theme === "dark";

export function applyTheme() {
  const chosen = chosenTheme();
  const own = system.matches ? "dark" : "light";
  document.documentElement.dataset.theme = chosen === "system" ? own : chosen;
}
system.addEventListener("change", applyTheme);
// Paper is white.
addEventListener("beforeprint", () => {
  document.documentElement.dataset.theme = "light";
});
addEventListener("afterprint", applyTheme);

export function chooseTheme(theme: Theme) {
  if (theme === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, theme);
  applyTheme();
}
