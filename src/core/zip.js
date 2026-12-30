'use strict';
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const yauzl = require('yauzl');

// Parcourt une archive ; onEntry(entry, openStream) peut etre asynchrone.
function walk(file, onEntry) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, zip) => {
      if (err) return reject(err);
      let over = false;
      const end = (e) => {
        if (over) return;
        over = true;
        zip.close();
        e ? reject(e) : resolve();
      };
      const open = (entry) => new Promise((ok, ko) =>
        zip.openReadStream(entry, (e, s) => (e ? ko(e) : ok(s))));
      zip.on('error', end);
      zip.on('end', () => end());
      zip.on('entry', (entry) => {
        Promise.resolve(onEntry(entry, () => open(entry))).then(() => !over && zip.readEntry(), end);
      });
      zip.readEntry();
    });
  });
}

async function slurp(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

// Noms de toutes les entrees + contenu de celles que want() accepte (2 Mo max chacune)
async function read(file, want) {
  const names = [];
  const data = new Map();
  await walk(file, async (entry, open) => {
    names.push(entry.fileName);
    if (want(entry.fileName) && entry.uncompressedSize < 2 * 1024 * 1024) {
      data.set(entry.fileName, await slurp(await open()));
    }
  });
  return { names, data };
}

// Chemin relatif verifie : jamais en dehors de root
function safeJoin(root, rel) {
  const p = String(rel).replace(/\\/g, '/');
  const bad = !p || p.startsWith('/') || /[\0:]/.test(p) || p.split('/').includes('..');
  const full = path.resolve(root, p);
  if (bad || !full.startsWith(path.resolve(root) + path.sep)) throw new Error(`Chemin refusé dans l'archive : ${rel}`);
  return full;
}

async function extract(file, prefix, dest) {
  await walk(file, async (entry, open) => {
    if (!entry.fileName.startsWith(prefix) || entry.fileName.endsWith('/')) return;
    const out = safeJoin(dest, entry.fileName.slice(prefix.length));
    await fs.promises.mkdir(path.dirname(out), { recursive: true });
    await pipeline(await open(), fs.createWriteStream(out));
  });
}

module.exports = { read, extract, safeJoin };
