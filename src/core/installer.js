'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');
const { inspect } = require('./inspect');
const { FOLDERS } = require('./instances');
const zip = require('./zip');

async function hash(file, algo = 'sha1') {
  const h = crypto.createHash(algo);
  for await (const c of fs.createReadStream(file)) h.update(c);
  return h.digest('hex');
}

const safeName = (n) => {
  const s = path.basename(String(n).replace(/\\/g, '/')).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
  if (!s) throw new Error('Nom de fichier invalide');
  return s;
};

/** Telecharge vers dest en verifiant l'empreinte ; aucun fichier partiel ne reste en cas d'echec. */
async function download(url, dest, { sha1, sha256, sha512, onProgress } = {}) {
  if (new URL(url).protocol !== 'https:') throw new Error('Téléchargement non sécurisé refusé');
  const res = await fetch(url, { headers: { 'User-Agent': 'ModBench/1.0.0' } });
  if (!res.ok) throw new Error(`Téléchargement impossible (HTTP ${res.status})`);
  const algo = sha512 ? 'sha512' : sha256 ? 'sha256' : 'sha1';
  const h = crypto.createHash(algo);
  const total = +res.headers.get('content-length') || 0;
  let got = 0;
  const part = `${dest}.part`;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await pipeline(Readable.fromWeb(res.body), new Transform({
      transform(c, _e, cb) { h.update(c); got += c.length; if (onProgress && total) onProgress(got / total); cb(null, c); },
    }), fs.createWriteStream(part));
    const expected = sha512 || sha256 || sha1;
    if (expected && h.digest('hex') !== expected.toLowerCase()) throw new Error('Fichier corrompu : empreinte incorrecte');
    await fsp.rename(part, dest);
  } catch (e) {
    await fsp.rm(part, { force: true });
    throw e;
  }
  return dest;
}

/**
 * Copie un fichier au bon endroit dans l'instance.
 * Une autre version du meme mod est retiree via discard() (corbeille dans l'app).
 */
async function place(file, inst, { info, name, discard = (f) => fsp.rm(f) } = {}) {
  info = info || await inspect(file);
  if (info.kind === 'world') {
    const saves = path.join(inst.gameDir, 'saves');
    const base = safeName(info.name).replace(/^\.+/, '') || 'Map';
    let dest = path.join(saves, base);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(saves, `${base} (${i})`);
    try { await zip.extract(file, info.prefix, dest); }
    catch (e) { await fsp.rm(dest, { recursive: true, force: true }); throw e; }
    return { dest, folder: 'saves', already: false, replaced: [] };
  }
  const sub = FOLDERS[info.kind] || 'downloads';
  const dir = path.join(inst.gameDir, sub);
  await fsp.mkdir(dir, { recursive: true });
  const fname = safeName(name || path.basename(file));
  const dest = path.join(dir, fname);
  const replaced = [];

  if (fs.existsSync(dest)) {
    if (await hash(dest) === await hash(file)) return { dest, folder: sub, already: true, replaced };
    replaced.push(dest);
  }
  if (info.kind === 'mod' && info.id) {
    for (const f of await fsp.readdir(dir)) {
      const full = path.join(dir, f);
      if (full === dest || !/\.jar(\.disabled)?$/i.test(f)) continue;
      const other = await inspect(full).catch(() => null);
      if (other && other.kind === 'mod' && other.id === info.id) replaced.push(full);
    }
  }
  const part = `${dest}.part`;
  try {
    await fsp.copyFile(file, part);
    for (const f of replaced) await discard(f);
    await fsp.rename(part, dest);
  } catch (e) {
    await fsp.rm(part, { force: true });
    if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Error('Fichier verrouillé : ferme Minecraft puis réessaie');
    throw e;
  }
  return { dest, folder: sub, already: false, replaced: replaced.map((f) => path.basename(f)) };
}

const PACK_HOSTS = new Set(['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com']);
async function readMrpack(file) {
  const { data } = await zip.read(file, (n) => n === 'modrinth.index.json');
  const idx = JSON.parse(data.get('modrinth.index.json').toString('utf8'));
  const d = idx.dependencies || {};
  const key = ['neoforge', 'forge', 'fabric-loader', 'quilt-loader'].find((k) => d[k]);
  return { idx, mc: d.minecraft, loader: key ? key.replace('-loader', '') : null, loaderVersion: key ? d[key] : '' };
}
async function fillMrpack(file, idx, inst, onProgress = () => {}) {
  const files = idx.files.filter((f) => !f.env || f.env.client !== 'unsupported');
  let done = 0;
  const queue = [...files];
  const worker = async () => {
    for (let f; (f = queue.shift());) {
      const url = f.downloads.find((u) => { try { return PACK_HOSTS.has(new URL(u).hostname); } catch { return false; } });
      if (!url) throw new Error(`Source non autorisée pour ${f.path}`);
      await download(url, zip.safeJoin(inst.gameDir, f.path), { sha512: f.hashes.sha512, sha1: f.hashes.sha1 });
      onProgress(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  await zip.extract(file, 'overrides/', inst.gameDir);
  await zip.extract(file, 'client-overrides/', inst.gameDir);
}

module.exports = { hash, download, place, readMrpack, fillMrpack, safeName };
