// Styles for the editor, injected into a shadow root so Immich's CSS can't leak in (and vice versa).
globalThis.IVE_STYLES = `
:host { all: initial; }
* { box-sizing: border-box; }
.ive-root {
  --y: #ffd60a; --bg: #000; --panel: #1c1c1e; --panel2: #2c2c2e; --text: #f5f5f7; --muted: #98989f; --accent: #0a84ff;
  position: fixed; inset: 0; z-index: 2147483646; background: var(--bg); color: var(--text);
  font: 14px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  display: flex; flex-direction: column; user-select: none; -webkit-user-select: none;
  animation: ive-fade .18s ease-out;
}
@keyframes ive-fade { from { opacity: 0 } to { opacity: 1 } }
button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
button:disabled { opacity: .35; cursor: default; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.ive-top { height: 56px; flex: none; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 0 16px; }
.ive-title { font-weight: 600; font-size: 15px; }
.ive-top .l { justify-self: start; } .ive-top .r { justify-self: end; display: flex; gap: 8px; align-items: center; }
.ive-btn { padding: 7px 14px; border-radius: 999px; font-weight: 500; }
.ive-btn:hover:not(:disabled) { background: #ffffff14; }
.ive-btn.primary { background: var(--y); color: #000; font-weight: 600; }
.ive-btn.primary:hover:not(:disabled) { background: #ffe14d; }
.ive-btn.ghost { color: var(--y); }
.ive-savewrap { position: relative; }
.ive-savemenu { position: absolute; right: 0; top: calc(100% + 8px); width: 300px; padding: 6px; border-radius: 14px; z-index: 5;
  background: #2c2c2ef7; border: 1px solid #ffffff1f; box-shadow: 0 12px 40px #000a; display: flex; flex-direction: column; gap: 2px; }
.ive-savemenu[hidden] { display: none; }
.ive-savemenu button { text-align: left; padding: 10px 12px; border-radius: 10px; display: flex; flex-direction: column; gap: 2px; }
.ive-savemenu button:hover, .ive-savemenu button:focus-visible { background: #ffffff14; outline: none; }
.ive-savemenu b { font-weight: 600; font-size: 14px; }
.ive-savemenu span { color: var(--muted); font-size: 12px; }

.ive-stage { flex: 1; min-height: 0; position: relative; display: flex; align-items: center; justify-content: center; padding: 16px 24px; }
.ive-frame { position: relative; overflow: hidden; background: #111; }
.ive-frame video { position: absolute; left: 50%; top: 50%; transform-origin: center; display: block; background: #000; }
.ive-loading { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); }

.ive-crop { position: absolute; box-shadow: 0 0 0 9999px rgba(0,0,0,.6); outline: 1px solid #fff; cursor: move; touch-action: none; }
.ive-crop.passive { cursor: default; outline-color: transparent; box-shadow: 0 0 0 9999px #000; }
.ive-crop.passive .ive-grid, .ive-crop.passive .ive-h { display: none; }
.ive-grid { position: absolute; inset: 0; pointer-events: none;
  background-image: linear-gradient(to right, #ffffff59 1px, transparent 1px), linear-gradient(to bottom, #ffffff59 1px, transparent 1px);
  background-size: 33.333% 33.333%; background-position: -1px -1px; opacity: 0; transition: opacity .15s; }
.ive-crop.dragging .ive-grid { opacity: 1; }
.ive-h { position: absolute; width: 26px; height: 26px; touch-action: none; }
.ive-h::before { content: ""; position: absolute; border: 0 solid #fff; width: 18px; height: 18px; }
.ive-h.nw { left: -4px; top: -4px; cursor: nwse-resize; } .ive-h.nw::before { left: 0; top: 0; border-width: 4px 0 0 4px; }
.ive-h.ne { right: -4px; top: -4px; cursor: nesw-resize; } .ive-h.ne::before { right: 0; top: 0; border-width: 4px 4px 0 0; }
.ive-h.sw { left: -4px; bottom: -4px; cursor: nesw-resize; } .ive-h.sw::before { left: 0; bottom: 0; border-width: 0 0 4px 4px; }
.ive-h.se { right: -4px; bottom: -4px; cursor: nwse-resize; } .ive-h.se::before { right: 0; bottom: 0; border-width: 0 4px 4px 0; }
.ive-h.n, .ive-h.s { left: 50%; margin-left: -13px; cursor: ns-resize; }
.ive-h.e, .ive-h.w { top: 50%; margin-top: -13px; cursor: ew-resize; }
.ive-h.n { top: -4px; } .ive-h.s { bottom: -4px; } .ive-h.w { left: -4px; } .ive-h.e { right: -4px; }
.ive-h.n::before, .ive-h.s::before { left: 4px; width: 18px; height: 4px; background: #fff; }
.ive-h.n::before { top: 0; } .ive-h.s::before { bottom: 0; }
.ive-h.e::before, .ive-h.w::before { top: 4px; height: 18px; width: 4px; background: #fff; }
.ive-h.w::before { left: 0; } .ive-h.e::before { right: 0; }
.ive-crop.locked .ive-h.n, .ive-crop.locked .ive-h.s, .ive-crop.locked .ive-h.e, .ive-crop.locked .ive-h.w { display: none; }

.ive-bottom { flex: none; padding: 8px 20px 18px; display: flex; flex-direction: column; gap: 12px; align-items: center; }
.ive-trimrow { width: min(1000px, 100%); display: flex; align-items: center; gap: 12px; }
.ive-play { width: 40px; height: 48px; flex: none; display: grid; place-items: center; border-radius: 8px; background: var(--panel2); }
.ive-play svg { width: 18px; height: 18px; fill: #fff; }
.ive-timeline { position: relative; flex: 1; height: 48px; touch-action: none; cursor: pointer; }
.ive-strip { position: absolute; inset: 3px 0; display: flex; overflow: hidden; border-radius: 6px; background: var(--panel2); }
.ive-strip canvas { height: 100%; flex: none; display: block; }
.ive-dim { position: absolute; top: 3px; bottom: 3px; background: rgba(0,0,0,.62); pointer-events: none; }
.ive-dim.l { left: 0; border-radius: 6px 0 0 6px; } .ive-dim.r { right: 0; border-radius: 0 6px 6px 0; }
.ive-sel { position: absolute; top: 0; bottom: 0; border: 3px solid var(--y); border-left-width: 0; border-right-width: 0; pointer-events: none; }
.ive-sel.untrimmed { border-color: #ffffff40; }
.ive-grip { position: absolute; top: 0; bottom: 0; width: 16px; background: var(--y); cursor: ew-resize; display: grid; place-items: center; touch-action: none; }
.ive-grip::after { content: ""; width: 3px; height: 16px; border-radius: 2px; background: #00000080; }
.ive-grip.l { border-radius: 6px 0 0 6px; transform: translateX(-100%); }
.ive-grip.r { border-radius: 0 6px 6px 0; }
.ive-sel.untrimmed ~ .ive-grip { background: #d9d9d9; }
.ive-playhead { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1.5px; background: #fff; border-radius: 2px; box-shadow: 0 0 4px #000a; pointer-events: none; }
.ive-times { width: min(1000px, 100%); display: flex; justify-content: space-between; color: var(--muted); font-variant-numeric: tabular-nums; font-size: 12px; padding-left: 52px; }
.ive-times b { color: var(--text); font-weight: 500; }

.ive-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center; min-height: 36px; }
.ive-tabs { display: flex; gap: 2px; background: var(--panel); padding: 3px; border-radius: 999px; margin-right: 10px; }
.ive-tab { padding: 6px 16px; border-radius: 999px; color: var(--muted); font-weight: 500; }
.ive-tab.on { background: var(--panel2); color: var(--text); }
.ive-chip { padding: 6px 12px; border-radius: 999px; color: var(--muted); font-size: 13px; }
.ive-chip:hover { color: var(--text); }
.ive-chip.on { color: #000; background: var(--y); }
.ive-icon { width: 36px; height: 36px; display: grid; place-items: center; border-radius: 999px; color: var(--text); }
.ive-icon:hover { background: #ffffff14; }
.ive-icon svg { width: 20px; height: 20px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.ive-sep { width: 1px; height: 22px; background: #ffffff26; margin: 0 6px; }
.ive-check { display: flex; gap: 8px; align-items: center; color: var(--muted); font-size: 13px; cursor: pointer; }
.ive-check input { accent-color: var(--y); margin: 0; }
.ive-hint { color: var(--muted); font-size: 12px; }

/* Confirm dialog (revert) */
.ive-modal-back { position: fixed; inset: 0; z-index: 2147483647; background: #0009; display: grid; place-items: center; animation: ive-fade .15s ease-out; }
.ive-modal { width: min(400px, calc(100vw - 40px)); background: #1c1c1e; color: #f5f5f7; border: 1px solid #ffffff1f; border-radius: 16px; padding: 20px;
  font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; box-shadow: 0 20px 60px #000c; }
.ive-modal h2 { margin: 0 0 8px; font-size: 17px; }
.ive-modal p { margin: 0; color: #c7c7cc; }
.ive-modal .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.ive-modal button { font: inherit; padding: 8px 16px; border-radius: 999px; border: 0; cursor: pointer; background: #ffffff14; color: #f5f5f7; }
.ive-modal button.danger { background: #ffd60a; color: #000; font-weight: 600; }
.ive-modal button:disabled { opacity: .5; cursor: default; }

/* Floating buttons (fallback when Immich's nav bar isn't found) + toasts live in their own shadow host. */
.ive-pills { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 2147483645; display: flex; gap: 8px; }
.ive-fab {
  display: flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 999px;
  background: rgba(30,30,32,.78); color: #fff; border: 1px solid #ffffff2e; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  font: 600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; cursor: pointer; box-shadow: 0 4px 18px #0006;
  animation: ive-fade .2s ease-out; }
.ive-fab:hover { background: rgba(50,50,54,.9); }
.ive-fab[hidden] { display: none; }
.ive-fab svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

.ive-toasts { position: fixed; right: 18px; bottom: 18px; z-index: 2147483647; display: flex; flex-direction: column; gap: 10px; }
.ive-toast { width: 320px; background: #1c1c1ef2; color: #f5f5f7; border: 1px solid #ffffff1f; border-radius: 14px; padding: 12px 14px;
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; box-shadow: 0 8px 30px #0008; animation: ive-fade .2s ease-out; }
.ive-toast .t { display: flex; justify-content: space-between; align-items: center; font-weight: 600; margin-bottom: 6px; gap: 8px; }
.ive-toast .s { color: #98989f; }
.ive-toast .bar { height: 4px; background: #ffffff1f; border-radius: 2px; overflow: hidden; margin-top: 8px; }
.ive-toast .bar i { display: block; height: 100%; width: 0; background: #ffd60a; transition: width .4s; }
.ive-toast.err .s { color: #ff6961; }
.ive-toast .w { color: #ffd60a; margin-top: 6px; }
.ive-toast .acts { display: flex; gap: 8px; margin-top: 10px; justify-content: flex-end; }
.ive-toast .acts button { color: #ffd60a; font-weight: 600; padding: 4px 8px; border-radius: 8px; font: inherit; font-weight: 600; background: none; border: 0; cursor: pointer; }
.ive-toast .acts button:hover { background: #ffffff14; }
.ive-toast .x { color: #98989f; font-size: 16px; line-height: 1; padding: 2px 6px; background: none; border: 0; cursor: pointer; }

/* Dropdowns in the editor */
.ive-select { font: inherit; font-size: 13px; color: var(--text); background: var(--panel2); border: 1px solid #ffffff1f; border-radius: 8px; padding: 4px 6px; cursor: pointer; }
.ive-select:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ive-select option { background: #1c1c1e; color: #f5f5f7; }

/* Playback speed pill for Immich's own viewer (bottom-left, outside the editor) */
.ive-speed { position: fixed; left: 16px; bottom: 16px; z-index: 2147483645; }
.ive-speed[hidden] { display: none; }
.ive-speed .ive-fab { min-width: 64px; justify-content: center; font-variant-numeric: tabular-nums; }
.ive-speed-menu { position: absolute; left: 0; bottom: calc(100% + 8px); min-width: 120px; padding: 6px; border-radius: 14px; display: flex; flex-direction: column; gap: 2px;
  background: rgba(30,30,32,.94); border: 1px solid #ffffff2e; box-shadow: 0 12px 40px #0008; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
.ive-speed-menu[hidden] { display: none; }
.ive-speed-menu button { text-align: left; padding: 7px 12px; border-radius: 10px; color: #f5f5f7; font: 600 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
.ive-speed-menu button:hover { background: #ffffff1f; }
.ive-speed-menu button[aria-checked="true"] { color: #ffd60a; }
`;
