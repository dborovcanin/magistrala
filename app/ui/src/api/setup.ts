// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// How new devices get their first settings: the bootstrap service.

import type { Page } from "./atom";
import { call, query, request } from "./client";

export interface Slot {
  name: string;
  type: "device" | "channel" | "cert";
  required: boolean;
}

export type ContentType = "application/json" | "application/yaml" | "application/toml" | "text/plain";

export interface Profile {
  id: string;
  name: string;
  description?: string;
  /** How the template is filled in: "raw" is given as it is. */
  content_format: "go-template" | "json" | "yaml" | "toml" | "raw";
  /** What the device is told it gets. */
  content_type: ContentType;
  content_template?: string;
  /** Values that a device has unless it has its own. */
  defaults?: Record<string, unknown>;
  binding_slots?: Slot[];
}

export interface Certificates {
  client_cert?: string;
  client_key?: string;
  ca_cert?: string;
}

export interface Enrollment extends Certificates {
  id: string;
  name?: string;
  external_id: string;
  external_key?: string;
  bootstrap_key_version?: number;
  status: "enabled" | "disabled";
  /** Without a profile it is given its own content. */
  profile_id?: string;
  content?: string;
  render_context?: Record<string, unknown>;
}

export interface Binding {
  slot: string;
  type: Slot["type"];
  resource_id: string;
}
/** What was copied of a device or channel when it was chosen. */
export interface Bound extends Binding {
  snapshot?: { name?: string };
  updated_at?: string;
}

type Signal = { signal?: AbortSignal };
interface Ask {
  text?: string;
  offset?: number;
  limit?: number;
}

const at = (workspace: string, rest: string) => `/bootstrap/${workspace}/devices${rest}`;

export async function profiles(
  workspace: string,
  { text, offset, limit = 50 }: Ask,
  { signal }: Signal = {},
): Promise<Page<Profile>> {
  const page = await call<{ total: number; profiles: Profile[] | null }>(
    at(workspace, `/bootstrap/profiles${query({ name: text, offset, limit })}`),
    { signal },
  );
  return { items: page.profiles ?? [], total: page.total };
}
export const profile = (workspace: string, id: string, { signal }: Signal = {}) =>
  call<Profile>(at(workspace, `/bootstrap/profiles/${id}`), { signal });
export const createProfile = (workspace: string, profile: Omit<Profile, "id">) =>
  call<Profile>(at(workspace, "/bootstrap/profiles"), { body: profile });
/** A whole profile in a file, as JSON, YAML or TOML. */
export const uploadProfile = (workspace: string, text: string, type: ContentType) =>
  call<Profile>(at(workspace, "/bootstrap/profiles/upload"), { body: text, type });
export const updateProfile = (workspace: string, id: string, profile: Partial<Profile>) =>
  call<Profile>(at(workspace, `/bootstrap/profiles/${id}`), { method: "PATCH", body: profile });
export const deleteProfile = (workspace: string, id: string) =>
  call<void>(at(workspace, `/bootstrap/profiles/${id}`), { method: "DELETE" });

export type Status = "all" | Enrollment["status"];

export async function enrollments(
  workspace: string,
  { text, offset, limit = 50, status = "all" }: Ask & { status?: Status },
  { signal }: Signal = {},
): Promise<Page<Enrollment>> {
  const find = async (by: Record<string, string | undefined>) => {
    const page = await call<{ total: number; configs: Enrollment[] | null }>(
      at(workspace, `/configs${query({ ...by, status, offset, limit })}`),
      { signal },
    );
    return { items: page.configs ?? [], total: page.total };
  };
  const named = await find({ name: text });
  // By a part of the name, or by the whole serial: the service knows no other way.
  return text && !named.total ? find({ external_id: text }) : named;
}
export const enrollment = (workspace: string, id: string, { signal }: Signal = {}) =>
  call<Enrollment>(at(workspace, `/configs/${id}`), { signal });
/** Answers with the id of the new enrollment. It may ask from then on. */
export async function enroll(
  workspace: string,
  enrollment: Partial<Enrollment> & { external_id: string },
): Promise<string> {
  const answer = await request(at(workspace, "/configs"), { body: enrollment });
  return answer.headers.get("Location")?.split("/").at(-1) ?? "";
}
/** What is left out, or empty, stays as it was. */
export const updateEnrollment = (workspace: string, id: string, change: Partial<Enrollment>) =>
  call<void>(at(workspace, `/configs/${id}`), { method: "PATCH", body: change });
/** All three are written, and those left out are taken away. */
export const setCertificates = (workspace: string, id: string, all: Certificates) =>
  call<void>(at(workspace, `/configs/certs/${id}`), { method: "PATCH", body: all });
export const setEnrolled = (workspace: string, id: string, enabled: boolean) =>
  call<void>(at(workspace, `/configs/${id}/${enabled ? "enable" : "disable"}`), { body: {} });
export const deleteEnrollment = (workspace: string, id: string) =>
  call<void>(at(workspace, `/configs/${id}`), { method: "DELETE" });

const enrolled = (workspace: string, id: string, rest: string) =>
  at(workspace, `/bootstrap/enrollments/${id}${rest}`);
export const assignProfile = (workspace: string, id: string, profile: string) =>
  call<void>(enrolled(workspace, id, "/profile"), { method: "PATCH", body: { profile_id: profile } });
export const bindings = async (workspace: string, id: string, { signal }: Signal = {}) =>
  (await call<{ bindings: Bound[] | null }>(enrolled(workspace, id, "/bindings"), { signal })).bindings ?? [];
/** All of them at once: those left out are taken away. */
export const bind = (workspace: string, id: string, bindings: Binding[]) =>
  call<void>(enrolled(workspace, id, "/bindings"), { method: "PUT", body: { bindings } });
/** Copies its device and channel again, as they are now. */
export const refreshBindings = (workspace: string, id: string) =>
  call<void>(enrolled(workspace, id, "/bindings/refresh"), { body: {} });

export interface Given extends Certificates {
  content_type: ContentType;
  content: string;
}
/** What a device would be given, without asking as the device. Its certificates aren't in it. */
export const preview = (workspace: string, profile: string, enrollment: string) =>
  call<Given>(at(workspace, `/bootstrap/profiles/${profile}/render-preview`), {
    body: { config_id: enrollment },
  });

/** Where a device asks. No session is needed, so none is renewed when it is refused. */
export const deviceAsks = (serial: string, step: "challenges" | "configurations") =>
  `/bootstrap/devices/bootstrap/${step}/${encodeURIComponent(serial)}`;
export const askAsDevice = <T>(serial: string, step: "challenges" | "configurations", body: unknown) =>
  call<T>(deviceAsks(serial, step), { body, once: true });
