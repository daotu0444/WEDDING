import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";

const source = fs.readFileSync(new URL("../api/music.js", import.meta.url), "utf8")
  .replace(/^import .*;\r?\n/gm, "").replace(/export async function/g, "async function");

function server() {
  const files = new Map();
  const context = vm.createContext({
    crypto, Buffer, Response, URL, Uint8Array, console,
    jsonResponse: (body, status = 200) => Response.json(body, { status }),
    verifyAdminRequest: (req) => req.headers.get("x-admin-password") === "test-secret",
    put: async (path, bytes, options) => files.set(path, { bytes, type: options.contentType }),
    get: async (path) => {
      const file = files.get(path);
      return file ? { stream: new Response(file.bytes).body, blob: { contentType: file.type } } : null;
    },
  });
  vm.runInContext(source, context);
  return { upload: context.POST, read: context.GET, files };
}

function uploadRequest(bytes, type = "audio/mpeg", authenticated = true) {
  return new Request("https://wedding.test/api/music", {
    method: "POST", headers: { "Content-Type": type, ...(authenticated ? { "x-admin-password": "test-secret" } : {}) }, body: bytes,
  });
}

test("4 MiB audio uploads separately and configuration only needs a short URL", async () => {
  const api = server();
  const bytes = new Uint8Array(4 * 1024 * 1024).fill(42);
  const response = await api.upload(uploadRequest(bytes));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.src.length < 100);
  const playback = await api.read(new Request(`https://wedding.test${data.src}`));
  assert.equal(playback.status, 200);
  assert.equal(playback.headers.get("content-type"), "audio/mpeg");
  assert.deepEqual(new Uint8Array(await playback.arrayBuffer()), bytes);
  for (const [range, status, expectedLength, expectedRange] of [
    ["bytes=0-1", 206, 2, `bytes 0-1/${bytes.length}`],
    ["bytes=-128", 206, 128, `bytes ${bytes.length - 128}-${bytes.length - 1}/${bytes.length}`],
    [`bytes=${bytes.length - 10}-`, 206, 10, `bytes ${bytes.length - 10}-${bytes.length - 1}/${bytes.length}`],
    ["bytes=99999999-", 416, 0, `bytes */${bytes.length}`],
    ["bytes=5-2", 416, 0, `bytes */${bytes.length}`],
    ["bytes=-", 416, 0, `bytes */${bytes.length}`],
  ]) {
    const result = await api.read(new Request(`https://wedding.test${data.src}`, { headers: { Range: range } }));
    assert.equal(result.status, status);
    assert.equal(result.headers.get("content-range"), expectedRange);
    assert.equal((await result.arrayBuffer()).byteLength, expectedLength);
  }
});

test("unauthorized, oversized, empty and non-audio uploads are rejected without writes", async () => {
  const api = server();
  assert.equal((await api.upload(uploadRequest("abc", "audio/mpeg", false))).status, 401);
  assert.equal((await api.upload(uploadRequest("<html>", "text/html"))).status, 400);
  assert.equal((await api.upload(uploadRequest(new Uint8Array(0)))).status, 400);
  assert.equal((await api.upload(uploadRequest(new Uint8Array(4 * 1024 * 1024 + 1)))).status, 400);
  assert.equal(api.files.size, 0);
  assert.equal((await api.read(new Request("https://wedding.test/api/music?id=../store.json"))).status, 404);
  assert.equal((await api.read(new Request(`https://wedding.test/api/music?id=${"a".repeat(64)}`))).status, 404);
});
