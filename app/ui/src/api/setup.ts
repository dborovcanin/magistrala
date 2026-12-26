// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// How new devices get their first settings: the bootstrap service.

import { call, query, request } from "./client";

export interface Slot {
  name: string;
  type: "device" | "channel" | "cert";
  required: boolean;
}

export interface Profile {
  id: string;
  name: string;
  description?: string;
  content_format: "go-template" | "json" | "yaml" | "toml" | "raw";
  content_type: string;
  content_template?: string;
  binding_slots?: Slot[];
  version?: number;
  updated_at?: string;
}

export interface Enrollment {
  id: string;
  name?: string;
  external_id: string;
  status: "enabled" | "disabled";
  profile_id?: string;
  render_context?: Record<string, unknown>;
}

export interface Binding {
  slot: string;
  type: string;
  resource_id: string;
}

const at = (workspace: string, rest: string) => `/bootstrap/${workspace}/devices${rest}`;

export const profiles = (workspace: string, { signal }: { signal?: AbortSignal } = {}) =>
  call<{ total: number; profiles: Profile[] | null }>(
    at(workspace, `/bootstrap/profiles${query({ limit: 100 })}`),
    { signal },
  );
export const createProfile = (workspace: string, profile: Omit<Profile, "id">) =>
  call<Profile>(at(workspace, "/bootstrap/profiles"), { body: profile });
export const updateProfile = (workspace: string, id: string, profile: Partial<Profile>) =>
  call<Profile>(at(workspace, `/bootstrap/profiles/${id}`), { method: "PATCH", body: profile });
export const deleteProfile = (workspace: string, id: string) =>
  call<void>(at(workspace, `/bootstrap/profiles/${id}`), { method: "DELETE" });

export const enrollments = (workspace: string, { signal }: { signal?: AbortSignal } = {}) =>
  call<{ total: number; configs: Enrollment[] | null }>(
    at(workspace, `/configs${query({ status: "all", limit: 100 })}`),
    { signal },
  );
/** Answers with the id of the new enrollment, which starts disabled. */
export async function enroll(
  workspace: string,
  enrollment: {
    name: string;
    external_id: string;
    external_key: string;
    profile_id: string;
    render_context: Record<string, unknown>;
  },
): Promise<string> {
  const answer = await request(at(workspace, "/configs"), { body: enrollment });
  return answer.headers.get("Location")?.split("/").at(-1) ?? "";
}
export const setEnrolled = (workspace: string, id: string, enabled: boolean) =>
  call<void>(at(workspace, `/configs/${id}/${enabled ? "enable" : "disable"}`), { body: {} });
export const deleteEnrollment = (workspace: string, id: string) =>
  call<void>(at(workspace, `/configs/${id}`), { method: "DELETE" });
export const bind = (workspace: string, id: string, bindings: Binding[]) =>
  call<void>(at(workspace, `/bootstrap/enrollments/${id}/bindings`), { method: "PUT", body: { bindings } });
