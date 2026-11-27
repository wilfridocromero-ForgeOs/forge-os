// Adaptado del prototipo DIAG-01A, 58652333d14a74d4180e429a40843f93f610522a.

const sectors = [
  { id: 'barberia', label: 'Barbería', description: 'Cortes, arreglos de barba y turnos por profesional.' },
  { id: 'peluqueria', label: 'Peluquería', description: 'Servicios de cabello con duraciones que pueden variar.' },
  { id: 'unas', label: 'Estudio de uñas', description: 'Manicura, diseños y mantenimiento de uñas.' },
];

const dimensions = [
  { id: 'operaciones', label: 'Operaciones' },
  { id: 'captacion', label: 'Captación' },
  { id: 'retencion', label: 'Retención' },
  { id: 'gestion', label: 'Gestión empresarial' },
  { id: 'tecnologia', label: 'Tecnología' },
];

const services = [
  { id: 'analisis-empresarial', label: 'Membresía de análisis empresarial', description: 'Acompañamiento para definir y revisar indicadores y objetivos operativos.' },
  { id: 'landing-reservas', label: 'Landing de reservas', description: 'Página para centralizar el acceso a la agenda y las condiciones de reserva.' },
  { id: 'landing-captacion', label: 'Landing de captación', description: 'Página para presentar servicios y facilitar una consulta trazable.' },
  { id: 'email-marketing', label: 'Email Marketing', description: 'Comunicación posterior al servicio para contactos con consentimiento.' },
  { id: 'campanas-captacion', label: 'Campañas de captación', description: 'Pruebas de captación con objetivos de medición definidos de antemano.' },
];

const UNKNOWN = 'desconocido';

function question(id, dimension, prompt, choices, constraints = {}) {
  const options = choices.map(([id, label, score]) =>
    score === undefined ? { id, label } : { id, label, score });
  options.push({ id: UNKNOWN, label: 'No sé / no tengo el dato' });
  return { id, dimension, prompt, options, ...constraints };
}

function answerIs(question, ...answers) {
  return { question, answers };
}

const manualBooking = { when: [answerIs('reservas', 'manual')] };
const digitalBooking = { when: [answerIs('reservas', 'digital')] };

