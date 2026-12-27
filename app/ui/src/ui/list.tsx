// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A list of records: found, sorted and loaded page by page on the server.

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Columns3,
  LayoutGrid,
  Search,
  Table2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type * as atom from "../api/atom";
import { To, useGo, usePages } from "../lib/app";
import { arranged, moved, type Saved, saveColumns, savedColumns } from "../lib/columns";
import { Button, Choice, Empty, Menu, Problem } from "./kit";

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
  bulk,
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
  /** What can be done to the rows that are chosen. */
  bulk?: (rows: atom.Row<M>[], done: () => void) => ReactNode;
  empty: ReactNode;
}) {
  const go = useGo();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const [sort, setSort] = useState(first);
  const [shown, setShown] = useState(() => localStorage.getItem(`${model} as`) ?? "cards");
  const cards = shown === "cards" ? card : undefined;
  const wanted = usePaused(text.trim());
  // In the address, so that it is still there on the way back, and others can link to it.
  useEffect(() => {
    if ((params.get("q") ?? "") === wanted) return;
    setParams(
      now => {
        if (wanted) now.set("q", wanted);
        else now.delete("q");
        return now;
      },
      { replace: true },
    );
  }, [wanted]);
  const ask = { search: wanted, filters: filters?.length ? filters : undefined, sort, joins };
  const { pages, items: rows = [], total } = usePages(model, ask);
  const [saved, setSaved] = useState(() => savedColumns(model));
  const all = arranged(columns, saved);
  const seen = all.filter(c => c.shown).map(c => c.column);
  // Only what is on the page: nothing happens to a row that isn't shown.
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = bulk && !cards ? rows.filter(r => picked.has(r.id)) : [];
  const unpick = () => setPicked(new Set());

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
        {!cards && (
          <ColumnMenu
            of={all.map(({ column, shown }) => ({ field: column.field, title: column.title, shown }))}
            onChange={to => {
              saveColumns(model, to);
              setSaved(to);
            }}
          />
        )}
      </div>
      {bulk && chosen.length > 0 && (
        <section className="chosen-bar" aria-label="What is chosen">
          <span className="num">{chosen.length.toLocaleString()} chosen</span>
          {bulk(chosen, unpick)}
          <Button small look="quiet" onClick={unpick}>
            Choose none
          </Button>
        </section>
      )}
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
                  {bulk && (
                    <th className="pick">
                      <input
                        type="checkbox"
                        aria-label="Choose all that are shown"
                        checked={chosen.length === rows.length}
                        ref={box => {
                          if (box) box.indeterminate = chosen.length > 0 && chosen.length < rows.length;
                        }}
                        onChange={e => setPicked(new Set(e.target.checked ? rows.map(r => r.id) : []))}
                      />
                    </th>
                  )}
                  {seen.map(c => (
                    <Heading key={c.field} of={c} sort={sort} onSort={setSort} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr
                    key={row.id}
                    onClick={e => {
                      if (!(e.target as Element).closest("a, button, .pick") && !getSelection()?.toString())
                        go(path(row));
                    }}
                  >
                    {bulk && (
                      <td className="pick">
                        <input
                          type="checkbox"
                          aria-label={`Choose ${"name" in row && row.name ? row.name : "it"}`}
                          checked={picked.has(row.id)}
                          onChange={e => {
                            const now = new Set(picked);
                            if (e.target.checked) now.add(row.id);
                            else now.delete(row.id);
                            setPicked(now);
                          }}
                        />
                      </td>
                    )}
                    {seen.map((c, i) => (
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
              {!pages.hasNextPage
                ? `${rows.length.toLocaleString()} in all`
                : total
                  ? `${rows.length.toLocaleString()} of ${total.toLocaleString()}`
                  : `The first ${rows.length.toLocaleString()}`}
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

/** Which columns are shown, and in which order. */
function ColumnMenu({
  of: all,
  onChange,
}: {
  of: { field: string; title: string; shown: boolean }[];
  onChange: (to: Saved) => void;
}) {
  const saved = all.map(({ field, shown }) => ({ field, shown }));
  return (
    <Menu label="Columns" button={<Columns3 size={16} />} stays>
      <ul className="columns">
        {all.slice(1).map((c, i) => (
          <li key={c.field}>
            <label className="check grow">
              <input
                type="checkbox"
                checked={c.shown}
                onChange={e =>
                  onChange(saved.map(s => (s.field === c.field ? { ...s, shown: e.target.checked } : s)))
                }
              />
              {c.title}
            </label>
            <Button
              small
              icon
              look="quiet"
              aria-label={`${c.title} further left`}
              disabled={i === 0}
              onClick={() => onChange(moved(saved, c.field, -1))}
            >
              <ChevronUp size={14} />
            </Button>
            <Button
              small
              icon
              look="quiet"
              aria-label={`${c.title} further right`}
              disabled={i === all.length - 2}
              onClick={() => onChange(moved(saved, c.field, 1))}
            >
              <ChevronDown size={14} />
            </Button>
          </li>
        ))}
      </ul>
    </Menu>
  );
}

/** The name of a column, to sort by where the server can. */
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
