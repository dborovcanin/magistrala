// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A map with things on it. Loaded only where there is one: use it with `lazy`.

import * as L from "leaflet";
import { Maximize, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Area, Place } from "../lib/places";
import { Button } from "./kit";

// Another server of map pictures has to be allowed in nginx.conf, too.
const PICTURES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const BY =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const SIZE = 24;

export interface Pin {
  key: string;
  at: Place;
  name: string;
  /** Written beside it. */
  says?: string;
  off?: boolean;
  /** From 0 to 1, for a number: how dark it is. */
  part?: number;
}

/** The way that something went, or an outline. */
export interface Drawn {
  key: string;
  name: string;
  way?: Place[];
  area?: Area;
  colour: string;
}

function layerOf({ way, area, colour }: Drawn): L.Path | undefined {
  const edge: L.PathOptions = { color: colour, weight: 3 };
  if (way)
    return L.polyline(
      way.map(p => L.latLng(p.latitude, p.longitude)),
      { ...edge, fill: false },
    );
  const inside: L.PathOptions = { ...edge, weight: 2, fillOpacity: 0.12 };
  if (area?.type === "polygon") return L.polygon(area.coordinates, inside);
  if (area?.type === "circle") return L.circle(area.center, { ...inside, radius: area.radius });
  if (area?.type === "rectangle") return L.rectangle(area.bounds, inside);
}

const NOTHING: Drawn[] = [];

