// Orb presence uses only states the frontend actually knows. Tool-level
// activity (reading context, using a tool, preparing a proposal) needs backend
// events and is deliberately absent.
export const PRESENCE = {
  idle: { label: "Disponible", sphere: "resting" },
  thinking: { label: "Pensando…", sphere: "thinking" },
  executing: { label: "Procesando…", sphere: "executing" },
  waiting_for_approval: { label: "Esperando tu aprobación", sphere: "listening" },
  complete: { label: "Listo", sphere: "complete" },
  error: { label: "No se pudo completar", sphere: "error" },
};

export function derivePresence({
  sending = false,
  actionVisualState = "resting",
  lastAssistantStatus = null,
  turnJustCompleted = false,
  pendingApprovals = 0,
}) {
  if (actionVisualState === "executing") return "executing";
  if (sending) return "thinking";
  if (lastAssistantStatus === "failed") return "error";
  if (actionVisualState === "complete" || turnJustCompleted) return "complete";
  if (pendingApprovals > 0) return "waiting_for_approval";
  return "idle";
}

export function countPendingApprovals({ proposals = [], learningProposals = [], strategyProposals = [], now = Date.now() }) {
  const pendingActions = proposals.filter((proposal) =>
    proposal.status === "proposed" && new Date(proposal.expires_at).getTime() > now
  ).length;
  return pendingActions +
    learningProposals.filter((proposal) => proposal.status === "proposed").length +
    strategyProposals.filter((proposal) => proposal.status === "proposed").length;
}

export function lastAssistantStatus(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "assistant") return messages[index].displayStatus || null;
  }
  return null;
}
