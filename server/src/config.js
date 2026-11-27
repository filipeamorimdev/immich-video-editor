import os from 'node:os';
import path from 'node:path';

function int(name, fallback) {
  const v = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(v) ? v : fallback;
}

const codec = (process.env.VIDEO_CODEC || 'h264').toLowerCase();
if (!['h264', 'hevc'].includes(codec)) {
  throw new Error(`VIDEO_CODEC must be "h264" or "hevc", got "${codec}"`);
}

export const config = {
  port: int('PORT', 3005),
  // URL the container uses to reach Immich, e.g. http://immich-server:2283
  immichUrl: (process.env.IMMICH_URL || 'http://immich-server:2283').replace(/\/+$/, '').replace(/\/api$/, ''),
  workDir: process.env.WORK_DIR || path.join(os.tmpdir(), 'immich-video-editor'),
  concurrency: Math.max(1, int('CONCURRENCY', 1)),
  videoCodec: codec,
  crf: int('CRF', codec === 'hevc' ? 22 : 18),
  preset: process.env.PRESET || 'veryfast',
  audioBitrate: process.env.AUDIO_BITRATE || '192k',
  // Comma-separated list of origins allowed to call the API from a web page; "*" allows any.
  // The browser extension calls from its background worker, so CORS only matters for testing.
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean),
  jobRetentionMs: int('JOB_RETENTION_MINUTES', 60) * 60_000,
};
