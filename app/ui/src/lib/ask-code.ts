// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Programs for a device that asks for its first settings: the same four steps
// in each language. `lib/ask.ts` is what this UI does itself.

export type Language = "python" | "javascript" | "go";
export const LANGUAGES: [Language, string][] = [
  ["python", "Python"],
  ["javascript", "JavaScript"],
  ["go", "Go"],
];
export const NEEDS: Record<Language, string> = {
  python: "Needs two packages: pip install requests cryptography",
  javascript: "Runs in Node.js 20 or newer, and in browsers. It needs no packages.",
  go: "Needs one package: go get golang.org/x/crypto/hkdf",
};

/** The secret isn't written into it: programs are passed around. */
export function program(language: Language, origin: string, serial: string): string {
  const address = JSON.stringify(`${origin}/bootstrap/devices/bootstrap`);
  return PROGRAMS[language].replaceAll("ADDRESS", address).replaceAll("SERIAL", JSON.stringify(serial));
}

const PROGRAMS: Record<Language, string> = {
  python: String.raw`import base64, json, os
import requests
from urllib.parse import quote
from cryptography.hazmat.primitives import hashes, hmac
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

address = ADDRESS
serial = SERIAL
secret = os.environ["BOOTSTRAP_SECRET"]

def write(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

def read(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))

def key(use):
    info = f"magistrala-bootstrap-{use}-v1".encode()
    return HKDF(hashes.SHA256(), 32, serial.encode(), info).derive(secret.encode())

def ask(step, body=None):
    answer = requests.post(f"{address}/{step}/{quote(serial, safe='')}", json=body, timeout=10)
    answer.raise_for_status()
    return answer.json()

# 1. Get a challenge. It lasts a minute and works once.
challenge = ask("challenges")
nonce = write(os.urandom(32))
talk = [serial, challenge["challenge_id"], challenge["server_nonce"], nonce, str(challenge["key_version"])]

# 2. Prove that you know the secret, without sending it.
proof = hmac.HMAC(key("auth"), hashes.SHA256())
proof.update("\n".join(["v1", *talk]).encode())

# 3. Get the settings, encrypted.
sealed = ask("configurations", {
    "challenge_id": challenge["challenge_id"],
    "device_nonce": nonce,
    "proof": write(proof.finalize()),
})

# 4. Open them.
plain = AESGCM(key("response")).decrypt(
    read(sealed["nonce"]),
    read(sealed["ciphertext"]),
    "\n".join(["bootstrap-response-v1", *talk]).encode(),
)
settings = json.loads(plain)
print(settings["content_type"])
print(settings["content"])
`,
  javascript: String.raw`const address = ADDRESS;
const serial = SERIAL;
const secret = globalThis.process?.env.BOOTSTRAP_SECRET ?? "";

const bytes = text => new TextEncoder().encode(text);
const write = raw =>
  btoa(String.fromCharCode(...new Uint8Array(raw)))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const read = text =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));

async function key(use) {
  const root = await crypto.subtle.importKey("raw", bytes(secret), "HKDF", false, ["deriveBits"]);
  const info = bytes("magistrala-bootstrap-" + use + "-v1");
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: bytes(serial), info }, root, 256);
}

async function ask(step, body = {}) {
  const answer = await fetch(address + "/" + step + "/" + encodeURIComponent(serial), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!answer.ok) throw new Error(await answer.text());
  return answer.json();
}

// 1. Get a challenge. It lasts a minute and works once.
const challenge = await ask("challenges");
const nonce = write(crypto.getRandomValues(new Uint8Array(32)));
const talk = [serial, challenge.challenge_id, challenge.server_nonce, nonce, challenge.key_version];

// 2. Prove that you know the secret, without sending it.
const hmac = { name: "HMAC", hash: "SHA-256" };
const sign = await crypto.subtle.importKey("raw", await key("auth"), hmac, false, ["sign"]);
const proof = await crypto.subtle.sign("HMAC", sign, bytes(["v1", ...talk].join("\n")));

// 3. Get the settings, encrypted.
const sealed = await ask("configurations", {
  challenge_id: challenge.challenge_id,
  device_nonce: nonce,
  proof: write(proof),
});

// 4. Open them.
const open = await crypto.subtle.importKey("raw", await key("response"), "AES-GCM", false, ["decrypt"]);
const plain = await crypto.subtle.decrypt(
  {
    name: "AES-GCM",
    iv: read(sealed.nonce),
    additionalData: bytes(["bootstrap-response-v1", ...talk].join("\n")),
  },
  open,
  read(sealed.ciphertext),
);
const settings = JSON.parse(new TextDecoder().decode(plain));
console.log(settings.content_type);
console.log(settings.content);
`,
  go: String.raw`package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"

	"golang.org/x/crypto/hkdf"
)

const (
	address = ADDRESS
	serial  = SERIAL
)

var secret = os.Getenv("BOOTSTRAP_SECRET")

func must[T any](v T, err error) T {
	if err != nil {
		log.Fatal(err)
	}
	return v
}

func key(use string) []byte {
	out := make([]byte, 32)
	info := []byte("magistrala-bootstrap-" + use + "-v1")
	must(io.ReadFull(hkdf.New(sha256.New, []byte(secret), []byte(serial), info), out))
	return out
}

func ask(step string, body, answer any) {
	res := must(http.Post(address+"/"+step+"/"+url.PathEscape(serial), "application/json",
		bytes.NewReader(must(json.Marshal(body)))))
	defer res.Body.Close()
	text := must(io.ReadAll(res.Body))
	if res.StatusCode != http.StatusOK {
		log.Fatalf("%s: %s", res.Status, text)
	}
	if err := json.Unmarshal(text, answer); err != nil {
		log.Fatal(err)
	}
}

func main() {
	b64 := base64.RawURLEncoding

	// 1. Get a challenge. It lasts a minute and works once.
	var challenge struct {
		ID    string BQjson:"challenge_id"BQ
		Nonce string BQjson:"server_nonce"BQ
		Key   uint64 BQjson:"key_version"BQ
	}
	ask("challenges", struct{}{}, &challenge)
	random := make([]byte, 32)
	must(rand.Read(random))
	nonce := b64.EncodeToString(random)
	talk := strings.Join([]string{serial, challenge.ID, challenge.Nonce, nonce, fmt.Sprint(challenge.Key)}, "\n")

	// 2. Prove that you know the secret, without sending it.
	proof := hmac.New(sha256.New, key("auth"))
	proof.Write([]byte("v1\n" + talk))

	// 3. Get the settings, encrypted.
	var sealed struct {
		Nonce      string BQjson:"nonce"BQ
		Ciphertext string BQjson:"ciphertext"BQ
	}
	ask("configurations", map[string]string{
		"challenge_id": challenge.ID,
		"device_nonce": nonce,
		"proof":        b64.EncodeToString(proof.Sum(nil)),
	}, &sealed)

	// 4. Open them.
	open := must(cipher.NewGCM(must(aes.NewCipher(key("response")))))
	plain := must(open.Open(nil, must(b64.DecodeString(sealed.Nonce)),
		must(b64.DecodeString(sealed.Ciphertext)), []byte("bootstrap-response-v1\n"+talk)))
	var settings struct {
		ContentType string BQjson:"content_type"BQ
		Content     string BQjson:"content"BQ
	}
	if err := json.Unmarshal(plain, &settings); err != nil {
		log.Fatal(err)
	}
	fmt.Println(settings.ContentType)
	fmt.Println(settings.Content)
}
`.replaceAll("BQ", "`"),
};
