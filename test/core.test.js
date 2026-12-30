'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yazl = require('yazl');
const { inMavenRange, inFabricRange, javaFor } = require('../src/core/versions');
const { inspect, mismatch } = require('../src/core/inspect');
const instances = require('../src/core/instances');
const { place, safeName } = require('../src/core/installer');
const { FolderWatcher } = require('../src/core/watcher');
const { safeJoin } = require('../src/core/zip');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'modbench-'));
function archive(file, entries) {
  return new Promise((ok) => {
    const z = new yazl.ZipFile();
    for (const [n, c] of Object.entries(entries)) z.addBuffer(Buffer.from(typeof c === 'string' ? c : JSON.stringify(c)), n);
    z.end();
    z.outputStream.pipe(fs.createWriteStream(file)).on('close', () => ok(file));
  });
}
const fabric = (id, version, mc = '>=1.21 <1.22') => ({ 'fabric.mod.json': { id, version, name: id.toUpperCase(), depends: { minecraft: mc } } });
const neo = (range) => ({ 'META-INF/neoforge.mods.toml': `modLoader="javafml"\n[[mods]]\nmodId="n"\nversion="\${file.jarVersion}"\ndisplayName="Neo"\n[[dependencies.n]]\nmodId="minecraft"\nversionRange="${range}"\n`, 'META-INF/MANIFEST.MF': 'Implementation-Version: 3.2.1\r\n' });

test('plages de versions', () => {
  assert.equal(inMavenRange('[1.21,1.21.1]', '1.21.1'), true);
  assert.equal(inMavenRange('[1.21,1.21.1)', '1.21.1'), false);
  assert.equal(inMavenRange('[1.20.1]', '1.20.1'), true);
  assert.equal(inMavenRange('[1.21,)', '26.2'), true);
  assert.equal(inMavenRange('[24w10a,)', '1.21'), null);
  assert.equal(inFabricRange('~1.21.1', '1.21.4'), true);
  assert.equal(inFabricRange('1.21.x', '1.20.1'), false);
  assert.equal(inFabricRange(['1.20.1', '1.21.1'], '1.21.1'), true);
  assert.equal(inFabricRange('>=1.21.2-', '1.21.1'), false);
  assert.equal(inFabricRange(undefined, '1.21'), null);
  assert.deepEqual(['1.12.2', '1.20.1', '1.21.1', '26.2'].map(javaFor), [8, 17, 21, 25]);
});

test('reconnaissance des fichiers', async () => {
  const d = tmp();
  const kind = async (n, e) => (await inspect(await archive(path.join(d, n), e))).kind;
  assert.equal(await kind('a.jar', fabric('a', '1')), 'mod');
  assert.equal(await kind('r.zip', { 'pack.mcmeta': '{}', 'assets/x.png': 'x' }), 'resourcepack');
  assert.equal(await kind('d.zip', { 'pack.mcmeta': '{}', 'data/x.json': 'x' }), 'datapack');
  assert.equal(await kind('s.zip', { 'shaders/final.fsh': 'x' }), 'shaderpack');
  assert.equal(await kind('p.mrpack', { 'modrinth.index.json': { name: 'P' } }), 'mrpack');
  assert.equal(await kind('c.zip', { 'manifest.json': { manifestType: 'minecraftModpack' } }), 'cfpack');
  assert.equal(await kind('i.jar', { 'install_profile.json': '{}' }), 'installer');
  assert.equal(await kind('u.zip', { 'photo.txt': 'x' }), 'unknown');
  const n = await inspect(await archive(path.join(d, 'n.jar'), neo('[1.21.1]')));
  assert.deepEqual([n.name, n.version, n.loaders], ['Neo', '3.2.1', ['neoforge']]);
  fs.writeFileSync(path.join(d, 'bad.jar'), 'pas un zip');
  await assert.rejects(inspect(path.join(d, 'bad.jar')));
});

test('compatibilite avec l\'instance', async () => {
  const d = tmp();
  const f = await inspect(await archive(path.join(d, 'f.jar'), fabric('f', '1')));
  assert.equal(mismatch(f, { name: 'x', mc: '1.21.1', loader: 'fabric' }), null);
  assert.equal(mismatch(f, { name: 'x', mc: '1.21.1', loader: 'quilt' }), null);
  assert.match(mismatch(f, { name: 'x', mc: '1.21.1', loader: 'neoforge' }), /NeoForge/);
  assert.match(mismatch(f, { name: 'x', mc: '1.20.1', loader: 'fabric' }), /1\.20\.1/);
  assert.match(mismatch(f, { name: 'x', mc: '1.21.1', loader: null }), /chargeur/);
});

