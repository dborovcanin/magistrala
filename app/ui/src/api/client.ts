// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The one way to every service: Atom under /atom, and Magistrala's own beside
// it. The browser sends the session by itself, in a cookie no script can read.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What to tell a person about it. */
export function explain(error: unknown): string {
  if (!(error instanceof ApiError)) return "Something went wrong. Try again.";
  switch (error.status) {
    case 0:
      return "No connection. Check your network and try again.";
    case 403:
      return "You don't have access to do this.";
    case 404:
      return "This isn't here any more, or you can't see it.";
    case 409:
      return error.message || "That is there already.";
    case 429:
      return "Too many tries. Wait a little, then try again.";
    default:
      return error.status >= 500 ? "The service isn't answering. Try again in a moment." : error.message;
  }
}

let signedOut: () => void = () => {};
/** Called when the session has ended and cannot be renewed. */
export function onSignedOut(call: () => void) {
  signedOut = call;
  return () => {
    signedOut = () => {};
  };
}

let renewing: Promise<boolean> | undefined;

/** A refresh works once, so everything that waits shares one, across tabs. */
export function renew(): Promise<boolean> {
  const refresh = async () => {
    // Another tab may just have done it.
    const session = await fetch("/atom/auth/session");
    if (session.ok && (await session.json()).authenticated) return true;
    return (await fetch("/atom/auth/refresh", { method: "POST" })).ok;
  };
  renewing ??= (navigator.locks ? navigator.locks.request("atom-refresh", refresh) : refresh()).finally(
    () => {
      renewing = undefined;
    },
  );
  return renewing;
}

export interface Options {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** The body is text of this kind, sent as it is. Without it, the body is sent as JSON. */
  type?: string;
  signal?: AbortSignal;
  /** Do not renew the session: this is what signing in does. */
  once?: boolean;
}

export async function request(path: string, options: Options = {}): Promise<Response> {
  const { body, type, signal, once } = options;
  const send = async () => {
    try {
      return await fetch(path, {
        method: options.method ?? (body === undefined ? "GET" : "POST"),
        headers: body === undefined ? undefined : { "Content-Type": type ?? "application/json" },
        body: body === undefined ? undefined : type ? String(body) : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(0, "");
    }
  };
  let answer = await send();
  if (answer.status === 401 && !once) {
    if (await renew()) answer = await send();
    if (answer.status === 401) signedOut();
  }
  if (!answer.ok) throw new ApiError(answer.status, await reason(answer));
  return answer;
}

async function reason(answer: Response): Promise<string> {
  try {
    const said = await answer.json();
    return sentence(said.error ?? said.message ?? "");
  } catch {
    return "";
  }
}

function sentence(text: string): string {
  const plain = text.replaceAll("`", "“").trim();
  return plain && plain[0]?.toUpperCase() + plain.slice(1);
}

export async function call<T>(path: string, options?: Options): Promise<T> {
  const answer = await request(path, options);
  const text = await answer.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** `{a: 1, b: undefined, c: ["x", "y"]}` as `?a=1&c=x&c=y`. */
export function query(values: Record<string, string | number | string[] | undefined>): string {
  const all = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) for (const v of value) all.append(key, v);
    else if (value !== undefined && value !== "") all.set(key, String(value));
  }
  const text = all.toString();
  return text && `?${text}`;
}
