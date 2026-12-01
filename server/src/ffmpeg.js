import { spawn } from 'node:child_process';
import path from 'node:path';
import { config } from './config.js';

const HDR_TRANSFERS = new Set(['arib-std-b67', 'smpte2084']);
const COPY_SAFE_EXTS = new Set(['.mov', '.mp4', '.m4v', '.mkv', '.webm']);
const MP4_FAMILY = new Set(['.mov', '.mp4', '.m4v']);

function run(cmd, args, { onStdout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      const s = d.toString();
      if (onStdout) onStdout(s);
      else stdout += s;
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else {
        const tail = stderr.trim().split('\n').slice(-6).join('\n');
        reject(new Error(`${cmd} exited with code ${code}: ${tail}`));
      }
    });
  });
}

export async function probe(file) {
  const out = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const data = JSON.parse(out);
  const v = data.streams.find((s) => s.codec_type === 'video');
  if (!v) throw new Error('The file has no video stream');
  const a = data.streams.find((s) => s.codec_type === 'audio');
  const duration = Number(data.format?.duration) || Number(v.duration) || 0;
  return {
    duration,
    width: v.width,
    height: v.height,
    videoCodec: v.codec_name,
    pixFmt: v.pix_fmt || '',
    colorTransfer: v.color_transfer,
    colorPrimaries: v.color_primaries,
    colorSpace: v.color_space,
    hasAudio: Boolean(a),
  };
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n, d = 6) => Number(n.toFixed(d));

/**
 * Validates and normalizes the edit request coming from the browser.
 * trim is in seconds, crop is normalized (0..1) in the *displayed* frame, i.e. after rotate + flip.
 */
export function normalizeEdits(raw, duration) {
  if (!raw || typeof raw !== 'object') throw new Error('Missing edits');
  const num = (v, name) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`Invalid ${name}`);
    return n;
  };

  let start = 0;
  let end = duration;
  if (raw.trim) {
    start = clamp(num(raw.trim.start ?? 0, 'trim.start'), 0, duration);
    end = clamp(num(raw.trim.end ?? duration, 'trim.end'), 0, duration);
  }
  if (end - start < 0.1) throw new Error('The trimmed clip must be at least 0.1 seconds long');

  const rotate = ((Math.round(num(raw.rotate ?? 0, 'rotate') / 90) * 90) % 360 + 360) % 360;
  const flipH = Boolean(raw.flipH);

  let crop = null;
  if (raw.crop) {
    const x = clamp(num(raw.crop.x, 'crop.x'), 0, 1);
    const y = clamp(num(raw.crop.y, 'crop.y'), 0, 1);
    const w = clamp(num(raw.crop.w, 'crop.w'), 0, 1 - x);
    const h = clamp(num(raw.crop.h, 'crop.h'), 0, 1 - y);
    if (w < 0.02 || h < 0.02) throw new Error('Crop area is too small');
    const isFull = x < 0.001 && y < 0.001 && w > 0.999 && h > 0.999;
    if (!isFull) crop = { x: round(x), y: round(y), w: round(w), h: round(h) };
  }

  const trimmed = start > 0.01 || end < duration - 0.01;
  return {
    start: round(start, 3),
    end: round(end, 3),
    trimmed,
    rotate,
    flipH,
    crop,
    precise: Boolean(raw.precise),
    mute: Boolean(raw.mute),
  };
}

export function planEncode(edits, info, inputPath) {
  const inExt = path.extname(inputPath).toLowerCase();
  const geometric = edits.rotate !== 0 || edits.flipH || edits.crop;
  const reencode = geometric || edits.precise || !COPY_SAFE_EXTS.has(inExt);
  if (!reencode && !edits.trimmed && !edits.mute) {
    throw new Error('No changes to save');
  }
  return { reencode, ext: reencode ? '.mp4' : inExt };
}

export function buildArgs(edits, info, inputPath, outputPath, plan) {
  const duration = edits.end - edits.start;
  const args = ['-hide_banner', '-nostdin', '-y', '-ss', String(edits.start), '-i', inputPath, '-t', String(round(duration, 3))];
  // "Remove sound" just leaves the audio stream out of the output.
  args.push('-map', '0:v:0');
  if (!edits.mute) args.push('-map', '0:a:0?');
  args.push('-map_metadata', '0');
  const warnings = [];

  if (!plan.reencode) {
    // Lossless: cuts land on the nearest keyframe before the start point.
    args.push('-c', 'copy', '-avoid_negative_ts', 'make_zero');
    if (MP4_FAMILY.has(plan.ext)) args.push('-movflags', 'use_metadata_tags');
  } else {
    const filters = [];
    // ffmpeg auto-applies the source's rotation metadata before these filters, matching what the browser shows.
    if (edits.rotate === 90) filters.push('transpose=clock');
    else if (edits.rotate === 180) filters.push('hflip', 'vflip');
    else if (edits.rotate === 270) filters.push('transpose=cclock');
    if (edits.flipH) filters.push('hflip');
    if (edits.crop) {
      const { x, y, w, h } = edits.crop;
      filters.push(`crop=trunc(iw*${w}/2)*2:trunc(ih*${h}/2)*2:trunc(iw*${x}):trunc(ih*${y})`);
    }
    filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');

    const isHdr = HDR_TRANSFERS.has(info.colorTransfer);
    const tenBit = /10|12/.test(info.pixFmt);
    if (config.videoCodec === 'hevc') {
      const pix = tenBit ? 'yuv420p10le' : 'yuv420p';
      filters.push(`format=${pix}`);
      args.push('-vf', filters.join(','));
      args.push('-c:v', 'libx265', '-preset', config.preset, '-crf', String(config.crf), '-tag:v', 'hvc1', '-x265-params', 'log-level=error');
      if (info.colorPrimaries) args.push('-color_primaries', info.colorPrimaries);
      if (info.colorTransfer) args.push('-color_trc', info.colorTransfer);
      if (info.colorSpace) args.push('-colorspace', info.colorSpace);
    } else {
      filters.push('format=yuv420p');
      args.push('-vf', filters.join(','));
      args.push('-c:v', 'libx264', '-preset', config.preset, '-crf', String(config.crf));
      if (isHdr) warnings.push('The original is HDR. It was saved as SDR H.264, so colors may look flatter. Set VIDEO_CODEC=hevc to keep HDR.');
    }
    if (info.hasAudio && !edits.mute) args.push('-c:a', 'aac', '-b:a', config.audioBitrate);
    args.push('-movflags', '+faststart+use_metadata_tags');
  }

  args.push('-progress', 'pipe:1', '-nostats', outputPath);
  return { args, duration, warnings };
}

export async function encode(args, duration, onProgress) {
  let buf = '';
  await run('ffmpeg', args, {
    onStdout: (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && duration > 0) onProgress?.(Math.min(1, Number(m[1]) / 1e6 / duration));
      }
    },
  });
}
