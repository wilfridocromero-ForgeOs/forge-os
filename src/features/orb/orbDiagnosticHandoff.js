// Navigation subset of the guarded handoff in 3d551b47761555f0e8003b1533da2ed9d3272900.
export const ORB_DIAGNOSTIC_RETURN_PATH = "/orvesen-ia";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = (value) => typeof value === "string" && UUID.test(value);

function scopedNavigationHint(state, { organizationId, userId }) {
  const hint = state?.orbReturn;
  if (!validId(organizationId) || !validId(userId) ||
      hint?.organization_id !== organizationId || hint.actor_id !== userId) return null;

  return {
    organization_id: organizationId,
    actor_id: userId,
    conversation_id: validId(hint.conversation_id) ? hint.conversation_id : null,
  };
}

export function orbDiscoveryTarget({ organizationId, userId, conversationId, discoveryAllowed }) {
  if (discoveryAllowed !== true || !validId(organizationId) || !validId(userId)) return null;

  return {
    to: "/discovery",
    state: { orbReturn: {
      organization_id: organizationId,
      actor_id: userId,
      conversation_id: validId(conversationId) ? conversationId : null,
    } },
  };
}

// Router state carries a same-tab hint. Discovery results and revisions never enter this transport.
export function discoveryOrbReturnTarget(state, scope) {
  const hint = scopedNavigationHint(state, scope);
  return { to: ORB_DIAGNOSTIC_RETURN_PATH, state: hint ? { orbReturn: hint } : null };
}

export async function readOrbReturnConversation(client, state, scope) {
  const conversationId = scopedNavigationHint(state, scope)?.conversation_id;
  if (!conversationId) return null;

  // Browser state selects a row. The caller's RLS and exact row identity verify access.
  try {
    const { data, error } = await client.from("orb_conversations")
      .select("id,organization_id,created_by,status")
      .eq("id", conversationId)
      .eq("organization_id", scope.organizationId)
      .eq("created_by", scope.userId)
      .eq("status", "active")
      .maybeSingle();
    return !error && data?.id === conversationId && data.organization_id === scope.organizationId &&
      data.created_by === scope.userId && data.status === "active" ? conversationId : null;
  } catch {
    return null;
  }
}
