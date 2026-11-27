import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { classifyHttpFailure, friendlyError, requestOrbStream } from "./orbRequest.js";

const URL_UNDER_TEST = "https://vkvaispeujpsvotojyvz.supabase.co/functions/v1/orb-chat";
const serviceSource = readFileSync(new URL("../../services/OrbService.js", import.meta.url), "utf8");

function sseBody(text) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

function event(type, data) {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

function recordingFetch(response) {
  const calls = [];
  const fetchImpl = (url, init) => {
    calls.push({ url, init });
    return typeof response === "function" ? response() : Promise.resolve(response);
  };
  return { calls, fetchImpl };
}

const base = { url: URL_UNDER_TEST, accessToken: "user-jwt", anonKey: "anon", payload: { message: "Hola" } };

test("service targets the project orb-chat function URL", () => {
  assert.match(serviceSource, /`\$\{import\.meta\.env\.VITE_SUPABASE_URL\}\/functions\/v1\/orb-chat`/);
  assert.doesNotMatch(serviceSource, /SERVICE_ROLE|service_role/i);
});

test("sends the user token, anon key and JSON body without cookies", async () => {
  const { calls, fetchImpl } = recordingFetch(new Response(sseBody(event("completed", {})), { status: 200 }));
  await requestOrbStream({ ...base, onEvent() {}, fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, URL_UNDER_TEST);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer user-jwt");
  assert.equal(calls[0].init.headers.apikey, "anon");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[0].init.credentials, undefined);
  assert.deepEqual(JSON.parse(calls[0].init.body), { message: "Hola" });
  // Every header sent must be one orb-chat's preflight allows.
  for (const header of Object.keys(calls[0].init.headers)) {
    assert.ok(["authorization", "apikey", "content-type"].includes(header.toLowerCase()));
  }
});

test("streams deltas through to completion", async () => {
  const seen = [];
  const { fetchImpl } = recordingFetch(new Response(sseBody(
    event("start", { assistant_message_id: "a1" }) + event("delta", { delta: "Hola" }) + event("completed", {}),
  ), { status: 200 }));
  await requestOrbStream({ ...base, onEvent: (type, data) => seen.push([type, data]), fetchImpl });
  assert.deepEqual(seen.map(([type]) => type), ["start", "delta", "completed"]);
});

test("a CORS or network failure is classified, not shown as 'Failed to fetch'", async () => {
  const { fetchImpl } = recordingFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }), (error) => {
    assert.equal(error.code, "ORB_NETWORK_UNREACHABLE");
    assert.doesNotMatch(error.message, /Failed to fetch/);
    return true;
  });
});

test("user cancellation is rethrown as AbortError", async () => {
  const controller = new AbortController();
  controller.abort();
  const { fetchImpl } = recordingFetch(() => Promise.reject(new DOMException("aborted", "AbortError")));
  await assert.rejects(requestOrbStream({ ...base, signal: controller.signal, onEvent() {}, fetchImpl }), { name: "AbortError" });
});

for (const [status, body, code] of [
  [401, { error: "INVALID_SESSION" }, "INVALID_SESSION"],
  [401, null, "INVALID_SESSION"],
  [403, { error: "ACTIVE_ORGANIZATION_REQUIRED" }, "ACTIVE_ORGANIZATION_REQUIRED"],
  [403, null, "ORB_FORBIDDEN"],
  [409, { error: "REQUEST_IN_PROGRESS" }, "REQUEST_IN_PROGRESS"],
  [500, null, "ORB_SERVER_UNAVAILABLE"],
  [503, { error: "AI_NOT_CONFIGURED" }, "AI_NOT_CONFIGURED"],
  [404, null, "ORB_REQUEST_FAILED"],
]) {
  test(`HTTP ${status} ${body ? body.error : "without body"} -> ${code}`, async () => {
    const response = body
      ? new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
      : new Response("gateway error", { status });
    const { fetchImpl } = recordingFetch(response);
    await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }), (error) => {
      assert.equal(error.code, code);
      assert.equal(error.status, status);
      assert.equal(error.message, friendlyError(code));
      return true;
    });
  });
}

test("classifyHttpFailure prefers the backend code", () => {
  assert.equal(classifyHttpFailure(500, "PERSISTENCE_FAILED"), "PERSISTENCE_FAILED");
  assert.equal(classifyHttpFailure(502), "ORB_SERVER_UNAVAILABLE");
});

test("a stream that ends without a terminal event is an interruption", async () => {
  const { fetchImpl } = recordingFetch(new Response(sseBody(event("delta", { delta: "Ho" })), { status: 200 }));
  await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }), { code: "ORB_STREAM_INTERRUPTED" });
});

test("a stream that errors mid-read is an interruption", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(event("delta", { delta: "Ho" })));
      controller.error(new TypeError("network error"));
    },
  });
  const { fetchImpl } = recordingFetch(new Response(body, { status: 200 }));
  await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }), { code: "ORB_STREAM_INTERRUPTED" });
});

test("a terminal error event surfaces the backend code", async () => {
  const { fetchImpl } = recordingFetch(new Response(sseBody(event("error", { code: "AI_TIMEOUT" })), { status: 200 }));
  await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }), { code: "AI_TIMEOUT" });
});

test("failures never auto-retry: exactly one request per send", async () => {
  for (const response of [() => Promise.reject(new TypeError("Failed to fetch")), () => Promise.resolve(new Response("", { status: 502 }))]) {
    const { calls, fetchImpl } = recordingFetch(response);
    await assert.rejects(requestOrbStream({ ...base, onEvent() {}, fetchImpl }));
    assert.equal(calls.length, 1);
  }
});

test("manual retry reuses the original client_message_id (idempotent turn)", () => {
  const orbSource = readFileSync(new URL("../../app/Orb.jsx", import.meta.url), "utf8");
  assert.match(orbSource, /const clientMessageId = retry\?\.client_message_id \|\| crypto\.randomUUID\(\)/);
});
