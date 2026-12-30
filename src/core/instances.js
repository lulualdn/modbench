'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { inspect } = require('./inspect');
const { javaFor } = require('./versions');

const exists = (p) => fs.existsSync(p);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
const dirs = (p) => {
  try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[._]/.test(d.name)).map((d) => d.name); }
  catch { return []; }
};

const UID = {
  'net.minecraftforge': 'forge', 'net.neoforged': 'neoforge',
  'net.fabricmc.fabric-loader': 'fabric', 'org.quiltmc.quilt-loader': 'quilt',
};
const LOADER_UID = Object.fromEntries(Object.entries(UID).map(([a, b]) => [b, a]));
const FOLDERS = { mod: 'mods', resourcepack: 'resourcepacks', shaderpack: 'shaderpacks', datapack: 'datapacks' };

function cfg(file) {
  const out = {};
  try {
    for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const i = l.indexOf('=');
      if (i > 0) out[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    }
  } catch { /* absent */ }
  return out;
}

/** Accepte le dossier contenant MultiMC.exe ou son parent. */
function multimcRoot(p) {
  if (!p) return null;
  return [p, path.join(p, 'MultiMC')].find((d) => exists(path.join(d, 'MultiMC.exe'))) || null;
}
function detectMultimc(home) {
  for (const base of [path.join(home, 'Downloads'), home, path.join(home, 'Desktop'), path.join(home, 'Documents'), 'C:\\']) {
    for (const d of dirs(base).filter((n) => /multimc/i.test(n))) {
      const root = multimcRoot(path.join(base, d));
      if (root) return root;
    }
  }
  return null;
}
const instancesDir = (root) => path.resolve(root, cfg(path.join(root, 'multimc.cfg')).InstanceDir || 'instances');

function list({ multimc, curseforge }) {
  const out = [];
  const root = multimcRoot(multimc);
  if (root) {
    const base = instancesDir(root);
    for (const d of dirs(base)) {
      const dir = path.join(base, d);
      try {
        const comps = readJson(path.join(dir, 'mmc-pack.json')).components;
        const l = comps.find((c) => UID[c.uid]);
        const gameDir = path.join(dir, !exists(path.join(dir, '.minecraft')) && exists(path.join(dir, 'minecraft')) ? 'minecraft' : '.minecraft');
        out.push({
          id: `mmc:${d}`, source: 'multimc', folder: d, dir, gameDir,
          name: cfg(path.join(dir, 'instance.cfg')).name || d,
          mc: comps.find((c) => c.uid === 'net.minecraft').version,
          loader: l ? UID[l.uid] : null, loaderVersion: l ? l.version || '' : '',
        });
      } catch { /* dossier qui n'est pas une instance lisible */ }
    }
  }
  if (curseforge) {
    for (const d of dirs(curseforge)) {
      const dir = path.join(curseforge, d);
      try {
        const j = readJson(path.join(dir, 'minecraftinstance.json'));
        const m = ((j.baseModLoader && j.baseModLoader.name) || '').match(/^(neoforge|forge|fabric|quilt)-([^-]+)/i);
        out.push({
          id: `cf:${d}`, source: 'curseforge', folder: d, dir, gameDir: dir, name: j.name === d || !j.name ? d : `${j.name} · ${d}`,
          mc: j.gameVersion, loader: m ? m[1].toLowerCase() : null, loaderVersion: m ? m[2] : '',
        });
      } catch { /* profil vide ou incomplet */ }
    }
  }
  return out;
}

function worlds(inst) {
  const base = path.join(inst.gameDir, 'saves');
  return dirs(base).filter((d) => exists(path.join(base, d, 'level.dat'))).map((d) => {
    const p = path.join(base, d);
    let icon = null;
    try { const b = fs.readFileSync(path.join(p, 'icon.png')); if (b.length < 300000) icon = 'data:image/png;base64,' + b.toString('base64'); } catch { /* sans image */ }
    return { name: d, path: p, icon, played: fs.statSync(path.join(p, 'level.dat')).mtimeMs };
  }).sort((a, b) => b.played - a.played);
}

