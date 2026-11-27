import test from "node:test";
import assert from "node:assert/strict";
import {
  discoveryOrbReturnTarget,
  ORB_DIAGNOSTIC_RETURN_PATH,
  orbDiscoveryTarget,
  readOrbReturnConversation,
} from "./orbDiagnosticHandoff.js";

const organizationId = "10000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000002";
const conversationId = "10000000-0000-4000-8000-000000000003";
const otherOrganizationId = "10000000-0000-4000-8000-000000000004";
const scope = { organizationId, userId };
const conversation = { id: conversationId, organization_id: organizationId, created_by: userId, status: "active" };

test("Discovery navigation requires the current operator, organization and module access", () => {
  assert.equal(orbDiscoveryTarget({ ...scope, conversationId, discoveryAllowed: false }), null);
  assert.equal(orbDiscoveryTarget({ ...scope, userId: null, discoveryAllowed: true }), null);
  assert.deepEqual(orbDiscoveryTarget({ ...scope, conversationId, discoveryAllowed: true }), {
    to: "/discovery",
    state: { orbReturn: { organization_id: organizationId, actor_id: userId, conversation_id: conversationId } },
  });
});

test("return navigation carries conversational IDs only and strips assessment authority claims", () => {
  const forward = orbDiscoveryTarget({ ...scope, conversationId, discoveryAllowed: true });
  const forged = { orbReturn: {
    ...forward.state.orbReturn,
    assessment_id: conversationId,
    subject: { kind: "ORGANIZATION", organization_id: otherOrganizationId },
    subject_revision: "1",
    score: 1000,
    consult_result: true,
    token: "untrusted",
  } };
  assert.deepEqual(discoveryOrbReturnTarget(forged, scope), {
    to: ORB_DIAGNOSTIC_RETURN_PATH,
    state: forward.state,
  });
});

test("changed scope permits only a generic Orb link", () => {
  const { state } = orbDiscoveryTarget({ ...scope, conversationId, discoveryAllowed: true });
  const generic = { to: ORB_DIAGNOSTIC_RETURN_PATH, state: null };
  assert.deepEqual(discoveryOrbReturnTarget(state, { ...scope, organizationId: otherOrganizationId }), generic);
  assert.deepEqual(discoveryOrbReturnTarget(state, { ...scope, userId: otherOrganizationId }), generic);
  assert.deepEqual(discoveryOrbReturnTarget(null, scope), generic);
});

function callerClient(row, error = null) {
  const calls = [];
  const client = {
    from(table) { calls.push(["from", table]); return this; },
    select(fields) { calls.push(["select", fields]); return this; },
    eq(field, value) { calls.push(["eq", field, value]); return this; },
    async maybeSingle() { return { data: row, error }; },
  };
  return { client, calls };
}

test("Orb reopens a handoff conversation only after a caller-scoped active read", async () => {
  const { state } = orbDiscoveryTarget({ ...scope, conversationId, discoveryAllowed: true });
  const { client, calls } = callerClient(conversation);
  assert.equal(await readOrbReturnConversation(client, state, scope), conversationId);
  assert.deepEqual(calls, [
    ["from", "orb_conversations"],
    ["select", "id,organization_id,created_by,status"],
    ["eq", "id", conversationId],
    ["eq", "organization_id", organizationId],
    ["eq", "created_by", userId],
    ["eq", "status", "active"],
  ]);
  for (const row of [null, { ...conversation, status: "archived" },
    { ...conversation, organization_id: otherOrganizationId },
    { ...conversation, created_by: otherOrganizationId }]) {
    assert.equal(await readOrbReturnConversation(callerClient(row).client, state, scope), null);
  }
  const mismatched = callerClient(conversation);
  assert.equal(await readOrbReturnConversation(mismatched.client, state, {
    ...scope, organizationId: otherOrganizationId,
  }), null);
  assert.deepEqual(mismatched.calls, []);
  assert.equal(await readOrbReturnConversation(callerClient(conversation, Error("denied")).client, state, scope), null);
});

test("a handoff started on Orb's welcome view carries no conversation to reopen", async () => {
  const { state } = orbDiscoveryTarget({ ...scope, discoveryAllowed: true });
  const { client, calls } = callerClient(conversation);
  assert.equal(state.orbReturn.conversation_id, null);
  assert.deepEqual(discoveryOrbReturnTarget(state, scope).state, state);
  assert.equal(await readOrbReturnConversation(client, state, scope), null);
  assert.deepEqual(calls, []);
});
