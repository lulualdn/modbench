'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, session, safeStorage, Menu, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');
const api = require('./core/api');
const instances = require('./core/instances');
const installer = require('./core/installer');
const { inspect, mismatch } = require('./core/inspect');
const setup = require('./core/setup');
const share = require('./core/share');
const { listenLan } = require('./core/lan');
const account = require('./core/account');
const { SocialClient } = require('./core/social');
const crash = require('./core/crash');
const launch = require('./core/launch');
const { sharePage, socialApi, version } = require('../package.json');
const { FolderWatcher } = require('./core/watcher');

if (process.env.MODBENCH_DATA) app.setPath('userData', process.env.MODBENCH_DATA);
if (!app.requestSingleInstanceLock()) app.quit();

let win;
let settings;
const social = new SocialClient();
const settingsFile = () => path.join(app.getPath('userData'), 'reglages.json');
const staging = () => path.join(app.getPath('userData'), 'telechargements');
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
const toast = (text, tone = 'ok') => send('toast', { text, tone });

const defaultProfile = () => ({
  id: null,
  secretEnc: null,
  secretPlain: null,
  friendCode: null,
  pseudo: '',
  skinType: 'gallery',
  skinId: 'steve',
  skinModel: 'classic',
  skinData: null,
  useMsName: false,
  useMsSkin: false,
});

function readSecret() {
  const p = settings.profile || {};
  if (p.secretEnc) {
    try { return safeStorage.decryptString(Buffer.from(p.secretEnc, 'base64')); } catch { return null; }
  }
  return p.secretPlain || null;
}

function storeSecret(secret) {
  if (!secret) { settings.profile.secretEnc = null; settings.profile.secretPlain = null; return; }
  if (safeStorage.isEncryptionAvailable()) {
    settings.profile.secretEnc = safeStorage.encryptString(secret).toString('base64');
    settings.profile.secretPlain = null;
  } else {
    settings.profile.secretPlain = secret;
    settings.profile.secretEnc = null;
  }
}

const effectiveApiUrl = () => (process.env.MODBENCH_API || settings.socialApi || socialApi || '').replace(/\/+$/, '');

