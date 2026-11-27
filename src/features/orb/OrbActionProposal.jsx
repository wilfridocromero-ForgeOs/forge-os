import { useState } from "react";
import { ExternalLink } from "lucide-react";

import OrbProposalCard from "./OrbProposalCard";
import { formatProposalDate, resolveProposalStatus } from "./orbProposalModel";

const priorityLabels = { low: "Baja", medium: "Media", high: "Alta", urgent: "Urgente" };
const statusLabels = { pending: "Pendiente", in_progress: "En progreso", completed: "Completada" };
const dateLabel = (value) => formatProposalDate(value) || "Sin fecha";
const taskLabels = {
  create_project_task: { title: "Crear tarea", completed: "Tarea creada" },
  update_project_task: { title: "Actualizar tarea", completed: "Tarea actualizada" },
  change_project_task_status: { title: "Cambiar estado de la tarea", completed: "Estado actualizado" },
};
const taskErrors = {
  STALE_ENTITY_STATE: "La tarea cambió después de preparar esta propuesta. Pide una nueva para no sobrescribir cambios recientes.",
  EVIDENCE_REQUIRED: "La tarea requiere evidencia antes de poder completarse.",
  ACTION_EXECUTION_FAILED: "La acción no pudo completarse. Revisa los datos y pide una propuesta nueva.",
};
const goalErrors = {
  GOAL_CREATION_FAILED: "No se pudo crear el objetivo. Pide a Orb una propuesta nueva.",
  EVIDENCE_REQUIRED: "Esta acción requiere evidencia antes de completarse. Pide a Orb una propuesta nueva.",
  ACTION_EXECUTION_FAILED: "La acción no pudo completarse. Pide a Orb una propuesta nueva.",
};
const GOAL_DESCRIPTION_PREVIEW = 220;
const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Backend lifecycle -> shared proposal vocabulary.
const lifecycle = {
  proposed: "pending",
  executing: "processing",
  completed: "completed",
  cancelled: "discarded",
  expired: "expired",
  failed: "error",
};

function changeValue(field, value) {
  if (field === "priority") return priorityLabels[value] || value || "Sin prioridad";
  if (field === "status") return statusLabels[value] || value || "Sin estado";
  if (field === "due_at") return dateLabel(value);
  // The backend sends assignee names here, not ids.
  if (field === "assignee_id") return value || "Sin asignar";
  if (field === "instructions") return value || "Sin instrucciones";
  return value || "Sin valor";
}

function presentTask(proposal, status) {
  const display = proposal.display_payload || {};
  const action = taskLabels[proposal.action_type];
  const creating = proposal.action_type === "create_project_task";
  const materialChanges = Array.isArray(display.changes) ? display.changes : [];
  const taskUrl = proposal.result_entity_id && display.project_id
    ? `/proyectos/${display.project_id}?tab=work&task=${proposal.result_entity_id}`
    : null;
  const change = creating
    ? <dl className="orb-proposal-facts">
      <div><dt>Prioridad</dt><dd>{priorityLabels[display.priority] || display.priority || "Sin prioridad"}</dd></div>
      <div><dt>Inicio</dt><dd>{dateLabel(display.starts_at)}</dd></div>
      <div><dt>Vencimiento</dt><dd>{dateLabel(display.due_at)}</dd></div>
    </dl>
    : materialChanges.length ? <ul className="orb-proposal-diff">{materialChanges.map((change) => <li key={change.field}>
      <span>{change.label}</span>
      <p><s>{changeValue(change.field, change.current)}</s><span aria-hidden="true">→</span><strong>{changeValue(change.field, change.target)}</strong></p>
    </li>)}</ul> : null;
  const result = status === "completed"
    ? <><span>✓ {action.completed}</span>{taskUrl ? <a href={taskUrl}>Ver tarea <ExternalLink size={14} aria-hidden="true" /></a> : null}</>
    : status === "discarded" ? <span>Propuesta descartada.</span>
      : status === "expired" ? <span>Esta propuesta expiró. Pide a Orb una nueva.</span>
        : status === "error" ? <span>{taskErrors[proposal.safe_error_code] || taskErrors.ACTION_EXECUTION_FAILED}</span>
          : null;
  return {
    ariaLabel: `Propuesta de Orb: ${action.title.toLowerCase()}`,
    kind: "Acción",
    title: action.title,
    summary: creating ? display.title : display.task_title || null,
    affects: [
      { label: "Proyecto", value: display.project_name || "Proyecto" },
      { label: "Tarea", value: creating ? display.title : display.task_title || "Tarea" },
      creating ? { label: "Responsable", value: display.assignee_name || "Sin asignar" } : null,
    ],
    change,
    details: creating && display.instructions ? <p className="orb-proposal-text">{display.instructions}</p> : null,
    detailsLabel: "Ver detalle",
    result,
  };
}

const nonEmptyText = (value) => typeof value === "string" && value.trim() !== "";
const optionalText = (value) => value === null || value === undefined || typeof value === "string";

