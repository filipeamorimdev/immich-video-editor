// Remembers which edited asset came from which original, so edits can be reverted later.
// Stored as a small JSON file on the /work volume.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const file = path.join(config.workDir, 'edits.json');
let edits = {}; // editedId -> { editedId, originalId, ownerId, mode, createdAt }
let writing = Promise.resolve();

export function loadStore() {
  try {
    edits = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Could not read ${file}: ${err.message}. Starting with an empty edit history.`);
    edits = {};
  }
}

function persist() {
  const snapshot = JSON.stringify(edits, null, 1);
  writing = writing.then(async () => {
    const tmp = `${file}.tmp`;
    await fs.promises.writeFile(tmp, snapshot);
    await fs.promises.rename(tmp, file);
  }).catch((err) => console.error(`Could not save edit history: ${err.message}`));
  return writing;
}

export const getEdit = (editedId) => edits[editedId] || null;

export const editsOfOriginal = (originalId) => Object.values(edits).filter((e) => e.originalId === originalId);

export function recordEdit(entry) {
  edits[entry.editedId] = { ...entry, createdAt: new Date().toISOString() };
  return persist();
}

export function forgetEdit(editedId) {
  delete edits[editedId];
  return persist();
}