const questions = [
  question('reservas', 'operaciones', '¿Cómo gestionas las reservas?', [
    ['manual', 'Sin un sistema de reservas digitales'],
    ['digital', 'Con un sistema de reservas digitales'],
  ]),
  question('canal-citas', 'operaciones', '¿Por dónde recibes la mayoría de las citas?', [
    ['mensajes', 'Mensajes directos o WhatsApp'],
    ['llamadas', 'Llamadas telefónicas'],
    ['mostrador', 'En persona'],
    ['varios', 'Por varios canales sin uno principal'],
  ], manualBooking),
  question('conflictos', 'operaciones', '¿Con qué frecuencia se cruzan o duplican las citas?', [
    ['frecuentes', 'Con frecuencia', 0],
    ['ocasionales', 'Ocasionalmente', 1],
    ['no', 'No hemos observado cruces', 2],
  ], manualBooking),
  question('cancelaciones-manuales', 'operaciones', '¿Cómo gestionas cancelaciones y ausencias?', [
    ['sin-proceso', 'Las resolvemos caso por caso', 0],
    ['registro', 'Registramos los casos en una agenda o lista', 1],
    ['politica', 'Aplicamos un proceso y dejamos constancia', 2],
  ], manualBooking),
  question('fallas-reservas', 'operaciones', '¿Con qué frecuencia surgen problemas con el sistema de reservas?', [
    ['frecuentes', 'Con frecuencia afectan la agenda', 0],
    ['ocasionales', 'Ocurren de forma ocasional', 1],
    ['no', 'No hemos observado problemas', 2],
  ], digitalBooking),
  question('profesional', 'operaciones', '¿Cómo se asigna el profesional al reservar?', [
    ['seleccion', 'El cliente puede elegir'],
    ['asignacion', 'El negocio asigna al profesional disponible'],
    ['no-claro', 'La asignación no queda clara en el proceso actual'],
  ], digitalBooking),
  question('metricas-cancelacion', 'operaciones', '¿Cómo mides las cancelaciones y ausencias?', [
    ['no', 'No las medimos', 0],
    ['parcial', 'Vemos algunos casos en el sistema', 1],
    ['regular', 'Revisamos un registro periódico', 2],
  ], digitalBooking),
  question('agenda-equipo', 'operaciones', '¿Cómo mantienes al día los horarios de atención, propios o del equipo?', [
    ['desajustes', 'La agenda queda desactualizada y causa desajustes', 0],
    ['manual', 'Los actualizamos manualmente cuando hay cambios', 1],
    ['coordinada', 'La disponibilidad se revisa y queda accesible para quien agenda', 2],
  ]),
  question('servicios', 'operaciones', '¿Qué tan clara está la disponibilidad de cada servicio al agendar?', [
    ['confusa', 'Hay confusión recurrente sobre qué se puede atender', 0],
    ['parcial', 'Algunos servicios necesitan confirmación adicional', 1],
    ['clara', 'La disponibilidad se puede comprobar al agendar', 2],
  ]),
  question('barberia-turnos', 'operaciones', '¿Cómo organizas los turnos cuando coinciden cortes, barba o servicios combinados?', [
    ['sin-bloques', 'Usamos un mismo bloque sin distinguir servicios', 0],
    ['parcial', 'Ajustamos algunos turnos al agendar', 1],
    ['organizados', 'Tenemos bloques por servicio y profesional', 2],
  ], { sector: 'barberia' }),
  question('peluqueria-duracion', 'operaciones', '¿Cómo reservas tiempo para tratamientos con duración variable, como color o alisado?', [
    ['uniforme', 'Usamos una duración general', 0],
    ['estimada', 'Estimamos la duración en algunas citas', 1],
    ['por-servicio', 'Asignamos duración según servicio y complejidad', 2],
  ], { sector: 'peluqueria' }),

  question('presencia', 'captacion', '¿Qué información encuentra alguien que busca el negocio en internet?', [
    ['ausente', 'No tenemos una presencia digital para consultar', 0],
    ['irregular', 'La información está incompleta o desactualizada', 1],
    ['actualizada', 'Servicios, horarios y contacto están actualizados', 2],
  ]),
  question('redes', 'captacion', '¿Cómo utilizas redes sociales para presentar los servicios?', [
    ['inactivas', 'No contamos con un perfil activo para mostrar servicios', 0],
    ['irregulares', 'Publicamos de forma irregular', 1],
    ['activas', 'El perfil presenta ejemplos recientes y un canal de contacto', 2],
  ]),
  question('consultas', 'captacion', '¿Cómo gestionas las consultas hasta saber si se convierten en citas?', [
    ['sin-seguimiento', 'Algunas quedan sin respuesta o seguimiento', 0],
    ['respuesta', 'Respondemos, pero no registramos cuáles se convierten', 1],
    ['registro', 'Registramos las consultas y si terminan en cita', 2],
  ]),
  question('publicidad', 'captacion', '¿Realizas campañas publicitarias pagadas para captar clientes?', [
    ['si', 'Sí, realizamos campañas pagadas'],
    ['no', 'No realizamos campañas pagadas'],
  ]),
  question('origen-clientes', 'captacion', '¿Cómo llegan principalmente los nuevos clientes?', [
    ['recomendacion', 'Por recomendaciones'],
    ['redes', 'Por redes o búsqueda en internet'],
    ['calle', 'Por la ubicación o el paso de personas'],
    ['mixto', 'Por varios canales sin uno principal'],
  ], { when: [answerIs('publicidad', 'no')] }),
  question('mide-publicidad', 'captacion', '¿Qué registras sobre las consultas y citas generadas por las campañas?', [
    ['no', 'No registramos consultas ni citas por campaña', 0],
    ['consultas', 'Registramos consultas, pero no cuáles terminan en cita', 1],
    ['conversiones', 'Registramos consultas y citas atribuibles a la campaña', 2],
  ], { when: [answerIs('publicidad', 'si')] }),
  question('unas-portafolio', 'captacion', '¿Puede un cliente nuevo consultar ejemplos de diseños y saber cómo pedir cita?', [
    ['disperso', 'Los ejemplos están dispersos y el paso para reservar no es claro', 0],
    ['parcial', 'Hay un portafolio, pero faltan ejemplos recientes o indicaciones', 1],
    ['actualizado', 'Hay ejemplos recientes y un paso claro para consultar', 2],
  ], { sector: 'unas' }),

  question('seguimiento', 'retencion', '¿Cómo sabes qué clientes podrían requerir seguimiento?', [
    ['no', 'No contamos con un proceso para identificarlo', 0],
    ['manual', 'Lo revisamos manualmente para algunos servicios', 1],
    ['regular', 'Revisamos de forma habitual los casos en los que procede', 2],
  ]),
  question('repeticion', 'retencion', '¿Cómo sabes si los clientes vuelven para otra visita?', [
    ['no', 'No registramos si vuelven', 0],
    ['aproximada', 'Lo estimamos con observación informal', 1],
    ['medida', 'Revisamos una medida periódica de repetición', 2],
  ]),
  question('recordatorios', 'retencion', '¿Cómo envías recordatorios de citas cuando corresponde?', [
    ['no', 'No contamos con un proceso de recordatorios', 0],
    ['manual', 'Enviamos algunos recordatorios manualmente', 1],
    ['regular', 'Tenemos un proceso regular con preferencias de contacto', 2],
  ]),
  question('posservicio', 'retencion', '¿Cómo haces seguimiento después del servicio cuando corresponde?', [
    ['no', 'No tenemos una práctica de comunicación posterior', 0],
    ['ocasional', 'Enviamos indicaciones o un seguimiento de forma ocasional', 1],
    ['regular', 'Tenemos una práctica definida según el servicio y el permiso de contacto', 2],
  ]),

  question('ingresos', 'gestion', '¿Con qué regularidad registras los ingresos del negocio?', [
    ['no', 'No contamos con un registro', 0],
    ['parcial', 'Registramos algunas operaciones o periodos', 1],
    ['regular', 'Llevamos un registro regular', 2],
  ]),
  question('gastos', 'gestion', '¿Con qué regularidad registras los gastos operativos?', [
    ['no', 'No contamos con un registro', 0],
    ['parcial', 'Registramos algunos gastos o periodos', 1],
    ['regular', 'Llevamos un registro regular', 2],
  ]),
  question('indicadores', 'gestion', '¿Revisas indicadores de actividad, como citas atendidas o consultas?', [
    ['no', 'No revisamos indicadores', 0],
    ['ocasional', 'Revisamos algunos de forma ocasional', 1],
    ['regular', 'Revisamos indicadores con una periodicidad definida', 2],
  ]),
  question('objetivos', 'gestion', '¿Cómo das seguimiento a los objetivos operativos o comerciales?', [
    ['no', 'No tenemos objetivos definidos', 0],
    ['sin-revision', 'Tenemos objetivos, pero no una revisión periódica', 1],
    ['con-revision', 'Tenemos objetivos y una revisión periódica', 2],
  ]),

  question('herramientas', 'tecnologia', '¿Cuántas herramientas digitales utilizas para operar el negocio?', [
    ['ninguna', 'Ninguna'],
    ['una', 'Una herramienta principal'],
    ['varias', 'Varias herramientas'],
  ]),
  question('integraciones', 'tecnologia', '¿Cómo comparten información las herramientas que usas?', [
    ['aisladas', 'No comparten información cuando lo necesitamos', 0],
    ['parciales', 'Hay sincronización para algunos procesos', 1],
    ['conectadas', 'Los intercambios que necesitamos están resueltos', 2],
  ], { when: [answerIs('herramientas', 'varias')] }),
  question('automatizaciones', 'tecnologia', '¿Puedes simplificar las tareas repetitivas con las herramientas actuales?', [
    ['no', 'Hay una tarea repetitiva que no logramos simplificar', 0],
    ['parcial', 'Usamos atajos o automatizaciones para algunas tareas', 1],
    ['utiles', 'Las tareas repetitivas están resueltas o no requieren automatización', 2],
  ]),
  question('duplicacion', 'tecnologia', '¿Con qué frecuencia tienes que copiar información o rehacer trabajo?', [
    ['frecuente', 'Con frecuencia', 0],
    ['ocasional', 'Ocasionalmente', 1],
    ['no', 'No es una dificultad habitual', 2],
  ]),
];

