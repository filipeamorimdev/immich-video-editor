// Watches Immich's asset viewer, adds Edit / Revert buttons for videos, and talks to the editor container.
(() => {
  if (globalThis.__IVE_LOADED) return;
  globalThis.__IVE_LOADED = true;

  const ext = globalThis.browser ?? globalThis.chrome;
  const ORIGIN = location.origin;
  const VIEWER_RE = /\/photos\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:$|[/?#])/i;
  const NAV_ACTIONS = '[data-testid="asset-viewer-navbar-actions"]';

  // API key the container uses on the user's behalf. Bump KEY_VERSION when permissions change.
  const KEY_NAME = 'Video Editor (browser extension)';
  const KEY_VERSION = 2;
  const KEY_PERMISSIONS = [
    'user.read', 'asset.read', 'asset.view', 'asset.download', 'asset.upload', 'asset.update', 'asset.copy', 'asset.delete',
    'album.read', 'albumAsset.create', 'stack.create', 'stack.read', 'stack.update',
  ];

  // Material Design icons, the same set Immich uses.
  const MDI = {
    tune: 'M3,17V19H9V17H3M3,5V7H13V5H3M13,21V19H21V17H13V15H11V21H13M7,9V11H3V13H7V15H9V9H7M21,13V11H11V13H21M15,9H17V7H21V5H17V3H15V9Z',
    restore: 'M12,3A9,9 0 0,0 3,12H0L4,16L8,12H5A7,7 0 0,1 12,5A7,7 0 0,1 19,12A7,7 0 0,1 12,19C10.5,19 9.09,18.5 7.94,17.7L6.5,19.14C8.04,20.3 9.94,21 12,21A9,9 0 0,0 21,12A9,9 0 0,0 12,3M14,12A2,2 0 0,0 12,10A2,2 0 0,0 10,12A2,2 0 0,0 12,14A2,2 0 0,0 14,12Z',
  };
  const TRASH_PATHS = new Set([
    'M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19M8,9H16V19H8V9M15.5,4L14.5,3H9.5L8.5,4H5V6H19V4H15.5Z',
    'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z',
    'M14.12,10.47L12,12.59L9.87,10.47L8.46,11.88L10.59,14L8.47,16.12L9.88,17.53L12,15.41L14.12,17.53L15.53,16.12L13.41,14L15.53,11.88L14.12,10.47M15.5,4L14.5,3H9.5L8.5,4H5V6H19V4H15.5M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19M8,9H16V19H8V9Z',
  ]);
  const svg = (d) => `<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><path d="${d}"/></svg>`;

  // Firefox runs content-script fetch() with the extension's principal; content.fetch uses the page's cookies.
  // eslint-disable-next-line no-undef
  const pageFetch = typeof content !== 'undefined' && content?.fetch ? content.fetch.bind(content) : fetch.bind(globalThis);

  async function immich(method, path, body) {
    const res = await pageFetch(`${ORIGIN}/api${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = Array.isArray(data?.message) ? data.message.join('; ') : data?.message;
      throw Object.assign(new Error(msg || `Immich returned ${res.status}`), { status: res.status });
    }
    return data;
  }

  // ---------- extension UI host (fallback pills, toasts, dialogs) ----------
  const host = document.createElement('div');
  host.id = 'ive-ui-host';
  const ui = host.attachShadow({ mode: 'open' });
  ui.innerHTML = `<style>${globalThis.IVE_STYLES}</style>
    <div class="ive-pills">
      <button class="ive-fab" data-ive="edit" hidden>${svg(MDI.tune)}<span>Edit</span></button>
      <button class="ive-fab" data-ive="revert" hidden>${svg(MDI.restore)}<span>Revert</span></button>
    </div>
    <div class="ive-speed" hidden>
      <button class="ive-fab" data-ive="speed" aria-haspopup="menu" aria-expanded="false" title="Playback speed"><span>1×</span></button>
      <div class="ive-speed-menu" role="menu" hidden>${(globalThis.IVE_RATES || [1]).map((r) => `<button role="menuitemradio" aria-checked="false" data-rate="${r}">${r}×</button>`).join('')}</div>
    </div>
    <div class="ive-toasts"></div>`;
  document.documentElement.appendChild(host);
  const pills = { edit: ui.querySelector('[data-ive=edit]'), revert: ui.querySelector('[data-ive=revert]') };
  const toasts = ui.querySelector('.ive-toasts');
  const speedBox = ui.querySelector('.ive-speed');
  const speedBtn = ui.querySelector('[data-ive=speed]');
  const speedMenu = ui.querySelector('.ive-speed-menu');

  // ---------- state ----------
  let currentId = null;
  let currentAsset = null;
  let editInfo = null; // { edit, editedVersions } from the container, for the current asset
  let editorOpen = false;
  const assetCache = new Map();
  const editInfoCache = new Map();

  const want = () => ({
    edit: Boolean(currentAsset && currentAsset.type === 'VIDEO' && !currentAsset.isTrashed && !editorOpen),
    revert: Boolean(currentAsset && editInfo?.edit && !currentAsset.isTrashed && !editorOpen),
  });
  const actions = { edit: () => openEditor(), revert: () => confirmRevert() };
  const labels = { edit: 'Edit video (E)', revert: 'Revert to original' };
  const icons = { edit: MDI.tune, revert: MDI.restore };

  // ---------- native buttons in Immich's top bar ----------
  /** Builds a button that looks like Immich's own by cloning one of its nav bar buttons. */
  function cloneNativeButton(container, name) {
    const template = [...container.children].find(
      (c) => !c.dataset.ive && c.querySelector('button svg path') && !c.querySelector('[aria-haspopup]') && !c.matches('[aria-haspopup]'),
    );
    if (!template) return null;
    const node = template.cloneNode(true);
    node.dataset.ive = name;
    for (const el of [node, ...node.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        if (attr.name === 'id' || attr.name === 'aria-describedby' || attr.name === 'aria-pressed' ||
            (attr.name.startsWith('data-') && attr.name !== 'data-ive')) el.removeAttribute(attr.name);
      }
    }
    const button = node.matches('button') ? node : node.querySelector('button');
    const path = button.querySelector('svg path');
    path.setAttribute('d', icons[name]);
    for (const extra of [...button.querySelectorAll('svg path')].slice(1)) extra.remove();
    button.setAttribute('aria-label', labels[name]);
    button.title = labels[name];
    button.disabled = false;
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      actions[name]();
    });
    return node;
  }

  /** Where to insert: right before Immich's trash button, which is where its own (photo-only) Edit button sits. */
  function insertionPoint(container) {
    for (const child of container.children) {
      if (child.dataset.ive) continue;
      const d = child.querySelector('svg path')?.getAttribute('d');
      if (d && TRASH_PATHS.has(d)) return child;
    }
    return [...container.children].find((c) => c.matches('[aria-haspopup]') || c.querySelector('[aria-haspopup]')) || null;
  }

  function syncButtons() {
    if (!document.documentElement.contains(host)) document.documentElement.appendChild(host);
    const w = want();
    const nav = document.querySelector(NAV_ACTIONS);
    for (const name of ['edit', 'revert']) {
      const existing = nav?.querySelector(`:scope > [data-ive="${name}"]`);
      if (nav && w[name]) {
        if (!existing) {
          const node = cloneNativeButton(nav, name);
          if (node) nav.insertBefore(node, insertionPoint(nav));
        }
      } else existing?.remove();
      const native = Boolean(nav?.querySelector(`:scope > [data-ive="${name}"]`));
      pills[name].hidden = !w[name] || native;
    }
    syncSpeed();
  }

  // ---------- playback speed in Immich's own viewer ----------
  // One speed is shared by the viewer and the editor preview, and it sticks across videos and reloads.
  const RATE_KEY = 'playbackRate';
  let playbackRate = 1;

  function paintSpeed() {
    speedBtn.querySelector('span').textContent = `${playbackRate}×`;
    for (const b of speedMenu.querySelectorAll('button')) {
      b.setAttribute('aria-checked', String(Number(b.dataset.rate) === playbackRate));
    }
  }
  function applyRateToPage() {
    document.querySelectorAll('video').forEach((v) => { v.playbackRate = playbackRate; });
  }
  function setRate(rate, { persist = true } = {}) {
    if (!(globalThis.IVE_RATES || []).includes(rate)) return;
    playbackRate = rate;
    if (persist) ext.storage.local.set({ [RATE_KEY]: rate });
    paintSpeed();
    applyRateToPage();
  }
  ext.storage.local.get(RATE_KEY).then((v) => {
    if (globalThis.IVE_RATES?.includes(v[RATE_KEY])) playbackRate = v[RATE_KEY];
    paintSpeed();
    applyRateToPage();
  });
  // Videos that load or start in the viewer take the chosen speed (the editor's own video lives in its shadow root).
  for (const type of ['loadedmetadata', 'play']) {
    document.addEventListener(type, (e) => {
      if (e.target instanceof HTMLVideoElement && e.target.playbackRate !== playbackRate) e.target.playbackRate = playbackRate;
    }, true);
  }
  function syncSpeed() {
    const shown = !editorOpen && VIEWER_RE.test(location.pathname)
      && [...document.querySelectorAll('video')].some((v) => v.offsetWidth > 0 && v.offsetHeight > 0);
    speedBox.hidden = !shown;
    if (!shown) {
      speedMenu.hidden = true;
      speedBtn.setAttribute('aria-expanded', 'false');
    }
  }
  speedBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    speedMenu.hidden = !speedMenu.hidden;
    speedBtn.setAttribute('aria-expanded', String(!speedMenu.hidden));
  });
  speedMenu.addEventListener('click', (e) => {
    const rate = Number(e.target.closest('button')?.dataset.rate);
    if (!rate) return;
    setRate(rate);
    speedMenu.hidden = true;
    speedBtn.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('click', () => { speedMenu.hidden = true; });

  // ---------- route watching ----------
  async function loadEditInfo(id) {
    if (editInfoCache.has(id)) return editInfoCache.get(id);
    const apiKey = await getStoredKey();
    if (!apiKey) return null; // no key yet means nothing has been edited from this browser
    const res = await callEditor({ path: `/api/assets/${id}`, apiKey });
    const info = res?.ok ? res.data : null;
    if (info) editInfoCache.set(id, info);
    return info;
  }

  async function checkRoute() {
    const id = VIEWER_RE.exec(location.pathname)?.[1] ?? null;
    if (id !== currentId) {
      currentId = id;
      currentAsset = null;
      editInfo = null;
      if (id) {
        try {
          let asset = assetCache.get(id);
          if (!asset) {
            asset = await immich('GET', `/assets/${id}`);
            assetCache.set(id, asset);
          }
          if (currentId === id) currentAsset = asset;
          if (asset.type === 'VIDEO') {
            const info = await loadEditInfo(id).catch(() => null);
            if (currentId === id) editInfo = info;
          }
        } catch {
          /* not an asset we can read (e.g. a shared link) */
        }
      }
    }
    syncButtons();
  }
  setInterval(checkRoute, 300);
  checkRoute();

  // ---------- API key ----------
  async function getStoredKey() {
    const { apiKeys = {} } = await ext.storage.local.get('apiKeys');
    const entry = apiKeys[ORIGIN];
    return entry && typeof entry === 'object' && entry.v >= KEY_VERSION ? entry.secret : null;
  }
  async function storeKey(entry) {
    const { apiKeys = {} } = await ext.storage.local.get('apiKeys');
    if (entry) apiKeys[ORIGIN] = entry;
    else delete apiKeys[ORIGIN];
    await ext.storage.local.set({ apiKeys });
  }
  async function createKey() {
    const attempts = [
      { name: KEY_NAME, permissions: KEY_PERMISSIONS },
      { name: KEY_NAME, permissions: ['all'] },
      { name: KEY_NAME },
    ];
    let lastErr;
    for (const body of attempts) {
      try {
        const res = await immich('POST', '/api-keys', body);
        if (!res.secret) throw new Error('Immich did not return an API key secret');
        const id = res.id ?? res.apiKey?.id;
        await storeKey({ secret: res.secret, id, v: KEY_VERSION });
        removeOldKeys(id); // best effort, in the background
        return res.secret;
      } catch (err) {
        lastErr = err;
        if (err.status !== 400) break;
      }
    }
    throw new Error(`Could not create an Immich API key for the editor: ${lastErr?.message}`);
  }
  /** Deletes keys this extension made earlier, so upgrades don't pile up keys in the user's account. */
  async function removeOldKeys(keepId) {
    try {
      const keys = await immich('GET', '/api-keys');
      for (const k of keys || []) {
        if (k.name === KEY_NAME && k.id !== keepId) await immich('DELETE', `/api-keys/${k.id}`).catch(() => {});
      }
    } catch {
      /* not important */
    }
  }
  async function ensureKey({ fresh = false } = {}) {
    if (!fresh) {
      const k = await getStoredKey();
      if (k) return k;
    }
    return createKey();
  }
  const isAuthError = (text) => /failed: (401|403)\b/.test(text || '');

  // ---------- container calls (through the background worker) ----------
  const callEditor = (msg) => ext.runtime.sendMessage({ type: 'editor', ...msg });

  /** Calls the container with the stored key, recreating the key once if Immich rejects it. */
  async function withKey(fn) {
    let apiKey = await ensureKey();
    let res = await fn(apiKey);
    if ([401, 403].includes(res?.status) || isAuthError(res?.error)) {
      apiKey = await ensureKey({ fresh: true });
      res = await fn(apiKey);
    }
    return { res, apiKey };
  }

  async function submit(assetId, edits, mode, toast, retried = false) {
    const apiKey = await ensureKey({ fresh: retried });
    const res = await callEditor({ method: 'POST', path: '/api/jobs', body: { assetId, edits, options: { mode } }, apiKey });
    if (!res?.ok) throw new Error(res?.error || 'The editor service rejected the job');
    let job = res.data;
    while (job.status === 'queued' || job.status === 'running') {
      toast.update(job);
      await new Promise((r) => setTimeout(r, 700));
      const poll = await callEditor({ path: `/api/jobs/${job.id}`, apiKey });
      if (!poll?.ok) throw new Error(poll?.error || 'Lost track of the job');
      job = poll.data;
    }
    if (job.status === 'error' && !retried && isAuthError(job.error)) {
      // Key was revoked or lacks a permission: make a new one and try once more.
      return submit(assetId, edits, mode, toast, true);
    }
    return job;
  }

  // ---------- toasts ----------
  function makeToast(name) {
    const t = document.createElement('div');
    t.className = 'ive-toast';
    t.innerHTML = `<div class="t"><span class="n"></span><button class="x" aria-label="Dismiss">×</button></div>
      <div class="s">Starting…</div><div class="bar"><i></i></div><div class="w" hidden></div><div class="acts" hidden></div>`;
    t.querySelector('.n').textContent = name;
    t.querySelector('.x').onclick = () => t.remove();
    toasts.appendChild(t);
    const q = (s) => t.querySelector(s);
    const addAction = (label, fn) => {
      const acts = q('.acts');
      acts.hidden = false;
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = fn;
      acts.appendChild(b);
    };
    return {
      update(job) {
        q('.s').textContent = job.stage || job.status;
        q('.bar i').style.width = `${Math.round((job.progress || 0) * 100)}%`;
      },
      done(title, text, warnings = []) {
        q('.n').textContent = title;
        q('.s').textContent = text;
        q('.bar')?.remove();
        if (warnings.length) {
          q('.w').hidden = false;
          q('.w').textContent = warnings.join(' ');
        }
      },
      fail(message) {
        t.classList.add('err');
        q('.s').textContent = message;
        q('.bar')?.remove();
        q('.acts').innerHTML = '';
      },
      addAction,
      remove: () => t.remove(),
    };
  }

  function goToAsset(id) {
    const m = VIEWER_RE.exec(location.pathname);
    const path = m ? location.pathname.replace(m[1], id) : `/photos/${id}`;
    location.assign(`${ORIGIN}${path}`);
  }
  const openSettings = () => ext.runtime.sendMessage({ type: 'openOptions' });

  async function runSave(asset, edits, mode) {
    const toast = makeToast(`Saving ${asset.originalFileName || 'video'}`);
    try {
      const job = await submit(asset.id, edits, mode, toast);
      if (job.status !== 'done') throw new Error(job.error || 'The job failed');
      const r = job.result;
      editInfoCache.delete(asset.id);
      editInfoCache.delete(r.assetId);
      assetCache.delete(asset.id);
      const how = r.mode === 'replace'
        ? 'The original is in the trash. Use Revert on the new video to bring it back.'
        : 'Saved as a new clip, stacked on top of the original.';
      toast.done('Edited video saved', `${r.reencoded ? '' : 'Trimmed losslessly. '}${how}`, job.warnings);
      toast.addAction('View', () => goToAsset(r.assetId));
    } catch (err) {
      toast.done('Could not save edit', '');
      toast.fail(err.message);
      toast.addAction('Retry', () => { toast.remove(); runSave(asset, edits, mode); });
      toast.addAction('Settings', openSettings);
    }
  }

  // ---------- edit ----------
  async function openEditor() {
    const asset = currentAsset;
    if (!asset || editorOpen) return;
    editorOpen = true;
    syncButtons();
    document.querySelectorAll('video').forEach((v) => v.pause());
    try {
      const { defaultSaveMode = 'keep' } = await ext.storage.local.get('defaultSaveMode');
      const result = await globalThis.IVE_openEditor({
        src: `${ORIGIN}/api/assets/${asset.id}/video/playback`,
        title: asset.originalFileName || 'Edit Video',
        // Replacing only makes sense for your own videos; partner/shared ones are always saved as a new clip.
        defaultMode: (await getMe())?.id === asset.ownerId ? defaultSaveMode : 'keep',
        initialRate: playbackRate,
        onRateChange: (rate) => setRate(rate),
      });
      if (result) {
        ext.storage.local.set({ defaultSaveMode: result.mode });
        runSave(asset, result.edits, result.mode);
      }
    } finally {
      editorOpen = false;
      syncButtons();
    }
  }
  let me = null;
  async function getMe() {
    if (!me) me = await immich('GET', '/users/me').catch(() => null);
    return me;
  }

  // ---------- revert ----------
  function confirmDialog({ title, text, confirm }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'ive-modal-back';
      back.innerHTML = `<div class="ive-modal" role="alertdialog" aria-modal="true"><h2></h2><p></p>
        <div class="acts"><button data-r="0">Cancel</button><button class="danger" data-r="1"></button></div></div>`;
      back.querySelector('h2').textContent = title;
      back.querySelector('p').textContent = text;
      back.querySelector('.danger').textContent = confirm;
      const done = (v) => {
        window.removeEventListener('keydown', onKey, true);
        back.remove();
        resolve(v);
      };
      const onKey = (e) => {
        e.stopImmediatePropagation();
        if (e.key === 'Escape') done(false);
        if (e.key === 'Enter') done(true);
      };
      back.addEventListener('click', (e) => {
        if (e.target === back) done(false);
        const r = e.target.closest('[data-r]')?.dataset.r;
        if (r) done(r === '1');
      });
      window.addEventListener('keydown', onKey, true);
      ui.appendChild(back);
      back.querySelector('.danger').focus();
    });
  }

  async function confirmRevert() {
    const asset = currentAsset;
    const edit = editInfo?.edit;
    if (!asset || !edit) return;
    const replaced = edit.mode === 'replace';
    const ok = await confirmDialog({
      title: 'Revert to original?',
      text: replaced
        ? 'The original video comes back from the trash, and this edited version moves to the trash.'
        : 'This edited clip moves to the trash. The original stays in your library.',
      confirm: 'Revert',
    });
    if (!ok) return;
    const toast = makeToast('Reverting…');
    try {
      const { res } = await withKey((apiKey) => callEditor({ method: 'POST', path: `/api/assets/${asset.id}/revert`, apiKey }));
      if (!res?.ok) throw new Error(res?.error || 'Revert failed');
      editInfoCache.clear();
      assetCache.clear();
      toast.done('Reverted to original', 'The edited version is in the trash.', res.data.warnings);
      toast.addAction('View original', () => goToAsset(res.data.originalId));
      setTimeout(() => goToAsset(res.data.originalId), 1200);
    } catch (err) {
      toast.done('Could not revert', '');
      toast.fail(err.message);
    }
  }

  for (const name of ['edit', 'revert']) pills[name].addEventListener('click', () => actions[name]());

  // Keyboard shortcut "e" opens the editor on videos (Immich's own "e" only applies to photos).
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'e' || e.metaKey || e.ctrlKey || e.altKey || !want().edit) return;
    const t = e.composedPath()[0];
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openEditor();
  }, true);
})();
