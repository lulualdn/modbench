'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { diagnoseCrash, tailLines, inspectGameCrash } = require('../src/core/crash');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'modbench-crash-'));

test('diagnoseCrash identifie les causes courantes en francais', () => {
  assert.match(diagnoseCrash('java.lang.OutOfMemoryError: Java heap space'), /Mémoire insuffisante/);
  assert.match(diagnoseCrash('org.spongepowered.asm.mixin.transformer.throwables.MixinTransformerError'), /Mixin/);
  assert.match(diagnoseCrash('net.fabricmc.loader.impl.FormattedException: ModResolutionException'), /dépendance manquante/);
  assert.match(diagnoseCrash('Description: Ticking entity'), /Ticking entity/);
});

test('inspectGameCrash detecte un crash-report recent et ignore les anciens', () => {
  const gameDir = tmp();
  const crashDir = path.join(gameDir, 'crash-reports');
  const logsDir = path.join(gameDir, 'logs');
  fs.mkdirSync(crashDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });

  const oldCrash = path.join(crashDir, 'crash-old.txt');
  fs.writeFileSync(oldCrash, '---- Minecraft Crash Report ----\nDescription: Old');
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(oldCrash, past, past);

  const launchTime = Date.now();
  assert.equal(inspectGameCrash(gameDir, launchTime), null);

  const newCrash = path.join(crashDir, 'crash-new.txt');
  fs.writeFileSync(newCrash, '---- Minecraft Crash Report ----\nDescription: Rendering overlay\njava.lang.OutOfMemoryError: Java heap space');
  fs.writeFileSync(path.join(logsDir, 'latest.log'), 'line 1\nline 2\n');

  const res = inspectGameCrash(gameDir, launchTime);
  assert.ok(res);
  assert.equal(res.crashFile, 'crash-new.txt');
  assert.match(res.summary, /Mémoire insuffisante/);
  assert.match(res.latestLog, /line 2/);
  assert.equal(tailLines(path.join(logsDir, 'latest.log'), 1).trim(), 'line 2');
});
