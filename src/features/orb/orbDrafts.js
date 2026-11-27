// M5.3 per-conversation composer drafts.
//
// Drafts are keyed by user + organization (scope) and conversation, so a
// draft is never shown under another account or organization. They live in
// memory for the page lifetime. Device persistence (localStorage) exists but
// stays OFF until the privacy policy is approved: it is enabled only when the
// build sets VITE_ORB_DRAFT_PERSISTENCE=device. Drafts are never sent
// automatically; they only ever fill the composer.

export const NEW_CONVERSATION_DRAFT = "new";
export const DRAFT_POLICY = Object.freeze({
  maxLength: 8000,
  maxDraftsPerScope: 30,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
  persistDelayMs: 400,
  storagePrefix: "orvesen-orb-drafts:v1:",
});

const SECRET_PATTERNS = [
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, // JWT
  /\bsk-[A-Za-z0-9_-]{20,}/, // provider API keys
  /\bsb_(secret|publishable)_[A-Za-z0-9_-]{8,}/, // Supabase keys
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bservice_role\b/i,
];

// Text that looks like a credential is kept in memory only, never written to
// the device.
export function containsSecretLikeText(text) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(String(text ?? "")));
}

export function draftConversationKey(conversationId) {
  return conversationId || NEW_CONVERSATION_DRAFT;
}

function validEntry(entry, now, policy) {
  return entry && typeof entry.text === "string" && entry.text.trim() &&
    Number.isFinite(entry.updatedAt) && now - entry.updatedAt <= policy.ttlMs;
}

// localStorage adapter. Every access is guarded: private mode, quota and
// corrupted data degrade to "no persisted drafts", never to an error.
export function createLocalStorageDraftAdapter(storage = globalThis.localStorage, prefix = DRAFT_POLICY.storagePrefix) {
  return {
    load(scope) {
      try {
        const parsed = JSON.parse(storage?.getItem(prefix + scope) || "null");
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
      } catch { return null; }
    },
    save(scope, entries) {
      try {
        if (Object.keys(entries).length) storage?.setItem(prefix + scope, JSON.stringify(entries));
        else storage?.removeItem(prefix + scope);
      } catch { /* quota or private mode: memory keeps the draft */ }
    },
    removeAll() {
      try {
        for (let index = (storage?.length || 0) - 1; index >= 0; index -= 1) {
          const key = storage.key(index);
          if (key?.startsWith(prefix)) storage.removeItem(key);
        }
      } catch { /* nothing persisted can be read either */ }
    },
  };
}

export function createDraftStore({ durable = null, now = () => Date.now(), policy = DRAFT_POLICY, timers = globalThis } = {}) {
  const memory = new Map();
  const dirty = new Set();
  let persistTimer = null;

  function scopeMap(scope) {
    if (!memory.has(scope)) {
      const entries = new Map();
      const stored = durable?.load(scope) || {};
      for (const [key, entry] of Object.entries(stored)) {
        if (validEntry(entry, now(), policy)) entries.set(key, { text: entry.text.slice(0, policy.maxLength), updatedAt: entry.updatedAt });
      }
      memory.set(scope, entries);
      if (Object.keys(stored).length !== entries.size) dirty.add(scope);
    }
    const entries = memory.get(scope);
    for (const [key, entry] of entries) {
      if (!validEntry(entry, now(), policy)) { entries.delete(key); dirty.add(scope); }
    }
    return entries;
  }

  function persistNow() {
    if (persistTimer) timers.clearTimeout(persistTimer);
    persistTimer = null;
    if (!durable) { dirty.clear(); return; }
    for (const scope of dirty) {
      const entries = {};
      for (const [key, entry] of memory.get(scope) || []) {
        if (!containsSecretLikeText(entry.text)) entries[key] = entry;
      }
      durable.save(scope, entries);
    }
    dirty.clear();
  }

  function schedulePersist(scope) {
    dirty.add(scope);
    if (!durable || persistTimer) return;
    persistTimer = timers.setTimeout(persistNow, policy.persistDelayMs);
  }

  function entry(scope, key) {
    return scope ? scopeMap(scope).get(key) || null : null;
  }

  const store = {
    persistent: Boolean(durable),
    read(scope, conversationKey) {
      return entry(scope, conversationKey)?.text || "";
    },
    write(scope, conversationKey, text) {
      if (!scope) return;
      const entries = scopeMap(scope);
      const value = String(text ?? "").slice(0, policy.maxLength);
      if (!value.trim()) entries.delete(conversationKey);
      else {
        entries.delete(conversationKey);
        entries.set(conversationKey, { text: value, updatedAt: now() });
        // Least recently edited drafts beyond the limit are dropped.
        while (entries.size > policy.maxDraftsPerScope) entries.delete(entries.keys().next().value);
      }
      schedulePersist(scope);
    },
    clear(scope, conversationKey) {
      if (!scope || !scopeMap(scope).delete(conversationKey)) return;
      schedulePersist(scope);
    },
    keys(scope) {
      return scope ? new Set(scopeMap(scope).keys()) : new Set();
    },
    // Moves the composer text to another conversation key without ever
    // replacing a newer draft with an older one. Returns the text to show.
    retarget(scope, fromKey, toKey, composerText) {
      if (!scope || fromKey === toKey) return composerText;
      const source = composerText.trim() ? { text: composerText, updatedAt: entry(scope, fromKey)?.updatedAt ?? now() } : null;
      const target = entry(scope, toKey);
      if (!source) return target?.text || "";
      if (target && target.updatedAt > source.updatedAt) return target.text;
      const entries = scopeMap(scope);
      entries.delete(fromKey);
      entries.delete(toKey);
      entries.set(toKey, { text: source.text, updatedAt: source.updatedAt });
      schedulePersist(scope);
      return source.text;
    },
    flush: persistNow,
    // Sign-out: every draft of every account on this device is removed.
    purgeAll() {
      if (persistTimer) timers.clearTimeout(persistTimer);
      persistTimer = null;
      memory.clear();
      dirty.clear();
      durable?.removeAll();
    },
  };
  return store;
}

const persistence = import.meta.env?.VITE_ORB_DRAFT_PERSISTENCE === "device" ? "device" : "memory";
export const ORB_DRAFT_PERSISTENCE = persistence;
export const orbDraftStore = createDraftStore({
  durable: persistence === "device" ? createLocalStorageDraftAdapter() : null,
});
