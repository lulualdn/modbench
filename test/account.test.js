'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const account = require('../src/core/account');
const { SocialClient } = require('../src/core/social');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'modbench-acc-'));

test('galerie de skins genere des PNG 64x64 valides', () => {
  for (const g of account.GALLERY_SKINS) {
    const png = account.renderGallerySkinPng(g.id);
    const parsed = account.parseSkinPng(png);
    assert.equal(parsed.width, 64);
    assert.equal(parsed.height, 64);
    assert.ok(parsed.base64.length > 50);
  }
});

test('validation PNG rejette les fichiers invalides ou trop gros', () => {
  assert.throws(() => account.parseSkinPng(Buffer.from('not a png')), /PNG/);
  assert.throws(() => account.parseSkinPng(Buffer.alloc(70000)), /lourde/);
  const badDim = Buffer.from(account.renderGallerySkinPng('steve'));
  badDim.writeUInt32BE(32, 16);
  badDim.writeUInt32BE(32, 20);
  assert.throws(() => account.parseSkinPng(badDim), /Dimensions invalides/);
});

test('ensureOfflineAccount cree un compte local sans ecraser Microsoft', () => {
  const dir = tmp();
  account.ensureOfflineAccount(dir, 'AlexTest');
  const accFile = path.join(dir, 'accounts.json');
  let j = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.equal(j.accounts.length, 1);
  assert.equal(j.accounts[0].type, 'Offline');
  assert.equal(j.accounts[0].profile.name, 'AlexTest');

  // Si un compte Microsoft existe, on n'ecrase pas
  j = { accounts: [{ active: true, type: 'MSA', profile: { id: '123', name: 'RealMS' } }], formatVersion: 3 };
  fs.writeFileSync(accFile, JSON.stringify(j));
  account.ensureOfflineAccount(dir, 'Autre');
  const after = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.equal(after.accounts.length, 1);
  assert.equal(after.accounts[0].profile.name, 'RealMS');
});

test('syncSkinConfig configure CustomSkinLoader pour ModBench', () => {
  const gameDir = tmp();
  account.syncSkinConfig(gameDir, 'https://modbench-social.example.workers.dev/');
  const cfg = JSON.parse(fs.readFileSync(path.join(gameDir, 'CustomSkinLoader', 'CustomSkinLoader.json'), 'utf8'));
  assert.equal(cfg.loadlist[0].name, 'ModBench');
  assert.equal(cfg.loadlist[0].type, 'CustomSkinAPI');
  assert.equal(cfg.loadlist[0].root, 'https://modbench-social.example.workers.dev/csl/');
  assert.ok(cfg.loadlist.some((x) => x.type === 'MojangAPI'));
});

test('SocialClient envoie les requetes avec Bearer id:secret', async () => {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return new Response(JSON.stringify({ ok: true, profile: { id: 'u1', friendCode: 'MB-1234-5678' }, secret: 'sec' }), { status: 200 });
  };
  try {
    const client = new SocialClient('https://social.test');
    const reg = await client.register('Lulu');
    assert.equal(reg.profile.friendCode, 'MB-1234-5678');
    client.configure({ id: 'u1', secret: 'sec' });
    await client.requestFriend('MB-AAAA-BBBB');
    assert.equal(calls[1].opts.headers.Authorization, 'Bearer u1:sec');
    assert.equal(calls[1].url, 'https://social.test/api/friends/request');
  } finally {
    globalThis.fetch = origFetch;
  }
});
