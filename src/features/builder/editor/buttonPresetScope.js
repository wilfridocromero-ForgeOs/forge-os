import { BUTTON_PRESET_STORAGE_KEY, BUTTON_PRESET_EVENT } from './buttonPresetLibrary.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const namespace = 'orvesen.builder.buttonStyles.v2';
function recognizedScope(scope) {
  if (typeof scope !== 'string') return false;
  const parts = scope.split(':');
  return parts.length === 3 && parts[0] === namespace && uuid.test(parts[1]) && uuid.test(parts[2]);
}

export function getPresetScope(auth, assetOrganizationId) {
  const actor = auth?.user?.id;
  const organization = auth?.organization?.id;
  if (auth?.loading || auth?.authStatus !== 'authenticated' || auth?.identityStatus !== 'authorized' ||
      !uuid.test(actor) || !uuid.test(organization) || auth?.profile?.id !== actor ||
      auth?.membership?.user_id !== actor || auth?.membership?.organization_id !== organization ||
      assetOrganizationId !== organization) return null;
  return `${namespace}:${actor.toLowerCase()}:${organization.toLowerCase()}`;
}

// The original library still understands its historical record format. Only the
// scoped key reaches browser storage. An unattributed library remains untouched.
export function presetStorage(scope, open = () => window.localStorage) {
  if (!recognizedScope(scope)) return null;
  const storage = open();
  const scoped = key => {
    if (key !== BUTTON_PRESET_STORAGE_KEY) throw new Error('Clave de biblioteca desconocida');
    return scope;
  };
  return {
    getItem: key => storage.getItem(scoped(key)),
    setItem: (key, value) => storage.setItem(scoped(key), value),
  };
}

export function presetChanged(scope) {
  if (recognizedScope(scope)) window.dispatchEvent(new Event(`${BUTTON_PRESET_EVENT}:${scope}`));
}

export function subscribePresetChanges(scope, load, target = window) {
  if (!recognizedScope(scope)) return () => {};
  const eventName = `${BUTTON_PRESET_EVENT}:${scope}`;
  const onStorage = event => {
    if (event.key !== scope && event.key !== null) return;
    try { if (event.storageArea !== target.localStorage) return; } catch { return; }
    load();
  };
  target.addEventListener(eventName, load);
  target.addEventListener('storage', onStorage);
  return () => {
    target.removeEventListener(eventName, load);
    target.removeEventListener('storage', onStorage);
  };
}