function loadSettings() {
  const home = app.getPath('home');
  const cf = path.join(home, 'curseforge', 'minecraft', 'Instances');
  settings = {
    multimc: null, curseforge: fs.existsSync(cf) ? cf : null, watch: app.getPath('downloads'),
    auto: true, trashOriginal: false, active: null, links: {}, cfKey: null, playerName: '',
    socialApi: '', profile: defaultProfile(),
  };
  try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch { /* premier lancement */ }
  settings.profile = { ...defaultProfile(), ...(settings.profile || {}) };
  if (!settings.profile.pseudo && settings.playerName) settings.profile.pseudo = settings.playerName;
  if (!instances.multimcRoot(settings.multimc)) settings.multimc = instances.detectMultimc(home) || path.join(app.getPath('userData'), 'MultiMC');
  settings.javaDir = path.join(app.getPath('userData'), 'java');
  social.configure({ apiUrl: effectiveApiUrl(), id: settings.profile.id, secret: readSecret() });
}
function save() {
  const f = settingsFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${f}.tmp`, f);
}
const cfKey = () => {
  if (!settings.cfKey) return null;
  try { return safeStorage.decryptString(Buffer.from(settings.cfKey, 'base64')); } catch { return null; }
};
const all = () => instances.list(settings);
const find = (id) => all().find((i) => i.id === id);
const need = (id) => { const i = find(id); if (!i) throw new Error('Cette instance n\'existe plus'); return i; };
const discard = (f) => shell.trashItem(f);

// ---- File d'installation : un fichier a la fois ----
const inbox = [];
let nextId = 1;
let chain = Promise.resolve();
const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
const pushInbox = () => send('inbox', inbox.map(({ info, ...x }) => x));
const isStaged = (f) => path.dirname(f) === staging();

/** Fichier arrive d'un site, du dossier Telechargements, d'un profil lie ou par glisser-deposer. */
async function receive(file, origin, targetId = settings.active) {
  const item = { id: nextId++, file, name: path.basename(file), origin, time: Date.now(), status: 'working', target: targetId, note: '' };
  let info;
  try { info = await inspect(file); }
  catch { info = { kind: 'unknown', name: item.name, loaders: [], ranges: {}, broken: true }; }
  // Dans Telechargements, tout ce qui n'est pas du contenu Minecraft est ignore sans bruit
  if (origin === 'watch' && ['unknown', 'installer'].includes(info.kind)) return;
  Object.assign(item, { info, kind: info.kind, title: info.name, version: info.version });
  inbox.unshift(item);
  inbox.length = Math.min(inbox.length, 80);
  const inst = targetId && find(targetId);
  if (info.broken) hold(item, 'Fichier illisible ou incomplet', 'error');
  else if (info.kind === 'mrpack') hold(item, 'Modpack : crée une nouvelle instance MultiMC');
  else if (info.kind === 'cfpack') hold(item, 'Modpack CurseForge : ouvre-le avec CurseForge, puis copie le profil vers MultiMC', 'info');
  else if (!inst) hold(item, 'Aucune instance choisie');
  else {
    const why = mismatch(info, inst);
    if (why) hold(item, why);
    else if (!settings.auto && origin === 'watch') hold(item, 'Prêt à installer');
    else await finish(item, inst);
  }
  pushInbox();
}
function hold(item, note, status = 'held') {
  Object.assign(item, { note, status });
  toast(`${item.title} : ${note}`, status === 'error' ? 'error' : 'warn');
}
async function finish(item, inst) {
  try {
    const r = await queue(() => installer.place(item.file, inst, { info: item.info, discard }));
    Object.assign(item, {
      status: 'done', target: inst.id,
      note: r.already ? 'Déjà présent' : `${r.folder}${r.replaced.length ? ` · remplace ${r.replaced.join(', ')}` : ''}`,
    });
    if (isStaged(item.file)) await fs.promises.rm(item.file, { force: true });
    else if (item.origin === 'watch' && settings.trashOriginal) await discard(item.file).catch(() => {});
    toast(r.already ? `${item.title} est déjà dans ${inst.name}` : `${item.title} → ${inst.name} / ${r.folder}`);
    send('changed');
  } catch (e) { hold(item, e.message, 'error'); }
}

// ---- Surveillance ----
let watchers = [];
let activeWatch = [];
function restartWatchers() {
  watchers.forEach((w) => w.close());
  watchers = [];
  if (settings.watch) watchers.push(new FolderWatcher(settings.watch, (f) => receive(f, 'watch')));
  const list = all();
  for (const [cf, mmc] of Object.entries(settings.links)) {
    const src = list.find((i) => i.id === cf);
    if (!src || !list.some((i) => i.id === mmc)) continue;
    for (const d of ['mods', 'resourcepacks', 'shaderpacks']) {
      const dir = path.join(src.gameDir, d);
      if (fs.existsSync(dir)) watchers.push(new FolderWatcher(dir, (f) => receive(f, 'link', mmc)));
    }
  }
  watchActive();
}
function watchActive() {
  activeWatch.forEach((w) => w.close());
  activeWatch = [];
  const inst = settings.active && find(settings.active);
  if (!inst) return;
  let t;
  for (const d of ['mods', 'resourcepacks', 'shaderpacks', 'datapacks', 'saves']) {
    try {
      const w = fs.watch(path.join(inst.gameDir, d), () => { clearTimeout(t); t = setTimeout(() => send('changed'), 500); });
      w.on('error', () => w.close());
      activeWatch.push(w);
    } catch { /* dossier pas encore cree */ }
  }
}

// ---- Navigateur integre ----
const SITES = ['curseforge.com', 'forgecdn.net', 'modrinth.com', 'planetminecraft.com', 'github.com', 'optifine.net'];
const known = (url) => {
  try { const u = new URL(url); return u.protocol === 'https:' && SITES.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`)); } catch { return false; }
};
function setupWeb() {
  const ses = session.fromPartition('persist:web');
  ses.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (event, item) => {
    const name = installer.safeName(item.getFilename());
    if (!/\.(jar|zip|mrpack)$/i.test(name)) {
      event.preventDefault();
      toast(`${name} bloqué : seuls les .jar, .zip et .mrpack sont acceptés`, 'warn');
      return;
    }
    fs.mkdirSync(staging(), { recursive: true });
    let dest = path.join(staging(), name);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(staging(), `${i}-${name}`);
    item.setSavePath(dest);
    const target = settings.active;
    item.on('updated', () => send('progress', { name, value: item.getTotalBytes() ? item.getReceivedBytes() / item.getTotalBytes() : 0 }));
    item.once('done', (_e, state) => {
      send('progress', null);
      if (state === 'completed') receive(dest, 'site', target);
      else toast(`Téléchargement de ${name} interrompu`, 'error');
    });
  });
}
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (event, prefs, params) => {
    delete prefs.preload;
    Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true });
    if (params.partition !== 'persist:web' || !/^https:/.test(params.src)) event.preventDefault();
  });
  if (wc.getType() !== 'webview') return;
  wc.setWindowOpenHandler(({ url }) => {
    if (known(url)) wc.loadURL(url).catch(() => {});
    else toast('Fenêtre publicitaire ou externe bloquée', 'warn');
    return { action: 'deny' };
  });
  wc.on('will-frame-navigate', (e) => {
    if (/^https?:/.test(e.url) || e.url === 'about:blank') return;
    e.preventDefault();
    const m = e.url.match(/^curseforge:\/\/install\/?\?(.*)$/i);
    if (m && known(wc.getURL())) curseforgeButton(e.url, new URLSearchParams(m[1]));
  });
});
/** Bouton « Install » du site CurseForge. */
async function curseforgeButton(url, q) {
  const id = q.get('addonId');
  const fileId = q.get('fileId');
  const inst = settings.active && find(settings.active);
  if (cfKey() && inst && /^\d+$/.test(id) && /^\d+$/.test(fileId || '')) {
    try { await installRemote({ source: 'curseforge', id, fileId, type: 'mod' }); } catch (e) { toast(e.message, 'error'); }
    return;
  }
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Ouvrir CurseForge', 'Annuler'], cancelId: 1,
    message: 'Installer avec l\'app CurseForge ?',
    detail: 'CurseForge ajoutera le mod à un de ses profils. Pour l\'installer directement ici, utilise plutôt le bouton Download de la page.',
  });
  if (r.response === 0) shell.openExternal(url).catch(() => toast('L\'app CurseForge n\'a pas répondu', 'error'));
}

