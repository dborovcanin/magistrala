// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The code of a screen is loaded when it is opened, or before that by
// `loadScreens`.

import { type ComponentType, lazy, useState } from "react";

const loads: (() => Promise<unknown>)[] = [];

export function from<K extends string>(
  load: () => Promise<Record<K, ComponentType>>,
  name: K,
): ComponentType {
  let loaded: ComponentType | undefined;
  const get = async () => {
    loaded = (await load())[name];
    return { default: loaded };
  };
  loads.push(get);
  const Late = lazy(get);
  // React shows for at least 300 ms that it waits for a lazy component, even one
  // whose code is there, so that is used by itself. An open screen keeps what it
  // began with: another component would lose what is typed in it.
  return function Screen() {
    const [Shown] = useState(() => loaded ?? Late);
    return <Shown />;
  };
}

/** Loads the code of all screens. What fails is loaded when it is opened. */
export const loadScreens = () => Promise.allSettled(loads.map(load => load()));
