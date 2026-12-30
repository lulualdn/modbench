'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const PSEUDO_RE = /^\w{3,16}$/;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const GALLERY_SKINS = [
  { id: 'steve', name: 'Classique', model: 'classic', skin: '#c6906b', hair: '#4a3222', eyes: '#3b4cca', shirt: '#00a8a8', pants: '#3b3b98' },
  { id: 'alex', name: 'Aventurière', model: 'slim', skin: '#e8b896', hair: '#d46a27', eyes: '#2e7d32', shirt: '#4caf50', pants: '#5d4037' },
  { id: 'emerald', name: 'Émeraude', model: 'classic', skin: '#f0c09c', hair: '#1f2937', eyes: '#10b981', shirt: '#059669', pants: '#1e293b' },
  { id: 'enderman', name: 'Enderman', model: 'classic', skin: '#18181b', hair: '#09090b', eyes: '#d946ef', shirt: '#27272a', pants: '#09090b' },
  { id: 'redstone', name: 'Redstone', model: 'classic', skin: '#d9a077', hair: '#7f1d1d', eyes: '#ef4444', shirt: '#b91c1c', pants: '#27272a' },
  { id: 'creeper', name: 'Creeper', model: 'classic', skin: '#4ade80', hair: '#22c55e', eyes: '#111827', shirt: '#16a34a', pants: '#15803d' },
  { id: 'knight', name: 'Chevalier', model: 'classic', skin: '#94a3b8', hair: '#475569', eyes: '#38bdf8', shirt: '#64748b', pants: '#334155' },
  { id: 'astronaut', name: 'Astronaute', model: 'slim', skin: '#f8fafc', hair: '#0f172a', eyes: '#38bdf8', shirt: '#e2e8f0', pants: '#cbd5e1' },
];

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodeRgbaPng(w, h, rgba) {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Genere un skin Minecraft 64x64 valide pour un preset de la galerie. */
function renderGallerySkinPng(id) {
  const preset = GALLERY_SKINS.find((s) => s.id === id) || GALLERY_SKINS[0];
  const rgba = Buffer.alloc(64 * 64 * 4, 0);
  const fill = (x0, y0, w, h, hex) => {
    const [r, g, b, a] = hexRgb(hex);
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * 64 + x) * 4;
        rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a;
      }
    }
  };
  // Tete (0..32, 0..16)
  fill(0, 0, 32, 16, preset.skin);
  fill(0, 0, 32, 8, preset.hair); // dessus/haut
  fill(8, 8, 8, 2, preset.hair); // front
  fill(16, 8, 16, 8, preset.hair); // cotes/arriere
  // Yeux sur la face avant (8..16, 8..16)
  fill(9, 11, 2, 1, preset.eyes);
  fill(13, 11, 2, 1, preset.eyes);
  fill(11, 14, 2, 1, preset.hair);
  // Torse (16..40, 16..32) + Bras (40..56, 16..32) & (32..48, 48..64)
  fill(16, 16, 24, 16, preset.shirt);
  fill(40, 16, 16, 16, preset.shirt);
  fill(44, 28, 8, 4, preset.skin);
  fill(32, 48, 16, 16, preset.shirt);
  fill(36, 60, 8, 4, preset.skin);
  // Jambes (0..16, 16..32) & (16..32, 48..64)
  fill(0, 16, 16, 16, preset.pants);
  fill(16, 48, 16, 16, preset.pants);
  return encodeRgbaPng(64, 64, rgba);
}

/** Valide un fichier PNG de skin Minecraft (64x64, 64x32 ou 128x128, max 64 Ko). */
function parseSkinPng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) throw new Error('Fichier PNG invalide');
  if (buf.length > 65536) throw new Error('Image trop lourde (max 64 Ko)');
  if (!buf.subarray(0, 8).equals(PNG_SIG)) throw new Error('Le fichier doit être un PNG');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const ok = (width === 64 && (height === 64 || height === 32)) || (width === 128 && height === 128);
  if (!ok) throw new Error(`Dimensions invalides (${width}x${height}) : attendu 64x64 ou 64x32`);
  return { width, height, base64: buf.toString('base64') };
}

function offlineUuid(name) {
  const h = crypto.createHash('md5').update(`OfflinePlayer:${name}`).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const hex = h.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Garantit qu'un compte local existe dans MultiMC quand aucun compte Microsoft n'est connecte. */
function ensureOfflineAccount(multimcRoot, pseudo) {
  if (!multimcRoot) return;
  const file = path.join(multimcRoot, 'accounts.json');
  let data = { accounts: [], formatVersion: 3 };
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data.accounts)) data.accounts = [];
  } catch { /* absent */ }

  const hasMs = data.accounts.some((a) => a.type !== 'Offline' && a.profile && a.profile.name);
  if (hasMs) return;

  const clean = PSEUDO_RE.test(pseudo || '') ? pseudo : 'Joueur';
  const entry = {
    active: true,
    profile: { id: offlineUuid(clean), name: clean },
    type: 'Offline',
  };
  const idx = data.accounts.findIndex((a) => a.type === 'Offline');
  if (idx >= 0) data.accounts[idx] = entry;
  else data.accounts.push(entry);

  fs.mkdirSync(multimcRoot, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

/** Configure CustomSkinLoader dans une instance pour charger les skins virtuels ModBench. */
function syncSkinConfig(gameDir, apiUrl) {
  if (!gameDir || !apiUrl) return;
  const base = apiUrl.replace(/\/+$/, '');
  const dir = path.join(gameDir, 'CustomSkinLoader');
  const file = path.join(dir, 'CustomSkinLoader.json');
  let cfg = {
    enable: true,
    enableDynamicSkull: true,
    enableTransparentSkin: true,
    forceLoadAllTextures: false,
    loadlist: [],
  };
  try {
    cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch { /* nouveau fichier */ }

  const mbEntry = {
    name: 'ModBench',
    type: 'CustomSkinAPI',
    root: `${base}/csl/`,
  };
  const list = Array.isArray(cfg.loadlist) ? cfg.loadlist.filter((x) => x && x.name !== 'ModBench') : [];
  if (!list.some((x) => x.type === 'MojangAPI')) list.push({ name: 'Mojang', type: 'MojangAPI' });
  cfg.loadlist = [mbEntry, ...list];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
}

module.exports = {
  PSEUDO_RE,
  GALLERY_SKINS,
  renderGallerySkinPng,
  parseSkinPng,
  offlineUuid,
  ensureOfflineAccount,
  syncSkinConfig,
};
