export function compareOrbMessages(left, right) {
  const timeDifference = new Date(left.created_at || 0) - new Date(right.created_at || 0);
  if (timeDifference) return timeDifference;
  if (right.reply_to_message_id === left.id) return -1;
  if (left.reply_to_message_id === right.id) return 1;
  if (left.role !== right.role) return left.role === "user" ? -1 : 1;
  return String(left.id).localeCompare(String(right.id));
}

export function normalizeOrbMessages(rows) {
  return [...rows].sort(compareOrbMessages).map((message) => ({
    ...message,
    displayStatus: message.status,
  }));
}

// A persisted assistant turn that is still pending/streaming while this view
// is not receiving its stream (dropped connection, closed tab, a backend turn
// left open) is shown as unfinished, never as an endless "thinking" state.
export function markUnfinishedAssistantMessages(messages, activeAssistantId = null) {
  return messages.map((message) =>
    message.role === "assistant" &&
      ["pending", "streaming"].includes(message.displayStatus) &&
      message.id !== activeAssistantId
      ? { ...message, displayStatus: "unfinished" }
      : message
  );
}

// After a `completed` event the streamed reply is authoritative for this view:
// a server copy of that turn that is not yet terminal never replaces it.
export function reconcileCompletedAssistant(serverMessages, currentMessages, assistantId) {
  const local = currentMessages.find((message) =>
    message.id === assistantId && message.displayStatus === "completed"
  );
  if (!local) return serverMessages;
  return serverMessages.map((message) =>
    message.id === assistantId && !["completed", "failed"].includes(message.displayStatus)
      ? local
      : message
  );
}
