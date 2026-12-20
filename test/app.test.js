import { test } from 'node:test'; import assert from 'node:assert/strict';
import { infoPlist, launcher } from '../lib/app-install.js';

test('the launcher starts the server only when it is not answering, then opens the page', () => {
  const s = launcher({ dir: '/Users/me/lectern', node: '/opt/homebrew/bin/node', port: 5174 });
  assert.ok(s.startsWith('#!/bin/bash')); assert.ok(s.includes('http://127.0.0.1:5174/api/state')); assert.ok(s.includes('"/opt/homebrew/bin/node" server.js'));
  assert.ok(s.indexOf('api/state') < s.indexOf('server.js')); assert.ok(/open .*http:\/\/127\.0\.0\.1:5174\//.test(s)); assert.ok(s.includes('cd "/Users/me/lectern"'));
});
test('a folder name with spaces or quotes cannot break the launcher', () => {
  const s = launcher({ dir: '/Users/me/my "odd" $HOME folder', node: '/n', port: 5174 });
  assert.ok(s.includes('cd "/Users/me/my \\"odd\\" \\$HOME folder"'));
});
test('the app says why it wants the camera, and is a normal app with an icon', () => {
  const p = infoPlist(); assert.ok(p.includes('NSCameraUsageDescription')); assert.ok(p.includes('<key>CFBundleIconFile</key>')); assert.ok(p.includes('<string>Quiet Lectern</string>'));
});
test('the app says why it wants the microphone and speech recognition, so macOS can ask', () => {
  const p = infoPlist(); assert.ok(p.includes('NSMicrophoneUsageDescription')); assert.ok(p.includes('NSSpeechRecognitionUsageDescription')); assert.match(p, /on this Mac/);
});
