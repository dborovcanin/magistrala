// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Groups in groups. What is in one is only read once it is opened.

import { Boxes, ChevronRight } from "lucide-react";
import { useState } from "react";
import { To, useParts, useRecords } from "../lib/app";
import { Button, Empty, Problem, Tags } from "./kit";

/** As many groups as are read to know which ones have others in them. */
const LOOK = 200;

export function GroupTree({ inside }: { inside?: string }) {
  const parts = useParts("Group", {
    filters: [inside ? { field: "parent", op: "eq", value: inside } : { field: "parent", op: "is_null" }],
    sort: { field: "name" },
  });
  const ids = parts.items?.map(g => g.id) ?? [];
  const within = useRecords(
    "Group",
    { filters: [{ field: "parent", op: "in", values: ids }], limit: LOOK },
    ids.length > 0,
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const found = within.data?.items;
  const parents = new Set(found?.map(g => g.parent));
  // Where there were too many to look at, any of them may have some.
  const opens = (id: string) => parents.has(id) || (found?.length ?? 0) >= LOOK;
  const turn = (id: string) => {
    const now = new Set(open);
    if (!now.delete(id)) now.add(id);
    setOpen(now);
  };
  if (parts.isPending) return <span className="wait" />;
  if (parts.error) return <Problem error={parts.error} />;
  if (!ids.length) return inside ? <p className="soft">Nothing in it</p> : <Empty title="No groups yet" />;
  return (
    <ul className="tree">
      {parts.items?.map(g => (
        <li key={g.id}>
          <div className="row">
            {opens(g.id) ? (
              <Button
                small
                icon
                look="quiet"
                aria-expanded={open.has(g.id)}
                aria-label={`What is in ${g.name}`}
                onClick={() => turn(g.id)}
              >
                <ChevronRight size={14} />
              </Button>
            ) : (
              <span className="no-turn" />
            )}
            <Boxes size={16} className="soft" />
            <To to={`/group/${g.id}`}>{g.name}</To>
            <Tags of={g.tags} />
          </div>
          {open.has(g.id) && <GroupTree inside={g.id} />}
        </li>
      ))}
      {parts.more && (
        <li>
          <Button small look="quiet" busy={parts.busy} onClick={parts.more}>
            Show more
          </Button>
        </li>
      )}
    </ul>
  );
}
