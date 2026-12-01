import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEdits, planEncode, buildArgs } from '../src/ffmpeg.js';

const info = { duration: 10, pixFmt: 'yuv420p', hasAudio: true };

test('trim-only on a .mov is a lossless stream copy that keeps the container', () => {
  const e = normalizeEdits({ trim: { start: 2, end: 7 } }, 10);
  const plan = planEncode(e, info, '/w/input.mov');
  assert.deepEqual(plan, { reencode: false, ext: '.mov' });
  const { args } = buildArgs(e, info, '/w/input.mov', '/w/out.mov', plan);
  assert.ok(args.includes('copy'));
  assert.equal(args[args.indexOf('-ss') + 1], '2');
  assert.equal(args[args.indexOf('-t') + 1], '5');
});

test('precise trim re-encodes to mp4', () => {
  const e = normalizeEdits({ trim: { start: 1, end: 3 }, precise: true }, 10);
  assert.deepEqual(planEncode(e, info, '/w/input.mov'), { reencode: true, ext: '.mp4' });
});

test('rotate, flip and crop build filters in display order', () => {
  const e = normalizeEdits({ rotate: 90, flipH: true, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 } }, 10);
  const plan = planEncode(e, info, '/w/input.mov');
  const { args } = buildArgs(e, info, '/w/input.mov', '/w/out.mp4', plan);
  const vf = args[args.indexOf('-vf') + 1];
  assert.match(vf, /^transpose=clock,hflip,crop=trunc\(iw\*0\.5\/2\)\*2:trunc\(ih\*0\.4\/2\)\*2:trunc\(iw\*0\.1\):trunc\(ih\*0\.2\)/);
});

test('rotation is normalized to 0/90/180/270', () => {
  assert.equal(normalizeEdits({ rotate: -90 }, 10).rotate, 270);
  assert.equal(normalizeEdits({ rotate: 450 }, 10).rotate, 90);
});

test('full-frame crop counts as no crop, and no-op edits are rejected', () => {
  const e = normalizeEdits({ crop: { x: 0, y: 0, w: 1, h: 1 } }, 10);
  assert.equal(e.crop, null);
  assert.throws(() => planEncode(e, info, '/w/input.mov'), /No changes/);
});

test('remove sound alone is a lossless copy without the audio stream', () => {
  const e = normalizeEdits({ mute: true }, 10);
  assert.equal(e.mute, true);
  const plan = planEncode(e, info, '/w/input.mov');
  assert.deepEqual(plan, { reencode: false, ext: '.mov' });
  const { args } = buildArgs(e, info, '/w/input.mov', '/w/out.mov', plan);
  assert.ok(args.includes('copy'));
  assert.ok(!args.includes('0:a:0?'));
  assert.ok(!args.includes('-c:a'));
});

test('remove sound with a re-encode drops the audio stream and its codec', () => {
  const e = normalizeEdits({ mute: true, rotate: 90 }, 10);
  const plan = planEncode(e, info, '/w/input.mov');
  const { args } = buildArgs(e, info, '/w/input.mov', '/w/out.mp4', plan);
  assert.ok(args.includes('-c:v'));
  assert.ok(!args.includes('0:a:0?'));
  assert.ok(!args.includes('-c:a'));
});

test('audio is kept when remove sound is off', () => {
  const e = normalizeEdits({ trim: { start: 1, end: 3 } }, 10);
  const plan = planEncode(e, info, '/w/input.mov');
  const { args } = buildArgs(e, info, '/w/input.mov', '/w/out.mov', plan);
  assert.ok(args.includes('0:a:0?'));
});

test('bad input is rejected', () => {
  assert.throws(() => normalizeEdits({ trim: { start: 'x' } }, 10), /Invalid/);
  assert.throws(() => normalizeEdits({ trim: { start: 5, end: 5.01 } }, 10), /at least/);
  assert.throws(() => normalizeEdits({ crop: { x: 0, y: 0, w: 0.01, h: 0.5 } }, 10), /too small/);
});
