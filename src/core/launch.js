'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');
const yauzl = require('yauzl');
const { download } = require('./installer');
const { offlineUuid } = require('./account');

const META = 'https://meta.multimc.org/v1';

function osKey() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

/** Evalue les regles OS d'une bibliotheque MultiMC/Mojang. */
function ruleAllows(rules, os = osKey()) {
  if (!Array.isArray(rules) || !rules.length) return true;
  let allowed = false;
  for (const r of rules) {
    const match = !r.os || !r.os.name || r.os.name === os;
    if (match) allowed = r.action === 'allow';
  }
  return allowed;
}

/** Convertit un nom Maven "group:artifact:version[:classifier]" en chemin relatif. */
function mavenPath(name) {
  const parts = String(name || '').split(':');
  if (parts.length < 3) return null;
  const [group, artifact, verRaw, classifier] = parts;
  const [version, ext = 'jar'] = verRaw.split('@');
  const suffix = classifier ? `-${classifier}` : '';
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${artifact}-${version}${suffix}.${ext}`;
}

async function fetchMeta(root, uid, version) {
  const cacheFile = path.join(root, 'meta', uid, `${version}.json`);
  try {
    return JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
  } catch { /* pas en cache */ }
  const url = `${META}/${encodeURIComponent(uid)}/${encodeURIComponent(version)}.json`;
  const res = await fetch(url, { headers: { 'User-Agent': 'ModBench/1.2.0', Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Métadonnées introuvables pour ${uid} ${version} (${res.status})`);
  const data = await res.json();
  await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
  await fsp.writeFile(cacheFile, JSON.stringify(data));
  return data;
}

async function pool(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const cur = items[idx++];
      await fn(cur);
    }
  });
  await Promise.all(workers);
}

function extractNatives(jarPath, destDir) {
  return new Promise((resolve, reject) => {
    yauzl.open(jarPath, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      zip.readEntry();
      zip.on('entry', (entry) => {
        if (/\/$/.test(entry.fileName) || /^META-INF\//i.test(entry.fileName)) {
          return zip.readEntry();
        }
        const out = path.resolve(destDir, entry.fileName);
        if (!out.startsWith(path.resolve(destDir) + path.sep)) return zip.readEntry();
        fs.mkdirSync(path.dirname(out), { recursive: true });
        zip.openReadStream(entry, (e, stream) => {
          if (e) return reject(e);
          const ws = fs.createWriteStream(out);
          stream.pipe(ws);
          ws.on('finish', () => zip.readEntry());
          ws.on('error', reject);
        });
      });
      zip.on('end', resolve);
      zip.on('error', reject);
    });
  });
}

function parseMcMinor(mc) {
  const m = String(mc || '').match(/^1\.(\d+)/);
  return m ? Number(m[1]) : 99;
}

function buildGameArgs(template, vars, server, mcVersion) {
  const raw = String(template || '').split(/\s+/).filter(Boolean);
  const args = raw.map((tok) => tok.replace(/\$\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : tok)));
  if (server) {
    const [host, port] = server.split(':');
    if (parseMcMinor(mcVersion) >= 20) {
      args.push('--quickPlayMultiplayer', server);
    } else {
      args.push('--server', host, '--port', port || '25565');
    }
  }
  return args;
}

