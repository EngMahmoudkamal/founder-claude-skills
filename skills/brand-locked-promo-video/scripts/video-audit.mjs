#!/usr/bin/env node
// video-audit: the post-render gate for a promo video. Needs ffmpeg and ffprobe on PATH.
//
//   node video-audit.mjs render.mp4 [--out audit] [--lufs -14] [--lufs-tol 1] [--true-peak -1]
//                        [--scene 0.30] [--every 2] [--expect-size 1920x1080] [--expect-fps 30]
//
// Writes to <out>/:
//   scenes/scene-###.png   one frame at every cut (scene change score > --scene)
//   every/t-###.png        one frame every --every seconds (catches problems inside long shots)
//   sheet-scenes.png       contact sheet of the cuts, for the human keyframe review
//   report.json, report.md loudness, true peak, black gaps, silences, format checks, PASS/FAIL
// Exit code 1 when a hard check fails.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = { input: null, out: 'audit', lufs: -14, lufsTol: 1, truePeak: -1, scene: 0.3, every: 2, expectSize: null, expectFps: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i], v = () => args[++i];
  if (a === '--out') opt.out = v();
  else if (a === '--lufs') opt.lufs = Number(v());
  else if (a === '--lufs-tol') opt.lufsTol = Number(v());
  else if (a === '--true-peak') opt.truePeak = Number(v());
  else if (a === '--scene') opt.scene = Number(v());
  else if (a === '--every') opt.every = Number(v());
  else if (a === '--expect-size') opt.expectSize = v();
  else if (a === '--expect-fps') opt.expectFps = Number(v());
  else if (!opt.input) opt.input = a;
  else { console.error(`Unknown argument: ${a}`); process.exit(2); }
}
if (!opt.input || !fs.existsSync(opt.input)) {
  console.error('Usage: node video-audit.mjs <video> [--out audit] [--lufs -14] [--true-peak -1] [--scene 0.30] [--every 2]');
  process.exit(2);
}

function run(cmd, argv) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) { console.error(`${cmd} not found: install ffmpeg and put it on PATH.`); process.exit(2); }
  return r;
}

fs.mkdirSync(path.join(opt.out, 'scenes'), { recursive: true });
fs.mkdirSync(path.join(opt.out, 'every'), { recursive: true });

// 1. Format
const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', opt.input]).stdout || '{}');
const v = (probe.streams || []).find((s) => s.codec_type === 'video');
const a = (probe.streams || []).find((s) => s.codec_type === 'audio');
const fps = v && v.avg_frame_rate ? (([n, d]) => (Number(d) ? Number(n) / Number(d) : 0))(v.avg_frame_rate.split('/')) : 0;
const format = {
  duration: Number(probe.format && probe.format.duration) || 0,
  sizeBytes: Number(probe.format && probe.format.size) || 0,
  video: v ? { codec: v.codec_name, width: v.width, height: v.height, fps: Math.round(fps * 100) / 100, pixFmt: v.pix_fmt } : null,
  audio: a ? { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: a.channels } : null,
};

// 2. Keyframes at cuts and at a fixed interval
run('ffmpeg', ['-v', 'error', '-y', '-i', opt.input, '-vf', `select='gt(scene,${opt.scene})',scale=480:-2`, '-fps_mode', 'vfr', path.join(opt.out, 'scenes', 'scene-%03d.png')]);
run('ffmpeg', ['-v', 'error', '-y', '-i', opt.input, '-vf', `fps=1/${opt.every},scale=480:-2`, path.join(opt.out, 'every', 't-%03d.png')]);
const sceneCount = fs.readdirSync(path.join(opt.out, 'scenes')).filter((f) => f.endsWith('.png')).length;
const everyCount = fs.readdirSync(path.join(opt.out, 'every')).filter((f) => f.endsWith('.png')).length;
if (sceneCount) {
  const cols = Math.min(6, sceneCount), rows = Math.ceil(sceneCount / cols);
  run('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', path.join(opt.out, 'scenes', 'scene-%03d.png'), '-vf', `tile=${cols}x${rows}:padding=6:margin=6`, '-frames:v', '1', path.join(opt.out, 'sheet-scenes.png')]);
}