const cache = new Map();
/** Contenu installe d'une instance, avec metadonnees lues dans les fichiers. */
async function content(inst) {
  const out = [];
  const places = Object.entries(FOLDERS).map(([kind, sub]) => [kind, path.join(inst.gameDir, sub), null]);
  // Minecraft ne lit les datapacks que dans le dossier de chaque monde
  for (const w of worlds(inst)) places.push(['datapack', path.join(w.path, 'datapacks'), w.name]);
  for (const [kind, dir, world] of places) {
    let files = [];
    try { files = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const f of files) {
      if (!f.isFile() || !/\.(jar|zip)(\.disabled)?$/i.test(f.name)) continue;
      const full = path.join(dir, f.name);
      try {
        const st = await fsp.stat(full);
        const key = `${full}|${st.size}|${st.mtimeMs}`;
        if (!cache.has(key)) cache.set(key, await inspect(full, { icon: true }).catch(() => ({ kind: 'unknown', name: f.name, broken: true, loaders: [], ranges: {} })));
        out.push({ ...cache.get(key), folder: kind, world, file: f.name, path: full, size: st.size, enabled: !/\.disabled$/i.test(f.name) });
      } catch { /* supprime entre-temps */ }
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function toggle(file) {
  const to = /\.disabled$/i.test(file) ? file.replace(/\.disabled$/i, '') : `${file}.disabled`;
  if (exists(to)) throw new Error(`${path.basename(to)} existe déjà`);
  await fsp.rename(file, to);
}

function findJavas({ curseforge, multimc, javaDir }) {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const bases = ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto'].map((d) => path.join(pf, d));
  if (curseforge) bases.push(path.join(path.dirname(curseforge), 'Install', 'java'));
  if (javaDir) bases.push(javaDir);
  const root = multimcRoot(multimc);
  if (root) bases.push(path.join(root, 'java'));
  const out = [];
  for (const b of bases) for (const d of dirs(b)) {
    const home = path.join(b, d);
    const exe = path.join(home, 'bin', 'javaw.exe');
    if (!exists(exe)) continue;
    let m = null;
    try { m = fs.readFileSync(path.join(home, 'release'), 'utf8').match(/JAVA_VERSION="(?:1\.)?(\d+)/); } catch { /* vieux JRE */ }
    m = m || d.match(/(?:jre|jdk)[-_]?(?:1\.)?(\d+)/i);
    if (m) out.push({ exe, major: +m[1] });
  }
  return out;
}

/** Cree une instance MultiMC ; MultiMC telecharge le jeu lui-meme au premier lancement. */
async function create(settings, { name, mc, loader, loaderVersion, hasIntermediary }) {
  const root = multimcRoot(settings.multimc);
  if (!root) throw new Error('MultiMC introuvable : indique son dossier dans les réglages');
  const label = String(name || '').replace(/[\r\n\t\\#"=]/g, ' ').trim() || `Minecraft ${mc}`;
  const slug = label.replace(/[<>:"/\\|?*\x00-\x1f!]/g, '').replace(/^[._]+|[. ]+$/g, '').slice(0, 60) || 'instance';
  const base = instancesDir(root);
  let folder = slug;
  for (let i = 2; exists(path.join(base, folder)); i++) folder = `${slug} ${i}`;

  const components = [{ uid: 'net.minecraft', version: mc, important: true }];
  if (loader) {
    if (!loaderVersion) throw new Error('Version du chargeur manquante');
    if ((loader === 'fabric' || loader === 'quilt') && hasIntermediary) {
      components.push({ uid: 'net.fabricmc.intermediary', version: mc, dependencyOnly: true });
    }
    components.push({ uid: LOADER_UID[loader], version: loaderVersion });
  }
  const need = javaFor(mc);
  const java = findJavas(settings).filter((j) => j.major === need)[0];
  const lines = ['InstanceType=OneSix', `name=${label}`, 'iconKey=default', 'notes='];
  if (java) lines.push('OverrideJavaLocation=true', `JavaPath=${java.exe.replace(/\\/g, '/')}`);

  const dir = path.join(base, folder);
  await fsp.mkdir(path.join(dir, '.minecraft', 'mods'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'mmc-pack.json'), JSON.stringify({ components, formatVersion: 1 }, null, 4));
  await fsp.writeFile(path.join(dir, 'instance.cfg'), lines.join('\n') + '\n');
  return { id: `mmc:${folder}`, javaMissing: need && !java ? need : null };
}

const COPY = ['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks', 'datapacks', 'schematics', 'options.txt', 'servers.dat'];
/** Copie un profil CurseForge dans une instance ; la source n'est jamais modifiee. */
async function copyProfile(from, to, withWorlds) {
  for (const item of withWorlds ? [...COPY, 'saves'] : COPY) {
    const src = path.join(from.gameDir, item);
    if (exists(src)) await fsp.cp(src, path.join(to.gameDir, item), { recursive: true });
  }
}

module.exports = { list, content, worlds, toggle, create, copyProfile, multimcRoot, detectMultimc, findJavas, FOLDERS };
