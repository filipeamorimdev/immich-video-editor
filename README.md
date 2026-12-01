# Immich Video Editor

Trim, crop and rotate videos **inside the Immich web UI**, the way Apple Photos does it.

- A browser extension adds an **Edit** button to Immich's own top bar (or press `e`) when a video is open in Immich's viewer.
- The editor has a trim timeline with a filmstrip, a crop box with aspect presets, rotate and flip.
- Saving sends the job to a small container next to Immich. It downloads the original, renders with ffmpeg and uploads the result.
- Choose like in Apple Photos: **Save Video** replaces the original (the original goes to Immich's trash) or **Save as New Clip** stacks the edit on top of it. Either way, the edit inherits the original's albums, favorite, description and location.
- **Revert to original** appears on edited videos and undoes either kind of save.

```
Browser (Immich web + extension)                  Your server
┌──────────────────────────────┐   job + key    ┌──────────────────────┐   API    ┌────────┐
│ Edit button → editor overlay │ ─────────────▶ │ immich-video-editor  │ ───────▶ │ Immich │
│ progress toast               │ ◀───────────── │ (Node + ffmpeg)      │ ◀─────── │        │
└──────────────────────────────┘    progress    └──────────────────────┘          └────────┘
```

## 1. Run the container

Add the service from [`docker-compose.example.yml`](docker-compose.example.yml) to the compose file (or Portainer stack)
that runs Immich, so it shares Immich's network. It pulls the prebuilt image from GHCR (amd64 and arm64):

```yaml
image: ghcr.io/filipeamorimdev/immich-video-editor:latest
```

Check it's up: `http://<server>:3005/health` → `{"ok":true,...}`.
To build from source instead, use `build: ./server` or `docker build -t immich-video-editor ./server`.

| Variable | Default | What it does |
|---|---|---|
| `IMMICH_URL` | `http://immich-server:2283` | How the container reaches Immich |
| `VIDEO_CODEC` | `h264` | `h264` is fast and plays everywhere. `hevc` gives smaller files and keeps iPhone HDR |
| `CRF` | 18 (h264), 22 (hevc) | Re-encode quality. Lower is better and larger |
| `PRESET` | `veryfast` | Encoder speed/size trade-off |
| `CONCURRENCY` | `1` | How many videos render at once |
| `ALLOWED_ORIGINS` | `*` | CORS origins. The extension doesn't need CORS, so this only matters for custom clients |

The container holds no credentials. Each request carries the user's own Immich API key, so every
family member's edits land in their own library.

## 2. Install the extension

**Chrome / Edge / Brave:** open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked*, and pick the `extension/` folder.

**Firefox (128+):** open `about:debugging#/runtime/this-firefox` and click *Load Temporary Add-on*, then pick `extension/manifest.json`.
For a permanent install, sign the add-on (unlisted) at addons.mozilla.org.

The options page opens on install. Fill in:

- **Immich URL**: the address you open Immich at, e.g. `https://photos.example.com`
- **Editor service URL**: where the container is reachable from this computer, e.g. `http://192.168.1.10:3005`

Click **Save** and allow access to both sites, then **Test connection**.

The first time you click **Edit**, the extension creates an Immich API key named
*"Video Editor (browser extension)"* in your account, using your logged-in session. The key only has the
permissions it needs, and you can revoke it anytime in Immich → Account Settings → API Keys. When an update needs
new permissions, the extension creates a fresh key and deletes its old one.

## Using it

Open any video in Immich and click the **Edit** icon (sliders) in the top bar, or press `e`.

| Action | How |
|---|---|
| Trim | Drag the yellow handles. Press `I` / `O` to set in/out at the playhead |
| Scrub | Click or drag on the filmstrip. `←` / `→` steps one frame, `Shift` steps one second |
| Play the selection | `Space` (loops inside the trim range) |
| Crop | Crop tab (`C`). Drag corners or edges, drag inside to move. Pick an aspect preset |
| Rotate / flip | `R` / `F`, or the buttons in the Crop tab |
| Save / cancel | **Save** → *Save Video* or *Save as New Clip* (`Ctrl/⌘+Enter` repeats your last choice) / **Cancel** (`Esc`) |
| Undo unsaved changes | **Reset** |

After you save, the editor closes and a progress toast appears. Keep browsing; when it's done, click **View**.

### Playback speed

Pick a speed in the browser's own video menu: **⋯ → Playback rate** in Chrome, Brave and Edge, or
**right-click → Speed** in Firefox. The extension remembers it, so every video you open, and the editor preview,
plays at that speed until you change it. The **Speed** menu in the editor changes the same setting.
Speed only affects playback: saved videos always play at normal speed.

### Save Video vs Save as New Clip

| | Save Video (replace) | Save as New Clip |
|---|---|---|
| Original | Moved to Immich's trash | Stays, stacked under the edit |
| Albums, shared links, stack | Taken over by the edit | Albums copied; shared links stay on the original |
| Revert | Restores the original from the trash and trashes the edit | Trashes the edit |

Revert after *Save Video* only works while the original is still in the trash (Immich empties it after 30 days by default).
The edit history lives in the container's `/work` volume, so keep that volume persistent.

### Fast vs frame-accurate trims

- **Trim only** (default): instant and **lossless**. The file is cut without re-encoding, but the start
  snaps to the nearest keyframe before your in-point, usually less than a second earlier.
- **Frame-accurate cut** checkbox: re-encodes so the cut lands exactly where you put it.
- **Crop, rotate or flip** always re-encode.

## Notes and limits

- **The Immich mobile app** can't be extended, so editing works in the web UI on desktop browsers.
- **HDR iPhone videos**: with `VIDEO_CODEC=h264` a re-encode is saved as SDR, and the toast warns you.
  Use `hevc` to keep HDR.
- **Partner or shared-album videos** you don't own are saved to your library without stacking.
- Lossless trims keep the original container (`.mov` stays `.mov`). Re-encodes are saved as `.mp4`.
- Remote access: if you edit away from home, expose the container through Caddy as well (see
  [`Caddyfile.example`](Caddyfile.example)) and use that URL in the extension.

## Releasing

Pushing to `main` builds `ghcr.io/<owner>/immich-video-editor:edge`. Pushing a tag `vX.Y.Z` (matching
`extension/manifest.json`) builds `:X.Y.Z` and `:latest`, and attaches the extension zip to a GitHub Release.
Make the GHCR package public (Package settings → Change visibility) so the NAS can pull it without logging in.

## API (for scripting)

```
POST /api/jobs        X-Immich-Api-Key: <key>
{ "assetId": "<uuid>",
  "edits": { "trim": {"start": 2.5, "end": 9}, "rotate": 90, "flipH": false,
             "crop": {"x":0.1,"y":0,"w":0.8,"h":1}, "precise": true },
  "options": { "mode": "keep" | "replace" } }
→ 202 { "id": "<job id>", "status": "queued", ... }

GET /api/jobs/<id>    X-Immich-Api-Key: <same key>
→ { "status": "running|done|error", "stage": "...", "progress": 0.6, "result": {"assetId": "<new uuid>"}, "warnings": [] }

GET  /api/assets/<id>          → { "edit": {originalId, mode} | null, "editedVersions": [...] }
POST /api/assets/<id>/revert   → { "originalId": "<uuid>" }
```

`rotate` is clockwise in degrees. `crop` is normalized (0–1) in the frame *after* rotate and flip.
