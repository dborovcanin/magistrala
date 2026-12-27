// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A list of records: found, sorted and loaded page by page on the server.

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, LayoutGrid, Search, Table2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { To, useApp, useGo } from "../lib/app";
import { Choice, Empty, Problem } from "./kit";

const PAGE = 50;

export interface Column<R> {
  field: string;
  title: string;
  /** Sort by it on the server. */
  sort?: boolean;
  /** Left out on a phone. */
  extra?: boolean;
  right?: boolean;
  show: (row: R) => ReactNode;
}

/** What was typed, once typing pauses. */
export function usePaused(text: string, wait = 250) {
  const [paused, setPaused] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setPaused(text), wait);
    return () => clearTimeout(timer);
  }, [text, wait]);
  return paused;
}

export function SearchBox({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="search">
      <Search size={15} />
      <input
        className="input"
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        data-action="search"
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}

/** Put on what comes after a list: when it is nearly in sight, the next page is read. */
export function useEnd({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
}: {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage || !end.current) return;
    const seen = new IntersectionObserver(([e]) => e?.isIntersecting && fetchNextPage(), {
      rootMargin: "400px",
    });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  return end;
}

/** Those that are enabled, disabled, or both. In the address, so that others can link to it. */
export function useStates(enabled: atom.Filter, disabled: atom.Filter) {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("state");
  const state = wanted === "enabled" || wanted === "disabled" ? wanted : "all";
  const control = (
    <Choice
      label="State"
      value={state}
      options={[
        ["all", "Any state"],
        ["enabled", "Enabled"],
        ["disabled", "Disabled"],
      ]}
      onChange={to => {
        if (to === "all") params.delete("state");
        else params.set("state", to);
        setParams(params, { replace: true });
      }}
    />
  );
  return { filters: state === "all" ? [] : [state === "enabled" ? enabled : disabled], control };
}

export function RecordList<M extends atom.Model>({
  model,
  columns,
  path,
  search,
  filters,
  joins,
  sort: first = { field: "name" },
  controls,
  card,
  empty,
}: {
  model: M;
  columns: Column<atom.Row<M>>[];
  /** Where a row leads. */
  path: (row: atom.Row<M>) => string;
  /** The label of the search box. */
  search: string;
  filters?: atom.Filter[];
  joins?: string[];
  sort?: { field: string; desc?: boolean };
  controls?: ReactNode;
  /** It may be shown as cards, too, and is at first. */
  card?: (row: atom.Row<M>) => ReactNode;
  empty: ReactNode;
}) {
  const { workspace } = useApp();
  const go = useGo();
  const [text, setText] = useState("");
  const [sort, setSort] = useState(first);
  const [shown, setShown] = useState(() => localStorage.getItem(`${model} as`) ?? "cards");
  const cards = shown === "cards" ? card : undefined;
  const wanted = usePaused(text.trim());
  const ask = { search: wanted, filters: filters?.length ? filters : undefined, sort, joins };
  const pages = useInfiniteQuery({
    queryKey: ["records", workspace.id, model, "pages", ask],
    queryFn: ({ pageParam, signal }) =>
      atom.list(
        workspace.id,
        model,
        { ...ask, limit: PAGE, after: pageParam, total: pageParam === undefined },
        { signal },
      ),
    initialPageParam: undefined as { id: string; sort?: unknown } | undefined,
    getNextPageParam: last => {
      const end = last.items.at(-1);
      if (last.items.length < PAGE || !end) return undefined;
      return { id: end.id, sort: (end as Record<string, unknown>)[sort.field] };
    },
    placeholderData: keepPreviousData,
  });
  const rows = pages.data?.pages.flatMap(p => p.items) ?? [];
  const total = pages.data?.pages[0]?.total;

  const end = useEnd(pages);

  const narrowed = Boolean(wanted || filters?.length);
  return (
    <div className="stack">
      <div className="row">
        <SearchBox label={search} value={text} onChange={setText} />
        {controls}
        {cards && (
          <select
            className="input narrower"
            aria-label="Sort by"
            value={`${sort.field} ${sort.desc ? "down" : ""}`}
            onChange={e => {
              const [field = "", down] = e.target.value.split(" ");
              setSort({ field, desc: down === "down" });
            }}
          >
            {columns
              .filter(c => c.sort)
              .flatMap(c => [
                <option key={c.field} value={`${c.field} `}>{`${c.title} ↑`}</option>,
                <option key={`${c.field} down`} value={`${c.field} down`}>{`${c.title} ↓`}</option>,
              ])}
          </select>
        )}
        {card && (
          <Choice
            label="Shown as"
            value={shown}
            options={[
              ["cards", icon(LayoutGrid, "Cards")],
              ["table", icon(Table2, "Table")],
            ]}
            onChange={as => {
              localStorage.setItem(`${model} as`, as);
              setShown(as);
            }}
          />
        )}
      </div>
      <Problem error={pages.error} again={() => void pages.refetch()} />
      <div className={cards && rows.length ? "stack" : "card"} aria-busy={pages.isFetching}>
        {pages.isPending ? (
          <div className="in stack">
            {[70, 45, 60, 52].map(w => (
              <span className="wait" key={w} style={{ width: `${w}%` }} />
            ))}
          </div>
        ) : cards && rows.length ? (
          <ul className="tiles">
            {rows.map(row => (
              <li className="card tile" key={row.id}>
                {cards(row)}
              </li>
            ))}
          </ul>
        ) : rows.length ? (
          <div className="table links">
            <table>
              <thead>
                <tr>
                  {columns.map(c => (
                    <Heading key={c.field} of={c} sort={sort} onSort={setSort} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr
                    key={row.id}
                    onClick={e => {
                      if (!(e.target as Element).closest("a, button") && !getSelection()?.toString())
                        go(path(row));
                    }}
                  >
                    {columns.map((c, i) => (
                      <td
                        key={c.field}
                        className={[i === 0 && "main-cell", c.extra && "extra", c.right && "right"]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        {i === 0 ? <To to={path(row)}>{c.show(row) ?? "Unnamed"}</To> : c.show(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : narrowed ? (
          <Empty title="Nothing matches">
            <p>Try another word, or fewer filters.</p>
          </Empty>
        ) : (
          !pages.error && empty
        )}
        {rows.length > 0 && (
          <div className="more" ref={end}>
            <span className="num">
              {total !== undefined && total > rows.length
                ? `${rows.length} of ${total.toLocaleString()}`
                : `${rows.length} in all`}
            </span>
            {pages.isFetchingNextPage && <span>Loading more…</span>}
          </div>
        )}
      </div>
    </div>
  );
}

const icon = (Icon: typeof Search, text: string) => (
  <>
    <Icon size={16} /> <span className="gone">{text}</span>
  </>
);

export function Heading<R>({
  of: c,
  sort,
  onSort,
}: {
  of: Column<R>;
  sort: { field: string; desc?: boolean };
  onSort: (sort: { field: string; desc?: boolean }) => void;
}) {
  const on = sort.field === c.field;
  const Arrow = sort.desc ? ArrowDown : ArrowUp;
  return (
    <th
      data-field={c.field}
      className={[c.extra && "extra", c.right && "right"].filter(Boolean).join(" ")}
      aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
    >
      {c.sort ? (
        <button type="button" onClick={() => onSort({ field: c.field, desc: on && !sort.desc })}>
          {c.title} {on && <Arrow size={12} />}
        </button>
      ) : (
        c.title
      )}
    </th>
  );
}