// ---- Installation depuis les catalogues ----
async function fetchInto(files, inst) {
  fs.mkdirSync(staging(), { recursive: true });
  for (const f of files) {
    const tmp = path.join(staging(), `${Date.now()}-${installer.safeName(f.name)}`);
    try {
      await installer.download(f.url, tmp, { ...f, onProgress: (value) => send('progress', { name: f.name, value }) });
      await queue(() => installer.place(tmp, inst, { name: f.name, info: f.info, discard }));
    } finally {
      send('progress', null);
      await fs.promises.rm(tmp, { force: true });
    }
  }
}
const KIND = { mod: null, resourcepack: 'resourcepack', shader: 'shaderpack', datapack: 'datapack' };
async function installRemote({ source, id, fileId, type, title }) {
  if (type === 'modpack') {
    const { files: [f] } = await api.mrResolve(id, { type });
    fs.mkdirSync(staging(), { recursive: true });
    const tmp = path.join(staging(), installer.safeName(f.name));
    try {
      await installer.download(f.url, tmp, { ...f, onProgress: (value) => send('progress', { name: f.name, value }) });
      return { created: await importPack(tmp) };
    } finally { send('progress', null); await fs.promises.rm(tmp, { force: true }); }
  }
  const inst = need(settings.active);
  if (type === 'mod' && !inst.loader) throw new Error(`« ${inst.name} » n'a pas de chargeur de mods`);
  // resourcepacks et shaders ne dependent pas du chargeur
  const target = { type, mc: type === 'shader' ? null : inst.mc, loader: inst.loader };
  let r;
  if (source === 'curseforge') r = await api.cfResolve(cfKey(), id, target, fileId);
  else {
    const have = new Set();
    if (type === 'mod') {
      const mods = (await instances.content(inst)).filter((c) => c.folder === 'mod');
      const found = await api.mrIdentify(await Promise.all(mods.map((m) => installer.hash(m.path))));
      for (const v of Object.values(found)) have.add(v.project_id);
    }
    r = await api.mrResolve(id, target, have);
  }
  const kind = KIND[type];
  await fetchInto(kind ? r.files.map((f) => ({ ...f, info: { kind, loaders: [], ranges: {} } })) : r.files, inst);
  send('changed');
  const extra = r.files.length - 1;
  if (r.files.length) toast(`${title || r.files[0].name} → ${inst.name}${extra > 0 ? ` (+ ${extra} dépendance${extra > 1 ? 's' : ''})` : ''}`);
  if (r.missing.length) toast(`${r.missing.length} dépendance(s) sans version compatible`, 'warn');
  if (r.blocked && r.blocked.length) toast('L\'auteur impose le téléchargement sur le site : la page s\'ouvre', 'warn');
  return { blocked: r.blocked || [] };
}
const bar = (name) => (value) => send('progress', { name, value });
let preparing = null;
/** Installe MultiMC (et le Java dont il a besoin) si besoin ; les appels simultanes partagent le meme travail. */
function prepare() {
  if (instances.multimcRoot(settings.multimc)) return Promise.resolve();
  preparing = preparing || (async () => {
    try {
      const java = await setup.ensureJava(settings, 21, settings.javaDir, bar('Installation de Java 21'));
      await setup.ensureMultimc(settings.multimc, java, bar('Installation de MultiMC'));
      restartWatchers();
    } finally { send('progress', null); preparing = null; send('state'); }
  })();
  return preparing;
}
/** Nom des comptes Microsoft connectes dans MultiMC ; aucun jeton n'est lu ailleurs ni conserve. */
function accounts() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(instances.multimcRoot(settings.multimc), 'accounts.json'), 'utf8'));
    return j.accounts
      .filter((a) => a.type !== 'Offline' && a.profile && a.profile.name)
      .map((a) => ({ name: a.profile.name, uuid: a.profile.id || null, active: !!a.active }));
  } catch { return []; }
}
function activeMsAccount() {
  const list = accounts();
  return list.find((a) => a.active) || list[0] || null;
}
function effectivePseudo() {
  const ms = activeMsAccount();
  if (settings.profile.useMsName && ms) return ms.name;
  return settings.profile.pseudo || 'Joueur';
}
let crashTimer = null;
function stopCrashWatch() {
  if (crashTimer) { clearInterval(crashTimer); crashTimer = null; }
}
function reportCrash(inst, launchTime, exitCode = null) {
  const found = crash.inspectGameCrash(inst.gameDir, launchTime);
  if (!found && (exitCode === null || exitCode === 0)) return false;
  stopCrashWatch();
  const latestLog = found ? found.latestLog : crash.tailLines(path.join(inst.gameDir, 'logs', 'latest.log'), 250);
  send('crash', {
    instanceId: inst.id,
    instanceName: inst.name,
    mc: inst.mc,
    loader: inst.loader,
    crashFile: found ? found.crashFile : null,
    crashReport: found ? found.crashReport : '',
    latestLog,
    summary: found ? found.summary : crash.diagnoseCrash(latestLog || `Code de sortie : ${exitCode}`),
    exitCode,
  });
  return true;
}
function watchCrash(inst, launchTime) {
  stopCrashWatch();
  const deadline = launchTime + 15 * 60e3;
  crashTimer = setInterval(() => {
    if (Date.now() > deadline) return stopCrashWatch();
    reportCrash(inst, launchTime);
  }, 2500);
  crashTimer.unref();
}
function startMultimc(args, onExit) {
  const root = instances.multimcRoot(settings.multimc);
  const p = spawn(path.join(root, 'MultiMC.exe'), args, { cwd: root, detached: true, stdio: 'ignore' });
  p.on('error', (e) => toast(`MultiMC ne démarre pas : ${e.message}`, 'error'));
  if (onExit) p.on('exit', onExit);
  p.unref();
}
let lastLaunchAt = 0;
async function play(id, server) {
  const i = need(id);
  if (i.source === 'curseforge') throw new Error('Copie d\'abord ce profil vers MultiMC');
  if (server && !share.SERVER.test(server)) throw new Error('Adresse de serveur invalide');
  let javaExe;
  try {
    javaExe = await setup.ensureJava(settings, setup.javaFor(i.mc) || 21, settings.javaDir, bar('Installation de Java'));
    await setup.setJava(i, javaExe);
  } finally { send('progress', null); }
  const ms = activeMsAccount();
  const useMs = !!(settings.profile.useMsName && ms);
  const pseudo = effectivePseudo();
  if (effectiveApiUrl()) account.syncSkinConfig(i.gameDir, effectiveApiUrl());
  const launchTime = Date.now();
  const onExit = (code) => {
    if (code && code !== 0) setTimeout(() => reportCrash(i, launchTime, code), 500);
  };
  if (useMs) {
    const args = ['--launch', i.folder];
    if (server) args.push('--server', server);
    startMultimc(args, onExit);
  } else {
    await launch.launchDirect({
      root: instances.multimcRoot(settings.multimc) || settings.multimc,
      inst: i,
      javaExe,
      pseudo,
      server,
      onProgress: (name, value) => send('progress', name ? { name, value } : null),
      onExit,
    });
  }
  watchCrash(i, launchTime);
  lastLaunchAt = launchTime;
  sendPresence().catch(() => {});
  toast(`Minecraft démarre (${pseudo})…`);
}

