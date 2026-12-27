// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The records that belong to the one on the page: who is connected, what is in
// a group, which gateways hear a device.

import { Plus, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { To, useChanged } from "../lib/app";
import { Button, Card, Empty, Problem } from "./kit";
import { type Kind, Picker } from "./picker";

export interface Item {
  id: string;
  name: string;
  to?: string;
  beside?: ReactNode;
}

export function Part({
  title,
  model,
  items,
  of,
  none,
  add,
  take,
  set,
  children,
}: {
  title: string;
  /** Of the records in it. */
  model?: string;
  items: Item[] | undefined;
  /** What `items` are read from, where there may be more than are shown. */
  of?: { total?: number | null; busy: boolean; more?: () => void };
  none: string;
  /** Adds one, where the person may. */
  add?: { kind: Kind; label: string; on: (id: string) => Promise<unknown>; without?: string[] } | ReactNode;
  take?: { label: string; on: (item: Item) => Promise<unknown> };
  /** The set these are of, as the plan calls it. */
  set?: string;
  children?: ReactNode;
}) {
  const changed = useChanged();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState<string>();
  const run = async (id: string, act: () => Promise<unknown>) => {
    setBusy(id);
    setError(undefined);
    try {
      await act();
      await changed();
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(undefined);
    }
  };
  const chooses = add && typeof add === "object" && "kind" in add ? add : undefined;
  return (
    <Card
      title={title}
      count={of?.total}
      part={model}
      bare
      actions={
        chooses ? (
          <Button
            small
            look="quiet"
            data-action={set ?? "create"}
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            <Plus size={14} /> {chooses.label}
          </Button>
        ) : (
          (add as ReactNode)
        )
      }
    >
      {chooses && adding && (
        <div className="in" style={{ borderBottom: "1px solid var(--line)" }}>
          <Picker
            kind={chooses.kind}
            aria-label={chooses.label}
            placeholder={`Find a ${chooses.kind === "behind" ? "device" : chooses.kind}`}
            value={null}
            without={[...(items?.map(i => i.id) ?? []), ...(chooses.without ?? [])]}
            onChange={async o => {
              if (o && (await run(o.id, () => chooses.on(o.id)))) setAdding(false);
            }}
          />
        </div>
      )}
      {Boolean(error) && (
        <div className="in">
          <Problem error={error} />
        </div>
      )}
      {children}
      {items?.length ? (
        <ul className="items">
          {items.map(i => (
            <li key={i.id} aria-busy={busy === i.id}>
              {i.to ? (
                <To className="cut" to={i.to}>
                  {i.name}
                </To>
              ) : (
                <span className="cut">{i.name}</span>
              )}
              {i.beside}
              {take && (
                <Button
                  small
                  icon
                  look="quiet"
                  aria-label={`${take.label} ${i.name}`}
                  title={take.label}
                  busy={busy === i.id}
                  onClick={() => run(i.id, () => take.on(i))}
                >
                  <X size={14} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : items ? (
        !children && <Empty tight title={none} />
      ) : (
        <div className="in">
          <span className="wait" />
        </div>
      )}
      {of?.more && items && (
        <div className="more">
          <span className="num">
            {items.length} of {of.total?.toLocaleString() ?? "more"}
          </span>
          <Button small look="quiet" busy={of.busy} onClick={of.more}>
            Show more
          </Button>
        </div>
      )}
    </Card>
  );
}
