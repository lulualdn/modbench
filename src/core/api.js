'use strict';
const cached = new Map();
async function get(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { 'User-Agent': 'ModBench/1.0.0', Accept: 'application/json', ...opts.headers } });
  if (!res.ok) {
    const e = new Error(res.status === 429 ? 'Trop de requêtes, réessaie dans une minute' : `${new URL(url).hostname} a répondu ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}
const once = (url) => {
  if (!cached.has(url)) cached.set(url, get(url).catch((e) => { cached.delete(url); throw e; }));
  return cached.get(url);
};

// ---- Versions du jeu et chargeurs : meme source que MultiMC ----
const META = 'https://meta.multimc.org/v1';
const LOADERS = {
  fabric: 'net.fabricmc.fabric-loader', quilt: 'org.quiltmc.quilt-loader',
  forge: 'net.minecraftforge', neoforge: 'net.neoforged',
};
const gameVersions = async () => (await once(`${META}/net.minecraft/index.json`)).versions.map((v) => ({ version: v.version, type: v.type }));
const hasIntermediary = async (mc) => (await once(`${META}/net.fabricmc.intermediary/index.json`)).versions.some((v) => v.version === mc);
async function loaderVersions(loader, mc) {
  const { versions } = await once(`${META}/${LOADERS[loader]}/index.json`);
  if (loader === 'fabric' || loader === 'quilt') {
    if (!await hasIntermediary(mc)) return [];
    const stable = versions.filter((v) => !/beta|alpha|pre/i.test(v.version));
    return stable.map((v) => ({ version: v.version, recommended: !!v.recommended }));
  }
  return versions.filter((v) => (v.requires || []).some((r) => r.uid === 'net.minecraft' && r.equals === mc))
    .map((v) => ({ version: v.version, recommended: !!v.recommended }));
}

// ---- Modrinth ----
const MR = 'https://api.modrinth.com/v2';
const accepts = (loader) => (loader === 'quilt' ? ['quilt', 'fabric'] : loader ? [loader] : []);
async function mrSearch({ query, type, mc, loader, offset = 0 }) {
  const facets = [[`project_type:${type}`]];
  if (mc) facets.push([`versions:${mc}`]);
  if (type === 'mod' && loader) facets.push(accepts(loader).map((l) => `categories:${l}`));
  const q = new URLSearchParams({ query: query || '', limit: '20', offset: String(offset), index: query ? 'relevance' : 'downloads', facets: JSON.stringify(facets) });
  const r = await get(`${MR}/search?${q}`);
  return {
    total: r.total_hits,
    hits: r.hits.map((h) => ({ source: 'modrinth', id: h.project_id, title: h.title, author: h.author, description: h.description, icon: h.icon_url, downloads: h.downloads, url: `https://modrinth.com/${type}/${h.slug}`, type })),
  };
}
async function mrVersion(project, { type, mc, loader }) {
  const q = new URLSearchParams();
  if (mc) q.set('game_versions', JSON.stringify([mc]));
  if (type === 'mod' && loader) q.set('loaders', JSON.stringify(accepts(loader)));
  if (type === 'datapack') q.set('loaders', '["datapack"]');
  const vs = await get(`${MR}/project/${encodeURIComponent(project)}/version?${q}`);
  return vs.find((v) => v.version_type === 'release') || vs[0] || null;
}
const mrFile = (v) => {
  const f = v.files.find((x) => x.primary) || v.files[0];
  return { url: f.url, name: f.filename, sha512: f.hashes.sha512, sha1: f.hashes.sha1, project: v.project_id, version: v.version_number };
};
/** Fichiers a installer : le projet demande puis ses dependances obligatoires absentes. */
async function mrResolve(project, target, installedProjects = new Set()) {
  const files = [];
  const missing = [];
  const seen = new Set();
  const visit = async (id, versionId, root) => {
    if (id && (seen.has(id) || (!root && installedProjects.has(id)))) return;
    let v = null;
    if (versionId) v = await get(`${MR}/version/${versionId}`);
    // une version epinglee peut viser un autre Minecraft : on reprend alors la bonne
    if (v && target.mc && !v.game_versions.includes(target.mc)) v = null;
    if (!v && id) v = await mrVersion(id, target);
    if (!v) { if (root) throw new Error('Aucune version compatible avec cette instance'); missing.push(id); return; }
    if (seen.has(v.project_id) || (!root && installedProjects.has(v.project_id))) return;
    if (id) seen.add(id);
    seen.add(v.project_id);
    files.push(mrFile(v));
    if (target.type !== 'mod') return;
    for (const d of v.dependencies || []) if (d.dependency_type === 'required' && (d.project_id || d.version_id)) await visit(d.project_id, d.version_id, false);
  };
  await visit(project, null, true);
  return { files, missing };
}
const post = (url, body) => get(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const mrVersions = async (ids) => {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...await get(`${MR}/versions?ids=${encodeURIComponent(JSON.stringify(ids.slice(i, i + 100)))}`));
  return out.map(mrFile);
};
const mrIdentify = (hashes) => (hashes.length ? post(`${MR}/version_files`, { hashes, algorithm: 'sha1' }) : {});
async function mrUpdates(hashes, { mc, loader }) {
  if (!hashes.length) return {};
  const r = await post(`${MR}/version_files/update`, { hashes, algorithm: 'sha1', loaders: accepts(loader), game_versions: [mc] });
  const out = {};
  for (const [h, v] of Object.entries(r)) if (!v.files.some((f) => f.hashes.sha1 === h)) out[h] = mrFile(v);
  return out;
}

