// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Tables as text, as spreadsheets read and write them.

/** What a spreadsheet would take for a formula. */
const FORMULA = /^[=+\-@\t\r]/;

export function csv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    let text = String(v);
    if (typeof v === "string" && FORMULA.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map(r => r.map(cell).join(",")).join("\r\n");
}

export interface Line {
  /** Where it starts in the file, counted from 1. */
  at: number;
  cells: string[];
}

/** The lines of a table, without the empty ones. Commas, semicolons or tabs are between its cells. */
export function parse(text: string): Line[] {
  const all = text.replace(/^\uFEFF/, "");
  const first = all.split(/\r?\n/, 1)[0] ?? "";
  const between = [",", ";", "\t"].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const lines: Line[] = [];
  let line: Line = { at: 1, cells: [] };
  let cell = "";
  let quoted = false;
  let row = 1;
  const endCell = () => {
    line.cells.push(cell.startsWith("'") && FORMULA.test(cell.slice(1)) ? cell.slice(1) : cell);
    cell = "";
  };
  const endLine = () => {
    endCell();
    if (line.cells.some(c => c.trim())) lines.push(line);
    line = { at: row, cells: [] };
  };
  for (let i = 0; i < all.length; i++) {
    const c = all[i];
    if (c === "\n") row++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (all[i + 1] === '"') cell += all[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === between) endCell();
    else if (c === "\n") endLine();
    else if (c !== "\r") cell += c;
  }
  endLine();
  return lines;
}

/** Saves a text as a file of the person's. */
export function download(name: string, text: string, type = "text/csv") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}
