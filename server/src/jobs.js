import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { ImmichClient } from './immich.js';
import { probe, normalizeEdits, planEncode, buildArgs, encode } from './ffmpeg.js';
import { getEdit, editsOfOriginal, recordEdit, forgetEdit } from './store.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jobs = new Map();
const queue = [];
let running = 0;

export const keyHash = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

function publicView(job) {
  const { id, assetId, status, stage, progress, error, result, warnings, createdAt, updatedAt } = job;
  return { id, assetId, status, stage, progress: Math.round(progress * 1000) / 1000, error, result, warnings, createdAt, updatedAt };
}

function update(job, patch) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
}

export function createJob({ apiKey, assetId, edits, options }) {
  if (!apiKey) throw Object.assign(new Error('Missing Immich API key'), { status: 401 });
  if (!UUID.test(String(assetId))) throw Object.assign(new Error('Invalid assetId'), { status: 400 });
  if (!edits || typeof edits !== 'object') throw Object.assign(new Error('Missing edits'), { status: 400 });
  if (!edits.trim && !edits.rotate && !edits.flipH && !edits.crop && !edits.mute) {
    throw Object.assign(new Error('No changes to save'), { status: 400 });
  }

  const job = {
    id: crypto.randomUUID(),
    keyHash: keyHash(apiKey),
    apiKey,
    assetId,
    edits,
    options: {
      mode: options?.mode === 'replace' ? 'replace' : 'keep',
      stack: options?.stack !== false,
      copyInfo: options?.copyInfo !== false,
    },
    status: 'queued',
    stage: 'Waiting in queue',
    progress: 0,
    warnings: [],
    error: null,
    result: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  jobs.set(job.id, job);
  queue.push(job);
  pump();
  return publicView(job);
}

export function getJob(id, apiKey) {
  const job = jobs.get(id);
  if (!job || job.keyHash !== keyHash(apiKey)) return null;
  return publicView(job);
}

function pump() {
  while (running < config.concurrency && queue.length) {
    const job = queue.shift();
    running++;
    runJob(job)
      .catch((err) => {
        console.error(`[job ${job.id}] failed:`, err.message);
        update(job, { status: 'error', stage: 'Failed', error: err.message });
      })
      .finally(() => {
        running--;
        delete job.apiKey; // don't keep credentials around longer than needed
        setTimeout(() => jobs.delete(job.id), config.jobRetentionMs).unref();
        pump();
      });
  }
}

function safeStem(name) {
  const stem = path.parse(name || 'video').name.replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 120);
  return stem || 'video';
}

