import { createLandingDocument, createPrimitiveBlock, validateLandingDocument } from "../document/landingDocument.js";

export const BUTTON_PRESET_STORAGE_KEY = "orvesen.builder.buttonStyles.v1";
export const BUTTON_PRESET_EVENT = "orvesen-button-library-updated";

const MAX_PRESETS = 40;
const ACTION_FIELDS = Object.freeze([
  "label", "href", "variant", "size", "width", "radius", "shadow", "border",
  "background", "text_color", "border_color",
]);
const VALIDATION_IDS = Object.freeze([
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
]);
const isObject = (value) => value !== null && typeof value === "object" &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isNonemptyString = (value) => typeof value === "string" && value.trim().length > 0;

function failure(code, message, { presets = [], raw, cancelled = false } = {}) {
  return { ok: false, presets, raw, code, message, cancelled, persisted: false };
}

function resolveStorage(storage) {
  try {
    const target = typeof storage === "function" ? storage() : storage;
    if (!target || typeof target.getItem !== "function") throw new Error("unavailable");
    return { ok: true, target };
  } catch {
    return failure("storage_unavailable", "La biblioteca local no está disponible en este navegador. No se guardaron cambios.");
  }
}

// Validate against the document contract, not the narrower choices in the UI.
// In particular, legacy tokens such as `muted` and the default href `#` remain valid.
function validateStyle(style) {
  try {
    if (!isObject(style)) return false;
    const document = createLandingDocument();
    const block = createPrimitiveBlock("action_group", VALIDATION_IDS[2], { actions: [style] });
    document.sections = [{
      id: VALIDATION_IDS[0], layout: "stack",
      regions: [{ id: VALIDATION_IDS[1], span: 12, blocks: [block] }],
    }];
    return validateLandingDocument(document).valid;
  } catch {
    return false;
  }
}

/** Metadata extensions are retained; the style itself must satisfy the V1 action contract. */
export function validateButtonPreset(preset) {
  try {
    return isObject(preset) && isNonemptyString(preset.id) && isNonemptyString(preset.name) && validateStyle(preset.style);
  } catch {
    return false;
  }
}

// Compare decimal VALUES across JSON serialization, not binary exactness (0.1 is
// valid) or spelling (1e3 may become 1000). Never expand powers of ten or round
// an exponent through Number. BigInt is used only for the decimal exponent.
function decimalValue(token) {
  const negative = token[0] === "-";
  const unsigned = negative ? token.slice(1) : token;
  const [mantissa, exponent = "0"] = unsigned.split(/[eE]/);
  const dot = mantissa.indexOf(".");
  const fractionLength = dot < 0 ? 0 : mantissa.length - dot - 1;
  const digits = mantissa.replace(".", "").replace(/^0+/, "");
  if (!digits) return "0";
  const coefficient = digits.replace(/0+$/, "");
  const power = BigInt(exponent) - BigInt(fractionLength) + BigInt(digits.length - coefficient.length);
  return `${negative ? "-" : ""}${coefficient}e${power}`;
}

/** Inspect original number tokens BEFORE JSON.parse can discard information. */
function preservesJsonNumbers(raw) {
  const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  for (let index = 0; index < raw.length;) {
    if (raw[index] === '"') {
      // A backslash escapes the next source character; escaped quotes and
      // Unicode escape text cannot end this string or expose fake numbers.
      index += 1;
      while (index < raw.length && raw[index] !== '"') {
        index += raw[index] === "\\" ? 2 : 1;
      }
      index += 1;
    } else if (raw[index] === "-" || (raw[index] >= "0" && raw[index] <= "9")) {
      number.lastIndex = index;
      const match = number.exec(raw);
      if (!match) throw new SyntaxError("Invalid JSON number");
      index = number.lastIndex;
      if (index < raw.length && !/[ \t\r\n,\]}]/.test(raw[index])) {
        throw new SyntaxError("Invalid JSON number delimiter");
      }
      const value = Number(match[0]);
      // JSON.stringify loses negative zero's sign. Reject it rather than
      // silently normalizing an existing value, just as for overflow/rounding.
      if (!Number.isFinite(value) || Object.is(value, -0)) return false;
      if (value === 0) {
        // Reject positive underflow before parsing a potentially huge exponent.
        if (/[1-9]/.test(match[0].split(/[eE]/)[0])) return false;
      } else if (decimalValue(match[0]) !== decimalValue(JSON.stringify(value))) return false;
    } else {
      index += 1;
    }
  }
  return true;
}