function skinPayloadForServer(p) {
  const ms = activeMsAccount();
  const gallery = account.GALLERY_SKINS.find((g) => g.id === p.skinId) || account.GALLERY_SKINS[0];
  let skinType = p.skinType;
  let skinData;
  let skinModel = p.skinModel || 'classic';
  if (p.useMsSkin && ms) {
    skinType = 'microsoft';
  } else if (p.skinType === 'custom' && p.skinData) {
    skinType = 'custom';
    skinData = p.skinData;
  } else {
    // Upload le PNG genere de la galerie pour que CustomSkinLoader l'affiche en jeu
    skinType = 'custom';
    skinData = account.renderGallerySkinPng(gallery.id).toString('base64');
    skinModel = gallery.model;
  }
  return {
    pseudo: p.pseudo || 'Joueur',
    skinType,
    skinId: p.skinId || 'steve',
    skinModel,
    ...(skinData ? { skinData } : {}),
    msName: ms ? ms.name : null,
    msUuid: ms ? ms.uuid : null,
    useMsName: !!p.useMsName,
    useMsSkin: !!p.useMsSkin,
  };
}

let registering = null;
let registerCooldownUntil = 0;
async function ensureSocialRegistered() {
  if (!effectiveApiUrl()) return false;
  if (social.ready) return true;
  if (Date.now() < registerCooldownUntil) return false;
  registering = registering || (async () => {
    try {
      const pseudo = account.PSEUDO_RE.test(settings.profile.pseudo) ? settings.profile.pseudo : `Joueur_${Math.floor(1000 + Math.random() * 9000)}`;
      const res = await social.register(pseudo);
      settings.profile.id = res.profile.id;
      settings.profile.friendCode = res.profile.friendCode;
      if (!settings.profile.pseudo) settings.profile.pseudo = res.profile.pseudo;
      storeSecret(res.secret);
      social.configure({ apiUrl: effectiveApiUrl(), id: res.profile.id, secret: res.secret });
      await social.updateProfile(skinPayloadForServer(settings.profile)).catch(() => {});
      save();
      send('state');
      return true;
    } catch (e) {
      if (/429|limite|trop/i.test(e.message)) registerCooldownUntil = Date.now() + 65_000;
      throw e;
    } finally { registering = null; }
  })();
  return registering;
}

