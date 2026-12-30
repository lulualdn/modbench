'use strict';
// Installe MultiMC et Java dans le dossier de l'app, sans droits administrateur.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zip = require('./zip');
const { download } = require('./installer');
const { findJavas, multimcRoot } = require('./instances');
const { javaFor } = require('./versions');

async function fetchZip(url, dir, opts) {
  const tmp = `${dir}.zip`;
  const part = `${dir}.tmp`;
  try {
    await download(url, tmp, opts);
    await fsp.rm(part, { recursive: true, force: true });
    await zip.extract(tmp, '', part);
    await fsp.rename(part, dir);
  } finally {
    await fsp.rm(tmp, { force: true });
    await fsp.rm(part, { recursive: true, force: true });
  }
}

async function ensureJava(settings, major, base, onProgress) {
  const have = () => findJavas(settings).find((j) => j.major === major);
  if (have()) return have().exe;
  const res = await fetch(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`);
  const pkg = res.ok && ((await res.json())[0] || {}).binary?.package;
  if (!pkg) throw new Error(`Java ${major} est indisponible au téléchargement`);
  await fetchZip(pkg.link, path.join(base, `dl-${major}`), { sha256: pkg.checksum, onProgress });
  // l'archive contient un seul dossier jdk-xx-jre
  const dl = path.join(base, `dl-${major}`);
  const [inner] = await fsp.readdir(dl);
  await fsp.rename(path.join(dl, inner), path.join(base, `jre-${major}`));
  await fsp.rm(dl, { recursive: true, force: true });
  if (!have()) throw new Error(`L'installation de Java ${major} a échoué`);
  return have().exe;
}

async function ensureMultimc(dir, java, onProgress) {
  if (!multimcRoot(dir)) await fetchZip('https://files.multimc.org/downloads/mmc-develop-win32.zip', dir, { onProgress });
  const root = multimcRoot(dir);
  if (!root) throw new Error('L\'installation de MultiMC a échoué');
  const cfg = path.join(root, 'multimc.cfg');
  // Reglages de depart, pour que l'assistant de MultiMC n'ait rien a demander
  if (!fs.existsSync(cfg)) await fsp.writeFile(cfg, `Language=fr\nJavaPath=${java.replace(/\\/g, '/')}\nLastHostname=${require('os').hostname()}\nShowConsole=false\n`);
  return root;
}

/** Pointe l'instance vers le bon Java si le sien manque. */
async function setJava(inst, exe) {
  const f = path.join(inst.dir, 'instance.cfg');
  const lines = (await fsp.readFile(f, 'utf8')).split(/\r?\n/);
  const cur = lines.find((l) => l.startsWith('JavaPath='));
  if (cur && lines.includes('OverrideJavaLocation=true') && fs.existsSync(cur.slice(9))) return;
  const keep = lines.filter((l) => l && !/^(JavaPath|OverrideJavaLocation)=/.test(l));
  await fsp.writeFile(f, [...keep, 'OverrideJavaLocation=true', `JavaPath=${exe.replace(/\\/g, '/')}`].join('\n') + '\n');
}
module.exports = { ensureJava, ensureMultimc, setJava, javaFor };