async function runJob(job) {
  const immich = new ImmichClient(job.apiKey);
  const dir = path.join(config.workDir, job.id);
  await fs.mkdir(dir, { recursive: true });
  try {
    update(job, { status: 'running', stage: 'Checking asset', progress: 0 });
    const [me, asset] = await Promise.all([immich.me(), immich.asset(job.assetId)]);
    if (asset.type !== 'VIDEO') throw new Error('This asset is not a video');
    const isOwner = asset.ownerId === me.id;

    // 1. Download original (0–25%)
    const inExt = path.extname(asset.originalFileName || '').toLowerCase() || '.mp4';
    const input = path.join(dir, `input${inExt}`);
    update(job, { stage: 'Downloading original' });
    await immich.downloadOriginal(job.assetId, input, (got, total) => {
      if (total) job.progress = 0.25 * (got / total);
    });

    // 2. Encode (25–85%)
    const info = await probe(input);
    const edits = normalizeEdits(job.edits, info.duration);
    const plan = planEncode(edits, info, input);
    const output = path.join(dir, `output${plan.ext}`);
    const { args, duration, warnings } = buildArgs(edits, info, input, output, plan);
    job.warnings.push(...warnings);
    update(job, { stage: plan.reencode ? 'Rendering video' : 'Cutting video (lossless)', progress: 0.25 });
    console.log(`[job ${job.id}] ffmpeg ${args.join(' ')}`);
    await encode(args, duration, (p) => {
      job.progress = 0.25 + 0.6 * p;
    });
    await fs.rm(input, { force: true });

    // 3. Upload (85–95%)
    update(job, { stage: 'Uploading to Immich', progress: 0.85 });
    const filename = `${safeStem(asset.originalFileName)}_edited${plan.ext}`;
    const uploaded = await immich.upload(output, {
      filename,
      fileCreatedAt: asset.fileCreatedAt,
      fileModifiedAt: new Date().toISOString(),
      isFavorite: asset.isFavorite,
    });
    const newId = uploaded.id;
    if (uploaded.status === 'duplicate') job.warnings.push('Immich already had an identical file. Using the existing copy.');

    // 4. Carry over albums / favorite / description / location, then stack or replace (95–100%)
    update(job, { stage: job.options.mode === 'replace' ? 'Replacing original' : 'Linking with original', progress: 0.95 });
    let linked = false;
    if (!isOwner) {
      job.warnings.push('You do not own the original, so the edited copy was saved to your own library and the original was left alone.');
    } else if (newId !== job.assetId) {
      if (job.options.mode === 'replace') {
        // The edit takes the original's place: same albums, shared links and stack; original goes to the trash.
        await copyInfo(immich, job, asset, newId, { sharedLinks: true, stack: true });
        try {
          await immich.trash([job.assetId]);
        } catch (err) {
          // Don't leave a half-done replace: fall back to keeping both, stacked.
          job.warnings.push(`Could not move the original to the trash, so both were kept and stacked instead. (${err.message})`);
          job.options.mode = 'keep';
          await immich.createStack([newId, job.assetId]).catch(() => {});
        }
        linked = true;
      } else {
        if (job.options.copyInfo) await copyInfo(immich, job, asset, newId);
        if (job.options.stack) {
          try {
            await immich.createStack([newId, job.assetId]);
          } catch (err) {
            job.warnings.push(`Could not stack with the original: ${err.message}`);
          }
        }
        linked = true;
      }
      if (linked) await recordEdit({ editedId: newId, originalId: job.assetId, ownerId: me.id, mode: job.options.mode });
    }

    update(job, {
      status: 'done',
      stage: 'Done',
      progress: 1,
      result: { assetId: newId, filename, mode: job.options.mode, revertible: linked, reencoded: plan.reencode, duration: Math.round(duration * 1000) / 1000 },
    });
    console.log(`[job ${job.id}] done -> ${newId}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function copyInfo(immich, job, asset, newId, copyOptions) {
  try {
    await immich.copyAssetInfo(job.assetId, newId, copyOptions);
  } catch (err) {
    // Older Immich versions have no /assets/copy endpoint: add to albums by hand.
    if (![400, 404, 405].includes(err.status)) job.warnings.push(`Could not copy albums: ${err.message}`);
    try {
      const albums = await immich.albumsContaining(job.assetId);
      for (const album of albums || []) await immich.addToAlbum(album.id, [newId]);
    } catch (e) {
      job.warnings.push(`Could not add to albums: ${e.message}`);
    }
  }
  const exif = asset.exifInfo || {};
  const patch = {};
  if (exif.description) patch.description = exif.description;
  if (Number.isFinite(exif.latitude) && Number.isFinite(exif.longitude)) {
    patch.latitude = exif.latitude;
    patch.longitude = exif.longitude;
  }
  if (asset.isFavorite) patch.isFavorite = true;
  if (Object.keys(patch).length) {
    try {
      await immich.updateAsset(newId, patch);
    } catch (err) {
      job.warnings.push(`Could not copy description/location: ${err.message}`);
    }
  }
}

// ---------- edit history: lookup and revert ----------

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/** What the viewer needs to know about an asset: was it produced by the editor, and does it have edits? */
export async function describeAsset(apiKey, assetId) {
  if (!UUID.test(String(assetId))) throw httpError(400, 'Invalid assetId');
  const me = await new ImmichClient(apiKey).me();
  const own = (e) => e && e.ownerId === me.id;
  const edit = getEdit(assetId);
  return {
    edit: own(edit) ? { originalId: edit.originalId, mode: edit.mode, createdAt: edit.createdAt } : null,
    editedVersions: editsOfOriginal(assetId).filter(own).map((e) => ({ editedId: e.editedId, mode: e.mode, createdAt: e.createdAt })),
  };
}

/** Undo an edit: bring the original back (from the trash if it was replaced) and trash the edited copy. */
export async function revertEdit(apiKey, editedId) {
  const immich = new ImmichClient(apiKey);
  const [me, entry] = [await immich.me(), getEdit(editedId)];
  if (!entry || entry.ownerId !== me.id) throw httpError(404, 'This video was not made by the editor, or you do not own it');
  const warnings = [];

  if (entry.mode === 'replace') {
    try {
      await immich.restoreFromTrash([entry.originalId]);
    } catch (err) {
      throw httpError(409, `The original could not be restored. It may have been removed from the trash permanently. (${err.message})`);
    }
  } else {
    // Make the original the stack's cover again before taking the edit out of the stack.
    try {
      const edited = await immich.asset(editedId);
      const stackId = edited.stack?.id;
      if (stackId) {
        if (edited.stack.primaryAssetId === editedId) await immich.setStackPrimary(stackId, entry.originalId);
        await immich.removeFromStack(stackId, editedId);
      }
    } catch (err) {
      warnings.push(`Could not update the stack: ${err.message}`);
    }
  }

  await immich.trash([editedId]);
  await forgetEdit(editedId);
  return { originalId: entry.originalId, warnings };
}
