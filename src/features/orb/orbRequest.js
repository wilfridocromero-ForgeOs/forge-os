import { consumeOrbEventReader } from "./orbStream.js";

const CONNECTION_LOST = "Se perdió la conexión con Orb. Puedes reintentar cuando vuelvas a tener señal.";
const NETWORK_UNREACHABLE = "No se pudo conectar con Orb. Revisa tu conexión e inténtalo de nuevo.";
const SESSION_EXPIRED = "Tu sesión venció. Vuelve a iniciar sesión.";
const NO_ACCESS = "No tienes acceso a Orb en esta organización.";
const NOT_CONFIGURED = "Orb no está configurado en este entorno. Contacta al administrador.";
const PREPARATION_FAILED = "Orb no pudo preparar la respuesta. Inténtalo de nuevo en unos segundos.";
const FALLBACK_MESSAGE = "Orb no pudo completar la respuesta.";
const SAFE_CODE = /^[A-Z0-9_]{1,80}$/;

// Each entry: user-facing copy, and whether retrying the same turn can help.
// Codes and provider details never reach the UI; only `message` does.
const FAILURES = {
  AI_OUTPUT_LIMIT: ["La respuesta era más larga de lo permitido.", true],
  AI_TIMEOUT: ["Orb tardó demasiado en responder.", true],
  AI_CONTENT_FILTERED: ["Orb no pudo responder a esta solicitud.", false],
  AI_STREAM_INTERRUPTED: [CONNECTION_LOST, true],
  AI_STREAM_FAILED_UNCLASSIFIED: [CONNECTION_LOST, true],
  AI_STREAM_FAILED_WITHOUT_DETAILS: [CONNECTION_LOST, true],
  ORB_STREAM_INTERRUPTED: [CONNECTION_LOST, true],
  ORB_NETWORK_UNREACHABLE: [NETWORK_UNREACHABLE, true],
  ORB_OFFLINE: ["Estás sin conexión. Tu mensaje no se envió y sigue en el cuadro de texto.", false],
  AI_RESPONSE_INCOMPLETE: ["La respuesta de Orb quedó incompleta.", true],
  AI_RESPONSE_INVALID: [FALLBACK_MESSAGE, true],
  EMPTY_AI_RESPONSE: ["Orb no generó una respuesta.", true],
  AI_REQUEST_INVALID: ["Orb no pudo procesar esta solicitud.", true],
  AI_NOT_CONFIGURED: ["Orb todavía no está configurado para responder.", false],
  AI_BILLING_INACTIVE: ["La facturación de Orb no está activa. Contacta al administrador.", false],
  AI_QUOTA_EXCEEDED: ["Orb no tiene crédito disponible. Contacta al administrador.", false],
  AI_RATE_LIMITED: ["Orb está recibiendo muchas solicitudes. Inténtalo en un momento.", true],
  AI_PROVIDER_UNAVAILABLE: ["El servicio de IA de Orb no está disponible ahora. Inténtalo en unos minutos.", true],
  AI_PROVIDER_ERROR: ["El servicio de IA de Orb devolvió un error. Inténtalo de nuevo.", true],
  AI_MODEL_UNAVAILABLE: [NOT_CONFIGURED, false],
  AI_PROVIDER_UNSUPPORTED: [NOT_CONFIGURED, false],
  AI_AUTHENTICATION_FAILED: [NOT_CONFIGURED, false],
  AI_ACCESS_DENIED: [NOT_CONFIGURED, false],
  TOOL_ROUND_LIMIT: ["Orb necesitó demasiados pasos para responder. Prueba con una pregunta más concreta.", true],
  ORB_SERVER_UNAVAILABLE: ["Orb no está disponible en este momento.", true],
  BACKEND_NOT_CONFIGURED: [NOT_CONFIGURED, false],
  CONVERSATION_NOT_FOUND: ["Esta conversación ya no está disponible.", false],
  REQUEST_IN_PROGRESS: ["Orb todavía está procesando este mensaje. Actualiza la conversación en unos segundos.", false],
  TURN_NOT_ACCEPTED: ["Orb no pudo aceptar este mensaje ahora. Inténtalo de nuevo en unos segundos.", true],
  TURN_CLAIM_FAILED: [PREPARATION_FAILED, true],
  HISTORY_UNAVAILABLE: [PREPARATION_FAILED, true],
  RETRY_NOT_AVAILABLE: ["Esta respuesta no se puede reintentar ahora. Actualiza la conversación para ver su estado.", false],
  PERSISTENCE_FAILED: ["Orb respondió, pero no pudo guardar la respuesta. Vuelve a intentarlo.", true],
  MESSAGE_TOO_LARGE: ["Tu mensaje es demasiado largo. Divídelo en partes más cortas.", false],
  EMPTY_MESSAGE: ["Escribe un mensaje antes de enviarlo.", false],
  INVALID_PAYLOAD: ["Orb no pudo procesar esta solicitud.", false],
  INVALID_SESSION: [SESSION_EXPIRED, false],
  AUTH_REQUIRED: [SESSION_EXPIRED, false],
  ORB_FORBIDDEN: [NO_ACCESS, false],
  ACTIVE_ORGANIZATION_REQUIRED: ["Necesitas una organización activa con acceso a Orb. Vuelve a iniciar sesión o revisa tu organización.", false],
};