// The card must be able to say exactly what will be created; otherwise the
// proposal fails closed instead of guessing.
function isValidGoalDisplay(display) {
  return Boolean(display) && typeof display === "object" &&
    nonEmptyText(display.title) && nonEmptyText(display.scope_name) && nonEmptyText(display.state_label) &&
    optionalText(display.description) && optionalText(display.owner_name);
}

function presentGoal(proposal, status) {
  const display = proposal.display_payload;
  if (!isValidGoalDisplay(display)) return null;
  const title = display.title.trim();
  const description = nonEmptyText(display.description) ? display.description.trim() : null;
  const longDescription = Boolean(description) && description.length > GOAL_DESCRIPTION_PREVIEW;
  const owner = nonEmptyText(display.owner_name) && !UUID_LIKE.test(display.owner_name.trim())
    ? display.owner_name.trim()
    : null;
  const awaitingDecision = status === "pending" || status === "stale" || status === "processing" || status === "discarding";
  return {
    ariaLabel: `Propuesta de Orb: crear objetivo «${title}»`,
    kind: "Objetivo",
    title: "Crear objetivo",
    summary: title,
    affects: [
      { label: "Ámbito", value: display.scope_name.trim() },
      { label: "Responsable", value: owner },
      { label: "Estado inicial", value: display.state_label.trim() },
    ],
    change: description ? <div className="orb-proposal-implication">
      <span>Descripción</span>
      <p>{longDescription ? `${description.slice(0, GOAL_DESCRIPTION_PREVIEW).trimEnd()}…` : description}</p>
    </div> : null,
    details: longDescription ? <p className="orb-proposal-text">{description}</p> : null,
    detailsLabel: "Ver descripción completa",
    consideration: awaitingDecision ? "Al aprobar, Orb creará este objetivo en tu organización." : null,
    // No goal page exists yet, so completion has no link.
    result: status === "completed" ? <span>✓ Objetivo creado</span>
      : status === "discarded" ? <span>Propuesta descartada.</span>
        : status === "expired" ? <span>Esta propuesta ya no es válida. Pide a Orb una nueva.</span>
          : status === "error" ? <span>{goalErrors[proposal.safe_error_code] || goalErrors.ACTION_EXECUTION_FAILED}</span>
            : null,
    approveDisabledReason: status === "stale" ? "Esta propuesta pudo haber expirado. Pide a Orb una nueva." : null,
    approveLabel: `Aprobar creación del objetivo ${title}`,
    discardLabel: `Descartar la propuesta de objetivo ${title}`,
    requestChangesLabel: `Pedir cambios a la propuesta de objetivo ${title}`,
    requestChanges: true,
  };
}

// One presenter per known action type. Each maps the backend row to slots of
// the shared card; a presenter returning null means the payload is unusable.
// clockExpiry decides how a proposal past expires_at (still "proposed" in the
// backend) is shown: tasks keep their existing "expired" presentation, goals
// withhold approval without claiming a backend state.
const PRESENTERS = {
  create_project_task: { present: presentTask, clockExpiry: "expired" },
  update_project_task: { present: presentTask, clockExpiry: "expired" },
  change_project_task_status: { present: presentTask, clockExpiry: "expired" },
  create_goal: { present: presentGoal, clockExpiry: "stale" },
};

export default function OrbActionProposal({ proposal, onConfirm, onCancel, onRequestChanges, defaultDetailsOpen = false }) {
  const [busy, setBusy] = useState("");
  const presenter = PRESENTERS[proposal.action_type] || null;

  async function act(type, handler) {
    if (busy) return;
    setBusy(type);
    try { await handler(proposal); } finally { setBusy(""); }
  }

  // Fail closed: an action type this version does not know never borrows
  // another type's presentation and offers no way to approve or execute it.
  if (!presenter) return <UnrecognizedActionProposal />;

  const pastExpiry = proposal.status === "proposed" && new Date(proposal.expires_at) <= new Date();
  const status = resolveProposalStatus(pastExpiry ? presenter.clockExpiry : lifecycle[proposal.status], busy);
  const view = presenter.present(proposal, status);
  if (!view) return <IncompleteGoalProposal />;
  const { requestChanges, ...card } = view;

  return <OrbProposalCard
    {...card}
    status={status}
    defaultDetailsOpen={defaultDetailsOpen}
    onApprove={() => act("approve", onConfirm)}
    onDiscard={() => act("discard", onCancel)}
    onRequestChanges={requestChanges && onRequestChanges ? () => onRequestChanges(proposal) : undefined}
  />;
}

function UnrecognizedActionProposal() {
  return <OrbProposalCard
    ariaLabel="Propuesta de Orb no reconocida"
    kind="Acción"
    status="unsupported"
    title="Acción no reconocida"
    summary="Esta propuesta usa un tipo de acción que esta versión de Orb todavía no puede mostrar de forma segura. Actualiza la página o pide a Orb que la prepare de nuevo."
  />;
}

function IncompleteGoalProposal() {
  return <OrbProposalCard
    ariaLabel="Propuesta de objetivo incompleta"
    kind="Objetivo"
    status="unsupported"
    title="Propuesta de objetivo incompleta"
    summary="Orb no pudo describir este objetivo de forma segura. Pide a Orb que prepare la propuesta de nuevo."
  />;
}