export default function MapView({
  label,
  pins,
  drawn = NOTHING,
  scale,
  about,
  onPick,
}: {
  label: string;
  pins: Pin[];
  /** Below the points. */
  drawn?: Drawn[];
  /** What the lightest and the darkest stand for. */
  scale?: [least: string, most: string];
  /** What there is to say of the one that is chosen. */
  about?: (key: string) => ReactNode;
  /** Where somebody pressed on the map. */
  onPick?: (at: Place) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(undefined);
  const made = useRef(new Map<string, { marker: L.Marker; as: string }>());
  const [chosen, setChosen] = useState<string>();
  /** Those with their words beside them, as far as there is room. */
  const [words, setWords] = useState<string[]>([]);
  const current = useRef({ pins, onPick });
  current.current = { pins, onPick };
  const below = useRef<L.FeatureGroup>(undefined);
  /** Whether somebody looks at a part that they chose. */
  const moved = useRef(false);

  const arrange = useRef(() => {});
  arrange.current = () => {
    const it = map.current;
    if (!it) return;
    const taken: L.Bounds[] = [];
    const shown = current.current.pins.filter(({ at, says = "" }) => {
      const { x, y } = it.latLngToLayerPoint([at.latitude, at.longitude]);
      const half = says.length * 3.5 + 8;
      const place = L.bounds([x - half, y - 30], [x + half, y - 10]);
      if (!says || taken.some(t => t.overlaps(place))) return false;
      return taken.push(place);
    });
    setWords(shown.map(p => p.key));
  };

  const fit = () => {
    const all = L.latLngBounds(current.current.pins.map(p => L.latLng(p.at.latitude, p.at.longitude)));
    if (below.current?.getLayers().length) all.extend(below.current.getBounds());
    moved.current = false;
    if (all.isValid()) map.current?.fitBounds(all, { padding: [36, 36], maxZoom: 15, animate: false });
  };

  useEffect(() => {
    const at = box.current;
    if (!at) return;
    const fingers = matchMedia("(pointer: coarse)").matches;
    // On a page that scrolls, a finger or the wheel scrolls it. Two fingers move the map.
    const it = L.map(at, { scrollWheelZoom: false, dragging: !fingers, worldCopyJump: true });
    it.setView([30, 10], 1);
    it.attributionControl.setPrefix(false);
    // The page tells nobody where it is. This server wants to know who asks.
    L.tileLayer(PICTURES, { attribution: BY, maxZoom: 19, referrerPolicy: "origin" }).addTo(it);
    it.on("click", e => {
      it.scrollWheelZoom.enable();
      current.current.onPick?.({ latitude: e.latlng.lat, longitude: e.latlng.wrap().lng });
    });
    it.on("moveend", () => arrange.current());
    const byHand = () => {
      moved.current = true;
    };
    const leave = () => it.scrollWheelZoom.disable();
    for (const what of ["pointerdown", "wheel", "keydown"])
      at.addEventListener(what, byHand, { passive: true });
    at.addEventListener("pointerleave", leave);
    map.current = it;
    const sized = new ResizeObserver(() => {
      it.invalidateSize({ animate: false });
      if (!moved.current) fit();
    });
    sized.observe(at);
    return () => {
      sized.disconnect();
      made.current.clear();
      it.remove();
      map.current = undefined;
    };
  }, []);

  // Those that stay are kept, so that nothing blinks, or loses the focus, when new messages come
  useEffect(() => {
    const it = map.current;
    if (!it) return;
    const gone = new Set(made.current.keys());
    for (const p of pins) {
      gone.delete(p.key);
      const at = L.latLng(p.at.latitude, p.at.longitude);
      const as = `${p.off} ${p.part} ${p.name} ${p.says} ${words.includes(p.key)}`;
      const old = made.current.get(p.key);
      if (old?.as === as) {
        old.marker.setLatLng(at);
        continue;
      }
      const dot = document.createElement("span");
      dot.className = p.off ? "pin off" : "pin";
      if (p.part !== undefined) dot.style.setProperty("--part", `${Math.round(p.part * 100)}%`);
      if (p.says && words.includes(p.key))
        dot.append(Object.assign(document.createElement("b"), { textContent: p.says }));
      const icon = L.divIcon({ html: dot, className: "pin-at", iconSize: [SIZE, SIZE] });
      const choose = () => setChosen(p.key);
      const marker =
        old?.marker.setLatLng(at).setIcon(icon) ?? L.marker(at, { icon, riseOnHover: true }).addTo(it);
      marker.off().on("click", choose);
      marker.on("keydown", e => (e as L.LeafletKeyboardEvent).originalEvent.key === "Enter" && choose());
      const element = marker.getElement();
      element?.setAttribute("aria-label", p.says ? `${p.name}: ${p.says}` : p.name);
      if (element) element.title = p.name;
      made.current.set(p.key, { marker, as });
    }
    for (const key of gone) {
      made.current.get(key)?.marker.remove();
      made.current.delete(key);
    }
  }, [pins, words]);

  useEffect(() => {
    if (pins.length) arrange.current();
  }, [pins]);

  useEffect(() => {
    const it = map.current;
    if (!it) return;
    const group = L.featureGroup();
    for (const d of drawn) layerOf(d)?.bindTooltip(d.name, { sticky: true }).addTo(group);
    below.current = group.addTo(it);
    // A way grows, and comes in full only after its newest part.
    if (drawn.length && !moved.current) fit();
    return () => {
      group.remove();
    };
  }, [drawn]);

  const who = [...pins, ...drawn].map(p => p.key).join();
  useEffect(() => {
    if (who && !(current.current.onPick && moved.current)) fit();
  }, [who]);

  const said = chosen && pins.some(p => p.key === chosen) && about?.(chosen);
  return (
    <div className={onPick ? "map picks" : "map"}>
      <section ref={box} aria-label={label} />
      {who && (
        <Button small icon aria-label="Show all of it" title="Show all of it" onClick={fit}>
          <Maximize size={14} />
        </Button>
      )}
      {scale && !said && (
        <div className="scale num">
          {scale[0]} <i /> {scale[1]}
        </div>
      )}
      {said && (
        <div className="card chosen" aria-live="polite">
          <div className="grow">{said}</div>
          <Button small icon look="quiet" aria-label="Close" onClick={() => setChosen(undefined)}>
            <X size={14} />
          </Button>
        </div>
      )}
    </div>
  );
}
