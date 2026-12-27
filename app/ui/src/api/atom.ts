// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Atom: who is who, what there is, and who may do what.

import { ApiError, call, query, renew } from "./client";
import type { components } from "./schema";

type Schemas = components["schemas"];

export interface Models {
  Human: Schemas["Human"];
  Device: Schemas["Device"] & { status?: string };
  DeviceType: Schemas["DeviceType"];
  DeviceTypeVersion: Schemas["DeviceTypeVersion"];
  GatewayLink: Schemas["GatewayLink"];
  Channel: Schemas["Channel"];
  Publisher: Schemas["Publisher"];
  Subscriber: Schemas["Subscriber"];
  Group: Schemas["Group"];
  GroupDevice: Schemas["GroupDevice"];
  GroupChannel: Schemas["GroupChannel"];
  Dashboard: Schemas["Dashboard"];
  Team: Schemas["Team"];
  TeamMember: Schemas["TeamMember"];
}
export type Model = keyof Models;

/** A record with the fields of those it was joined with, as `device.name`. */
export type Row<M extends Model> = Models[M] & { [joined: `${string}.${string}`]: unknown };

export interface Filter {
  field: string;
  op: "eq" | "ne" | "lt" | "le" | "gt" | "ge" | "in" | "is_null" | "not_null";
  value?: string | number | boolean;
  values?: string[];
}

export interface ListQuery {
  search?: string;
  filters?: Filter[];
  sort?: { field: string; desc?: boolean };
  joins?: string[];
  limit?: number;
  /** The last record there is, with what it was sorted by. */
  after?: { id: string; sort?: unknown };
  total?: boolean;
}

export interface Page<T> {
  items: T[];
  total?: number;
}

type Signal = { signal?: AbortSignal };

const app = <T>(what: string, body: unknown, signal?: AbortSignal) =>
  call<T>(`/atom/app/${what}`, { method: "POST", body, signal });

export const list = <M extends Model>(tenant: string, model: M, q: ListQuery = {}, { signal }: Signal = {}) =>
  app<Page<Row<M>>>("list", { tenant_id: tenant, model, ...q, search: q.search || undefined }, signal);

export const get = <M extends Model>(
  tenant: string,
  model: M,
  id: string,
  joins?: string[],
  { signal }: Signal = {},
) => app<Row<M>>("get", { tenant_id: tenant, model, id, joins }, signal);

/** A field that holds JSON is written as text. */
export const written = (values: object) =>
  Object.fromEntries(
    Object.entries(values).map(([key, v]) => [
      key,
      v !== null && typeof v === "object" ? JSON.stringify(v) : v,
    ]),
  );

export const create = (tenant: string, model: Model, values: object) =>
  app<{ id: string }>("create", { tenant_id: tenant, model, values: written(values) });

/**
 * Changes only the fields given. `revision` is the one that was read, for a
 * model that counts them: nobody's change is lost.
 */
export async function update(tenant: string, model: Model, id: string, values: object, revision?: number) {
  if (!Object.keys(values).length) return;
  const change = { tenant_id: tenant, model, id, values: written(values), expected_revision: revision };
  try {
    await app<{ id: string }>("update", change);
  } catch (error) {
    if (revision !== undefined && error instanceof ApiError && error.status === 409)
      throw new ApiError(
        409,
        "Somebody else changed it while you did. Load it again to see that, then make your change.",
      );
    throw error;
  }
}

/** `revision` as for a change, of a model that counts them. */
export const remove = (tenant: string, model: Model, id: string, revision?: number) =>
  app<void>("delete", { tenant_id: tenant, model, id, expected_revision: revision });

export const setMember = (
  tenant: string,
  model: Model,
  id: string,
  field: string,
  member: string,
  gone = false,
) => app<void>("members", { tenant_id: tenant, model, id, field, member, remove: gone });

/** One of several changes made together. */
export type Write =
  | { op: "create"; model: Model; values: object }
  | { op: "update"; model: Model; id: string; values: object }
  | { op: "delete"; model: Model; id: string }
  | { op: "members"; model: Model; id: string; field: string; member: string; remove?: boolean };

