const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

function normalize(url) {
  const u = new URL(url.trim());
  if (!/^https?:$/.test(u.protocol)) throw new Error('Use an http:// or https:// address');
  return u.origin + u.pathname.replace(/\/+$/, '');
}

function setStatus(text, cls = '') {
  $('status').textContent = text;
  $('status').className = cls;
}

async function load() {
  const { immichUrl = '', editorUrl = '', apiKeys = {} } = await api.storage.local.get(['immichUrl', 'editorUrl', 'apiKeys']);
  $('immichUrl').value = immichUrl;
  $('editorUrl').value = editorUrl;
  let origin = null;
  try {
    origin = new URL(immichUrl).origin;
  } catch {
    /* unset */
  }
  $('keyInfo').textContent = origin && apiKeys[origin]
    ? `A key named "Video Editor (browser extension)" is stored for ${origin}. You can revoke it in Immich under Account Settings → API Keys.`
    : 'None yet. One is created in your Immich account the first time you click Edit on a video.';
}

$('save').addEventListener('click', () => {
  let immichUrl;
  let editorUrl;
  try {
    immichUrl = normalize($('immichUrl').value);
    editorUrl = normalize($('editorUrl').value);
  } catch (err) {
    setStatus(`Check the URLs: ${err.message}`, 'bad');
    return;
  }
  const origins = [...new Set([`${new URL(immichUrl).origin}/*`, `${new URL(editorUrl).origin}/*`])];
  // permissions.request must be the first async call inside the click handler.
  api.permissions.request({ origins }).then(async (granted) => {
    if (!granted) {
      setStatus('The extension needs access to both sites to work.', 'bad');
      return;
    }
    await api.storage.local.set({ immichUrl, editorUrl });
    const res = await api.runtime.sendMessage({ type: 'register' });
    if (res?.registered) setStatus('Saved. Open a video in Immich and click Edit.', 'ok');
    else setStatus(`Saved, but: ${res?.reason || res?.error || 'unknown error'}`, 'bad');
    load();
  });
});

$('test').addEventListener('click', async () => {
  setStatus('Testing…');
  const { immichUrl, apiKeys = {} } = await api.storage.local.get(['immichUrl', 'apiKeys']);
  let apiKey;
  try {
    apiKey = apiKeys[new URL(immichUrl).origin];
  } catch {
    /* unset */
  }
  const res = await api.runtime.sendMessage({ type: 'editor', path: '/api/check', apiKey });
  if (!res?.ok) return setStatus(`✗ ${res?.error || 'Editor service unreachable'}`, 'bad');
  const d = res.data;
  const lines = [`✓ Editor service v${d.version} is running (codec: ${d.codec}).`, `  It reaches Immich at ${d.immichUrl}.`];
  if (d.immich === 'ok') lines.push(`✓ Signed in to Immich as ${d.user}.`);
  else if (d.immich === 'no-key') lines.push('• No API key yet. One is created the first time you click Edit.');
  else lines.push(`✗ The container could not use your key with Immich: ${d.error}`);
  setStatus(lines.join('\n'), d.immich === 'error' ? 'bad' : 'ok');
});

$('forget').addEventListener('click', async () => {
  await api.storage.local.set({ apiKeys: {} });
  setStatus('API key forgotten. A new one is created next time you click Edit.');
  load();
});

load();
