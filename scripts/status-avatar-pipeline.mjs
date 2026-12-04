#!/usr/bin/env node
/**
 * Status-avatar animation pipeline: green-screen clip -> transparent animated WebP.
 *
 *   node scripts/status-avatar-pipeline.mjs ref   [status...]   green reference for the video model
 *   node scripts/status-avatar-pipeline.mjs sheet [status...]   contact sheet for picking the loop window
 *   node scripts/status-avatar-pipeline.mjs build [status...]   encode + fix container + self-check
 *
 * Without a status list every entry in CLIPS is processed.
 *
 * The encoder choice is load-bearing. `-c:v libwebp` plus ffmpeg's WebP muxer writes every
 * ANMF frame with flags 0x00; Chromium then renders the thin subject (the cat's tail) as a
 * hollow outline instead of a solid shape. `libwebp_anim` runs WebPAnimEncoder, which writes
 * the disposal/blend bits and a minimal rectangle per frame. ffmpeg has no option for the
 * ANIM background colour, so it is patched to transparent after encoding.
 *
 * Clips are expected as `<work>/<status>-omni.mp4`; the work directory defaults to
 * `<repo>/tmp/status-avatar` and can be set with --work or CINDY_STATUS_AVATAR_WORK.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetDir = path.join(rootDir, 'apps/desktop/src/renderer/assets/bot-status');

const FPS = 10;
const SIZE = 192;
const QUALITY = 88;
const CHROMA = '0x00FF00';

// window is [startSeconds, endSeconds], picked from `sheet` output: no fade-in, eyes open,
// one complete swing.
const CLIPS = {
  idle: { window: [5.2, 6.4], note: 'eyes open throughout, full tail swing' },
  running: { window: [1.2, 2.6], note: 'typing briskly on mini keyboard, sparkles twinkling, cat tail swinging' },
  done: { window: [2.4, 3.8], note: 'eyes open, thumbs up, sparkle twinkle' },
  error: { window: [0.6, 2.0], note: 'head shake with sweat drops, mouth open' },
  awaiting: { window: [2.4, 3.8], note: 'thinking face, cat tail curled out' },
  unread: { window: [1.2, 2.6], note: 'wide-eyed look with sparkle pop' },
};

const STATUSES = Object.keys(CLIPS);

function fail(message) {
  console.error(`status-avatar-pipeline: ${message}`);
  process.exit(1);
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (result.error) fail(`${cmd} could not start: ${result.error.message}`);
  if (result.status !== 0) {
    fail(`${cmd} failed\n${(result.stderr || '').trim().split('\n').slice(-12).join('\n')}`);
  }
  return result.stdout;
}

function probeSize(file) {
  const out = run('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0',
    file,
  ]).trim();
  const [width, height] = out.split(',').map(Number);
  return { width, height };
}

// Square framing, centred: 1280x720 -> 720x720 at (280, 0). Handles 9:16 sources too.
function squareCrop({ width, height }) {
  const side = Math.min(width, height);
  return `crop=${side}:${side}:${Math.floor((width - side) / 2)}:${Math.floor((height - side) / 2)}`;
}

function eachStatus(names, fn) {
  for (const name of names.length ? names : STATUSES) {
    if (!CLIPS[name]) fail(`unknown status ${name}; known: ${STATUSES.join(', ')}`);
    fn(name, CLIPS[name]);
  }
}

function clipPath(name) {
  const file = path.join(workDir, `${name}-omni.mp4`);
  if (!fs.existsSync(file)) fail(`missing ${file}; download the clip from the video model first`);
  return file;
}

function cmdRef(names) {
  eachStatus(names, (name) => {
    const src = path.join(assetDir, `${name}.png`);
    const out = path.join(workDir, `ref-${name}-green.png`);
    if (!fs.existsSync(src)) fail(`missing ${src}`);
    run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'lavfi', '-i', `color=c=${CHROMA}:s=1280x720`,
      '-i', src,
      '-filter_complex',
      '[1:v]scale=-1:700:flags=lanczos[fg];' +
        '[0:v][fg]overlay=(W-w)/2:(H-h)/2:format=auto,format=rgb24',
      '-frames:v', '1',
      out,
    ]);
    console.log(`reference ${out}`);
  });
}

function cmdSheet(names) {
  eachStatus(names, (name) => {
    const src = clipPath(name);
    const out = path.join(workDir, `sheet-${name}.png`);
    const crop = squareCrop(probeSize(src));
    run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', src,
      '-vf', `fps=5,${crop},tile=6x5:padding=2:color=white,scale=1482:1230:flags=lanczos`,
      '-frames:v', '1',
      out,
    ]);
    console.log(`sheet     ${out}`);
    console.log('          0.2s per cell, left to right, top to bottom: cell i is t = i * 0.2s');
  });
}

function cmdBuild(names) {
  eachStatus(names, (name, clip) => {
    if (!clip.window) fail(`${name} has no window yet; run \`sheet ${name}\` and pick a range`);
    const [start, end] = clip.window;
    const src = clipPath(name);
    const frames = Math.round((end - start) * FPS);
    if (frames < 6) fail(`${name} window covers ${frames} frames, too short`);

    const raw = path.join(workDir, `${name}.raw.webp`);
    const out = path.join(workDir, `${name}.webp`);

    // Palindrome loop: A + reverse(A) with both seam frames dropped, so no frame repeats.
    const graph =
      `[0:v]trim=${start}:${end},setpts=PTS-STARTPTS,fps=${FPS},${squareCrop(probeSize(src))},` +
      `chromakey=${CHROMA}:0.10:0.02,` +
      'despill=type=green:mix=0.9,' +
      'format=rgba,premultiply=inplace=1,' +
      `scale=${SIZE}:${SIZE}:flags=lanczos,` +
      'unpremultiply=inplace=1,' +
      'split[a][b];' +
      `[b]reverse,trim=start_frame=1:end_frame=${frames - 1},setpts=PTS-STARTPTS[r];` +
      '[a][r]concat=n=2:v=1[out]';

    run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', src,
      '-filter_complex', graph,
      '-map', '[out]',
      '-c:v', 'libwebp_anim',
      '-lossless', '0', '-q:v', String(QUALITY), '-compression_level', '6',
      '-loop', '0', '-an',
      raw,
    ]);

    patchAnimBackground(raw, out);
    fs.unlinkSync(raw);
    verify(out, frames, name);
    console.log(`built     ${out}  ${(fs.statSync(out).size / 1024).toFixed(0)}KB`);
  });
}

// ffmpeg hard-codes an opaque white ANIM background; a decoder that disposes to it leaks white.
function patchAnimBackground(src, dst) {
  const buf = Buffer.from(fs.readFileSync(src));
  let offset = 12;
  let patched = 0;
  while (offset + 8 <= buf.length) {
    const tag = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (tag === 'ANIM') {
      buf.writeUInt32BE(0, offset + 8);
      patched += 1;
    }
    offset += 8 + size + (size & 1);
  }
  if (patched !== 1) fail(`expected one ANIM chunk, found ${patched}`);
  fs.writeFileSync(dst, buf);
}

function readAnimation(file) {
  const buf = fs.readFileSync(file);
  let offset = 12;
  let background = null;
  const frames = [];
  while (offset + 8 <= buf.length) {
    const tag = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (tag === 'ANIM') background = buf.readUInt32BE(offset + 8);
    if (tag === 'ANMF') {
      const p = offset + 8;
      const flags = buf[p + 15];
      frames.push({
        width: buf.readUIntLE(p + 6, 3) + 1,
        height: buf.readUIntLE(p + 9, 3) + 1,
        duration: buf.readUIntLE(p + 12, 3),
        dispose: flags & 1,
        blend: (flags >> 1) & 1,
      });
    }
    offset += 8 + size + (size & 1);
  }
  return { background, frames };
}

function verify(file, sourceFrames, name) {
  const { background, frames } = readAnimation(file);
  const expected = 2 * sourceFrames - 2;
  if (frames.length !== expected) {
    fail(`${name}: ${frames.length} frames, expected ${expected} (${sourceFrames}-frame palindrome)`);
  }
  if (background !== 0) fail(`${name}: ANIM background is not transparent`);
  if (frames.some((frame) => frame.blend !== 1)) {
    fail(`${name}: a frame has blending off, which Chromium renders wrong`);
  }
  if (frames.some((frame) => frame.width > SIZE || frame.height > SIZE)) {
    fail(`${name}: a frame rectangle exceeds the canvas`);
  }
  run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-']);
  const seconds = (frames.reduce((sum, frame) => sum + frame.duration, 0) / 1000).toFixed(1);
  const disposals = [...new Set(frames.map((frame) => frame.dispose))].join(',');
  console.log(
    `          ${frames.length} frames / ${seconds}s / ${SIZE}px canvas / ` +
      `${frames[0].width}x${frames[0].height} first rect / dispose ${disposals}`,
  );
}

const argv = process.argv.slice(2);
let workDir = path.resolve(process.env.CINDY_STATUS_AVATAR_WORK ?? path.join(rootDir, 'tmp/status-avatar'));
const positional = [];
for (let index = 0; index < argv.length; index += 1) {
  if (argv[index] === '--work') {
    const value = argv[index + 1];
    if (!value) fail('--work needs a directory');
    workDir = path.resolve(value);
    index += 1;
  } else {
    positional.push(argv[index]);
  }
}
fs.mkdirSync(workDir, { recursive: true });

const COMMANDS = { ref: cmdRef, sheet: cmdSheet, build: cmdBuild };
const [command, ...rest] = positional;
if (!COMMANDS[command]) {
  console.log('usage: node scripts/status-avatar-pipeline.mjs <ref|sheet|build> [status...] [--work <dir>]');
  console.log(`statuses: ${STATUSES.join(', ')}`);
  console.log(`work dir: ${workDir}`);
  process.exit(command ? 1 : 0);
}
COMMANDS[command](rest);