/** Makes all of these changes, or none of them: a hundred at most. */
export const write = (tenant: string, writes: Write[]) =>
  app<Page<{ id: string }>>("write", {
    tenant_id: tenant,
    writes: writes.map(w => ("values" in w ? { ...w, values: written(w.values) } : w)),
  });

/** Everything the person may do with one record, in one question. */
export async function access(
  tenant: string,
  model: Model | "Workspace",
  id: string,
  { signal }: Signal = {},
): Promise<Set<string>> {
  const answer = await app<{ actions: { action: string; allowed: boolean }[] }>(
    "access",
    { tenant_id: tenant, model, id },
    signal,
  );
  return new Set(answer.actions.filter(a => a.allowed).map(a => a.action));
}

export interface Grant {
  id: string;
  grant?: string | null;
  principal_id?: string | null;
  group_type?: string | null;
  group_id?: string | null;
  expires_at?: number | null;
}

export const grants = (tenant: string, model: Model, id: string, { signal }: Signal = {}) =>
  call<{ items: Grant[] }>(
    `/atom/app/grants${query({ tenant_id: tenant, resource_type: model, resource_id: id })}`,
    { signal },
  );

export const share = (
  tenant: string,
  model: Model,
  id: string,
  template: string,
  who: { person: string } | { team: string },
) =>
  app<{ id: string }>("grants", {
    tenant_id: tenant,
    template,
    resource: { type: model, id },
    ...("person" in who
      ? { principal: { type: "human", id: who.person } }
      : { group: { type: "Team", id: who.team } }),
  });

export const unshare = (tenant: string, id: string) =>
  call<void>(`/atom/app/grants/${id}${query({ tenant_id: tenant })}`, { method: "DELETE" });

// Signing in

export interface Session {
  authenticated: boolean;
  /** `tenantId`: the workspace that the account was made in, and cannot leave. */
  session?: { entityId: string; tenantId?: string | null };
}

export const session = () => call<Session>("/atom/auth/session", { once: true });
export async function renewSession() {
  if (!(await renew())) throw new ApiError(401, "");
}
export const signIn = (identifier: string, secret: string) =>
  call<void>("/atom/auth/login", { body: { identifier, secret }, once: true });
export const signOut = () => call<void>("/atom/auth/logout", { method: "POST", once: true });
export async function changePassword(current: string, next: string) {
  // A 401 to the change says that the password is wrong, not that they are
  // signed out: the session is renewed before it, where it has to be.
  await call<Session>("/atom/auth/session");
  const body = { current_password: current, new_password: next };
  await call<void>("/atom/auth/password/change", { body, once: true });
}

// An account of one's own. None of these need a session.

export const publicConfig = () =>
  call<{ self_registration_enabled: boolean; oauth_providers: string[] }>("/atom/auth/public-config", {
    once: true,
  });
export const register = (name: string, email: string, password: string) =>
  call<void>("/atom/auth/signup", { body: { name, email, password }, once: true });
export const resendVerification = (email: string) =>
  call<void>("/atom/auth/email/resend", { body: { email }, once: true });
export const verifyEmail = (token: string) =>
  call<{ verified: boolean }>(`/atom/auth/email/verify${query({ token })}`, { once: true });
export const askPasswordReset = (email: string) =>
  call<void>("/atom/auth/password/reset/request", { body: { email }, once: true });
export const resetPassword = (token: string, password: string) =>
  call<void>("/atom/auth/password/reset", { body: { token, password }, once: true });

/** Where signing in with an account of another service begins. `bound` is asked for again at its end. */
export const signInWith = (provider: string, bound: string) =>
  `/atom/auth/oauth/${provider}/start${query({ client_state: bound })}`;
export const endSignInWith = (code: string, bound: string) =>
  call<void>("/atom/auth/oauth/exchange", { body: { code, client_state: bound }, once: true });

/** Atom wants a sign-in of the last minutes for this. */
export const askEmailChange = (email: string) =>
  call<void>("/atom/auth/email/change/request", { body: { new_email: email }, once: true });
export const confirmEmailChange = (token: string) =>
  call<void>("/atom/auth/email/change/confirm", { body: { token }, once: true });

// Access tokens, for programs that act for a person

