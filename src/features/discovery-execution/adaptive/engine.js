// Adaptado del prototipo DIAG-01A, 58652333d14a74d4180e429a40843f93f610522a.
import { sectors, dimensions, services, questions, rules, UNKNOWN } from './data.js';

const questionsById = new Map(questions.map(question => [question.id, question]));
const priorityOrder = { alta: 0, media: 1, baja: 2 };
const categoryOrder = { problema: 0, oportunidad: 1, insuficiente: 2 };
const scoreLabels = [
  'Prácticas iniciales',
  'Prácticas parciales',
  'Prácticas en desarrollo',
  'Prácticas consistentes',
];
const derivedSource = 'derivado-reglas';

function matches(conditions, answers) {
  return conditions.every(({ question, answers: allowed }) => allowed.includes(answers[question]));
}

function resolve(sectorId, answers) {
  const active = [];
  const valid = {};
  if (!sectors.some(sector => sector.id === sectorId)) return { active, valid };

  for (const question of questions) {
    if (question.sector && question.sector !== sectorId) continue;
    if (question.when && !matches(question.when, valid)) continue;
    active.push(question);
    if (!Object.hasOwn(answers, question.id)) continue;
    const answer = answers[question.id];
    if (question.options.some(option => option.id === answer)) valid[question.id] = answer;
  }
  return { active, valid };
}

function getQuestions(sectorId, answers = {}) {
  return resolve(sectorId, answers).active;
}

function pruneAnswers(sectorId, answers = {}) {
  return resolve(sectorId, answers).valid;
}

function describeCondition(conditions) {
  return conditions.map(({ question: id, answers }) => {
    const question = questionsById.get(id);
    const options = question.options.filter(option => answers.includes(option.id));
    return question.prompt + ' ' + options.map(option => '«' + option.label + '»').join(' o ');
  }).join(' · Y · ');
}

function evidenceFor(id, answers, source) {
  const question = questionsById.get(id);
  const answer = question.options.find(option => option.id === answers[id]);
  return { questionId: id, prompt: question.prompt, answerId: answer.id, answerLabel: answer.label, source };
}

function scoreBand(average) {
  if (average < 0.5) return 0;
  if (average < 1) return 1;
  if (average < 1.5) return 2;
  return 3;
}

function summarizeDimension(dimension, active, answers) {
  const applicable = active.filter(question => question.dimension === dimension.id);
  const known = applicable.filter(question => Object.hasOwn(answers, question.id) && answers[question.id] !== UNKNOWN);
  const scored = applicable.filter(question => question.options.some(option => Number.isInteger(option.score)));
  const points = scored
    .map(question => question.options.find(option => option.id === answers[question.id])?.score)
    .filter(Number.isInteger);
  const score = points.length ? scoreBand(points.reduce((total, point) => total + point, 0) / points.length) : null;
  return {
    ...dimension,
    score,
    scoreLabel: score === null ? 'Sin base suficiente' : scoreLabels[score],
    known: known.length,
    applicable: applicable.length,
    coverage: { known: known.length, applicable: applicable.length },
    scoreCoverage: { known: points.length, applicable: scored.length },
  };
}

function collectPending(active, answers) {
  const pending = [];
  for (const { id, dimension, prompt } of active) {
    if (!Object.hasOwn(answers, id)) {
      pending.push({ id, dimension, prompt, status: 'sin-respuesta', reason: 'Pregunta aplicable aún sin respuesta.' });
    } else if (answers[id] === UNKNOWN) {
      pending.push({ id, dimension, prompt, status: 'desconocida', reason: 'La respuesta indica que el dato se desconoce.' });
    }
  }
  return pending;
}

function ruleFinding(rule, answers, source) {
  const { id, dimension, category, priority, title, when, explanation, missing, recommendation } = rule;
  return {
    id, dimension, category, priority, title, derivedSource,
    condition: describeCondition(when),
    criteria: when,
    evidence: when.map(({ question }) => evidenceFor(question, answers, source)),
    explanation,
    missing: [...missing],
    recommendation,
  };
}

function coverageFindings(pending, answers, source) {
  return dimensions.flatMap(dimension => {
    const missing = pending.filter(item => item.dimension === dimension.id);
    if (missing.length === 0) return [];
    return [{
      id: 'INFO-' + dimension.id.toUpperCase(),
      dimension: dimension.id,
      category: 'insuficiente',
      priority: 'baja',
      title: 'Información pendiente en ' + dimension.label.toLowerCase(),
      derivedSource,
      condition: 'Al menos una pregunta aplicable de la dimensión está sin respuesta o marcada como desconocida.',
      evidence: missing.filter(item => item.status === 'desconocida').map(item => evidenceFor(item.id, answers, source)),
      explanation: 'Las respuestas disponibles solo permiten evaluar una parte de esta dimensión.',
      missing: missing.map(item => item.prompt),
      recommendation: 'Confirmar las prácticas indicadas antes de ampliar la evaluación de esta dimensión.',
    }];
  });
}

function relevantServices(activeRules) {
  return services.flatMap(service => {
    const links = activeRules.flatMap(rule => (rule.services ?? [])
      .filter(link => link.id === service.id)
      .map(link => ({ findingId: rule.id, reason: link.reason })));
    if (links.length === 0) return [];
    return [{
      ...service,
      reason: links.map(link => link.reason).join(' '),
      findingIds: links.map(link => link.findingId),
      links,
    }];
  });
}

function buildReport(sectorId, answers = {}, { source = 'sintetico' } = {}) {
  const sector = sectors.find(item => item.id === sectorId);
  if (!sector) throw new RangeError('Selecciona un sector válido.');
  if (source !== 'sintetico' && source !== 'declarado') throw new RangeError('Procedencia de respuestas no reconocida.');

  const { active, valid } = resolve(sectorId, answers);
  const pending = collectPending(active, valid);
  const activeRules = rules.filter(rule => matches(rule.when, valid));
  const findings = activeRules.map(rule => ruleFinding(rule, valid, source))
    .concat(coverageFindings(pending, valid, source))
    .sort((left, right) => priorityOrder[left.priority] - priorityOrder[right.priority]
      || categoryOrder[left.category] - categoryOrder[right.category]);
  const recommendations = findings.filter(finding => finding.category !== 'insuficiente')
    .map(finding => ({
      findingId: finding.id,
      priority: finding.priority,
      title: finding.title,
      text: finding.recommendation,
      derivedSource,
    }));
  const answered = Object.keys(valid).length;
  return {
    sector: { ...sector },
    source,
    derivedSource,
    complete: answered === active.length,
    total: active.length,
    answered,
    dimensions: dimensions.map(dimension => summarizeDimension(dimension, active, valid)),
    findings,
    recommendations,
    services: relevantServices(activeRules),
    pending,
  };
}

export { getQuestions, pruneAnswers, buildReport, scoreLabels };
