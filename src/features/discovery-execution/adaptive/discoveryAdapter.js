import { questions, sectors } from "./data.js";
import { readAdaptiveSector } from "./sectorMarker.js";
import { buildReport, getQuestions, pruneAnswers } from "./engine.js";
import { normalizeDiscoveryOptions } from "../../discovery/responseTypes.js";

const PREFIX = "[DIAG-01A:";
const questionPrefix = "DIAG-01A:";
const invalid = Object.freeze({
  error: "La plantilla publicada de DIAG-01A no coincide con su versión o el ámbito del diagnóstico.",
});

function adaptiveSector(template) {
  const description = template?.description;
  if (typeof description !== "string" || !description.startsWith(PREFIX)) return null;
  const sector = readAdaptiveSector(description);
  return sectors.some((item) => item.id === sector) ? sector : false;
}

export function discoveryTemplateDescription(template) {
  return adaptiveSector(template)
    ? template.description.split(/\r?\n/).slice(1).join("\n")
    : template?.description;
}

export function prioritizeBarberTemplates(templates, organizationId) {
  const matches = template => template?.organization_id === organizationId &&
    template.status === "published" && Boolean(template.published_at) && adaptiveSector(template) === "barberia";
  return [...templates.filter(matches), ...templates.filter(template => !matches(template))];
}

function matchesQuestion(native, rule) {
  const options = normalizeDiscoveryOptions(native.options);
  return native.prompt === rule.prompt && native.response_type === "multiple_choice" &&
    native.question_kind === "informative" && native.required === false &&
    native.discovery_question_score_links?.length === 0 &&
    options.length === rule.options.length &&
    new Set(options.map(({ value }) => value)).size === options.length &&
    options.every(({ value, label }) =>
      rule.options.some((option) => option.id === value && option.label === label)
    );
}

/** Binds native Discovery IDs to an exact informative DIAG definition. */
export function bindAdaptiveAssessment(assessment) {
  const template = assessment?.discovery_templates;
  const sector = adaptiveSector(template);
  if (sector === null) return null;
  if (
    !sector || !assessment.id || !assessment.organization_id ||
    template?.status !== "published" || !template.published_at ||
    !Number.isSafeInteger(template.version) || template.version < 1 ||
    template.id !== assessment.discovery_template_id ||
    template.organization_id !== assessment.organization_id ||
    (template.division_id != null && template.division_id !== assessment.division_id) ||
    (assessment.client_id !== null && (
      !Number.isSafeInteger(assessment.client_id) || assessment.client_id < 1 ||
      assessment.clients?.id !== assessment.client_id
    )) ||
    !Array.isArray(template.discovery_sections)
  ) return invalid;

  const applicable = new Map(questions.filter((question) =>
    !question.sector || question.sector === sector
  ).map((question) => [question.id, question]));
  const ids = new Map();
  const nativeIds = new Set();
  for (const section of template.discovery_sections) {
    if (!Array.isArray(section.discovery_questions)) return invalid;
    for (const native of section.discovery_questions) {
      const key = typeof native?.help_text === "string" && native.help_text.startsWith(questionPrefix)
        ? native.help_text.slice(questionPrefix.length)
        : "";
      const rule = applicable.get(key);
      if (!native?.id || !rule || ids.has(key) || nativeIds.has(native.id) ||
        !matchesQuestion(native, rule)) return invalid;
      ids.set(key, native.id);
      nativeIds.add(native.id);
    }
  }
  const orderedKeys = [...ids.keys()];
  if ([...applicable.keys()].some((key, index) => key !== orderedKeys[index])) return invalid;
  return { sector, ids, sections: template.discovery_sections };
}

/** Computes the active view from supplied Discovery response values. */
export function projectAdaptiveDiscovery(binding, values) {
  const raw = Object.fromEntries([...binding.ids].map(([key, id]) => [key, values[id]]));
  const answers = pruneAnswers(binding.sector, raw);
  const activeIds = new Set(getQuestions(binding.sector, answers).map(({ id }) => binding.ids.get(id)));
  const sections = binding.sections.map((section) => ({
    ...section,
    discovery_questions: section.discovery_questions.filter(({ id }) => activeIds.has(id))
      .map((question) => ({ ...question, required: true, help_text: null })),
  })).filter((section) => section.discovery_questions.length);
  return {
    sections,
    values: Object.fromEntries(Object.entries(answers).map(([key, value]) => [binding.ids.get(key), value])),
    report: buildReport(binding.sector, answers, { source: "declarado" }),
  };
}

/** Read the native finalizer's receipt with the responses returned by the assessment's RLS-scoped query. */
export function completedPracticeReport(assessment, binding, organizationId) {
  const receipt = assessment.diagnosis;
  const rows = assessment.discovery_responses;
  if (!organizationId || assessment.organization_id !== organizationId || !binding?.ids ||
      assessment.status !== "completed" || !assessment.completed_at || assessment.score !== null ||
      receipt?.kind !== "informative" || receipt.hasScore !== false ||
      receipt.calculation !== "informative_discovery_v1" || receipt.totalQuestions !== binding.ids.size ||
      !Array.isArray(rows) || receipt.answeredQuestions !== rows.length) return null;

  const ids = new Set(binding.ids.values());
  const values = Object.create(null);
  for (const row of rows) {
    if (row?.assessment_id !== assessment.id || !ids.has(row.discovery_question_id) ||
        Object.hasOwn(values, row.discovery_question_id) || row.question_id !== null) return null;
    values[row.discovery_question_id] = row.response_value;
  }
  const { report } = projectAdaptiveDiscovery(binding, values);
  // Missing answers, hidden branches and unrecognized options cannot support a completed report.
  return report.complete && report.answered === rows.length ? report : null;
}
