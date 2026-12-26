// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Where one thing is, to look at or to choose.

import { type ComponentProps, lazy, Suspense, useMemo } from "react";
import { type Place, readPlace, writtenPlace } from "../lib/places";
import { Alone } from "./kit";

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