async function sendPresence() {
  if (!effectiveApiUrl()) return;
  if (!social.ready) await ensureSocialRegistered().catch(() => {});
  if (!social.ready) return;
  const inst = settings.active && find(settings.active);
  const addr = onlineAddress();
  const playing = Date.now() - lastLaunchAt < 3 * 3600e3;
  const status = addr ? 'hosting' : (playing ? 'playing' : 'online');
  await social.presence({
    status,
    instanceName: inst ? inst.name : null,
    mcVersion: inst ? inst.mc : null,
    loader: inst ? inst.loader : null,
    e4mcAddress: addr || null,
    packShare: null,
  });
}

// ---- Partage ----
async function exportPack(id, server) {
  const inst = need(id);
  const items = (await instances.content(inst)).filter((c) => c.enabled && c.folder !== 'datapack');
  const hashes = await Promise.all(items.map((m) => installer.hash(m.path)));
  const found = await api.mrIdentify(hashes);
  const p = { name: inst.name, mc: inst.mc, loader: inst.loader, loaderVersion: inst.loaderVersion, mods: [], resourcepacks: [], shaderpacks: [], missing: [], server };
  items.forEach((m, n) => (found[hashes[n]] ? p[`${m.folder === 'mod' ? 'mod' : m.folder}s`].push(found[hashes[n]].id) : p.missing.push(m.name)));
  return share.check(p);
}
const linkOf = (p) => (sharePage ? `${sharePage}#` : 'modbench://') + share.encode(p);
async function importShared(p) {
  await prepare();
  const id = await createInstance(p);
  const inst = need(id);
  try {
    for (const [key, kind] of [['mods', null], ['resourcepacks', 'resourcepack'], ['shaderpacks', 'shaderpack']]) {
      const files = await api.mrVersions(p[key]);
      if (files.length < new Set(p[key]).size) toast('Certains éléments n\'existent plus sur Modrinth', 'warn');
      await fetchInto(kind ? files.map((f) => ({ ...f, info: { kind, loaders: [], ranges: {} } })) : files, inst);
    }
  } catch (e) { await discard(inst.dir).catch(() => {}); throw e; }
  activate(id);
  toast(`${p.name} est prêt`);
  return id;
}
/** Lien modbench:// ou fichier .modbench recu au demarrage ou pendant l'execution. */
let incoming = null;
function openArg(argv) {
  const a = argv.slice(1).find((x) => /^modbench:/i.test(x) || /\.modbench$/i.test(x));
  if (!a) return;
  try {
    incoming = /^modbench:/i.test(a) ? share.decode(a) : readShare(a);
    send('shared');
  } catch (e) { toast(e.message, 'error'); }
}
function readShare(f) {
  if (fs.statSync(f).size > 500000) throw new Error('Fichier de partage trop gros');
  return share.check(JSON.parse(fs.readFileSync(f, 'utf8')));
}

// ---- Multijoueur ----
let lan = [];
const E4MC = 'qANg5Jrr';
/** Adresse publique annoncee par e4mc dans le journal de la partie en cours. */
function onlineAddress() {
  const i = settings.active && find(settings.active);
  if (!i) return null;
  try {
    const f = path.join(i.gameDir, 'logs', 'latest.log');
    if (Date.now() - fs.statSync(f).mtimeMs > 6 * 3600e3) return null;
    const all = fs.readFileSync(f, 'utf8').match(/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.e4mc\.link/gi);
    return all ? all.pop() : null;
  } catch { return null; }
}

