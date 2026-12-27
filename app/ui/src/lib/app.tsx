// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Who is signed in, in which workspace, and as what.

import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useState } from "react";
import { Link, type LinkProps, useNavigate, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { ApiError, onSignedOut } from "../api/client";

/** Who a screen is for. `platform`: whoever runs the installation; `anybody`: in whichever workspace. */
export type Need = "anybody" | "platform" | "member" | atom.Role;

interface App {
  me: string;
  workspace: atom.Workspace;
  /** The first of those they may open, and how many there are. */
  workspaces: atom.Workspace[];
  inAll: number;
  /** Their account was made in this workspace, and can't be in another. */
  bound: boolean;
  /** Everyone is a member; an admin is an operator too, and an operator a viewer. */
  is: (role: "member" | atom.Role) => boolean;
  /** Opens another workspace, at this path. */
  switchTo: (id: string, path?: string) => void;
}

const Context = createContext<App | null>(null);

export function useApp(): App {
  const app = use(Context);
  if (!app) throw new Error("not signed in");
  return app;
}

const LAST = "workspace";

export type Access =
  | { state: "loading" }
  | { state: "failed"; error: unknown; again: () => void }
  | { state: "signed-out" }
  | { state: "nowhere" }
  /** `out`: the session ended while they worked. What they typed stays. */
  | { state: "in"; app: App; out: boolean };

export function useAccess(): Access & { enter: () => Promise<void> } {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [out, setOut] = useState(false);
  useEffect(() => onSignedOut(() => setOut(true)), []);
  const enter = useCallback(async () => {
    await client.invalidateQueries();
    setOut(false);
  }, [client]);
  const session = useQuery({ queryKey: ["session"], queryFn: currentSession, staleTime: Infinity });
  const me = session.data?.session?.entityId;
  const spaces = useQuery({
    queryKey: ["workspaces", me],
    queryFn: ({ signal }) => atom.workspaces({}, { signal }),
    enabled: Boolean(me),
    staleTime: 5 * 60_000,
  });
  // Whoever runs the installation sees all of them, but Atom keeps such an account in its own.
  const home = session.data?.session?.tenantId;
  const listed = useMemo(
    () => (home ? spaces.data?.items.filter(w => w.id === home) : spaces.data?.items),
    [spaces.data, home],
  );
  const inAll = home ? 1 : (spaces.data?.total ?? listed?.length ?? 0);
  const wanted = home ?? params.get("tenant") ?? localStorage.getItem(LAST) ?? "";
  // Of very many workspaces only the first are listed: the wanted one may be another.
  const beyond = Boolean(wanted && listed && inAll > listed.length && !listed.some(w => w.id === wanted));
  const other = useQuery({
    queryKey: ["workspaces", me, "one", wanted],
    queryFn: async ({ signal }) => {
      try {
        return await atom.workspace(wanted, { signal });
      } catch (e) {
        if (e instanceof ApiError && [400, 403, 404].includes(e.status)) return null;
        throw e;
      }
    },
    enabled: beyond,
    staleTime: 5 * 60_000,
  });
  const extra = beyond ? other.data : null;
  const all = useMemo(() => (extra && listed ? [extra, ...listed] : listed), [extra, listed]);
  const workspace =
    extra === undefined
      ? undefined
      : (all?.find(w => w.id === wanted) ??
        // One that is closed is opened only when they ask for it.
        all?.find(w => (w.status ?? "active") === "active") ??
        all?.[0]);
  const roles = useQuery({
    queryKey: ["roles", me, workspace?.id],
    queryFn: () => atom.myRoles(workspace?.id ?? ""),
    enabled: Boolean(workspace),
    staleTime: 60_000,
  });

  const switchTo = useCallback(
    (id: string, path = "/home") => {
      localStorage.setItem(LAST, id);
      navigate(`${path}?tenant=${id}`);
    },
    [navigate],
  );
  const held = roles.data?.roles;
  const app = useMemo((): App | undefined => {
    if (!me || !workspace || !all || !held) return;
    const rank = Math.min(3, ...atom.ROLES.flatMap((r, i) => (held.includes(r) ? i : [])));
    return {
      me,
      workspace,
      workspaces: all,
      inAll,
      bound: Boolean(home),
      switchTo,
      is: role => role === "member" || atom.ROLES.indexOf(role) >= rank,
    };
  }, [me, workspace, all, inAll, home, held, switchTo]);

  useEffect(() => {
    if (workspace) localStorage.setItem(LAST, workspace.id);
  }, [workspace]);

  if (app) return { state: "in", app, out, enter };
  if (session.isPending) return { state: "loading", enter };
  if (out || (session.data && !me)) return { state: "signed-out", enter };
  for (const q of [session, spaces, other, roles])
    if (q.error) return { state: "failed", error: q.error, again: () => void q.refetch(), enter };
  return { state: all && !all.length ? "nowhere" : "loading", enter };
}

/** The session may have run out while the page was closed, and can be renewed. */
async function currentSession(): Promise<atom.Session> {
  try {
    return await atom.session();
  } catch {
    try {
      await atom.renewSession();
      return await atom.session();
    } catch (error) {
      if ((error as { status?: number }).status === 401) return { authenticated: false };
      throw error;
    }
  }
}

export function AppProvider({ app, children }: { app: App; children: ReactNode }) {
  return <Context value={app}>{children}</Context>;
}

/** Whoever is signed in. */
export function useMe() {
  const { me } = useApp();
  return useQuery({
    queryKey: ["entity", me],
    queryFn: ({ signal }) => atom.entity(me, { signal }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Whether they look after the whole installation. */
export function useRunsPlatform() {
  return useQuery({
    queryKey: ["runs-platform"],
    queryFn: ({ signal }) => atom.runsPlatform({ signal }),
    staleTime: 5 * 60_000,
  });
}

/** An address in this workspace: it says which one where there are several. */
export function useTo() {
  const { workspace, workspaces } = useApp();
  const named = workspaces.length > 1 ? workspace.id : undefined;
  return useCallback(
    (path: string) => (named ? `${path}${path.includes("?") ? "&" : "?"}tenant=${named}` : path),
    [named],
  );
}

export function To({ to, ...rest }: LinkProps & { to: string }) {
  return <Link to={useTo()(to)} {...rest} />;
}

export function useGo() {
  const navigate = useNavigate();
  const to = useTo();
  return useCallback((path: string, replace = false) => void navigate(to(path), { replace }), [navigate, to]);
}

/** What the person may do with a record: `may("update")`. */
export function useMay(model: atom.Model | "Workspace", id: string | undefined) {
  const { workspace } = useApp();
  const answer = useQuery({
    queryKey: ["access", workspace.id, model, id],
    queryFn: ({ signal }) => atom.access(workspace.id, model, id ?? "", { signal }),
    enabled: Boolean(id),
  });
  return { may: (action: string) => answer.data?.has(action) ?? false, ready: !id || !answer.isPending };
}

/** After a change: everything shown of this workspace may be another. */
export function useChanged() {
  const client = useQueryClient();
  return useCallback(() => {
    // Counting may take long, and nobody waits for it.
    void client.invalidateQueries({ queryKey: ["count"] });
    const kept = ["session", "count"];
    return client.invalidateQueries({ predicate: q => !kept.includes(String(q.queryKey[0])) });
  }, [client]);
}

export function useRecord<M extends atom.Model>(model: M, id: string | undefined, joins?: string[]) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["record", workspace.id, model, id, joins],
    queryFn: ({ signal }) => atom.get(workspace.id, model, id ?? "", joins, { signal }),
    enabled: Boolean(id),
  });
}

export function useRecords<M extends atom.Model>(model: M, q: atom.ListQuery, enabled = true) {
  const { workspace } = useApp();
  return useQuery({
    queryKey: ["records", workspace.id, model, q],
    queryFn: ({ signal }) => atom.list(workspace.id, model, q, { signal }),
    enabled,
  });
}

const PAGE = 50;
/** As long as a number is worth waiting for. */
const PATIENCE = 20_000;

/**
 * How many there are, or null where that takes too long to find out. Counting
 * may take many times longer than reading a page, so nothing waits for it.
 */
export function useCount(model: atom.Model, { search, filters }: atom.ListQuery = {}, enabled = true) {
  const { workspace } = useApp();
  const count = useQuery({
    queryKey: ["count", workspace.id, model, search || undefined, filters],
    queryFn: async ({ signal }) => {
      const q = { search, filters, limit: 1, total: true };
      const enough = AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]);
      return (await atom.list(workspace.id, model, q, { signal: enough })).total ?? 0;
    },
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  return count.isError ? null : count.data;
}

/** Records a page at a time. They are only counted where one page doesn't have them all. */
export function usePages<M extends atom.Model>(model: M, q: atom.ListQuery, enabled = true) {
  const { workspace } = useApp();
  const pages = useInfiniteQuery({
    queryKey: ["records", workspace.id, model, "pages", q],
    queryFn: ({ pageParam, signal }) =>
      atom.list(workspace.id, model, { ...q, limit: PAGE, after: pageParam }, { signal }),
    initialPageParam: undefined as { id: string; sort?: unknown } | undefined,
    getNextPageParam: last => {
      const end = last.items.at(-1);
      if (last.items.length < PAGE || !end) return undefined;
      return { id: end.id, sort: q.sort && (end as Record<string, unknown>)[q.sort.field] };
    },
    placeholderData: keepPreviousData,
    // All pages are read again, one after another: not many, each time they come back to the tab.
    refetchOnWindowFocus: query => (query.state.data?.pages.length ?? 0) <= 3,
    enabled,
  });
  const items = pages.data?.pages.flatMap(p => p.items);
  const counted = useCount(model, q, enabled && pages.hasNextPage && !pages.isPlaceholderData);
  return { pages, items, total: pages.hasNextPage ? counted : items?.length };
}

/** A page at a time, of what is asked for by how many came before it: people, workspaces. */
export function useOffsets<P extends atom.Page<unknown>>(
  queryKey: unknown[],
  read: (offset: number, options: { signal: AbortSignal }) => Promise<P>,
) {
  return useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) => read(pageParam, { signal }),
    initialPageParam: 0,
    getNextPageParam: (last, _, offset) =>
      last.items.length && offset + last.items.length < (last.total ?? 0)
        ? offset + last.items.length
        : undefined,
    placeholderData: keepPreviousData,
  });
}

/** Records that belong to one: the first of them, how many there are, and the way to more. */
export function useParts<M extends atom.Model>(model: M, q: atom.ListQuery, enabled = true) {
  const { pages, items, total } = usePages(model, q, enabled);
  return {
    items,
    total,
    isPending: pages.isPending,
    error: pages.error,
    busy: pages.isFetchingNextPage,
    more: pages.hasNextPage ? () => void pages.fetchNextPage() : undefined,
  };
}
