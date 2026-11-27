import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { config } from './config.js';

export class ImmichError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/** Minimal Immich API client bound to one user's API key. */
export class ImmichClient {
  constructor(apiKey, baseUrl = config.immichUrl) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async request(method, path, { json, body, headers = {}, raw = false } = {}) {
    const init = { method, headers: { 'x-api-key': this.apiKey, Accept: 'application/json', ...headers } };
    if (json !== undefined) {
      init.body = JSON.stringify(json);
      init.headers['Content-Type'] = 'application/json';
    } else if (body !== undefined) {
      init.body = body;
    }
    let res;
    try {
      res = await fetch(`${this.baseUrl}/api${path}`, init);
    } catch (err) {
      throw new ImmichError(`Cannot reach Immich at ${this.baseUrl} (${err.cause?.code || err.message})`, 0);
    }
    if (raw && res.ok) return res;
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    if (!res.ok) {
      const detail = typeof data === 'object' && data ? [].concat(data.message || data.error || '').join('; ') : text;
      throw new ImmichError(`Immich ${method} ${path} failed: ${res.status} ${detail}`.trim(), res.status, data);
    }
    return data;
  }

  me() {
    return this.request('GET', '/users/me');
  }

  asset(id) {
    return this.request('GET', `/assets/${id}`);
  }

  /** Streams the original file to `dest`, reporting (receivedBytes, totalBytes). */
  async downloadOriginal(id, dest, onProgress) {
    const res = await this.request('GET', `/assets/${id}/original`, { raw: true });
    const total = Number(res.headers.get('content-length')) || 0;
    let received = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        received += chunk.length;
        onProgress?.(received, total);
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(dest));
    return received;
  }

  /** Uploads a new asset. Works with Immich v3 and falls back to the v1/v2 required fields. */
  async upload(filePath, { filename, fileCreatedAt, fileModifiedAt, isFavorite }) {
    const build = (legacy) => {
      const form = new FormData();
      if (legacy) {
        form.append('deviceAssetId', `immich-video-editor-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
        form.append('deviceId', 'immich-video-editor');
      }
      form.append('fileCreatedAt', fileCreatedAt);
      form.append('fileModifiedAt', fileModifiedAt);
      form.append('filename', filename);
      if (isFavorite) form.append('isFavorite', 'true');
      return form;
    };
    const send = async (legacy) => {
      const form = build(legacy);
      const blob = await fs.openAsBlob(filePath);
      form.append('assetData', blob, filename);
      return this.request('POST', '/assets', { body: form });
    };
    try {
      return await send(false);
    } catch (err) {
      const msg = JSON.stringify(err.body ?? '');
      if (err.status === 400 && /deviceAssetId|deviceId/.test(msg)) return send(true);
      throw err;
    }
  }

  copyAssetInfo(sourceId, targetId, { sharedLinks = false, stack = false } = {}) {
    return this.request('PUT', '/assets/copy', {
      json: { sourceId, targetId, albums: true, favorite: true, sharedLinks, sidecar: false, stack },
    });
  }

  /** Moves assets to Immich's trash (recoverable until the trash is emptied). */
  trash(ids) {
    return this.request('DELETE', '/assets', { json: { ids, force: false } });
  }

  restoreFromTrash(ids) {
    return this.request('POST', '/trash/restore/assets', { json: { ids } });
  }

  setStackPrimary(stackId, primaryAssetId) {
    return this.request('PUT', `/stacks/${stackId}`, { json: { primaryAssetId } });
  }

  removeFromStack(stackId, assetId) {
    return this.request('DELETE', `/stacks/${stackId}/assets/${assetId}`);
  }

  albumsContaining(assetId) {
    return this.request('GET', `/albums?assetId=${assetId}`);
  }

  addToAlbum(albumId, assetIds) {
    return this.request('PUT', `/albums/${albumId}/assets`, { json: { ids: assetIds } });
  }

  updateAsset(id, patch) {
    return this.request('PUT', `/assets/${id}`, { json: patch });
  }

  createStack(assetIds) {
    return this.request('POST', '/stacks', { json: { assetIds } });
  }
}