/** One action on one model; everywhere, or in one workspace, or on one record. */
export interface Scope {
  model: string;
  action: string;
  tenant_id?: string | null;
  record_id?: string | null;
}
export interface AccessToken {
  credential_id: string;
  name: string;
  description?: string | null;
  status: string;
  /** Without scopes it may do all that its owner may. */
  scoped: boolean;
  scopes: Scope[];
  expires_at?: string | null;
  last_used_at?: string | null;
  created_at: string;
}
export const accessTokens = ({ signal }: Signal = {}) =>
  call<Page<AccessToken>>(`/atom/access-tokens${query({ status: "active", limit: 100 })}`, { signal });
/** The token itself is only in this answer. */
export const createAccessToken = (
  values: Pick<AccessToken, "name" | "scopes"> & { description?: string; expires_at?: string },
) => call<{ credential_id: string; token: string }>("/atom/access-tokens", { body: values });
export const setScopes = (id: string, scopes: Scope[]) =>
  call<void>(`/atom/access-tokens/${id}/scopes`, { method: "PUT", body: { scopes } });
export const revokeAccessToken = (id: string) =>
  call<void>(`/atom/access-tokens/${id}`, { method: "DELETE" });

// Invitations by email

export type InvitationState = "pending" | "accepted" | "rejected" | "revoked";
export interface Invitation {
  id: string;
  tenant_id: string;
  invitee_email: string | null;
  invitee_name: string | null;
  roles: string[];
  created_at: string;
  accepted_at?: string | null;
  rejected_at?: string | null;
  revoked_at?: string | null;
}
/** The most members, or invitations, that Atom gives at once, whatever it is asked for. */
const MOST = 100;

export const invitations = (
  tenant: string,
  state: InvitationState,
  offset: number,
  { signal }: Signal = {},
) =>
  call<Page<Invitation>>(`/atom/tenants/${tenant}/invitations${query({ state, offset, limit: MOST })}`, {
    signal,
  });
/** Those the person got, and did not answer. */
export const myInvitations = ({ signal }: Signal = {}) =>
  call<Page<Invitation>>(`/atom/invitations${query({ state: "pending", limit: MOST })}`, { signal });
export const answerInvitation = (tenant: string, answer: "accept" | "reject") =>
  call<void>(`/atom/tenants/${tenant}/invitations/${answer}`, { method: "POST" });
export const invite = (tenant: string, email: string, roles: string[]) =>
  call<Invitation>(`/atom/tenants/${tenant}/invitations`, { body: { invitee_email: email, roles } });
export const uninvite = (tenant: string, id: string) =>
  call<void>(`/atom/tenants/${tenant}/invitations/${id}`, { method: "DELETE" });
export const acceptInvitation = (token: string) =>
  call<{ tenant_id: string }>("/atom/invitations/accept", { body: { token } });

// Workspaces, and who is in them

export interface Workspace {
  id: string;
  name: string;
  /** What its devices may write in topics in place of the id. */
  alias?: string | null;
  status?: "active" | "inactive" | "frozen" | "deleted";
  created_at?: string;
}
export type Role = "admin" | "operator" | "viewer";
export const ROLES: Role[] = ["admin", "operator", "viewer"];

/** What Atom finds workspaces and people by. */
type Find = Partial<Record<"q" | "status" | "deleted" | "order" | "dir", string>> & {
  limit?: number;
  offset?: number;
};
/** Those the person may see, by name. */
export const workspaces = (ask: Find = {}, { signal }: Signal = {}) =>
  call<Page<Workspace>>(`/atom/tenants${query({ order: "name", dir: "asc", limit: MOST, ...ask })}`, {
    signal,
  });
const onPlatform =
  (action: string) =>
  async ({ signal }: Signal = {}) => {
    const platform = { model: "Platform", id: "00000000-0000-0000-0000-000000000000", action };
    return (await app<{ allowed: boolean }>("check", platform, signal)).allowed;
  };
export const mayCreateWorkspace = onPlatform("create_tenant");
/** Whether they look after the whole installation. */
export const runsPlatform = onPlatform("manage_platform");
export const workspace = (id: string, { signal }: Signal = {}) =>
  call<Workspace>(`/atom/tenants/${id}`, { signal });
