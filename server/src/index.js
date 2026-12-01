import http from 'node:http';
import fs from 'node:fs/promises';
import { config } from './config.js';
import { createJob, getJob, describeAsset, revertEdit } from './jobs.js';
import { loadStore } from './store.js';
import { ImmichClient } from './immich.js';

const VERSION = '0.0.2';
const MAX_BODY = 64 * 1024;

function cors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Immich-Api-Key');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  const url = new URL(req.url, 'http://localhost');
  const apiKey = req.headers['x-immich-api-key'];
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      return send(res, 200, { ok: true, version: VERSION });
    }

    // Lets the extension's options page confirm the container can reach Immich with the user's key.
    if (req.method === 'GET' && url.pathname === '/api/check') {
      const info = { version: VERSION, codec: config.videoCodec, immichUrl: config.immichUrl };
      if (!apiKey) return send(res, 200, { ...info, immich: 'no-key' });
      try {
        const me = await new ImmichClient(apiKey).me();
        return send(res, 200, { ...info, immich: 'ok', user: me.name || me.email });
      } catch (err) {
        return send(res, 200, { ...info, immich: 'error', error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/jobs') {
      const body = await readJson(req);
      const job = createJob({ apiKey, assetId: body.assetId, edits: body.edits, options: body.options });
      return send(res, 202, job);
    }

    const a = /^\/api\/assets\/([0-9a-f-]{36})(\/revert)?$/i.exec(url.pathname);
    if (a && apiKey) {
      if (req.method === 'GET' && !a[2]) return send(res, 200, await describeAsset(apiKey, a[1]));
      if (req.method === 'POST' && a[2]) return send(res, 200, await revertEdit(apiKey, a[1]));
    }

    const m = /^\/api\/jobs\/([0-9a-f-]{36})$/i.exec(url.pathname);
    if (req.method === 'GET' && m) {
      const job = getJob(m[1], apiKey);
      return job ? send(res, 200, job) : send(res, 404, { error: 'Job not found' });
    }

    send(res, 404, { error: 'Not found' });
  } catch (err) {
    send(res, err.status || 500, { error: err.message });
  }
});

await fs.mkdir(config.workDir, { recursive: true });
loadStore();
server.listen(config.port, () => {
  console.log(`immich-video-editor ${VERSION} listening on :${config.port}`);
  console.log(`  Immich: ${config.immichUrl}  codec: ${config.videoCodec} crf=${config.crf} preset=${config.preset}  concurrency: ${config.concurrency}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