// Unknown codes keep a safe generic explanation and expose only the code
// itself (never backend text), so a tester can report it.
export function friendlyError(code) {
  if (FAILURES[code]) return FAILURES[code][0];
  return typeof code === "string" && SAFE_CODE.test(code) && code !== "ORB_REQUEST_FAILED"
    ? `${FALLBACK_MESSAGE} (código ${code})`
    : FALLBACK_MESSAGE;
}

// Browsers report offline, DNS, CORS and dropped connections as an opaque
// TypeError ("Failed to fetch", "NetworkError…", "Load failed").
export function isNetworkFailure(error) {
  if (error?.code === "ORB_NETWORK_UNREACHABLE" || error?.code === "ORB_OFFLINE") return true;
  const text = typeof error?.message === "string" ? error.message : "";
  return error instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(text);
}

// Copy for failures outside the stream (conversation list, message history,
// creating a conversation): reviewed text only, never raw backend messages.
export function requestErrorMessage(error, fallback) {
  if (isNetworkFailure(error)) return NETWORK_UNREACHABLE;
  if (error?.code && FAILURES[error.code]) return FAILURES[error.code][0];
  return fallback;
}

export function isRetryableFailure(code) {
  return FAILURES[code]?.[1] ?? true;
}

// Manual action offered on a failed assistant turn. Re-sending the same turn
// (same client_message_id) is idempotent server-side, so it stays available
// whenever the backend can accept it again, including failures fixed outside
// the conversation (configuration, billing, quota, session). Only states the
// backend refuses for this turn offer a read-only refresh, and requests that
// would be rejected again unchanged offer no action.
const REFRESH_ONLY = new Set(["REQUEST_IN_PROGRESS", "RETRY_NOT_AVAILABLE"]);
const NO_RESEND = new Set(["MESSAGE_TOO_LARGE", "EMPTY_MESSAGE", "INVALID_PAYLOAD", "CONVERSATION_NOT_FOUND"]);

export function assistantFailureAction(code) {
  if (REFRESH_ONLY.has(code)) return "refresh";
  if (NO_RESEND.has(code)) return "none";
  return "retry";
}

// Decides how a failed assistant message is presented. Streamed text that
// arrived before the failure is kept and labelled, never presented as complete.
export function describeAssistantFailure(message) {
  const interrupted = Boolean(message?.content);
  return {
    interrupted,
    label: interrupted ? "Respuesta interrumpida" : null,
    text: friendlyError(message?.error_code),
    retryable: isRetryableFailure(message?.error_code),
  };
}