const rules = [
  {
    id: 'OP-AGENDA-SERVICIOS', dimension: 'operaciones', category: 'problema', priority: 'alta',
    title: 'La disponibilidad cambia y cuesta confirmarla',
    when: [answerIs('agenda-equipo', 'desajustes'), answerIs('servicios', 'confusa')],
    explanation: 'La agenda desactualizada y la confusión sobre servicios se declaran como dificultades recurrentes al agendar.',
    missing: ['Servicios, horarios y responsables afectados.'],
    recommendation: 'Acordar una fuente de disponibilidad y quién la actualiza. Revisar con el equipo cuándo puede ofrecerse cada servicio.',
  },
  {
    id: 'OP-MANUAL-CONFLICTOS', dimension: 'operaciones', category: 'problema', priority: 'media',
    title: 'Cruces de citas en la agenda manual',
    when: [answerIs('reservas', 'manual'), answerIs('conflictos', 'frecuentes', 'ocasionales')],
    explanation: 'Se declaran cruces o duplicaciones mientras se agendan citas sin un sistema de reservas digitales. El flujo actual merece revisión.',
    missing: ['Canales y momentos en los que se producen los cruces.', 'Frecuencia medida de los cruces.'],
    recommendation: 'Unificar la disponibilidad y registrar los cruces antes de probar un canal único de reserva.',
    services: [{ id: 'landing-reservas', reason: 'Podría centralizar el acceso a una agenda única tras ordenar la disponibilidad.' }],
  },
  {
    id: 'OP-MANUAL-CANCELACIONES', dimension: 'operaciones', category: 'oportunidad', priority: 'baja',
    title: 'Proceso de cancelación por definir',
    when: [answerIs('reservas', 'manual'), answerIs('cancelaciones-manuales', 'sin-proceso')],
    explanation: 'Resolver cancelaciones y ausencias caso por caso permite operar. Un registro simple ayudaría a comparar situaciones.',
    missing: ['Volumen y motivos de cancelaciones y ausencias.'],
    recommendation: 'Definir un procedimiento breve y registrar cancelaciones y ausencias durante un periodo de prueba.',
  },
  {
    id: 'OP-DIGITAL-FALLAS', dimension: 'operaciones', category: 'problema', priority: 'media',
    title: 'Fricción en el sistema de reservas existente',
    when: [answerIs('reservas', 'digital'), answerIs('fallas-reservas', 'frecuentes', 'ocasionales')],
    explanation: 'El negocio ya usa reservas digitales y declara problemas con su funcionamiento. El cuestionario desconoce su origen.',
    missing: ['Pasos afectados y ejemplos de incidencias.', 'Comportamiento esperado en el sistema actual.'],
    recommendation: 'Revisar incidentes del sistema actual, separar configuración y operación, y probar el flujo de reserva y cancelación.',
  },
  {
    id: 'OP-DIGITAL-METRICAS', dimension: 'operaciones', category: 'oportunidad', priority: 'baja',
    title: 'Seguimiento de cancelaciones por ordenar',
    when: [answerIs('reservas', 'digital'), answerIs('metricas-cancelacion', 'no', 'parcial')],
    explanation: 'La agenda digital ofrece una base para revisar las cancelaciones. La respuesta indica que la medición falta o es parcial.',
    missing: ['Campos disponibles y criterio para distinguir cancelación de ausencia.'],
    recommendation: 'Verificar si la herramienta permite registrar el estado final de cada cita y revisar un resumen periódico.',
  },
  {
    id: 'OP-BARBERIA-TURNOS', dimension: 'operaciones', category: 'oportunidad', priority: 'baja',
    title: 'Bloques de turno por servicio',
    when: [answerIs('barberia-turnos', 'sin-bloques')],
    explanation: 'La barbería usa un bloque uniforme para cortes, barba y combinaciones. Puede comprobar si esa duración se ajusta a los servicios reales.',
    missing: ['Duraciones habituales por tipo de cita.'],
    recommendation: 'Observar cuánto duran los servicios y decidir si conviene ajustar los bloques de agenda.',
  },
  {
    id: 'OP-PELUQUERIA-DURACION', dimension: 'operaciones', category: 'oportunidad', priority: 'baja',
    title: 'Duraciones diferenciadas en tratamientos',
    when: [answerIs('peluqueria-duracion', 'uniforme')],
    explanation: 'Se declara una duración general incluso para tratamientos que pueden variar en complejidad.',
    missing: ['Rangos observados de duración y margen entre citas.'],
    recommendation: 'Estimar rangos para tratamientos variables y probar bloques ajustados a su complejidad.',
  },
  {
    id: 'CAP-CONSULTAS', dimension: 'captacion', category: 'problema', priority: 'media',
    title: 'Consultas sin seguimiento',
    when: [answerIs('consultas', 'sin-seguimiento')],
    explanation: 'El negocio declara que algunas consultas quedan sin respuesta o sin seguimiento.',
    missing: ['Canales con consultas pendientes y tiempos de respuesta.'],
    recommendation: 'Asignar una revisión por canal y registrar el estado de cada consulta hasta cerrarla.',
  },
  {
    id: 'CAP-CAMPANAS-MEDICION', dimension: 'captacion', category: 'oportunidad', priority: 'media',
    title: 'Medición incompleta de las campañas',
    when: [answerIs('publicidad', 'si'), answerIs('mide-publicidad', 'no', 'consultas')],
    explanation: 'Hay campañas pagadas y el seguimiento declarado no conecta de forma completa las consultas con citas.',
    missing: ['Eventos disponibles, ventana de atribución y criterio de cita atribuible.'],
    recommendation: 'Definir qué se registra como consulta y cita, y cómo se atribuye antes de evaluar el desempeño.',
  },
  {
    id: 'CAP-PORTAFOLIO-UNAS', dimension: 'captacion', category: 'problema', priority: 'media',
    title: 'Portafolio y acceso a consultas dispersos',
    when: [answerIs('unas-portafolio', 'disperso'), answerIs('presencia', 'ausente', 'irregular')],
    explanation: 'El estudio declara ejemplos dispersos y presencia digital ausente o incompleta. Una consulta nueva requiere más pasos.',
    missing: ['Dónde se consultan hoy los diseños y qué paso genera más dudas.'],
    recommendation: 'Reunir diseños recientes y un canal de consulta, y comprobar si las personas encuentran ambos.',
    services: [{ id: 'landing-captacion', reason: 'Podría reunir el portafolio y el acceso a consultas en una sola página.' }],
  },
  {
    id: 'CAP-ORIGEN', dimension: 'captacion', category: 'oportunidad', priority: 'baja',
    title: 'Explorar un canal de captación medible',
    when: [answerIs('publicidad', 'no'), answerIs('origen-clientes', 'recomendacion'),
      answerIs('presencia', 'actualizada'), answerIs('consultas', 'registro')],
    explanation: 'El negocio depende principalmente de recomendaciones y ya registra consultas y citas. Eso permitiría evaluar otro canal si existe un objetivo de captación.',
    missing: ['Objetivo de captación y capacidad para atender consultas adicionales.'],
    recommendation: 'Aclarar si hay un objetivo de captación y cómo se medirá antes de considerar una prueba.',
    services: [{ id: 'campanas-captacion', reason: 'Podrían evaluarse si existe un objetivo, capacidad y una medida previa con la que comparar.' }],
  },
  {
    id: 'RET-SEGUIMIENTO', dimension: 'retencion', category: 'oportunidad', priority: 'baja',
    title: 'Seguimiento posterior al servicio',
    when: [answerIs('seguimiento', 'no'), answerIs('posservicio', 'no')],
    explanation: 'Se declara que no hay proceso de seguimiento ni comunicación posterior. Algunos servicios pueden beneficiarse de indicaciones o mantenimiento.',
    missing: ['Servicios que requieren seguimiento, preferencias y consentimiento de contacto.'],
    recommendation: 'Identificar un caso de seguimiento y confirmar el canal y permiso antes de probarlo.',
    services: [{ id: 'email-marketing', reason: 'Podría servir para el seguimiento si hay utilidad para el cliente y consentimiento documentado.' }],
  },
  {
    id: 'RET-RECORDATORIOS', dimension: 'retencion', category: 'oportunidad', priority: 'baja',
    title: 'Recordatorios por definir',
    when: [answerIs('recordatorios', 'no')],
    explanation: 'El negocio declara que no cuenta con recordatorios. Su conveniencia depende de la necesidad y del canal que cada cliente permita.',
    missing: ['Preferencias de contacto y citas que necesitan confirmación.'],
    recommendation: 'Probar un recordatorio sencillo donde aporte valor y medir la respuesta con el canal permitido.',
  },
  {
    id: 'GES-REGISTROS', dimension: 'gestion', category: 'oportunidad', priority: 'media',
    title: 'Regularidad del registro empresarial',
    when: [answerIs('ingresos', 'no', 'parcial'), answerIs('gastos', 'no', 'parcial')],
    explanation: 'La cobertura declarada de los registros de ingresos y gastos es parcial o inexistente. El cuestionario solo pregunta por la práctica de registro.',
    missing: ['Responsable, periodicidad y categorías utilizadas.'],
    recommendation: 'Acordar qué se registra, con qué frecuencia y quién revisa el proceso.',
  },
  {
    id: 'GES-INDICADORES', dimension: 'gestion', category: 'oportunidad', priority: 'baja',
    title: 'Indicadores vinculados a objetivos',
    when: [answerIs('indicadores', 'no', 'ocasional'), answerIs('objetivos', 'no', 'sin-revision')],
    explanation: 'La revisión de indicadores y el seguimiento de objetivos son limitados según las respuestas.',
    missing: ['Objetivo prioritario, indicador disponible y frecuencia de revisión.'],
    recommendation: 'Elegir un objetivo concreto y un indicador observable, como citas atendidas, con una fecha de revisión.',
    services: [{ id: 'analisis-empresarial', reason: 'Podría ayudar a definir una rutina de revisión de objetivos e indicadores.' }],
  },
  {
    id: 'TEC-DUPLICACION', dimension: 'tecnologia', category: 'problema', priority: 'media',
    title: 'Trabajo repetido entre herramientas',
    when: [answerIs('integraciones', 'aisladas'), answerIs('duplicacion', 'frecuente')],
    explanation: 'Las herramientas no comparten información donde se necesita y se declara trabajo repetido con frecuencia.',
    missing: ['Qué información se transcribe y en qué paso se duplica el trabajo.'],
    recommendation: 'Identificar una transferencia concreta y comprobar si se puede evitar mediante configuración, integración o un cambio de proceso.',
  },
  {
    id: 'TEC-AUTOMATIZACION', dimension: 'tecnologia', category: 'oportunidad', priority: 'baja',
    title: 'Tarea repetitiva candidata a simplificación',
    when: [answerIs('automatizaciones', 'no')],
    explanation: 'El negocio identifica una tarea repetitiva que aún no ha logrado simplificar.',
    missing: ['Frecuencia, excepciones y datos que requiere la tarea.'],
    recommendation: 'Describir esa tarea, revisar sus excepciones y probar un ajuste pequeño antes de automatizarla.',
  },
];

export { sectors, dimensions, services, questions, rules, UNKNOWN };