function readFromStorage(target) {
  let raw;
  try {
    raw = target.getItem(BUTTON_PRESET_STORAGE_KEY);
  } catch {
    return failure("read_failed", "No se pudo leer la biblioteca local. No se guardaron cambios.");
  }
  if (raw === null) return { ok: true, presets: [], raw };
  if (typeof raw !== "string") {
    return failure("corrupt_library", "La biblioteca local tiene un formato no válido. Se conserva sin cambios.", { raw });
  }
  try {
    if (!preservesJsonNumbers(raw)) {
      return failure("numeric_precision_risk", "La biblioteca contiene un número que perdería precisión, valor o signo al guardarse. Se conserva intacta; no se guardó ni eliminó ningún diseño.", { raw });
    }
    const presets = JSON.parse(raw);
    if (!Array.isArray(presets) || !presets.every(validateButtonPreset)) throw new Error("invalid records");
    const ids = new Set(presets.map((preset) => preset.id));
    if (ids.size !== presets.length) throw new Error("duplicate IDs");
    return { ok: true, presets, raw };
  } catch {
    return failure("corrupt_library", "La biblioteca local contiene datos no válidos o identificadores repetidos. Se conserva sin cambios.", { raw });
  }
}

/** A storage factory lets callers safely defer access to a possibly blocked localStorage getter. */
export function readButtonPresets({ storage } = {}) {
  const resolved = resolveStorage(storage);
  return resolved.ok ? readFromStorage(resolved.target) : resolved;
}

function commitPresets({ target, snapshot, presets, preset, notify }) {
  let serialized;
  try {
    serialized = JSON.stringify(presets);
  } catch {
    return failure("serialization_failed", "No se pudo preparar la biblioteca. No se guardaron cambios.", snapshot);
  }
  try {
    // Best-effort stale snapshot detection. localStorage has no atomic cross-tab CAS.
    if (target.getItem(BUTTON_PRESET_STORAGE_KEY) !== snapshot.raw) {
      return failure("library_changed", "La biblioteca cambió en otra sesión. Revísala y vuelve a intentarlo.", snapshot);
    }
  } catch {
    return failure("read_failed", "No se pudo comprobar la biblioteca local. No se guardaron cambios.", snapshot);
  }
  try {
    target.setItem(BUTTON_PRESET_STORAGE_KEY, serialized);
  } catch {
    return failure("write_failed", "No se pudo guardar la biblioteca local. Comprueba el almacenamiento del navegador y vuelve a intentarlo.", snapshot);
  }
  const result = { ok: true, presets, raw: serialized, ...(preset ? { preset } : {}), persisted: true, notified: false };
  if (notify !== undefined) {
    try {
      notify();
      result.notified = true;
    } catch {
      return { ...result, code: "notification_failed", message: "El cambio se guardó, pero no se pudo actualizar la vista de la biblioteca. Vuelve a abrirla." };
    }
  }
  return result;
}

/**
 * Keep the legacy array/key and prepend order. confirmReplace is synchronous and
 * receives a copy of the single oldest record that would be removed at 40 items.
 * No record is removed without its affirmative boolean result. More than 40 old
 * records may be read and explicitly deleted, but saving never trims them.
 * Pass notify to dispatch BUTTON_PRESET_EVENT after persistence succeeds.
 */
