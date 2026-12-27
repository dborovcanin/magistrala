// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Who is signed in, in which workspace, and as what.

import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useState } from "react";
import { Link, type LinkProps, useNavigate, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { onSignedOut } from "../api/client";

/** Who a screen is for. `anybody`: in whichever workspace. */
export type Need = "anybody" | "member" | atom.Role;

interface App {
  me: string;
  workspace: atom.Workspace;
  workspaces: atom.Workspace[];
  /** Everyone is a member; an admin is an operator too, and an operator a viewer. */
  is: (role: "member" | atom.Role) => boolean;
  switchTo: (id: string) => void;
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
  const [params, setParams] = useSearchParams();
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
    queryFn: atom.workspaces,
    enabled: Boolean(me),
    staleTime: 5 * 60_000,
  });
  const all = spaces.data?.items;
  const wanted = params.get("tenant") ?? localStorage.getItem(LAST);
  const workspace = all?.find(w => w.id === wanted) ?? all?.[0];
  const roles = useQuery({
    queryKey: ["roles", me, workspace?.id],
    queryFn: () => atom.myRoles(workspace?.id ?? ""),
    enabled: Boolean(workspace),
    staleTime: 60_000,
  });

  const switchTo = useCallback(
    (id: string) => {
      localStorage.setItem(LAST, id);
      setParams({ tenant: id });
    },
    [setParams],
  );
  const held = roles.data?.roles;
  const app = useMemo((): App | undefined => {
    if (!me || !workspace || !all || !held) return;
    const rank = Math.min(3, ...atom.ROLES.flatMap((r, i) => (held.includes(r) ? i : [])));
    return {
      me,
      workspace,
      workspaces: all,
      switchTo,
      is: role => role === "member" || atom.ROLES.indexOf(role) >= rank,
    };
  }, [me, workspace, all, held, switchTo]);

  useEffect(() => {
    if (workspace) localStorage.setItem(LAST, workspace.id);
  }, [workspace]);

  if (app) return { state: "in", app, out, enter };
  if (session.isPending) return { state: "loading", enter };
  if (out || (session.data && !me)) return { state: "signed-out", enter };
  for (const q of [session, spaces, roles])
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
  return useCallback(
    () => client.invalidateQueries({ predicate: q => q.queryKey[0] !== "session" }),
    [client],
  );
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

/** Records that belong to one: the first of them, how many there are, and the way to more. */
export function useParts<M extends atom.Model>(model: M, q: atom.ListQuery, enabled = true) {
  const { workspace } = useApp();
  const pages = useInfiniteQuery({
    queryKey: ["records", workspace.id, model, "parts", q],
    queryFn: ({ pageParam, signal }) =>
      atom.list(
        workspace.id,
        model,
        { ...q, limit: PAGE, after: pageParam, total: pageParam === undefined },
        { signal },
      ),
    initialPageParam: undefined as { id: string; sort?: unknown } | undefined,
    getNextPageParam: last => {
      const end = last.items.at(-1);
      if (last.items.length < PAGE || !end) return undefined;
      return { id: end.id, sort: q.sort && (end as Record<string, unknown>)[q.sort.field] };
    },
    placeholderData: keepPreviousData,
    enabled,
  });
  return {
    items: pages.data?.pages.flatMap(p => p.items),
    total: pages.data?.pages[0]?.total,
    isPending: pages.isPending,
    busy: pages.isFetchingNextPage,
    more: pages.hasNextPage ? () => void pages.fetchNextPage() : undefined,
  };
}
