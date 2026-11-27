import test from "node:test";
import assert from "node:assert/strict";
import { questions, sectors, UNKNOWN } from "./data.js";
import { getQuestions } from "./engine.js";
import { bindAdaptiveAssessment, completedPracticeReport, prioritizeBarberTemplates, projectAdaptiveDiscovery } from "./discoveryAdapter.js";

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

function finalizedBarber(answerFor = (question) => question.options[0].id) {
  const assessment = assessmentFor();
  const binding = bindAdaptiveAssessment(assessment);
  const answers = {};
  const rows = [];
  for (const question of questions) {
    if (!getQuestions("barberia", answers).includes(question)) continue;
    const value = answerFor(question);
    answers[question.id] = value;
    rows.push({ assessment_id: assessment.id, discovery_question_id: binding.ids.get(question.id), question_id: null, response_value: value });
  }
  Object.assign(assessment, {
    status: "completed", score: null, completed_at: "2026-11-27T12:00:00Z", discovery_responses: rows,
    diagnosis: { kind: "informative", calculation: "informative_discovery_v1", hasScore: false,
      totalQuestions: binding.ids.size, answeredQuestions: rows.length },
  });
  return { assessment, binding };
}

test("the 28 barber questions have reachable paths and every rule condition references an earlier defined option", () => {
  const model = questions.filter(question => !question.sector || question.sector === "barberia");
  assert.equal(new Set(model.map(question => question.id)).size, 28);
  for (const question of model) {
    const answers = {};
    function enable(target) {
      for (const condition of target.when || []) {
        const parent = model.find(item => item.id === condition.question);
        assert.ok(parent && model.indexOf(parent) < model.indexOf(target));
        assert.ok(condition.answers.every(answer => parent.options.some(option => option.id === answer)));
        enable(parent);
        answers[parent.id] = condition.answers[0];
      }
    }
    enable(question);
    assert.ok(getQuestions("barberia", answers).includes(question));
  }
});

test("a complete declared assessment reports five areas with evidence and leaves unknown evidence unscored", () => {
  for (const answerFor of [q => q.options[0].id, () => UNKNOWN]) {
    const { assessment, binding } = finalizedBarber(answerFor);
    const report = completedPracticeReport(assessment, binding, "org-a");
    assert.equal(report.source, "declarado");
    assert.equal(report.dimensions.length, 5);
    assert.equal(report.answered, assessment.discovery_responses.length);
    assert.ok(report.answered < binding.ids.size);
    assert.ok(report.dimensions.every(area => area.scoreCoverage.known <= area.scoreCoverage.applicable));
    if (report.pending.length === report.answered) {
      assert.ok(report.dimensions.every(area => area.score === null && area.scoreCoverage.known === 0));
    } else {
      assert.ok(report.dimensions.some(area => area.scoreCoverage.known > 0));
    }
  }
});

test("a completed report rejects conflicting receipts, hidden answers, duplicates and unrelated rows", () => {
  const valid = finalizedBarber();
  assert.equal(completedPracticeReport(valid.assessment, valid.binding, "org-b"), null);
  for (const mutate of [
    (a) => { a.score = 0; }, (a) => { a.status = "in_progress"; },
    (a) => { a.diagnosis.calculation = "legacy"; }, (a) => { a.diagnosis.totalQuestions = 0; },
    (a) => { a.discovery_responses[0].assessment_id = "other"; },
    (a) => { a.discovery_responses[0].response_value = "other"; },
    (a) => { a.discovery_responses[0].question_id = "scorable"; },
    (a) => { a.discovery_responses[1] = a.discovery_responses[0]; },
    (a) => { a.discovery_responses.pop(); a.diagnosis.answeredQuestions--; },
    (a, b) => {
      const hidden = [...b.ids.values()].find(id => a.discovery_responses.every(row => row.discovery_question_id !== id));
      a.discovery_responses.push({ ...a.discovery_responses[0], discovery_question_id: hidden });
      a.diagnosis.answeredQuestions++;
    },
  ]) {
    const { assessment, binding } = finalizedBarber();
    mutate(assessment, binding);
    assert.equal(completedPracticeReport(assessment, binding, "org-a"), null);
  }
});