export function saveButtonPreset({ storage, name, style, confirmReplace, createId, notify } = {}) {
  if (name === null) return failure("cancelled", "Guardado cancelado.", { cancelled: true });
  if (!isNonemptyString(name)) return failure("invalid_name", "Escribe un nombre para guardar el diseño del botón.");
  if (!validateStyle(style)) return failure("invalid_style", "El diseño del botón no es válido. No se guardaron cambios.");
  const resolved = resolveStorage(storage);
  if (!resolved.ok) return resolved;
  const snapshot = readFromStorage(resolved.target);
  if (!snapshot.ok) return snapshot;
  if (snapshot.presets.length > MAX_PRESETS) {
    return failure("library_over_limit", "La biblioteca supera los 40 diseños. Elimina expresamente los que no necesites antes de guardar otro.", snapshot);
  }
  if (snapshot.presets.length === MAX_PRESETS) {
    if (typeof confirmReplace !== "function") {
      return failure("confirmation_required", "La biblioteca ya contiene 40 diseños. Confirma si deseas reemplazar el más antiguo.", snapshot);
    }
    let approved;
    try {
      approved = confirmReplace(structuredClone(snapshot.presets.at(-1)));
    } catch {
      return failure("confirmation_failed", "No se pudo confirmar el reemplazo. No se guardaron cambios.", snapshot);
    }
    if (approved !== true) return failure("cancelled", "Guardado cancelado; se conservan los 40 diseños.", { ...snapshot, cancelled: true });
  }
  let preset;
  try {
    const id = createId();
    if (!isNonemptyString(id) || snapshot.presets.some((item) => item.id === id)) {
      return failure("invalid_id", "No se pudo crear un identificador único para el diseño. Vuelve a intentarlo.", snapshot);
    }
    // This is a new record only: never normalize or rebuild the older records.
    preset = { id, name: name.trim(), style: JSON.parse(JSON.stringify(style)) };
    if (!validateButtonPreset(preset)) throw new Error("invalid serialized preset");
  } catch {
    return failure("preset_failed", "No se pudo preparar el diseño del botón. No se guardaron cambios.", snapshot);
  }
  const retained = snapshot.presets.length === MAX_PRESETS ? snapshot.presets.slice(0, -1) : snapshot.presets;
  return commitPresets({ target: resolved.target, snapshot, presets: [preset, ...retained], preset, notify });
}

/** Delete only an explicitly selected, unique ID from the latest valid library. */
export function deleteButtonPreset({ storage, id, notify } = {}) {
  if (!isNonemptyString(id)) return failure("invalid_id", "No se pudo identificar el diseño que quieres eliminar.");
  const resolved = resolveStorage(storage);
  if (!resolved.ok) return resolved;
  const snapshot = readFromStorage(resolved.target);
  if (!snapshot.ok) return snapshot;
  const index = snapshot.presets.findIndex((preset) => preset.id === id);
  if (index < 0) return failure("preset_not_found", "Ese diseño ya no está en la biblioteca. Actualiza la vista antes de continuar.", snapshot);
  const presets = [...snapshot.presets.slice(0, index), ...snapshot.presets.slice(index + 1)];
  return commitPresets({ target: resolved.target, snapshot, presets, notify });
}

const actionFields = (source) => Object.fromEntries(ACTION_FIELDS.filter((field) => Object.hasOwn(source, field)).map((field) => [field, source[field]]));
const INHERITED_STYLE_FIELDS = Object.freeze(["radius", "shadow", "border", "background", "text_color", "border_color"]);

/**
 * Snapshot the selected action with the same page-default precedence as the
 * renderer. Only variant/size/width have explicit renderer fallbacks. Absent
 * radius, colors, shadows and borders stay inherited, including a CSS page
 * radius such as 12px. Tokens stay tokens; this does not freeze pixels or colors
 * when applying a preset on another theme. Document/selection IDs are excluded.
 * V1 JSON cannot preserve an explicit undefined that masks a defined page value;
 * reject that case rather than saving a preset that would inherit it again.
 */
export function captureButtonPresetStyle({ action, buttonDefaults = {} } = {}) {
  try {
    if (!isObject(action) || !isObject(buttonDefaults)) throw new Error("invalid inputs");
    const selected = actionFields(action);
    if (!validateStyle(selected)) throw new Error("invalid selected action");
    if (INHERITED_STYLE_FIELDS.some((field) => Object.hasOwn(selected, field) && selected[field] === undefined &&
      Object.hasOwn(buttonDefaults, field) && buttonDefaults[field] !== undefined)) {
      return { ok: false, message: "El botón oculta un estilo de página que no se puede conservar en este formato. Restablece ese estilo o elige un valor explícito antes de guardar." };
    }
    const effective = { ...actionFields(buttonDefaults), ...selected };
    effective.variant = effective.variant || "primary";
    effective.size = effective.size || "md";
    effective.width = effective.width || "auto";
    const style = JSON.parse(JSON.stringify(effective));
    if (!validateStyle(style)) throw new Error("invalid effective style");
    return { ok: true, style };
  } catch {
    return { ok: false, message: "No se pudo capturar el diseño del botón seleccionado. No se guardaron cambios." };
  }
}
