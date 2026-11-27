import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const key = Symbol.for("orvesen.businessWorkspaceProfile.test");
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "../lib/supabase" && context.parentURL?.endsWith("/BusinessWorkspaceProfile.js")) {
      return { url: "data:text/javascript,export const supabase={from:name=>globalThis[Symbol.for('orvesen.businessWorkspaceProfile.test')](name)}", shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { loadBusinessWorkspaceIdentity, loadBusinessWorkspaceProfile } = await import("./BusinessWorkspaceProfile.js");
hooks.deregister();

const org = "00000000-0000-4000-a000-000000000001";
const other = "00000000-0000-4000-a000-000000000002";
function arrange(t, result) {
  const calls = [];
  globalThis[key] = table => {
    calls.push(["from", table]);
    return {
      select(fields) { calls.push(["select", fields]); return this; },
      eq(field, value) { calls.push(["eq", field, value]); return this; },
      or(filter, options) { calls.push(["or", filter, options]); return this; },
      maybeSingle() { calls.push(["maybeSingle"]); return Promise.resolve(result); },
    };
  };
  t.after(() => { delete globalThis[key]; });
  return calls;
}

test("workspace identity asks only for name, industry and the authorized source", async t => {
  const calls = arrange(t, { data: { industry: "barberia", company_name: "Prueba", source: { id: org, organization_type: "business" } } });
  assert.deepEqual(await loadBusinessWorkspaceIdentity(org), { industry: "barberia", company_name: "Prueba" });
  assert.deepEqual(calls, [
    ["from", "clients"],
    ["select", "company_name,industry,source:organizations!clients_organization_id_fkey!inner(id,organization_type)"],
    ["eq", "workspace_organization_id", org],
    ["or", `id.eq.${org},organization_type.eq.internal`, { referencedTable: "source" }],
    ["maybeSingle"],
  ]);
});

test("business profiles accept internal provenance visible through RLS", async t => {
  arrange(t, { data: { company_name: "Prueba", source: { id: other, organization_type: "internal" } } });
  assert.deepEqual(await loadBusinessWorkspaceProfile(org), { company_name: "Prueba" });
});

test("a CRM row owned by another business cannot identify this workspace", async t => {
  arrange(t, { data: { company_name: "Ajena", source: { id: other, organization_type: "business" } } });
  await assert.rejects(loadBusinessWorkspaceIdentity(org), /no está verificado/);
});

test("a missing source cannot identify the business", async t => {
  arrange(t, { data: { company_name: "Ajena", source: null } });
  await assert.rejects(loadBusinessWorkspaceProfile(org), /no está verificado/);
});

test("no linked row is distinct from a failure or ambiguous profile", async t => {
  arrange(t, { data: null });
  assert.equal(await loadBusinessWorkspaceProfile(org), null);
  arrange(t, { error: { code: "PGRST116" } });
  await assert.rejects(loadBusinessWorkspaceProfile(org), /No se pudo verificar/);
});

test("a missing or malformed workspace never generates a request", async t => {
  const calls = arrange(t, {});
  for (const invalid of [null, "", "no-uuid", org + ",organization_type.eq.business"]) {
    await assert.rejects(loadBusinessWorkspaceIdentity(invalid), /organización activa/);
  }
  assert.deepEqual(calls, []);
});