test('creation MultiMC, placement, remplacement, activation', async () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, 'MultiMC'));
  fs.writeFileSync(path.join(d, 'MultiMC', 'MultiMC.exe'), '');
  const s = { multimc: d };
  const spec = { name: 'Mon: jeu', mc: '1.21.1', loader: 'fabric', loaderVersion: '0.20.1', hasIntermediary: true };
  const { id } = await instances.create(s, spec);
  assert.notEqual((await instances.create(s, spec)).id, id);
  const inst = instances.list(s).find((i) => i.id === id);
  assert.deepEqual([inst.name, inst.mc, inst.loader, inst.loaderVersion], ['Mon: jeu', '1.21.1', 'fabric', '0.20.1']);

  const v1 = await archive(path.join(d, 'm-1.jar'), fabric('m', '1'));
  const v2 = await archive(path.join(d, 'm-2.jar'), fabric('m', '2'));
  assert.equal((await place(v1, inst)).folder, 'mods');
  assert.equal((await place(v1, inst)).already, true);
  assert.deepEqual((await place(v2, inst)).replaced, ['m-1.jar']);
  assert.ok(fs.existsSync(v2), 'original conserve');
  let c = await instances.content(inst);
  assert.deepEqual(c.map((x) => [x.file, x.version]), [['m-2.jar', '2']]);
  await instances.toggle(c[0].path);
  c = await instances.content(inst);
  assert.equal(c[0].enabled, false);
  const other = await archive(path.join(d, 'u.zip'), { 'a.txt': 'x' });
  assert.equal((await place(other, inst)).folder, 'downloads');
});

test('un echec de mise a la corbeille laisse l\'ancien mod en place', async () => {
  const d = tmp();
  const inst = { gameDir: path.join(d, 'g') };
  await place(await archive(path.join(d, 'a1.jar'), fabric('a', '1')), inst);
  const v2 = await archive(path.join(d, 'a2.jar'), fabric('a', '2'));
  await assert.rejects(place(v2, inst, { discard: async () => { throw new Error('non'); } }));
  assert.deepEqual(fs.readdirSync(path.join(d, 'g', 'mods')), ['a1.jar']);
});

test('chemins dangereux refuses', () => {
  for (const p of ['../x', 'a/../../x', 'C:/x', '/x', '..\\x', '']) assert.throws(() => safeJoin('C:\\root', p));
  assert.equal(safeName('..\\..\\evil.jar'), 'evil.jar');
});

test('surveillance : ignore l\'existant et attend la fin d\'ecriture', async () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'vieux.jar'), 'x');
  const got = [];
  const w = new FolderWatcher(d, (f) => got.push([path.basename(f), fs.statSync(f).size]), { settle: 120 });
  const f = path.join(d, 'neuf.jar');
  for (let i = 0; i < 6; i++) { fs.appendFileSync(f, 'xxxx'); await new Promise((r) => setTimeout(r, 60)); }
  fs.writeFileSync(path.join(d, 'x.crdownload'), 'abc');
  fs.renameSync(path.join(d, 'x.crdownload'), path.join(d, 'chrome.jar'));
  await new Promise((r) => setTimeout(r, 900));
  w.close();
  assert.deepEqual(got.sort(), [['chrome.jar', 3], ['neuf.jar', 24]]);
});

test('partage : aller-retour et contenu hostile', () => {
  const share = require('../src/core/share');
  const p = { name: 'Été', mc: '1.21.1', loader: 'fabric', loaderVersion: '0.20.1', mods: ['P6SEPTir', '../../x', 'https://x'], server: 'a.e4mc.link' };
  const r = share.decode('modbench://' + share.encode(p) + '/');
  assert.deepEqual([r.name, r.mods, r.server], ['Été', ['P6SEPTir'], 'a.e4mc.link']);
  assert.equal(share.check({ ...p, server: '--dir x' }).server, null);
  assert.throws(() => share.decode('modbench://zzz'));
  assert.throws(() => share.check({ ...p, loader: 'autre' }));
});

test('map installee dans saves, sans ecraser', async () => {
  const d = tmp();
  const inst = { gameDir: path.join(d, 'g') };
  const z = await archive(path.join(d, 'map.zip'), { 'Ile/level.dat': 'x', 'Ile/region/r.mca': 'y' });
  await place(z, inst);
  await place(z, inst);
  assert.deepEqual(instances.worlds(inst).map((w) => w.name).sort(), ['Ile', 'Ile (2)']);
});