// Proposal approve/discard failures. Backend RPC errors carry English database
// text, so only reviewed copy is ever returned: the Postgres error code (and a
// few known safe tokens) choose the message; the raw message is never shown.
const PROPOSAL_ERROR_COPY = {
  permission: "No tienes permiso para realizar esta acción en esta organización.",
  invalid: "Esta propuesta ya no es válida. Pide a Orb que la prepare de nuevo.",
  state: "Esta acción no se puede aplicar en el estado actual. Pide a Orb una propuesta nueva.",
  missing: "Esta propuesta ya no está disponible.",
  staleStrategy: "La estrategia cambió. Descarta esta propuesta y pide una nueva con el contexto actualizado.",
  staleEntity: "Los datos cambiaron después de preparar esta propuesta. Pide a Orb una nueva.",
  goalCreationFailed: "No se pudo crear el objetivo. Pide a Orb una propuesta nueva.",
  evidenceRequired: "Esta acción requiere evidencia antes de completarse. Pide a Orb una propuesta nueva.",
  executionFailed: "La acción no pudo completarse. Pide a Orb una propuesta nueva.",
  connection: "No se pudo conectar con Orb. Revisa tu conexión e inténtalo de nuevo.",
};

const PROPOSAL_ERROR_BY_PG_CODE = {
  "42501": "permission",
  "28000": "permission",
  "22023": "invalid",
  "22P02": "invalid",
  "55000": "state",
  "P0002": "missing",
};

export function proposalActionErrorMessage(error, fallback) {
  const text = typeof error?.message === "string" ? error.message : "";
  if (text.includes("STALE_STRATEGY")) return PROPOSAL_ERROR_COPY.staleStrategy;
  if (text.includes("STALE_ENTITY_STATE")) return PROPOSAL_ERROR_COPY.staleEntity;
  if (text.includes("GOAL_CREATION_FAILED")) return PROPOSAL_ERROR_COPY.goalCreationFailed;
  if (text.includes("EVIDENCE_REQUIRED")) return PROPOSAL_ERROR_COPY.evidenceRequired;
  if (text.includes("ACTION_EXECUTION_FAILED")) return PROPOSAL_ERROR_COPY.executionFailed;
  const category = PROPOSAL_ERROR_BY_PG_CODE[error?.code];
  if (category) return PROPOSAL_ERROR_COPY[category];
  if (error instanceof TypeError) return PROPOSAL_ERROR_COPY.connection;
  return fallback;
}

export function orbError(code, status = null) {
  const error = new Error(friendlyError(code));
  error.code = code;
  if (status) error.status = status;
  return error;
}

function isAbort(error, signal) {
  return error?.name === "AbortError" || Boolean(signal?.aborted);
}

// Prefers the backend's own error code; falls back to the HTTP class when the
// body is missing or not ours (e.g. a gateway response).
export function classifyHttpFailure(status, backendCode) {
  if (backendCode) return backendCode;
  if (status === 401) return "INVALID_SESSION";
  if (status === 403) return "ORB_FORBIDDEN";
  if (status >= 500) return "ORB_SERVER_UNAVAILABLE";
  return "ORB_REQUEST_FAILED";
}

export function buildOrbRequestInit({ accessToken, anonKey, payload, signal }) {
  return {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal,
  };
}

export async function requestOrbStream({ url, accessToken, anonKey, payload, signal, onEvent, fetchImpl = fetch }) {
  let response;
  try {
    response = await fetchImpl(url, buildOrbRequestInit({ accessToken, anonKey, payload, signal }));
  } catch (error) {
    if (isAbort(error, signal)) throw error;
    // Browsers report CORS rejections and offline failures as the same
    // opaque TypeError, so they share one classification.
    throw orbError("ORB_NETWORK_UNREACHABLE");
  }

  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({}));
    throw orbError(classifyHttpFailure(response.status, body?.error), response.status);
  }

  let terminal;
  try {
    terminal = await consumeOrbEventReader(response.body.getReader(), onEvent);
  } catch (error) {
    if (isAbort(error, signal)) throw error;
    throw orbError("ORB_STREAM_INTERRUPTED");
  }
  if (terminal.error) {
    const error = new Error(friendlyError(terminal.error.code));
    error.code = terminal.error.code || "ORB_REQUEST_FAILED";
    throw error;
  }
}