export const createWorkspace = (name: string) => call<Workspace>("/atom/tenants", { body: { name } });
export const updateWorkspace = (id: string, values: { name?: string; alias?: string | null }) =>
  call<Workspace>(`/atom/tenants/${id}`, { method: "PATCH", body: values });
export const setWorkspace = (id: string, to: "enable" | "disable" | "freeze" | "restore") =>
  call<Workspace>(`/atom/tenants/${id}/${to}`, { method: "POST" });
export const deleteWorkspace = (id: string) => call<void>(`/atom/tenants/${id}`, { method: "DELETE" });
export const myRoles = (tenant: string) => call<{ roles: string[] }>(`/atom/tenants/${tenant}/my-roles`);

export interface Entity {
  id: string;
  kind: string;
  name: string;
  external_id?: string | null;
  tenant_id?: string | null;
  status: string;
  attributes: Record<string, unknown>;
  created_at?: string;
  deleted_at?: string | null;
}

/** Several questions in one request, and their answers in that order. */
async function together<T>(asks: string[], signal?: AbortSignal): Promise<T[]> {
  if (!asks.length) return [];
  const body = { query: `{ ${asks.map((ask, i) => `a${i}: ${ask}`).join("\n")} }` };
  const { data } = await call<{ data?: Record<string, T> | null }>("/atom/graphql", { body, signal });
  if (!data) throw new Error("Atom did not answer.");
  return asks.map((_, i) => data[`a${i}`] as T);
}
export interface Memberships {
  total: number;
  items: { tenantId: string; roles: string[] }[];
}
/** What the person is in each of these workspaces. */
export async function myRolesIn(tenants: string[], { signal }: Signal = {}) {
  const roles = await together<string[]>(
    tenants.map(id => `myTenantRoles(tenantId: "${id}")`),
    signal,
  );
  return new Map(tenants.map((id, i) => [id, roles[i] ?? []]));
}
/** Where each of these people is a member, the first few of them. */
export async function workspacesOf(people: string[], { signal }: Signal = {}) {
  const all = await together<Memberships>(
    people.map(id => `memberships(entityId: "${id}", limit: 3) { total items { tenantId roles } }`),
    signal,
  );
  return new Map(people.map((id, i) => [id, all[i]]));
}

export const members = (
  tenant: string,
  ask: { q?: string; id?: string; offset?: number; limit?: number },
  { signal }: Signal = {},
) =>
  call<Page<Entity>>(`/atom/tenants/${tenant}/members${query({ ...ask, limit: ask.limit ?? MOST })}`, {
    signal,
  });
/** People of other workspaces that may be added to this one. */
export const assignable = (tenant: string, q: string, { signal }: Signal = {}) =>
  call<Page<Entity>>(`/atom/tenants/${tenant}/assignable-entities${query({ q, limit: 20 })}`, { signal });
/**
 * The roles of these people. The memberships of a workspace hold its devices
 * too, thousands of them, so each person is asked about, in one request.
 */
export async function rolesOf(tenant: string, ids: string[], { signal }: Signal = {}) {
  const one = (id: string) =>
    `memberships(tenantId: "${tenant}", entityId: "${id}", limit: 1) { items { entityId roles } }`;
  type Answer = { items: { entityId: string; roles: string[] }[] };
  const answers = await together<Answer>(ids.map(one), signal);
  return new Map(answers.flatMap(a => a.items.map(m => [m.entityId, m.roles])));
}
export const addMember = (tenant: string, id: string, roles: string[]) =>
  call<void>(`/atom/tenants/${tenant}/members/${id}`, { method: "PUT", body: { roles } });
export const setRoles = (tenant: string, id: string, roles: string[]) =>
  call<void>(`/atom/tenants/${tenant}/members/${id}`, { method: "PATCH", body: { roles } });
export const removeMember = (tenant: string, id: string) =>
  call<void>(`/atom/tenants/${tenant}/members/${id}`, { method: "DELETE" });

export interface Person {
  id: string;
  name: string;
}

