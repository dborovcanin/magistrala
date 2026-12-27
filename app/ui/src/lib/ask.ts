// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Asks for first settings as a device does. It gets a challenge, answers it
// without sending its secret, and opens the encrypted answer: see the
// "Device Bootstrap Flow" in the bootstrap service's README.

import { ApiError } from "../api/client";
import { askAsDevice, type Given } from "../api/setup";

interface Challenge {
  challenge_id: string;
  server_nonce: string;
  key_version: number;
}
interface Sealed {
  nonce: string;
  ciphertext: string;
}

const bytes = (text: string) => new TextEncoder().encode(text);

/** Base64 for addresses, without its padding. */
export const written = (all: Uint8Array) =>
  btoa(String.fromCharCode(...all))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
export const read = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));

/** A secret for a device, as the service makes them. */
export const newSecret = () => written(crypto.getRandomValues(new Uint8Array(32)));

/** Browsers do this only on pages that came over HTTPS, or from the same computer. */
export const canAsk = () => Boolean(globalThis.crypto?.subtle);

async function key(secret: string, serial: string, use: "auth" | "response") {
  const root = await crypto.subtle.importKey("raw", bytes(secret), "HKDF", false, ["deriveBits"]);
  const info = bytes(`magistrala-bootstrap-${use}-v1`);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bytes(serial), info }, root, 256);
}

/** What both sides know of the talk: it is signed with the answer, and sealed with the settings. */
const talk = (start: string, serial: string, c: Challenge, nonce: string) =>
  bytes([start, serial, c.challenge_id, c.server_nonce, nonce, c.key_version].join("\n"));

export async function answerTo(c: Challenge, serial: string, secret: string, nonce: string) {
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const sign = await crypto.subtle.importKey("raw", await key(secret, serial, "auth"), hmac, false, ["sign"]);
  return written(new Uint8Array(await crypto.subtle.sign("HMAC", sign, talk("v1", serial, c, nonce))));
}

export async function opened(sealed: Sealed, c: Challenge, serial: string, secret: string, nonce: string) {
  const raw = await key(secret, serial, "response");
  const open = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const how = {
    name: "AES-GCM",
    iv: read(sealed.nonce),
    additionalData: talk("bootstrap-response-v1", serial, c, nonce),
  };
  const plain = await crypto.subtle.decrypt(how, open, read(sealed.ciphertext));
  return JSON.parse(new TextDecoder().decode(plain)) as Given;
}

export async function askForSettings(serial: string, secret: string): Promise<Given> {
  const challenge = await askAsDevice<Challenge>(serial, "challenges", {});
  const nonce = newSecret();
  const proof = await answerTo(challenge, serial, secret, nonce);
  const sealed = await askAsDevice<Sealed>(serial, "configurations", {
    challenge_id: challenge.challenge_id,
    device_nonce: nonce,
    proof,
  }).catch(error => {
    if (error instanceof ApiError && [401, 403].includes(error.status))
      throw new ApiError(400, "The device was refused: it may not ask now, or its secret was changed.");
    throw error;
  });
  return opened(sealed, challenge, serial, secret, nonce);
}