// 3. Loudness (EBU R128), black gaps, silences: one decode pass
const filt = a ? ['-af', 'ebur128=peak=true,silencedetect=n=-50dB:d=1.5'] : [];
const analysis = run('ffmpeg', ['-hide_banner', '-nostats', '-i', opt.input, '-vf', 'blackdetect=d=0.5:pix_th=0.10', ...filt, '-f', 'null', '-']).stderr;
const summary = analysis.slice(analysis.lastIndexOf('Summary:'));
const num = (re, s = summary) => { const m = s.match(re); return m ? Number(m[1]) : null; };
const loudness = a ? {
  integratedLufs: num(/I:\s+(-?[\d.]+)\s+LUFS/),
  lra: num(/LRA:\s+(-?[\d.]+)\s+LU/),
  truePeakDbfs: num(/Peak:\s+(-?[\d.]+|-inf)\s+dBFS/),
} : null;
const black = [...analysis.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g)].map((m) => ({ start: +m[1], end: +m[2], duration: +m[3] }));
const silenceStarts = [...analysis.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => +m[1]);
const silenceEnds = [...analysis.matchAll(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/g)].map((m) => ({ end: +m[1], duration: +m[2] }));
const silences = silenceEnds.map((s, i) => ({ start: silenceStarts[i] ?? null, ...s }));

// 4. Checks
const checks = [];
const check = (name, ok, detail, hard = true) => checks.push({ name, ok: !!ok, hard, detail });
check('has video stream', !!v, v ? `${v.codec_name} ${v.width}x${v.height}` : 'none');
check('has audio stream', !!a, a ? `${a.codec_name} ${a.sample_rate} Hz` : 'none');
if (opt.expectSize && v) check(`size is ${opt.expectSize}`, `${v.width}x${v.height}` === opt.expectSize, `${v.width}x${v.height}`);
if (opt.expectFps && v) check(`frame rate is ${opt.expectFps}`, Math.abs(fps - opt.expectFps) < 0.05, `${format.video.fps}`);
if (v) check('pixel format plays everywhere (yuv420p)', v.pix_fmt === 'yuv420p', v.pix_fmt, false);
if (loudness) {
  const I = loudness.integratedLufs, TP = loudness.truePeakDbfs;
  check(`integrated loudness ${opt.lufs} ±${opt.lufsTol} LUFS`, I !== null && Math.abs(I - opt.lufs) <= opt.lufsTol, `${I} LUFS`);
  check(`true peak <= ${opt.truePeak} dBTP`, TP !== null && TP <= opt.truePeak, `${TP} dBFS`);
  check('no silence longer than 1.5 s', silences.length === 0, silences.map((s) => `${s.start}s +${s.duration}s`).join(', ') || 'none', false);
}
const innerBlack = black.filter((b) => b.start > 0.05 && b.end < format.duration - 0.05);
check('no black gaps mid-video', innerBlack.length === 0, innerBlack.map((b) => `${b.start}-${b.end}s`).join(', ') || 'none');
check('cuts detected for keyframe review', sceneCount > 0, `${sceneCount} cut frames, ${everyCount} interval frames`, false);

const ok = checks.filter((c) => c.hard).every((c) => c.ok);
const report = { input: path.resolve(opt.input), format, loudness, black, silences, scenes: sceneCount, intervalFrames: everyCount, checks, ok };
fs.writeFileSync(path.join(opt.out, 'report.json'), JSON.stringify(report, null, 2));
const md = [
  `# Video audit: ${path.basename(opt.input)}`, '',
  `Result: **${ok ? 'PASS' : 'FAIL'}**`, '',
  `- Duration ${format.duration.toFixed(2)} s, ${(format.sizeBytes / 1e6).toFixed(1)} MB`,
  v ? `- Video ${format.video.codec} ${format.video.width}x${format.video.height} @ ${format.video.fps} fps, ${format.video.pixFmt}` : '- No video',
  loudness ? `- Loudness ${loudness.integratedLufs} LUFS integrated, LRA ${loudness.lra} LU, true peak ${loudness.truePeakDbfs} dBFS` : '- No audio',
  '', '| Check | Result | Detail |', '|---|---|---|',
  ...checks.map((c) => `| ${c.name}${c.hard ? '' : ' (advisory)'} | ${c.ok ? 'PASS' : 'FAIL'} | ${c.detail} |`),
  '', 'Now look at `sheet-scenes.png` and the frames in `every/`: brand colors, real UI only, readable text, no typos, safe margins.',
].join('\n');
fs.writeFileSync(path.join(opt.out, 'report.md'), md + '\n');
console.log(md);
process.exit(ok ? 0 : 1);
