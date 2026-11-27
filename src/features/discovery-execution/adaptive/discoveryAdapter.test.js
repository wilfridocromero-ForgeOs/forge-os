import test from "node:test";
import assert from "node:assert/strict";
import { questions, sectors } from "./data.js";
import { bindAdaptiveAssessment, prioritizeBarberTemplates, projectAdaptiveDiscovery } from "./discoveryAdapter.js";

test("the barber catalog promotes only published local barber diagnostics without losing other options", () => {
  const barber = assessmentFor().discovery_templates;
  const salon = assessmentFor("peluqueria").discovery_templates;
  const otherOrganization = { ...barber, organization_id: "org-b" };
  const draft = { ...barber, status: "draft" };
  const templates = [salon, otherOrganization, draft, barber];
  assert.deepEqual(prioritizeBarberTemplates(templates, "org-a"), [barber, salon, otherOrganization, draft]);
  assert.equal(templates[0], salon);
});

function assessmentFor(sector = "barberia") {
  return {
    id: "assessment-a",
    organization_id: "org-a",
    client_id: null,
    division_id: "division-a",
    discovery_template_id: "template-a",
    discovery_templates: {
      id: "template-a",
      organization_id: "org-a",
      division_id: "division-a",
      status: "published",
      published_at: "2026-11-26T12:00:00Z",
      version: 1,
      description: "[DIAG-01A:v1:" + sector + "]",
      discovery_sections: [{
        id: "section-a",
        discovery_questions: questions.filter((question) => !question.sector || question.sector === sector)
          .map((question) => ({
            id: "native-" + question.id,
            prompt: question.prompt,
            help_text: "DIAG-01A:" + question.id,
            question_kind: "informative",
            required: false,
            response_type: "multiple_choice",
            options: question.options.map(({ id, label }) => ({ value: id, label })),
            discovery_question_score_links: [],
          })),
      }],
    },
  };
}

test("ordinary Discovery keeps its native path", () => {
  const assessment = assessmentFor();
  assessment.discovery_templates.description = "Evaluación normal";
  assert.equal(bindAdaptiveAssessment(assessment), null);
});

test("every recovered industry binds its exact published informative question set", () => {
  for (const sector of sectors) {
    const binding = bindAdaptiveAssessment(assessmentFor(sector.id));
    assert.equal(binding.sector, sector.id);
    const state = projectAdaptiveDiscovery(binding, {});
    assert.equal(state.report.sector.id, sector.id);
    assert.equal(state.report.source, "declarado");
    assert.equal(state.report.complete, false);
    assert.ok(state.sections.flatMap((section) => section.discovery_questions).every((item) => item.required));
  }
});

test("adaptive scope, publication, version and native options fail closed", () => {
  for (const alter of [
    (assessment) => { assessment.discovery_templates.organization_id = "org-b"; },
    (assessment) => { assessment.discovery_templates.status = "draft"; },
    (assessment) => { assessment.discovery_templates.description = "[DIAG-01A:v2:barberia]"; },
    (assessment) => { assessment.discovery_templates.discovery_sections[0].discovery_questions.pop(); },
    (assessment) => { assessment.discovery_templates.discovery_sections[0].discovery_questions[0].required = true; },
    (assessment) => { assessment.discovery_templates.discovery_sections[0].discovery_questions[0].discovery_question_score_links = [{ id: "linked" }]; },
    (assessment) => { assessment.client_id = 2; },
    (assessment) => { assessment.discovery_templates.discovery_sections[0].discovery_questions[0].options[0].label = "Distinta"; },
  ]) {
    const assessment = assessmentFor();
    alter(assessment);
    assert.ok(bindAdaptiveAssessment(assessment).error);
  }
});

test("resume uses native response IDs and drops stale branch evidence", () => {
  const binding = bindAdaptiveAssessment(assessmentFor());
  const native = (key) => binding.ids.get(key);
  const question = questions.find(({ id }) => id === "reservas");
  const branch = questions.find(({ id }) => id === "canal-citas");
  assert.ok(question && branch);
  const manual = branch.when.find(({ question }) => question === "reservas").answers[0];
  const other = question.options.find(({ id }) => !branch.when[0].answers.includes(id)).id;
  const values = { [native("reservas")]: manual, [native("canal-citas")]: branch.options[0].id };
  const resumed = projectAdaptiveDiscovery(binding, values);
  assert.deepEqual(resumed.values, values);
  assert.equal(resumed.report.answered, 2);
  const reviewed = projectAdaptiveDiscovery(binding, { ...values, [native("reservas")]: other });
  assert.equal(reviewed.values[native("canal-citas")], undefined);
  assert.equal(reviewed.report.answered, 1);
  assert.ok(reviewed.report.findings.every((finding) =>
    finding.evidence.every(({ questionId }) => questionId !== "canal-citas")
  ));
});