/** Telecharge les fichiers manquants et lance Minecraft directement avec Java (sans compte Microsoft). */
async function launchDirect({ root, inst, javaExe, pseudo, server, onProgress, onExit }) {
  const pack = JSON.parse(await fsp.readFile(path.join(inst.dir, 'mmc-pack.json'), 'utf8'));
  const metas = [];
  for (const c of pack.components || []) {
    metas.push(await fetchMeta(root, c.uid, c.version));
  }

  const os = osKey();
  const libDir = path.join(root, 'libraries');
  const assetsDir = path.join(root, 'assets');
  const nativesDir = path.join(inst.dir, 'natives');
  await fsp.mkdir(libDir, { recursive: true });
  await fsp.mkdir(nativesDir, { recursive: true });

  const downloads = [];
  const cp = [];
  const nativeJars = [];
  const seenCp = new Set();

  const addLib = (entry) => {
    if (!entry || !ruleAllows(entry.rules, os)) return;
    const art = entry.downloads && entry.downloads.artifact;
    const rel = (art && art.path) || mavenPath(entry.name);
    if (!rel) return;
    const dest = path.join(libDir, rel);
    const url = (art && art.url) || (entry.url ? `${entry.url.replace(/\/+$/, '')}/${rel}` : null);
    if (url && !fs.existsSync(dest)) downloads.push({ url, dest, sha1: art && art.sha1 });
    if (!seenCp.has(dest)) { seenCp.add(dest); cp.push(dest); }

    const natKey = entry.natives && entry.natives[os];
    const natArt = natKey && entry.downloads && entry.downloads.classifiers && entry.downloads.classifiers[natKey.replace('${arch}', process.arch === 'x64' ? '64' : '32')];
    if (natArt && natArt.path) {
      const natDest = path.join(libDir, natArt.path);
      if (natArt.url && !fs.existsSync(natDest)) downloads.push({ url: natArt.url, dest: natDest, sha1: natArt.sha1 });
      nativeJars.push(natDest);
    }
  };

  let mainClass = 'net.minecraft.client.main.Main';
  let mcArgs = '--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userType ${user_type} --versionType ${version_type}';
  let assetIndex = null;
  const jvmArgs = [];
  const tweakers = [];

  for (const m of metas) {
    if (m.assetIndex) assetIndex = m.assetIndex;
    if (m.mainClass) mainClass = m.mainClass;
    if (m.minecraftArguments) mcArgs = m.minecraftArguments;
    if (Array.isArray(m['+jvmArgs'])) jvmArgs.push(...m['+jvmArgs']);
    if (Array.isArray(m['+tweakers'])) tweakers.push(...m['+tweakers']);
    for (const lib of m.libraries || []) addLib(lib);
    if (m.mainJar) addLib(m.mainJar);
  }

  // Telecharge les bibliotheques et le client JAR
  let done = 0;
  const totalLibs = downloads.length;
  await pool(downloads, 8, async (d) => {
    await fsp.mkdir(path.dirname(d.dest), { recursive: true });
    await download(d.url, d.dest, d.sha1 ? { sha1: d.sha1 } : {});
    done++;
    if (onProgress && totalLibs) onProgress('Téléchargement du jeu…', done / totalLibs);
  });

  // Extrait les natives Windows/Linux/macOS
  for (const nj of nativeJars) {
    if (fs.existsSync(nj)) await extractNatives(nj, nativesDir).catch(() => {});
  }

  // Telecharge l'index et les assets (sons, textures...)
  let assetId = 'legacy';
  if (assetIndex && assetIndex.url) {
    assetId = assetIndex.id;
    const idxFile = path.join(assetsDir, 'indexes', `${assetId}.json`);
    if (!fs.existsSync(idxFile)) {
      await fsp.mkdir(path.dirname(idxFile), { recursive: true });
      await download(assetIndex.url, idxFile, {});
    }
    const idxData = JSON.parse(await fsp.readFile(idxFile, 'utf8'));
    const objs = Object.values(idxData.objects || {});
    const missingAssets = [];
    for (const o of objs) {
      const sub = o.hash.slice(0, 2);
      const dest = path.join(assetsDir, 'objects', sub, o.hash);
      if (!fs.existsSync(dest)) missingAssets.push({ url: `https://resources.download.minecraft.net/${sub}/${o.hash}`, dest, sha1: o.hash });
    }
    let aDone = 0;
    await pool(missingAssets, 16, async (a) => {
      await fsp.mkdir(path.dirname(a.dest), { recursive: true });
      await download(a.url, a.dest, { sha1: a.sha1 });
      aDone++;
      if (onProgress && missingAssets.length && aDone % 10 === 0) onProgress(`Ressources (${aDone}/${missingAssets.length})`, aDone / missingAssets.length);
    });
  }
  if (onProgress) onProgress(null, 0);

  const uuid = offlineUuid(pseudo).replace(/-/g, '');
  const sep = process.platform === 'win32' ? ';' : ':';
  const resolvedJvm = jvmArgs.map((a) => a
    .replace(/\$\{library_directory\}/g, libDir)
    .replace(/\$\{classpath_separator\}/g, sep)
    .replace(/\$\{version_name\}/g, inst.mc));

  const finalJvm = [
    `-Djava.library.path=${nativesDir}`,
    '-Xmx2048m',
    ...resolvedJvm,
    '-cp',
    cp.join(sep),
    mainClass,
  ];

  const vars = {
    auth_player_name: pseudo,
    version_name: inst.mc,
    game_directory: inst.gameDir,
    assets_root: assetsDir,
    assets_index_name: assetId,
    auth_uuid: uuid,
    auth_access_token: '0',
    user_type: 'legacy',
    version_type: 'release',
    user_properties: '{}',
  };
  const finalGame = buildGameArgs(mcArgs, vars, server, inst.mc);
  for (const t of tweakers) finalGame.push('--tweakClass', t);

  await fsp.mkdir(inst.gameDir, { recursive: true });
  const p = spawn(javaExe, [...finalJvm, ...finalGame], {
    cwd: inst.gameDir,
    detached: true,
    stdio: 'ignore',
  });
  if (onExit) p.on('exit', onExit);
  p.unref();
  return p;
}

module.exports = { ruleAllows, mavenPath, buildGameArgs, launchDirect };