// ---- CurseForge (API officielle, cle personnelle requise) ----
const CF = 'https://api.curseforge.com/v1';
const CF_CLASS = { mod: 6, resourcepack: 12, shader: 6552, datapack: 6945 };
const CF_LOADER = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const cfGet = (key, p) => get(`${CF}${p}`, { headers: { 'x-api-key': key } }).catch((e) => {
  throw e.status === 401 || e.status === 403 ? new Error('Clé API CurseForge refusée') : e;
});
async function cfSearch(key, { query, type, mc, loader, offset = 0 }) {
  const q = new URLSearchParams({ gameId: '432', classId: String(CF_CLASS[type]), searchFilter: query || '', sortField: '6', sortOrder: 'desc', pageSize: '20', index: String(offset) });
  if (mc) q.set('gameVersion', mc);
  if (type === 'mod' && loader && mc) q.set('modLoaderType', String(CF_LOADER[loader]));
  const r = await cfGet(key, `/mods/search?${q}`);
  return {
    total: r.pagination.totalCount,
    hits: r.data.map((m) => ({ source: 'curseforge', id: m.id, title: m.name, author: (m.authors[0] || {}).name || '', description: m.summary, icon: m.logo && m.logo.thumbnailUrl, downloads: m.downloadCount, url: m.links.websiteUrl, type })),
  };
}
const cfFile = (f) => ({ url: f.downloadUrl, name: f.fileName, sha1: (f.hashes.find((h) => h.algo === 1) || {}).value });
async function cfResolve(key, id, target, fileId) {
  const files = [];
  const blocked = [];
  const missing = [];
  const seen = new Set();
  const visit = async (mod, fid, root) => {
    if (seen.has(mod)) return;
    seen.add(mod);
    let f;
    if (fid) f = (await cfGet(key, `/mods/${mod}/files/${fid}`)).data;
    else {
      const q = new URLSearchParams({ pageSize: '50' });
      if (target.mc) q.set('gameVersion', target.mc);
      if (target.type === 'mod' && target.loader) q.set('modLoaderType', String(CF_LOADER[target.loader]));
      const fs = (await cfGet(key, `/mods/${mod}/files?${q}`)).data;
      f = fs.find((x) => x.releaseType === 1) || fs[0];
    }
    if (!f) { if (root) throw new Error('Aucune version compatible avec cette instance'); missing.push(mod); return; }
    // downloadUrl vide = l'auteur interdit le telechargement hors du site
    if (f.downloadUrl) files.push(cfFile(f));
    else blocked.push((await cfGet(key, `/mods/${mod}`)).data.links.websiteUrl + `/download/${f.id}`);
    for (const d of f.dependencies || []) if (d.relationType === 3) await visit(d.modId, null, false);
  };
  await visit(+id, fileId, true);
  return { files, blocked, missing };
}

async function news() {
  const base = 'https://launchercontent.mojang.com';
  const { entries } = await once(`${base}/v2/news.json`);
  const own = (u) => { try { const h = new URL(u).hostname; return h === 'minecraft.net' || h.endsWith('.minecraft.net'); } catch { return false; } };
  return entries.filter((e) => /java/i.test((e.newsType || []).join() + e.category) && e.playPageImage && own(e.readMoreLink)).slice(0, 6)
    .map((e) => ({ title: e.title, date: e.date, text: e.text, link: e.readMoreLink, image: base + e.playPageImage.url }));
}
module.exports = { news, gameVersions, loaderVersions, hasIntermediary, mrSearch, mrResolve, mrIdentify, mrVersions, mrUpdates, cfSearch, cfResolve };
