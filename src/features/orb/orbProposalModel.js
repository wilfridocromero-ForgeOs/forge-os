import { AlertCircle, Check, Clock3, LoaderCircle, MinusCircle, ShieldCheck } from "lucide-react";

// One status vocabulary for every Orb proposal. Text always carries the
// meaning; the icon only reinforces it.
export const PROPOSAL_STATUS = {
  pending: { label: "Requiere tu aprobación", Icon: ShieldCheck },
  processing: { label: "Procesando…", Icon: LoaderCircle },
  discarding: { label: "Descartando…", Icon: LoaderCircle },
  completed: { label: "Completada", Icon: Check },
  approved: { label: "Aprobada", Icon: Check },
  discarded: { label: "Descartada", Icon: MinusCircle },
  expired: { label: "Expirada", Icon: Clock3 },
  error: { label: "Error", Icon: AlertCircle },
  proposed: { label: "Propuesta", Icon: ShieldCheck },
  // Never actionable: used when this version cannot safely show a proposal.
  unsupported: { label: "No disponible", Icon: AlertCircle },
  // The local clock is past expires_at but the backend row still says
  // proposed: approval is withheld; the backend stays authoritative.
  stale: { label: "Puede haber expirado", Icon: Clock3 },
};

// Which field of a confirmed action's result identifies what was created.
const RESULT_ENTITY_FIELD = {
  create_project_task: "task_id",
  update_project_task: "task_id",
  change_project_task_status: "task_id",
  create_goal: "goal_id",
};

export function completedActionEntityId(actionType, result) {
  const value = result?.[RESULT_ENTITY_FIELD[actionType]];
  return typeof value === "string" && value ? value : null;
}

export const SETTLED_STATUSES = new Set(["completed", "approved", "discarded", "expired", "error"]);

const dateFormatter = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short" });

export function formatProposalDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : dateFormatter.format(date);
}

// Goal titles come from goal_engine_goals; the raw id is never a fallback.
export function goalLabel(proposal) {
  return proposal?.goal_title?.trim() || "Objetivo relacionado";
}

// Maps a lifecycle status (already normalized by each card) plus the local
// busy state to the shared vocabulary.
export function resolveProposalStatus(lifecycle, busy = "") {
  if (busy === "approve") return "processing";
  if (busy === "discard") return "discarding";
  return PROPOSAL_STATUS[lifecycle] ? lifecycle : "proposed";
}
