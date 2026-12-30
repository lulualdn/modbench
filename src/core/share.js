'use strict';
// Partage de modpack : seulement des identifiants Modrinth, jamais de fichiers ni d'adresses de telechargement.
const zlib = require('zlib');
const ID = /^[A-Za-z0-9]{8}$/;
const SERVER = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,250}[A-Za-z0-9])?(:\d{1,5})?$/;

function check(p) {
  const ids = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && ID.test(x)).slice(0, 600) : []);
  if (!p || typeof p !== 'object' || !/^[\w.+ -]{1,40}$/.test(p.mc || '')) throw new Error('Partage illisible');
  if (p.loader && !['fabric', 'forge', 'neoforge', 'quilt'].includes(p.loader)) throw new Error('Chargeur inconnu dans ce partage');
  if (p.loader && !/^[\w.+-]{1,60}$/.test(p.loaderVersion || '')) throw new Error('Partage illisible');
  return {
    format: 1, name: String(p.name || 'Modpack').slice(0, 60), mc: p.mc, loader: p.loader || null, loaderVersion: p.loader ? p.loaderVersion : '',
    mods: ids(p.mods), resourcepacks: ids(p.resourcepacks), shaderpacks: ids(p.shaderpacks),
    missing: (Array.isArray(p.missing) ? p.missing : []).slice(0, 200).map((x) => String(x).slice(0, 120)),
    server: SERVER.test(p.server || '') ? p.server : null,
  };
}
const encode = (p) => zlib.deflateRawSync(JSON.stringify(check(p)), { level: 9 }).toString('base64url');
function decode(text) {
  const data = String(text).trim().replace(/^.*#/s, '').replace(/^modbench:\/*/i, '').replace(/\/$/, '');
  try { return check(JSON.parse(zlib.inflateRawSync(Buffer.from(data, 'base64url'), { maxOutputLength: 200000 }))); }
  catch { throw new Error('Lien de partage illisible'); }
}
module.exports = { encode, decode, check, SERVER };
