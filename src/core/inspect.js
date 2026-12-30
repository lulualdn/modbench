'use strict';
const path = require('path');
const toml = require('smol-toml');
const zip = require('./zip');
const { inMavenRange, inFabricRange } = require('./versions');

const META = new Set(['fabric.mod.json', 'quilt.mod.json', 'mcmod.info', 'META-INF/mods.toml',
  'META-INF/neoforge.mods.toml', 'META-INF/MANIFEST.MF', 'modrinth.index.json', 'manifest.json']);

const json = (buf) => {
  const s = buf.toString('utf8').replace(/^\uFEFF/, '');
  // Certains mods laissent des retours a la ligne bruts dans leurs chaines
  try { return JSON.parse(s); } catch { return JSON.parse(s.replace(/[\u0000-\u001f]+/g, ' ')); }
};

function fromToml(buf, jarVersion) {
  const doc = toml.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
  const m = (doc.mods || [])[0] || {};
  const deps = (doc.dependencies && doc.dependencies[m.modId]) || [];
  const mc = Array.isArray(deps) ? deps.find((d) => d.modId === 'minecraft') : null;
  const version = String(m.version || '');
  return {
    id: m.modId, name: m.displayName || m.modId,
    version: version.includes('${') ? jarVersion : version,
    mc: mc && mc.versionRange, icon: m.logoFile || doc.logoFile,
  };
}

/** Determine ce qu'est un fichier : mod, resourcepack, shaderpack, datapack, mrpack, cfpack, installer ou unknown. */
async function inspect(file, { icon = false } = {}) {
  const base = path.basename(file).replace(/\.disabled$/i, '');
  const ext = path.extname(base).toLowerCase();
  const out = { kind: 'unknown', name: base.replace(/\.[^.]+$/, ''), version: '', id: null, loaders: [], ranges: {} };
  const { names, data } = await zip.read(file, (n) => META.has(n));
  const has = (re) => names.some((n) => re.test(n));

  if (data.has('modrinth.index.json')) {
    const idx = json(data.get('modrinth.index.json'));
    return { ...out, kind: 'mrpack', name: idx.name || out.name, version: idx.versionId || '' };
  }
  if (ext !== '.jar' && data.has('manifest.json')) {
    try {
      const m = json(data.get('manifest.json'));
      if (m.manifestType === 'minecraftModpack') return { ...out, kind: 'cfpack', name: m.name || out.name, version: m.version || '' };
    } catch { /* pas un modpack */ }
  }
  if (names.includes('install_profile.json')) return { ...out, kind: 'installer' };

  const jarVersion = data.has('META-INF/MANIFEST.MF')
    ? (data.get('META-INF/MANIFEST.MF').toString('utf8').match(/^Implementation-Version:\s*(.+)$/m) || [])[1]?.trim() || '' : '';
  const metas = {};
  const attempt = (loader, entry, fn) => {
    if (!data.has(entry)) return;
    metas[loader] = {};
    try { metas[loader] = fn(data.get(entry)); } catch { /* metadonnees illisibles : le chargeur reste connu */ }
  };
  if (ext === '.jar') {
    attempt('fabric', 'fabric.mod.json', (b) => {
      const j = json(b);
      const ic = typeof j.icon === 'object' && j.icon ? Object.values(j.icon).pop() : j.icon;
      return { id: j.id, name: j.name || j.id, version: j.version, mc: j.depends && j.depends.minecraft, icon: ic };
    });
    attempt('quilt', 'quilt.mod.json', (b) => {
      const q = json(b).quilt_loader || {};
      const md = q.metadata || {};
      return { id: q.id, name: md.name || q.id, version: q.version, icon: typeof md.icon === 'string' ? md.icon : null };
    });
    attempt('neoforge', 'META-INF/neoforge.mods.toml', (b) => fromToml(b, jarVersion));
    attempt('forge', 'META-INF/mods.toml', (b) => fromToml(b, jarVersion));
    if (!metas.forge) attempt('forge', 'mcmod.info', (b) => {
      const j = json(b);
      const m = (Array.isArray(j) ? j : j.modList || [])[0] || {};
      return { id: m.modid, name: m.name, version: m.version, icon: m.logoFile };
    });
    if (!Object.keys(metas).length && has(/^(optifine\/|net\/optifine\/)/)) metas.forge = { id: 'optifine', name: base.replace(/\.jar$/i, '') };
  }
  const loaders = Object.keys(metas);
  if (loaders.length) {
    const m = Object.values(metas).find((x) => x.id) || {};
    Object.assign(out, { kind: 'mod', loaders, id: m.id || null, name: m.name || out.name, version: String(m.version || '') });
    for (const l of loaders) if (metas[l].mc) out.ranges[l] = metas[l].mc;
    if (icon && typeof m.icon === 'string') {
      const want = m.icon.replace(/^\.?\//, '');
      const got = names.includes(want) ? (await zip.read(file, (n) => n === want)).data.get(want) : null;
      if (got && got.length < 300000 && got[0] === 0x89) out.icon = 'data:image/png;base64,' + got.toString('base64');
    }
    return out;
  }
  const level = ext === '.zip' && names.find((n) => /^([^/]+\/)?level\.dat$/.test(n));
  if (level) return { ...out, kind: 'world', prefix: level.slice(0, -'level.dat'.length), name: level.includes('/') ? level.split('/')[0] : out.name };
  if (ext === '.zip') {
    if (has(/^([^/]+\/)?shaders\/.*\.(fsh|vsh|glsl|properties)$/i)) out.kind = 'shaderpack';
    else if (names.includes('pack.mcmeta')) {
      out.kind = has(/^assets\//) ? 'resourcepack' : has(/^data\//) ? 'datapack' : 'resourcepack';
    }
  }
  return out;
}

const LABEL = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };

/** Rend null si le contenu convient a l'instance, sinon la raison en clair. */
function mismatch(info, inst) {
  if (info.kind !== 'mod') return null;
  if (!inst.loader) return `« ${inst.name} » n'a pas de chargeur de mods (${info.loaders.map((l) => LABEL[l]).join(' ou ')} requis)`;
  const { cmp } = require('./versions');
  const accepted = [inst.loader];
  if (inst.loader === 'quilt') accepted.push('fabric');
  if (inst.loader === 'neoforge' && cmp(inst.mc, '1.20.1') === 0) accepted.push('forge');
  const loader = accepted.find((l) => info.loaders.includes(l));
  if (!loader) return `mod ${info.loaders.map((l) => LABEL[l]).join('/')}, mais « ${inst.name} » utilise ${LABEL[inst.loader]}`;
  const range = info.ranges[loader];
  const ok = loader === 'fabric' ? inFabricRange(range, inst.mc) : inMavenRange(range, inst.mc);
  return ok === false ? `prévu pour Minecraft ${[].concat(range).join(' ou ')}, pas ${inst.mc}` : null;
}

module.exports = { inspect, mismatch, LABEL };
