const api = globalThis.browser ?? globalThis.chrome;
const SCRIPT_ID = 'immich-video-editor';
const CONTENT_FILES = ['content/styles.js', 'content/editor.js', 'content/main.js'];

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

// Registration calls can overlap (install + options save), so run them one at a time.
let registering = Promise.resolve();
function registerContentScripts() {
  const run = registering.then(doRegister, doRegister);
  registering = run.catch(() => {});
  return run;
}

/** (Re)registers the content script for the configured Immich origin. */
async function doRegister() {
  try {
    await api.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  } catch {
    /* not registered yet */
  }
  const { immichUrl } = await api.storage.local.get('immichUrl');
  const origin = originOf(immichUrl);
  if (!origin) return { registered: false, reason: 'Immich URL not set' };
  const granted = await api.permissions.contains({ origins: [`${origin}/*`] });
  if (!granted) return { registered: false, reason: 'Permission for the Immich site not granted' };
  await api.scripting.registerContentScripts([
    { id: SCRIPT_ID, matches: [`${origin}/*`], js: CONTENT_FILES, runAt: 'document_idle', persistAcrossSessions: true },
  ]);
  // Inject into Immich tabs that are already open so a reload isn't needed.
  try {
    const tabs = await api.tabs.query({ url: `${origin}/*` });
    for (const tab of tabs) {
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES }).catch(() => {});
    }
  } catch {
    /* tabs permission not available; user can reload */
  }
  return { registered: true };
}

/** Calls the editor container. Runs here (not in the page) to avoid CORS and mixed-content blocking. */
async function callEditor({ method = 'GET', path, body, apiKey }) {
  const { editorUrl } = await api.storage.local.get('editorUrl');
  if (!editorUrl) return { ok: false, status: 0, error: 'Editor service URL is not set. Open the extension options.' };
  const base = editorUrl.replace(/\/+$/, '');
  const headers = {};
  if (apiKey) headers['X-Immich-Api-Key'] = apiKey;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    return { ok: false, status: 0, error: `Cannot reach the editor service at ${base} (${err.message})` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  return { ok: res.ok, status: res.status, data, error: res.ok ? null : data?.error || `HTTP ${res.status}` };
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== api.runtime.id) return false;
  let work;
  if (msg?.type === 'editor') work = callEditor(msg);
  else if (msg?.type === 'register') work = registerContentScripts();
  else if (msg?.type === 'openOptions') work = api.runtime.openOptionsPage().then(() => ({ ok: true }));
  else return false;
  work.then(sendResponse, (err) => sendResponse({ ok: false, error: err.message }));
  return true;
});

api.action.onClicked.addListener(() => api.runtime.openOptionsPage());
api.runtime.onInstalled.addListener(async (details) => {
  await registerContentScripts();
  if (details.reason === 'install') api.runtime.openOptionsPage();
});
api.runtime.onStartup?.addListener(registerContentScripts);
