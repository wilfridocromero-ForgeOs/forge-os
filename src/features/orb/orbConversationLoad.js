// Messages are the conversation; proposals are secondary Goal Engine views.
// Each source settles independently so a failing secondary query never hides
// or fails the messages that already exist.
export const SECONDARY_SOURCES = ["actions"];

const SECONDARY_LABELS = {
  actions: "las propuestas de acción",
  learning: "los aprendizajes",
  strategy: "las adaptaciones de estrategia",
};

async function settle(load, conversationId) {
  try {
    return { value: await load(conversationId), error: null };
  } catch (error) {
    return { value: null, error };
  }
}

export async function loadSecondarySnapshot(conversationId, loaders) {
  const results = await Promise.all(SECONDARY_SOURCES.map((key) => settle(loaders[key], conversationId)));
  const secondary = {};
  const unavailable = [];
  SECONDARY_SOURCES.forEach((key, index) => {
    secondary[key] = results[index].error ? null : results[index].value || [];
    if (results[index].error) unavailable.push(key);
  });
  return { secondary, unavailable };
}

export async function loadConversationSnapshot(conversationId, loaders) {
  const [messages, secondary] = await Promise.all([
    settle(loaders.messages, conversationId),
    loadSecondarySnapshot(conversationId, loaders),
  ]);
  return {
    messages: messages.error ? null : messages.value || [],
    messagesError: messages.error,
    ...secondary,
  };
}

export function secondaryNotice(unavailable) {
  const labels = (unavailable || []).map((key) => SECONDARY_LABELS[key]).filter(Boolean);
  if (!labels.length) return "";
  const list = labels.length === 1
    ? labels[0]
    : `${labels.slice(0, -1).join(", ")} y ${labels[labels.length - 1]}`;
  return `No se pudieron cargar ${list} de esta conversación. Tus mensajes no se ven afectados.`;
}
