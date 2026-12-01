// Full-screen video editor overlay: trim timeline, crop box, rotate and flip.
// openEditor() resolves with the edit description to send to the container, or null if cancelled.
(() => {
  if (globalThis.IVE_openEditor) return;

  const ICONS = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
    rotate: '<svg viewBox="0 0 24 24"><path d="M3 4v5h5"/><path d="M3.5 9A8.5 8.5 0 1 1 5 16"/><rect x="9" y="9" width="7" height="7" rx="1"/></svg>',
    flip: '<svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M8 7 3 17h5z"/><path d="M16 7l5 10h-5z"/></svg>',
  };
  // Preview speeds. Includes every speed the browsers' own video menus offer, since main.js shares one speed with them.
  const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3, 4];
  const ASPECTS = [
    { id: 'free', label: 'Freeform' },
    { id: 'original', label: 'Original' },
    { id: '1:1', label: 'Square', r: 1 },
    { id: '16:9', label: '16:9', r: 16 / 9 },
    { id: '9:16', label: '9:16', r: 9 / 16 },
    { id: '4:3', label: '4:3', r: 4 / 3 },
    { id: '3:4', label: '3:4', r: 3 / 4 },
  ];
  const MIN_CLIP = 0.1;
  const MIN_CROP_PX = 40;
  const FULL = () => ({ x: 0, y: 0, w: 1, h: 1 });
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const isFull = (c) => c.x < 0.001 && c.y < 0.001 && c.w > 0.999 && c.h > 0.999;

  function fmt(t) {
    if (!Number.isFinite(t)) return '0:00.0';
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  }

  const TEMPLATE = `
  <div class="ive-root" role="dialog" aria-modal="true" aria-label="Edit video">
    <div class="ive-top">
      <div class="l"><button class="ive-btn" data-act="cancel">Cancel</button></div>
      <div class="ive-title">Edit Video</div>
      <div class="r">
        <button class="ive-btn ghost" data-act="revert" disabled title="Undo all changes">Reset</button>
        <div class="ive-savewrap">
          <button class="ive-btn primary" data-act="save" disabled aria-haspopup="menu">Save</button>
          <div class="ive-savemenu" role="menu" hidden>
            <button role="menuitem" data-mode="replace"><b>Save Video</b><span>Replaces the original. You can bring it back with Revert.</span></button>
            <button role="menuitem" data-mode="keep"><b>Save as New Clip</b><span>Keeps the original, stacked under the new clip.</span></button>
          </div>
        </div>
      </div>
    </div>
    <div class="ive-stage">
      <div class="ive-frame">
        <video playsinline preload="auto" crossorigin="use-credentials"></video>
        <div class="ive-crop passive">
          <div class="ive-grid"></div>
          <div class="ive-h nw" data-h="nw"></div><div class="ive-h ne" data-h="ne"></div>
          <div class="ive-h sw" data-h="sw"></div><div class="ive-h se" data-h="se"></div>
          <div class="ive-h n" data-h="n"></div><div class="ive-h s" data-h="s"></div>
          <div class="ive-h w" data-h="w"></div><div class="ive-h e" data-h="e"></div>
        </div>
      </div>
      <div class="ive-loading">Loading video…</div>
    </div>
    <div class="ive-bottom">
      <div class="ive-trimrow">
        <button class="ive-play" data-act="play" aria-label="Play">${ICONS.play}</button>
        <div class="ive-timeline" aria-label="Trim timeline">
          <div class="ive-strip"></div>
          <div class="ive-dim l"></div><div class="ive-dim r"></div>
          <div class="ive-sel untrimmed"></div>
          <div class="ive-grip l" data-grip="start" aria-label="Trim start"></div>
          <div class="ive-grip r" data-grip="end" aria-label="Trim end"></div>
          <div class="ive-playhead"></div>
        </div>
      </div>
      <div class="ive-times"><span class="t-start"></span><span><b class="t-len"></b></span><span class="t-end"></span></div>
      <div class="ive-tools">
        <div class="ive-tabs">
          <button class="ive-tab on" data-tab="trim">Trim</button>
          <button class="ive-tab" data-tab="crop">Crop</button>
        </div>
        <label class="ive-check" title="Preview speed only. The saved video plays at normal speed.">
          Speed <select class="ive-select rate">${RATES.map((r) => `<option value="${r}">${r}×</option>`).join('')}</select>
        </label>
        <label class="ive-check" title="Leaves the audio track out of the saved video.">
          <input type="checkbox" class="mute" /> Remove sound
        </label>
        <div class="tools-trim" style="display:contents">
          <label class="ive-check" title="Re-encodes the video so the cut lands exactly on the chosen frame. Without it, the cut is instant and lossless but starts at the nearest keyframe.">
            <input type="checkbox" class="precise" /> Frame-accurate cut
          </label>
          <span class="ive-hint precise-note"></span>
        </div>
        <div class="tools-crop" style="display:none">
          ${ASPECTS.map((a) => `<button class="ive-chip" data-aspect="${a.id}">${a.label}</button>`).join('')}
          <span class="ive-sep"></span>
          <button class="ive-icon" data-act="rotate" title="Rotate left (R)" aria-label="Rotate left">${ICONS.rotate}</button>
          <button class="ive-icon" data-act="flip" title="Flip horizontally (F)" aria-label="Flip horizontally">${ICONS.flip}</button>
        </div>
      </div>
    </div>
  </div>`;

  globalThis.IVE_openEditor = function openEditor({ src, title, defaultMode = 'keep', initialRate = 1, onRateChange }) {
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.id = 'ive-editor-host';
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${globalThis.IVE_STYLES}</style>${TEMPLATE}`;
      document.documentElement.appendChild(host);
      const $ = (sel) => root.querySelector(sel);
      const $$ = (sel) => [...root.querySelectorAll(sel)];

      const el = {
        stage: $('.ive-stage'), frame: $('.ive-frame'), video: $('video'), crop: $('.ive-crop'), loading: $('.ive-loading'),
        timeline: $('.ive-timeline'), strip: $('.ive-strip'), dimL: $('.ive-dim.l'), dimR: $('.ive-dim.r'), sel: $('.ive-sel'),
        gripL: $('.ive-grip.l'), gripR: $('.ive-grip.r'), playhead: $('.ive-playhead'), play: $('[data-act=play]'),
        save: $('[data-act=save]'), revert: $('[data-act=revert]'), precise: $('.precise'), preciseNote: $('.precise-note'),
        tStart: $('.t-start'), tEnd: $('.t-end'), tLen: $('.t-len'), rate: $('.rate'), mute: $('.mute'),
      };
      if (title) $('.ive-title').textContent = title;

      const s = {
        duration: 0, start: 0, end: 0, rotate: 0, flipH: false, crop: FULL(), aspect: 'free', tab: 'trim', precise: false,
        fw: 0, fh: 0, ready: false, rate: RATES.includes(initialRate) ? initialRate : 1, mute: false,
      };
      let raf = 0;
      let closed = false;

      // ---------- layout ----------
      const srcDims = () => ({ vw: el.video.videoWidth || 16, vh: el.video.videoHeight || 9 });
      function displayDims() {
        const { vw, vh } = srcDims();
        return s.rotate % 180 ? { dw: vh, dh: vw } : { dw: vw, dh: vh };
      }
      function layout() {
        if (!s.ready) return;
        const { dw, dh } = displayDims();
        const availW = Math.max(50, el.stage.clientWidth - 48);
        const availH = Math.max(50, el.stage.clientHeight - 32);
        const k = Math.min(availW / dw, availH / dh);
        s.fw = Math.round(dw * k);
        s.fh = Math.round(dh * k);
        Object.assign(el.frame.style, { width: `${s.fw}px`, height: `${s.fh}px` });
        const turned = s.rotate % 180 !== 0;
        Object.assign(el.video.style, {
          width: `${turned ? s.fh : s.fw}px`,
          height: `${turned ? s.fw : s.fh}px`,
          transform: `translate(-50%, -50%) scaleX(${s.flipH ? -1 : 1}) rotate(${s.rotate}deg)`,
        });
        drawCrop();
      }
      function drawCrop() {
        const c = s.crop;
        Object.assign(el.crop.style, {
          left: `${c.x * s.fw}px`, top: `${c.y * s.fh}px`, width: `${c.w * s.fw}px`, height: `${c.h * s.fh}px`,
        });
        el.crop.classList.toggle('passive', s.tab !== 'crop');
        el.crop.classList.toggle('locked', s.aspect !== 'free');
        el.crop.style.display = s.tab !== 'crop' && isFull(c) ? 'none' : '';
      }

      // ---------- state → UI ----------
      const trimmed = () => s.start > 0.01 || s.end < s.duration - 0.01;
      const geometric = () => s.rotate !== 0 || s.flipH || !isFull(s.crop);
      function refresh() {
        const d = s.duration || 1;
        const a = (s.start / d) * 100;
        const b = (s.end / d) * 100;
        el.dimL.style.width = `${a}%`;
        el.dimR.style.width = `${100 - b}%`;
        Object.assign(el.sel.style, { left: `${a}%`, width: `${b - a}%` });
        el.gripL.style.left = `${a}%`;
        el.gripR.style.left = `${b}%`;
        el.sel.classList.toggle('untrimmed', !trimmed());
        el.tStart.textContent = fmt(s.start);
        el.tEnd.textContent = fmt(s.end);
        el.tLen.textContent = `${fmt(s.end - s.start)} selected`;
        const changed = trimmed() || geometric() || s.mute;
        el.save.disabled = !changed;
        el.revert.disabled = !changed;
        const forced = geometric();
        el.precise.disabled = forced;
        el.precise.checked = forced || s.precise;
        el.preciseNote.textContent = forced ? 'Crop and rotate always re-encode' : '';
        el.rate.value = String(s.rate);
        el.mute.checked = s.mute;
        el.video.playbackRate = s.rate;
        el.video.muted = s.mute;
        $$('[data-aspect]').forEach((b2) => b2.classList.toggle('on', b2.dataset.aspect === s.aspect));
        $$('[data-tab]').forEach((b2) => b2.classList.toggle('on', b2.dataset.tab === s.tab));
        $('.tools-trim').style.display = s.tab === 'trim' ? 'contents' : 'none';
        $('.tools-crop').style.display = s.tab === 'crop' ? 'contents' : 'none';
        drawCrop();
      }
      function tick() {
        const v = el.video;
        if (!v.paused && s.ready && v.currentTime >= s.end - 0.03) v.currentTime = s.start;
        el.playhead.style.left = `${(v.currentTime / (s.duration || 1)) * 100}%`;
        el.play.innerHTML = v.paused ? ICONS.play : ICONS.pause;
        raf = requestAnimationFrame(tick);
      }

      // ---------- playback ----------
      function togglePlay() {
        const v = el.video;
        if (v.paused) {
          if (v.currentTime < s.start || v.currentTime >= s.end - 0.05) v.currentTime = s.start;
          v.play().catch(() => {});
        } else v.pause();
      }
      function seek(t) {
        el.video.currentTime = clamp(t, 0, s.duration);
      }

      // ---------- timeline ----------
      const timeAt = (clientX) => {
        const r = el.timeline.getBoundingClientRect();
        return clamp((clientX - r.left) / r.width, 0, 1) * s.duration;
      };
      function dragPointer(e, onMove, onEnd) {
        e.preventDefault();
        e.stopPropagation();
        const target = e.currentTarget;
        target.setPointerCapture?.(e.pointerId);
        const move = (ev) => onMove(ev);
        const up = (ev) => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', up);
          target.removeEventListener('pointercancel', up);
          onEnd?.(ev);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', up);
        target.addEventListener('pointercancel', up);
      }
      for (const grip of [el.gripL, el.gripR]) {
        grip.addEventListener('pointerdown', (e) => {
          if (!s.ready) return;
          el.video.pause();
          const which = grip.dataset.grip;
          dragPointer(e, (ev) => {
            const t = timeAt(ev.clientX);
            if (which === 'start') s.start = clamp(t, 0, s.end - MIN_CLIP);
            else s.end = clamp(t, s.start + MIN_CLIP, s.duration);
            seek(which === 'start' ? s.start : s.end);
            refresh();
          });
        });
      }
      el.timeline.addEventListener('pointerdown', (e) => {
        if (!s.ready || e.target.closest('.ive-grip')) return;
        const wasPlaying = !el.video.paused;
        el.video.pause();
        seek(timeAt(e.clientX));
        dragPointer(e, (ev) => seek(timeAt(ev.clientX)), () => {
          if (wasPlaying) el.video.play().catch(() => {});
        });
      });

      async function buildFilmstrip() {
        const { vw, vh } = srcDims();
        const h = el.strip.clientHeight || 42;
        const w = Math.max(16, Math.round((h * vw) / vh));
        const count = clamp(Math.ceil(el.strip.clientWidth / w), 1, 40);
        el.strip.innerHTML = '';
        const canvases = Array.from({ length: count }, () => {
          const c = document.createElement('canvas');
          c.width = w * 2;
          c.height = h * 2;
          c.style.width = `${el.strip.clientWidth / count}px`;
          el.strip.appendChild(c);
          return c;
        });
        const probe = document.createElement('video');
        probe.muted = true;
        probe.preload = 'auto';
        probe.crossOrigin = 'use-credentials';
        probe.src = src;
        try {
          await new Promise((ok, fail) => {
            probe.onloadeddata = ok;
            probe.onerror = fail;
          });
          for (let i = 0; i < count && !closed; i++) {
            const t = Math.min(s.duration - 0.05, ((i + 0.5) / count) * s.duration);
            await new Promise((ok) => {
              const done = () => {
                clearTimeout(timer);
                ok();
              };
              const timer = setTimeout(done, 4000);
              probe.addEventListener('seeked', done, { once: true });
              probe.currentTime = t;
            });
            const ctx = canvases[i].getContext('2d');
            // object-fit: cover
            const scale = Math.max(canvases[i].width / probe.videoWidth, canvases[i].height / probe.videoHeight);
            const dw = probe.videoWidth * scale;
            const dh = probe.videoHeight * scale;
            ctx.drawImage(probe, (canvases[i].width - dw) / 2, (canvases[i].height - dh) / 2, dw, dh);
          }
        } catch {
          /* filmstrip is decoration; ignore failures */
        } finally {
          probe.removeAttribute('src');
          probe.load();
        }
      }

      // ---------- crop ----------
      function aspectRatio() {
        if (s.aspect === 'free') return null;
        if (s.aspect === 'original') return s.fw / s.fh;
        return ASPECTS.find((a) => a.id === s.aspect).r;
      }
      function setAspect(id) {
        s.aspect = id;
        const r = aspectRatio();
        if (r) {
          let w = s.fw;
          let h = w / r;
          if (h > s.fh) {
            h = s.fh;
            w = h * r;
          }
          s.crop = { x: (s.fw - w) / 2 / s.fw, y: (s.fh - h) / 2 / s.fh, w: w / s.fw, h: h / s.fh };
        }
        refresh();
      }
      el.crop.addEventListener('pointerdown', (e) => {
        if (s.tab !== 'crop' || !s.ready) return;
        const handle = e.target.closest('[data-h]')?.dataset.h || 'move';
        const W = s.fw;
        const H = s.fh;
        const r0 = { x: s.crop.x * W, y: s.crop.y * H, w: s.crop.w * W, h: s.crop.h * H };
        const fr = el.frame.getBoundingClientRect();
        const p0 = { x: e.clientX, y: e.clientY };
        const ratio = aspectRatio();
        const min = Math.min(MIN_CROP_PX, W, H);
        el.crop.classList.add('dragging');
        dragPointer(e, (ev) => {
          const px = ev.clientX - fr.left;
          const py = ev.clientY - fr.top;
          let { x, y, w, h } = r0;
          if (handle === 'move') {
            x = clamp(r0.x + ev.clientX - p0.x, 0, W - r0.w);
            y = clamp(r0.y + ev.clientY - p0.y, 0, H - r0.h);
          } else if (handle.length === 2) {
            const dx = handle.includes('e') ? 1 : -1;
            const dy = handle.includes('s') ? 1 : -1;
            const ax = dx > 0 ? r0.x : r0.x + r0.w;
            const ay = dy > 0 ? r0.y : r0.y + r0.h;
            const maxW = dx > 0 ? W - ax : ax;
            const maxH = dy > 0 ? H - ay : ay;
            w = clamp((px - ax) * dx, min, maxW);
            h = clamp((py - ay) * dy, min, maxH);
            if (ratio) {
              if (w / h > ratio) w = h * ratio;
              else h = w / ratio;
              if (w > maxW) { w = maxW; h = w / ratio; }
              if (h > maxH) { h = maxH; w = h * ratio; }
            }
            x = dx > 0 ? ax : ax - w;
            y = dy > 0 ? ay : ay - h;
          } else {
            const right = r0.x + r0.w;
            const bottom = r0.y + r0.h;
            if (handle === 'w') { x = clamp(px, 0, right - min); w = right - x; }
            if (handle === 'e') { w = clamp(px - r0.x, min, W - r0.x); }
            if (handle === 'n') { y = clamp(py, 0, bottom - min); h = bottom - y; }
            if (handle === 's') { h = clamp(py - r0.y, min, H - r0.y); }
          }
          s.crop = { x: x / W, y: y / H, w: w / W, h: h / H };
          refresh();
        }, () => el.crop.classList.remove('dragging'));
      });

      function rotateLeft() {
        s.rotate = (s.rotate + 270) % 360;
        s.crop = FULL();
        s.aspect = s.aspect === 'original' ? 'original' : 'free';
        layout();
        refresh();
      }
      function flip() {
        s.flipH = !s.flipH;
        s.crop = { ...s.crop, x: 1 - s.crop.x - s.crop.w };
        layout();
        refresh();
      }
      function revert() {
        s.start = 0;
        s.end = s.duration;
        s.rotate = 0;
        s.flipH = false;
        s.crop = FULL();
        s.aspect = 'free';
        s.precise = false;
        s.mute = false;
        layout();
        refresh();
      }

      // ---------- wiring ----------
      function close(result) {
        if (closed) return;
        closed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', layout);
        el.video.pause();
        el.video.removeAttribute('src');
        el.video.load();
        host.remove();
        resolve(result);
      }
      const menu = $('.ive-savemenu');
      function toggleMenu(show = menu.hidden) {
        menu.hidden = !show;
        if (show) menu.querySelector(`[data-mode="${defaultMode}"]`)?.focus();
      }
      function save(mode = defaultMode) {
        if (el.save.disabled) return;
        const edits = { rotate: s.rotate, flipH: s.flipH, precise: s.precise || geometric() };
        if (s.mute) edits.mute = true;
        if (trimmed()) edits.trim = { start: +s.start.toFixed(3), end: +s.end.toFixed(3) };
        if (!isFull(s.crop)) {
          const r = (n) => +clamp(n, 0, 1).toFixed(5);
          edits.crop = { x: r(s.crop.x), y: r(s.crop.y), w: r(s.crop.w), h: r(s.crop.h) };
        }
        close({ edits, mode, duration: s.end - s.start });
      }
      function onKey(e) {
        // Swallow keys so Immich's own shortcuts (arrows, delete, etc.) don't fire behind the editor.
        e.stopImmediatePropagation();
        const k = e.key;
        if (!menu.hidden && k === 'Escape') { toggleMenu(false); e.preventDefault(); return; }
        if (!menu.hidden && (k === 'ArrowUp' || k === 'ArrowDown')) {
          const items = [...menu.querySelectorAll('button')];
          const i = items.indexOf(root.activeElement);
          items[(i + (k === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
          e.preventDefault();
          return;
        }
        if (!menu.hidden && k === 'Enter') { const m = root.activeElement?.dataset?.mode; if (m) save(m); e.preventDefault(); return; }
        if (k === 'Escape') close(null);
        else if (k === ' ') togglePlay();
        else if (k === 'Enter' && (e.metaKey || e.ctrlKey)) save();
        else if (k === 'i' || k === 'I') { s.start = clamp(el.video.currentTime, 0, s.end - MIN_CLIP); refresh(); }
        else if (k === 'o' || k === 'O') { s.end = clamp(el.video.currentTime, s.start + MIN_CLIP, s.duration); refresh(); }
        else if (k === 'ArrowLeft' || k === 'ArrowRight') {
          el.video.pause();
          seek(el.video.currentTime + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30));
        } else if (k === 'r' || k === 'R') rotateLeft();
        else if (k === 'f' || k === 'F') flip();
        else if (k === 'c' || k === 'C') { s.tab = 'crop'; refresh(); }
        else if (k === 't' || k === 'T') { s.tab = 'trim'; refresh(); }
        else return;
        e.preventDefault();
      }

      root.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.act !== 'save' && !b.dataset.mode) toggleMenu(false);
        if (b.dataset.act === 'cancel') close(null);
        else if (b.dataset.act === 'save') toggleMenu();
        else if (b.dataset.mode) save(b.dataset.mode);
        else if (b.dataset.act === 'revert') revert();
        else if (b.dataset.act === 'play') togglePlay();
        else if (b.dataset.act === 'rotate') rotateLeft();
        else if (b.dataset.act === 'flip') flip();
        else if (b.dataset.tab) { s.tab = b.dataset.tab; el.video.pause(); refresh(); }
        else if (b.dataset.aspect) setAspect(b.dataset.aspect);
      });
      root.addEventListener('pointerdown', (e) => {
        if (!menu.hidden && !e.composedPath().some((n) => n.classList?.contains('ive-savewrap'))) toggleMenu(false);
      });
      el.precise.addEventListener('change', () => {
        s.precise = el.precise.checked;
        refresh();
      });
      el.rate.addEventListener('change', () => {
        s.rate = Number(el.rate.value);
        onRateChange?.(s.rate);
        refresh();
      });
      el.mute.addEventListener('change', () => {
        s.mute = el.mute.checked;
        refresh();
      });
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', layout);

      el.video.addEventListener('loadedmetadata', () => {
        s.duration = el.video.duration;
        s.end = s.duration;
        s.ready = true;
        el.loading.remove();
        layout();
        refresh();
        buildFilmstrip();
      });
      el.video.addEventListener('error', () => {
        el.loading.textContent = 'Could not load this video for editing.';
      });
      el.video.src = src;
      raf = requestAnimationFrame(tick);
      refresh();
      $('[data-act=cancel]').focus();
    });
  };
})();
