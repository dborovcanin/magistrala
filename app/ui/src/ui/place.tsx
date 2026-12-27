// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Where one thing is, or how far it reaches, to look at or to choose.

import { type ComponentProps, lazy, Suspense, useMemo } from "react";
import { type Area, type Place, readArea, readPlace, writtenPlace } from "../lib/places";
import { Alone, Button } from "./kit";

const Lazy = lazy(() => import("./map"));

export const MapView = (p: ComponentProps<typeof Lazy>) => (
  <Alone>
    <Suspense fallback={<span className="wait" style={{ height: "100%" }} />}>
      <Lazy {...p} />
    </Suspense>
  </Alone>
);

export function PlaceMap({ at, name, onPick }: { at?: Place; name: string; onPick?: (at: Place) => void }) {
  const { latitude, longitude } = at ?? {};
  const pins = useMemo(
    () =>
      latitude === undefined || longitude === undefined
        ? []
        : [{ key: "it", at: { latitude, longitude }, name }],
    [latitude, longitude, name],
  );
  return (
    <div className="place">
      <MapView label={`${name} on the map`} pins={pins} onPick={onPick} />
    </div>
  );
}

/** Typed or pasted, or pressed on the map. */
export function PlaceInput({
  value,
  onChange,
  ...input
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="stack" style={{ gap: "0.5rem" }}>
      <input
        {...input}
        className="input"
        placeholder="43.5081, 16.4402"
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <PlaceMap at={readPlace(value)} name="It" onPick={at => onChange(writtenPlace(at))} />
    </div>
  );
}

export function AreaMap({
  area,
  corners = "",
  name,
  onPick,
}: {
  area?: Area;
  /** Those that are chosen so far, as they are written. */
  corners?: string;
  name: string;
  onPick?: (at: Place) => void;
}) {
  const kept = JSON.stringify(area);
  const drawn = useMemo(
    () => (kept ? [{ key: "it", name, area: JSON.parse(kept) as Area, colour: "var(--line-1)" }] : []),
    [kept, name],
  );
  const pins = useMemo(
    () =>
      corners.split("\n").flatMap((line, i) => {
        const at = readPlace(line);
        return at ? [{ key: `${i}`, at, name: `Corner ${i + 1}` }] : [];
      }),
    [corners],
  );
  return (
    <div className="place">
      <MapView label={`${name} on the map`} pins={pins} drawn={drawn} onPick={onPick} />
    </div>
  );
}

/** A corner for each press on the map, or for each line that is typed. */
export function AreaInput({
  value,
  onChange,
  ...input
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const lines = value.split("\n").filter(l => l.trim());
  const area = readArea(value);
  return (
    <div className="stack" style={{ gap: "0.5rem" }}>
      <AreaMap
        area={area}
        corners={value}
        name="It"
        onPick={at =>
          // A round one is moved there.
          onChange(
            area?.type === "circle"
              ? `${writtenPlace(at)}, ${area.radius}`
              : [...lines, writtenPlace(at)].join("\n"),
          )
        }
      />
      <textarea
        {...input}
        className="input code"
        rows={4}
        spellCheck={false}
        placeholder={"43.5081, 16.4402\n43.5102, 16.4455\n43.5047, 16.4471"}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      {lines.length > 0 && (
        <div className="row">
          {lines.length > 1 && (
            <Button small onClick={() => onChange(lines.slice(0, -1).join("\n"))}>
              Take back the last corner
            </Button>
          )}
          <Button small look="quiet" onClick={() => onChange("")}>
            Clear it
          </Button>
        </div>
      )}
    </div>
  );
}