async function createInstance(spec) {
  await prepare();
  const hasIntermediary = ['fabric', 'quilt'].includes(spec.loader) && await api.hasIntermediary(spec.mc);
  const r = await instances.create(settings, { ...spec, hasIntermediary });
  return r.id;
}
async function importPack(file) {
  const p = await installer.readMrpack(file);
  const id = await createInstance({ name: p.idx.name, mc: p.mc, loader: p.loader, loaderVersion: p.loaderVersion });
  const inst = need(id);
  try {
    await installer.fillMrpack(file, p.idx, inst, (n, t) => send('progress', { name: `${p.idx.name} (${n}/${t})`, value: n / t }));
  } catch (e) {
    await discard(inst.dir).catch(() => {});
    throw e;
  } finally { send('progress', null); }
  activate(id);
  toast(`Modpack ${p.idx.name} installé`);
  return id;
}
function activate(id) { settings.active = id; save(); watchActive(); send('state'); }

// ---- Actions appelables par l'interface ----
const inInstance = (inst, file) => {
  const rel = path.relative(inst.gameDir, path.resolve(file));
  if (!/^((mods|resourcepacks|shaderpacks|datapacks|saves)[\\/][^\\/]+|saves[\\/][^\\/]+[\\/]datapacks[\\/][^\\/]+)$/.test(rel) || rel.split(/[\\/]/).includes('..')) throw new Error('Fichier hors de l\'instance');
  return path.resolve(file);
};
const handlers = {
  state() {
    const list = all();
    if (!list.some((i) => i.id === settings.active)) { settings.active = list[0] ? list[0].id : null; save(); watchActive(); }
    const p = settings.profile;
    return {
      instances: list, active: settings.active, version, accounts: accounts(), hasKey: !!cfKey(), multimcOk: !!instances.multimcRoot(settings.multimc),
      settings: { multimc: settings.multimc, curseforge: settings.curseforge, watch: settings.watch, auto: settings.auto, trashOriginal: settings.trashOriginal, links: settings.links, playerName: settings.playerName, socialApi: effectiveApiUrl() },
      profile: {
        id: p.id, friendCode: p.friendCode, pseudo: p.pseudo, effectivePseudo: effectivePseudo(),
        skinType: p.skinType, skinId: p.skinId, skinModel: p.skinModel, skinData: p.skinData,
        useMsName: !!p.useMsName, useMsSkin: !!p.useMsSkin,
      },
      gallery: account.GALLERY_SKINS,
      inbox: inbox.map(({ info, ...x }) => x),
    };
  },
  activate(id) { need(id); activate(id); },
  content: (id) => instances.content(need(id)),
  toggle: (id, file) => instances.toggle(inInstance(need(id), file)),
  async remove(id, file) { await discard(inInstance(need(id), file)); },
  worlds: (id) => instances.worlds(need(id)),
  async toWorld(id, file, world) {
    const inst = need(id);
    const src = inInstance(inst, file);
    const w = instances.worlds(inst).find((x) => x.name === world);
    if (!w) throw new Error('Cette map n\'existe plus');
    const dir = path.join(w.path, 'datapacks');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.copyFile(src, path.join(dir, path.basename(src).replace(/\.disabled$/i, '')));
    toast(`Ajouté à ${world}`);
  },
  openFolder(id, sub) {
    const i = need(id);
    if (['mods', 'datapacks', 'shaderpacks', 'resourcepacks', 'saves', 'logs', 'crash-reports'].includes(sub)) {
      const d = path.join(i.gameDir, sub);
      fs.mkdirSync(d, { recursive: true });
      return shell.openPath(d);
    } return shell.openPath(fs.existsSync(i.gameDir) ? i.gameDir : i.dir); },
  launch: (id, server) => play(id, server),
  openAccounts: async () => { await prepare(); startMultimc([]); },
  setName(v) {
    if (v && !account.PSEUDO_RE.test(v)) throw new Error('3 à 16 caractères : lettres, chiffres ou _');
    settings.playerName = v; settings.profile.pseudo = v; save(); send('state');
  },
  async saveProfile(patch) {
    const pseudo = String(patch.pseudo || '').trim();
    if (!account.PSEUDO_RE.test(pseudo)) throw new Error('Pseudo : 3 à 16 caractères (lettres, chiffres ou _)');
    const skinType = ['gallery', 'custom', 'microsoft'].includes(patch.skinType) ? patch.skinType : 'gallery';
    const skinId = String(patch.skinId || 'steve').slice(0, 40);
    const skinModel = ['classic', 'slim'].includes(patch.skinModel) ? patch.skinModel : 'classic';
    const skinData = skinType === 'custom' ? (patch.skinData || settings.profile.skinData) : null;
    if (skinType === 'custom' && !skinData) throw new Error('Importe un fichier PNG pour ton skin');
    Object.assign(settings.profile, {
      pseudo,
      skinType,
      skinId,
      skinModel,
      skinData,
      useMsName: !!patch.useMsName,
      useMsSkin: !!patch.useMsSkin,
    });
    settings.playerName = pseudo;
    save();
    if (effectiveApiUrl()) {
      await ensureSocialRegistered();
      await social.updateProfile(skinPayloadForServer(settings.profile));
    }
    send('state');
    toast('Profil enregistré');
  },
  async pickSkinPng() {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Skin Minecraft (PNG)', extensions: ['png'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return account.parseSkinPng(fs.readFileSync(r.filePaths[0]));
  },
  renderGallerySkin: (id) => account.renderGallerySkinPng(id).toString('base64'),
  async setSocialApi(url) {
    const clean = String(url || '').trim().replace(/\/+$/, '');
    if (clean && !/^https?:\/\//i.test(clean)) throw new Error('Adresse invalide (https://...)');
    settings.socialApi = clean;
    settings.profile.id = null;
    settings.profile.friendCode = null;
    storeSecret(null);
    social.configure({ apiUrl: effectiveApiUrl(), id: null, secret: null });
    save();
    if (effectiveApiUrl()) await ensureSocialRegistered();
    send('state');
  },
  async friends() {
    if (!effectiveApiUrl()) return { configured: false, friends: [], incoming: [], outgoing: [], invites: [] };
    await ensureSocialRegistered();
    const res = await social.friends();
    return { configured: true, ...res };
  },
  async addFriend(code) {
    await ensureSocialRegistered();
    const r = await social.requestFriend(code);
    toast(r.status === 'accepted' ? `${r.friend.displayName} ajouté à tes amis !` : `Demande envoyée à ${r.friend.displayName}`);
    return r;
  },
  async respondFriend(friendId, accept) {
    await ensureSocialRegistered();
    await social.respondFriend(friendId, accept);
    toast(accept ? 'Ami ajouté' : 'Demande refusée');
  },
  async removeFriend(friendId) {
    await ensureSocialRegistered();
    await social.removeFriend(friendId);
    toast('Ami retiré');
  },
  async inviteFriend(friendId, address) {
    await ensureSocialRegistered();
    const inst = settings.active && find(settings.active);
    let packShare = null;
    if (inst) {
      try { packShare = share.encode(await exportPack(inst.id, address)); } catch { /* optionnel */ }
    }
    await social.invite(friendId, { e4mcAddress: address, instanceName: inst ? inst.name : null, packShare });
    toast('Invitation envoyée');
  },
  async dismissInvite(id) {
    await ensureSocialRegistered();
    await social.dismissInvite(id);
  },
  multiplayer: () => ({ lan, online: onlineAddress() }),
  async enableOnline() {
    const r = await installRemote({ source: 'modrinth', id: E4MC, type: 'mod', title: 'Multijoueur' });
    return r;
  },
  async enableSkins() {
    const inst = need(settings.active);
    const r = await installRemote({ source: 'modrinth', id: 'customskinloader', type: 'mod', title: 'Skins virtuels' });
    if (effectiveApiUrl()) account.syncSkinConfig(inst.gameDir, effectiveApiUrl());
    return r;
  },
  async invite(address) { clipboard.writeText(linkOf(await exportPack(settings.active, address))); toast('Invitation copiée : colle-la à tes amis'); },
  async shareLink(id) {
    const p = await exportPack(id);
    clipboard.writeText(linkOf(p));
    return p;
  },
  async shareFile(id) {
    const p = await exportPack(id);
    const r = await dialog.showSaveDialog(win, { defaultPath: `${installer.safeName(p.name)}.modbench`, filters: [{ name: 'Modpack ModBench', extensions: ['modbench'] }] });
    if (!r.canceled) { fs.writeFileSync(r.filePath, JSON.stringify(p, null, 2)); toast('Fichier enregistré'); }
  },
  readLink: (text) => share.decode(text),
  incoming() { const p = incoming; incoming = null; return p; },
  importShared: (p) => importShared(share.check(p)),
  news: () => api.news(),
  gameVersions: () => api.gameVersions(),
  loaderVersions: (loader, mc) => api.loaderVersions(loader, mc),
  async create(spec) { const id = await createInstance(spec); activate(id); return id; },
  async copyProfile(id, { worlds, link }) {
    const src = need(id);
    const newId = await createInstance({ name: src.folder, mc: src.mc, loader: src.loader, loaderVersion: src.loaderVersion });
    const dst = need(newId);
    try { await instances.copyProfile(src, dst, worlds); }
    catch (e) { await discard(dst.dir).catch(() => {}); throw e; }
    if (link) settings.links[id] = newId;
    activate(newId);
    restartWatchers();
    return newId;
  },
  unlink(id) { delete settings.links[id]; save(); restartWatchers(); send('state'); },
  search(source, q) {
    if (source === 'curseforge') {
      const key = cfKey();
      if (!key) throw new Error('Clé API CurseForge absente');
      return api.cfSearch(key, q);
    }
    return api.mrSearch(q);
  },
  install: (hit) => installRemote(hit),
  async updates(id) {
    const inst = need(id);
    if (!inst.loader) return {};
    const mods = (await instances.content(inst)).filter((c) => c.folder === 'mod');
    const hashes = await Promise.all(mods.map((m) => installer.hash(m.path)));
    const up = await api.mrUpdates(hashes, inst);
    return Object.fromEntries(mods.map((m, i) => [m.path, up[hashes[i]]]).filter(([, v]) => v));
  },
  async update(id, updates) {
    const inst = need(id);
    for (const { path: old, file } of updates) {
      const from = inInstance(inst, old);
      await fetchInto([file], inst);
      // normalement deja remplace par place() ; utile si l'identifiant du mod a change
      if (path.basename(from) !== file.name && fs.existsSync(from)) await discard(from);
    }
    send('changed');
  },
  async resolve(itemId, action) {
    const item = inbox.find((i) => i.id === itemId);
    if (!item) return;
    if (action === 'dismiss') {
      inbox.splice(inbox.indexOf(item), 1);
      if (isStaged(item.file)) await fs.promises.rm(item.file, { force: true });
    } else if (item.kind === 'mrpack') {
      try { item.target = await importPack(item.file); Object.assign(item, { status: 'done', note: 'Instance créée' }); if (isStaged(item.file)) await fs.promises.rm(item.file, { force: true }); }
      catch (e) { hold(item, e.message, 'error'); }
    } else await finish(item, need(settings.active));
    pushInbox();
  },
  async drop(files) { for (const f of files) if (/\.modbench$/i.test(f)) { incoming = readShare(f); send('shared'); } else if (/\.(jar|zip|mrpack)$/i.test(f)) await receive(f, 'drop'); else toast(`${path.basename(f)} ignoré : format non pris en charge`, 'warn'); },
  async pickFiles() {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Mods et packs', extensions: ['jar', 'zip', 'mrpack', 'modbench'] }] });
    await handlers.drop(r.filePaths);
  },
  async pickFolder(key) {
    if (!['multimc', 'curseforge', 'watch'].includes(key)) return;
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], defaultPath: settings[key] || undefined });
    if (r.canceled) return;
    const dir = r.filePaths[0];
    if (key === 'multimc' && !instances.multimcRoot(dir)) throw new Error('MultiMC.exe est introuvable dans ce dossier');
    settings[key] = dir;
    save(); restartWatchers(); send('state');
  },
  set(key, value) {
    if (!['auto', 'trashOriginal'].includes(key)) return;
    settings[key] = !!value; save();
  },
  setKey(value) {
    if (value && !safeStorage.isEncryptionAvailable()) throw new Error('Chiffrement Windows indisponible : clé non enregistrée');
    settings.cfKey = value ? safeStorage.encryptString(value.trim()).toString('base64') : null;
    save(); send('state');
  },
  openExternal(url) { if (/^https:\/\//.test(url)) return shell.openExternal(url); },
};

const page = path.join(__dirname, 'ui', 'index.html');
ipcMain.handle('call', async (event, name, args) => {
  if (event.senderFrame.url.split('#')[0] !== pathToFileURL(page).href || !Object.hasOwn(handlers, name)) return { error: 'Appel refusé' };
  try { return { value: await handlers[name](...args) }; }
  catch (e) { return { error: e.message }; }
});

app.whenReady().then(() => {
  loadSettings();
  Menu.setApplicationMenu(null);
  setupWeb();
  win = new BrowserWindow({
    width: 1282, height: 790, minWidth: 900, minHeight: 600, title: 'ModBench', backgroundColor: '#1e1e1e', icon: path.join(__dirname, 'ui', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, webviewTag: true },
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(page);
  win.on('focus', () => send('state'));
  restartWatchers();
  listenLan((w) => { lan = w; send('lan', w); });
  if (app.isPackaged && !process.env.MODBENCH_DATA) app.setAsDefaultProtocolClient('modbench');
  openArg(process.argv);
  prepare().catch((e) => toast(`Installation de MultiMC impossible : ${e.message}`, 'error'));
  setInterval(() => { sendPresence().catch(() => {}); }, 25000).unref();
  sendPresence().catch(() => {});
});
app.on('second-instance', (_e, argv) => { openArg(argv); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
