// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// From when to when, as the person types it.

import type { Range } from "../api/messages";

/** A day and time as the browser asks for it, in the person's own time. */
const typedTime = (at: number) =>
  new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function OwnRange({ of, onChange }: { of: Range; onChange: (to: Range) => void }) {
  return (
    <div className="row">
      {(["from", "to"] as const).map(edge => (
        <label className="row" key={edge}>
          <span className="soft">{edge === "from" ? "From" : "to"}</span>
          <input
            className="input"
            style={{ width: "auto" }}
            type="datetime-local"
            value={typedTime(of[edge])}
            onChange={e => {
              const to = Date.parse(e.target.value);
              if (Number.isFinite(to)) onChange({ ...of, [edge]: to });
            }}
          />
        </label>
      ))}
      {of.from >= of.to && <span className="wrong">The first has to be before the other.</span>}
    </div>
  );
}
