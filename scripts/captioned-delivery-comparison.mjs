#!/usr/bin/env node
// A silent, synthetic fixture: no downloads or CapCut installation required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.resolve(process.argv[2] || 'captioned-comparison');
fs.mkdirSync(output, { recursive: true });
const run = (binary, args) => execFileSync(binary, args, { cwd: output, encoding: 'utf8' });
const capcut = (...args) => JSON.parse(run(process.execPath, [path.join(root, 'dist/index.js'), ...args]));
const clip = path.join(output, 'source.mp4');
const captions = path.join(output, 'captions.srt');
const project = path.join(output, 'drafts', 'Editable vertical');
// Reusing an output directory must never overwrite an existing editable draft.
assert.ok(!fs.existsSync(project), `Choose a fresh output directory: ${project}`);
fs.writeFileSync(captions, '1\n00:00:00,000 --> 00:00:01,500\nOne source, two deliverables\n\n2\n00:00:01,500 --> 00:00:03,000\nEditable draft or finished file\n');
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
  'testsrc2=size=360x640:rate=30', '-t', '3', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
capcut('init', 'Editable vertical', '--drafts', path.join(output, 'drafts'),
  '--template', 'bundled', '--width', '360', '--height', '640');
capcut('add-video', project, clip, '0s', '3s');
capcut('import-srt', project, captions, '--font-size', '18');
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', clip,
  '-vf', "subtitles=captions.srt:force_style='FontSize=18'", '-an',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'finished.mp4']);
const draftFile = ['draft_content.json', 'draft_info.json'].map(name => path.join(project, name))
  .find(name => fs.existsSync(name));
assert.ok(draftFile, 'Draft JSON exists');
const draft = JSON.parse(fs.readFileSync(draftFile, 'utf8'));
assert.equal(draft.canvas_config.width, 360);
assert.equal(draft.canvas_config.height, 640);
const video = draft.tracks.filter(track => track.type === 'video').flatMap(track => track.segments);
const text = draft.tracks.filter(track => track.type === 'text').flatMap(track => track.segments);
assert.equal(video.length, 1);
assert.equal(text.length, 2);
assert.equal(video[0].target_timerange.duration, 3_000_000);
assert.deepEqual(text.map(item => item.target_timerange.duration), [1_500_000, 1_500_000]);
const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', 'finished.mp4']));
const stream = probe.streams.find(item => item.codec_type === 'video');
assert.equal(stream.width, 360);
assert.equal(stream.height, 640);
assert.ok(Math.abs(Number(probe.format.duration) - 3) < 0.1);
assert.equal(probe.streams.filter(item => item.codec_type === 'audio').length, 0);
const result = { width: 360, height: 640, seconds: 3, editableVideoSegments: video.length,
  editableCaptions: text.length, draft: path.relative(output, project), render: 'finished.mp4' };
fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