/** People to choose from. Whoever may not see the members gets those they can. */
export async function people(tenant: string, search: string, options: Signal = {}): Promise<Person[]> {
  const [humans, all] = await Promise.all([
    list(tenant, "Human", { search, limit: 50 }, options),
    members(tenant, { q: search }, options).catch(() => ({ items: [] as Entity[] })),
  ]);
  const found = new Map<string, Person>();
  for (const h of humans.items) if (h.name) found.set(h.id, { id: h.id, name: h.name });
  for (const m of all.items) if (m.kind === "human") found.set(m.id, { id: m.id, name: m.name });
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The names of these people and teams, for those that the person may see. */
export async function names(tenant: string, people: string[], teams: string[], options: Signal = {}) {
  const ask = async (model: "Human" | "Team", ids: string[]) => {
    if (!ids.length) return [];
    const filters: Filter[] = [{ field: "id", op: "in", values: ids }];
    return (await list(tenant, model, { filters, limit: ids.length }, options)).items;
  };
  const found = new Map<string, string>();
  for (const r of (await Promise.all([ask("Human", people), ask("Team", teams)])).flat())
    if (r.name) found.set(r.id, r.name);
  // Whoever registered by themselves belongs to no workspace, and is only a member.
  const others = people.filter(id => !found.has(id));
  const rest = await Promise.all(
    others.map(id => members(tenant, { id, limit: 1 }, options).catch(() => ({ items: [] as Entity[] }))),
  );
  for (const m of rest.flatMap(p => p.items)) found.set(m.id, m.name);
  return found;
}

// People and devices themselves

export const createEntity = (
  entity: Pick<Entity, "kind" | "name"> & {
    external_id?: string;
    tenant_id?: string;
    attributes?: Record<string, unknown>;
  },
) => call<Entity>("/atom/entities", { body: { attributes: {}, ...entity } });
export const updateEntity = (
  id: string,
  values: { name?: string; external_id?: string | null; attributes?: { email: string } },
) => call<Entity>(`/atom/entities/${id}`, { method: "PATCH", body: values });
export const entity = (id: string, { signal }: Signal = {}) =>
  call<Entity>(`/atom/entities/${id}`, { signal });
export const setEnabled = (id: string, enabled: boolean) =>
  call<void>(`/atom/entities/${id}/${enabled ? "enable" : "disable"}`, { method: "POST" });
export const deleteEntity = (id: string) => call<void>(`/atom/entities/${id}`, { method: "DELETE" });
export const restoreEntity = (id: string) => call<Entity>(`/atom/entities/${id}/restore`, { method: "POST" });
export const setPassword = (id: string, password: string) =>
  call<void>(`/atom/entities/${id}/password`, { method: "PUT", body: { password } });

/** Everybody who has an account, in whichever workspace. */
export const accounts = (ask: Find, { signal }: Signal = {}) =>
  call<Page<Entity>>(`/atom/entities${query({ kind: "human", ...ask })}`, { signal });
const RUNS = "atom-admin";
/** Who looks after the whole installation. */
export async function platformAdmins({ signal }: Signal = {}) {
  const held = await call<{ principal_id: string; role: string }[]>("/atom/platform-roles", { signal });
  return held.filter(h => h.role === RUNS).map(h => h.principal_id);
}
export const setPlatformAdmin = (id: string, is: boolean) =>
  call<void>(`/atom/platform-roles/${id}/${RUNS}`, { method: is ? "PUT" : "DELETE" });

export interface Credential {
  id: string;
  kind: string;
  status: string;
  created_at: string;
}
export const credentials = (id: string, { signal }: Signal = {}) =>
  call<Page<Credential>>(`/atom/entities/${id}/credentials`, { signal });
/** Makes a key, or keeps the one given. */
export const createKey = (id: string, key?: string) =>
  call<{ credential_id: string; key: string }>(`/atom/entities/${id}/shared-keys`, { body: { key } });
/** A key once more. Atom writes down who looked at it. */
export const revealKey = (entity: string, id: string) =>
  call<{ key: string }>(`/atom/entities/${entity}/shared-keys/${id}/reveal`, { method: "POST" });
export const revokeCredential = (entity: string, id: string) =>
  call<void>(`/atom/entities/${entity}/credentials/${id}`, { method: "DELETE" });
