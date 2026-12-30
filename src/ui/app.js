'use strict';
const $ = (s) => document.querySelector(s);
const LOADER = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
const KINDS = { mod: 'Mod', resourcepack: 'Pack de ressources', shaderpack: 'Shader', datapack: 'Datapack', world: 'Map', mrpack: 'Modpack', cfpack: 'Modpack CurseForge', installer: 'Installeur', unknown: 'Fichier' };
const TYPES = { mod: 'Mods', resourcepack: 'Packs de ressources', shader: 'Shaders', datapack: 'Datapacks', modpack: 'Modpacks' };
const SITES = { CurseForge: 'https://www.curseforge.com/minecraft', 'Planet Minecraft': 'https://www.planetminecraft.com/mods/', OptiFine: 'https://optifine.net/downloads', GitHub: 'https://github.com/search?q=minecraft+mod&type=repositories' };

let S = { accounts: [], instances: [], inbox: [], settings: {} };
let tab = 'home';
let updates = {};
let drawing = 0;
let shown = '';
const find = { source: 'modrinth', type: 'mod', query: '', hits: [], total: 0, key: '' };

// Tout le texte passe par textContent : rien de ce que renvoie un site n'est interprete
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}
const btn = (text, onclick, className = '') => h('button', { type: 'button', className, onclick }, text);
function toast(text, tone = 'ok') {
  const t = h('div', { className: `toast ${tone}` }, text);
  $('#toasts').append(t);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
  setTimeout(() => t.remove(), tone === 'ok' ? 4500 : 8000);
}
async function call(...a) {
  try { return await bench.call(...a); } catch (e) { toast(e.message, 'error'); throw e; }
}
const quiet = (p) => p.catch(() => {});
const busy = (fn) => async (ev) => {
  const b = ev.currentTarget;
  b.disabled = true;
  try { await fn(ev); } catch { /* deja affiche */ } finally { b.disabled = false; }
};
const active = () => S.instances.find((i) => i.id === S.active);
const describe = (i) => `${i.mc}${i.loader ? ` · ${LOADER[i.loader]} ${i.loaderVersion}` : ' · sans mods'}`;
const num = (n) => new Intl.NumberFormat('fr', { notation: 'compact' }).format(n);

const picture = (src) => {
  if (!src) return h('div', { className: 'ph' });
  const i = h('img', { src, alt: '', loading: 'lazy' });
  i.onerror = () => i.replaceWith(h('div', { className: 'ph' }));
  return i;
};
const empty = (title, text, ...acts) => h('div', { className: 'empty' }, h('h2', {}, title), h('p', {}, text), h('div', { className: 'bar' }, ...acts));

// ---- Cadre ----
const PAL = { g: '#6fa84f', G: '#8cc86a', d: '#7a5638', D: '#5b4027', w: '#f3f7f7', k: '#1c1c1c', b: '#4f86c6', y: '#f0c64a', s: '#9a9a9a', S: '#5c5c5c', o: '#e08a2e' };
const ART = {
  mods: ['..SSSS..', '.SssssS.', 'SswwwwsS', 'SswkkwsS', 'SswkkwsS', 'SswwwwsS', '.SssssS.', '..SSSS..'],
  web: ['..bbbb..', '.bGGbbb.', 'bGGGbbGb', 'bGGbbGGG', 'bbGbbGGG', 'bbbGbbGb', '.bGGGbb.', '..bGbb..'],
  inbox: ['...gg...', '...gg...', '.gggggg.', '..gggg..', 'D..gg..D', 'Dd....dD', 'DddddddD', 'DDDDDDDD'],
  multi: ['.yy..bb.', '.yy..bb.', '........', 'yyyybbbb', 'yyyybbbb', 'yyyybbbb', '.yy..bb.', '.yy..bb.'],
  settings: ['.s..s..s', '.s..s..s', 'www.s..s', '.s..s.ww', '.s.www.s', '.s..s..s', '.s..s..s', '.s..s..s'],
  face: ['DDDDDDDD', 'DDDDDDDD', 'DooooooD', 'oooooooo', 'owkookwo', 'oooDDooo', 'ooDooDoo', 'ooDDDDoo'],
};
function art(name) {
  const c = h('canvas', { className: 'art', width: 8, height: 8, ariaHidden: 'true' });
  const g = c.getContext('2d');
  ART[name].forEach((row, y) => [...row].forEach((k, x) => { if (PAL[k]) { g.fillStyle = PAL[k]; g.fillRect(x, y, 1, 1); } }));
  return c;
}
/** Bloc d'herbe en perspective, dessine pixel par pixel. */
function cube() {
  const c = h('canvas', { className: 'cube', width: 32, height: 34, ariaHidden: 'true' });
  const g = c.getContext('2d');
  const hue = 100;
  const noise = (a, b) => ((a * 7 + b * 13 + a * b * 5) % 5) * 3;
  for (let x = 0; x < 32; x += 2) {
    const slope = x < 16 ? x / 2 : (30 - x) / 2;
    for (let y = 8 - slope; y < 8 + slope + 1; y++) { g.fillStyle = `hsl(${hue} 45% ${40 + noise(x >> 1, y >> 1)}%)`; g.fillRect(x, y, 2, 1); }
    const top = 9 + slope;
    for (let y = 0; y < 16; y += 2) {
      const n = noise(x >> 1, y);
      const grass = y < 3 + (x % 6 ? 0 : 2);
      const dark = x < 16 ? 0 : -9;
      g.fillStyle = grass ? `hsl(${hue} 45% ${34 + n / 2 + dark}%)` : `hsl(25 34% ${30 + n / 2 + dark}%)`;
      g.fillRect(x, top + y, 2, 2);
    }
  }
  return c;
}
const account = () => S.accounts.find((a) => a.active) || S.accounts[0];
const playerLabel = () => S.settings.playerName || (account() ? account().name : '');
const JAVA_TABS = { home: 'Jouer', installs: 'Installations', installed: 'Contenu', browse: 'Parcourir', multi: 'Multijoueur' };
const go = (id) => () => { tab = id; draw(); };
function drawSide() {
  $('#account').replaceChildren(art('face'), h('span', {}, h('b', {}, playerLabel() || 'Se connecter'), h('small', {}, S.settings.playerName ? 'Hors ligne' : 'Compte Microsoft')), h('i', { className: 'chev' }));
  const waiting = S.inbox.filter((x) => x.status === 'held' || x.status === 'error').length;
  const row = (id, icon, top, label, on) => h('button', { className: 'side-row', 'aria-current': String(on), onclick: go(id) }, icon,
    h('span', {}, top ? h('small', {}, top) : null, h('b', {}, label)), id === 'inbox' && waiting ? h('span', { className: 'count' }, String(waiting)) : null);
  $('#side').replaceChildren(
    row('home', cube(), 'Minecraft :', 'Java Edition', tab in JAVA_TABS),
    row('web', art('web'), '', 'Sites web', tab === 'web'),
    row('inbox', art('inbox'), '', 'Fichiers détectés', tab === 'inbox'));
  $('#side-end').replaceChildren(row('settings', art('settings'), '', 'Réglages', tab === 'settings'), h('div', { className: 'ver' }, `v.${S.version || ''}`));
}
async function choose(id) {
  updates = {};
  if (id !== S.active) await quiet(call('activate', id));
  await refresh();
}
const picker = (i) => h('select', { ariaLabel: 'Installation', onchange: (e) => choose(e.target.value) }, S.instances.map((x) => h('option', { value: x.id, selected: x.id === i.id }, `${x.name} (${x.mc})`)));
function drawHead() {
  const i = active();
  const java = tab in JAVA_TABS;
  $('#head').replaceChildren(h('div', { className: 'edition' }, java ? 'Minecraft : Java Edition' : { web: 'Sites web', inbox: 'Fichiers détectés', settings: 'Réglages' }[tab]),
    ...(i && tab !== 'settings' ? [h('div', { className: 'quick' }, tab === 'home' || tab === 'installs' ? null : picker(i),
      i.source === 'multimc' ? [h('span', {}, 'Jeu rapide'), h('button', { type: 'button', className: 'quick-btn', title: `Lancer ${i.name}`, ariaLabel: `Lancer ${i.name}`, onclick: busy(() => call('launch', i.id)) }, cube())] : null)] : []));
  $('#tabs').replaceChildren(...(java ? Object.entries(JAVA_TABS).map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: go(id) }, label)) : []));
}

// ---- Installations ----
function viewInstalls() {
  const linkOf = (i) => { const l = Object.entries(S.settings.links || {}).find((p) => p.includes(i.id)); return l && S.instances.find((x) => x.id === l.find((y) => y !== i.id)); };
  const row = (i) => h('div', { className: 'install' }, cube(),
    h('button', { type: 'button', className: 'install-name', onclick: () => { tab = 'installed'; choose(i.id); } }, h('b', {}, i.name), h('small', {}, describe(i), linkOf(i) ? ` · synchronisée avec ${linkOf(i).name}` : '')),
    h('div', { className: 'acts' },
      i.source === 'multimc' ? btn('Jouer', busy(() => call('launch', i.id)), 'go') : btn('Copier pour jouer', () => copyDialog(i), 'go'),
      btn('Dossier', () => quiet(call('openFolder', i.id))), btn('Partager', () => shareDialog(i))));
  const part = (src, title) => { const l = S.instances.filter((i) => i.source === src); return l.length ? [h('h2', { className: 'sec' }, title), ...l.map(row)] : []; };
  return h('div', { className: 'narrow' }, h('div', { className: 'bar' }, h('button', { type: 'button', id: 'new', className: 'go', onclick: newDialog }, 'Nouvelle installation')),
    ...part('multimc', 'Mes installations'), ...part('curseforge', 'Profils CurseForge'));
}

async function draw() {
  if (!active() && ['browse', 'multi', 'web'].includes(tab)) tab = 'home';
  drawSide();
  drawHead();
  const web = tab === 'web' && !!active();
  $('#web').hidden = !web;
  $('#view').hidden = web;
  if (web) return openWeb();
  const turn = ++drawing;
  if (shown !== tab) setTimeout(() => { if (turn === drawing && shown !== tab) $('#view').replaceChildren(h('p', { className: 'sub' }, 'Chargement…')); }, 120);
  const nodes = await ({ home: viewHome, installs: viewInstalls, multi: viewMulti, installed: viewInstalled, browse: viewBrowse, inbox: viewInbox, settings: viewSettings }[tab] || viewInstalled)();
  if (turn !== drawing) return;
  shown = tab;
  $('#view').replaceChildren(...[].concat(nodes));
}
async function refresh() { S = await call('state'); await draw(); }

// ---- Jouer ----
/** Paysage en gros pixels, dessine localement. */
function scene() {
  const c = h('canvas', { width: 160, height: 64, ariaHidden: 'true' });
  const g = c.getContext('2d');
  const px = (x, y, w, t, col) => { g.fillStyle = col; g.fillRect(x, y, w, t); };
  ['#7fb0d6', '#92bddc', '#a9cbe0', '#c2d9e2', '#dce5dc'].forEach((col, n) => px(0, n * 13, 160, 13, col));
  px(122, 9, 9, 9, '#fff3c4');
  for (const [x, y, w] of [[14, 10, 22], [20, 7, 11], [70, 16, 26], [78, 13, 12]]) px(x, y, w, 3, '#f3f7f7');
  for (let x = 0; x < 160; x += 4) {
    const far = 34 + Math.round(Math.sin(x / 17) * 6 + Math.sin(x / 7) * 2);
    px(x, far, 4, 64, '#6f93a0');
    const y = 47 + Math.round(Math.sin(x / 23 + 2) * 5);
    px(x, y, 4, 2, x % 8 ? '#6fa84f' : '#7db85a');
    px(x, y + 2, 4, 64, x % 12 ? '#7a5638' : '#6b4a30');
    if (x % 28 === 12) { px(x + 1, y - 8, 2, 8, '#5b4027'); px(x - 4, y - 15, 12, 5, '#3f7a3a'); px(x - 2, y - 18, 8, 3, '#4b8a44'); }
  }
  return c;
}
const VIDEO = 'jAS-GKmQ_5o';
let trailer = false;
/** Decor de l'accueil ; le bouton le remplace en fondu par la video, avec le son et en boucle. */
function stage() {
  const box = h('div', { className: 'stage' }, scene());
  let v = null;
  const b = h('button', { type: 'button', className: 'trailer', onclick: () => { trailer = !trailer; trailer ? start() : stop(); } });
  const label = () => { b.textContent = trailer ? '❚❚' : '▷'; b.ariaLabel = trailer ? 'Arrêter la vidéo' : 'Lire la vidéo'; };
  function start() {
    label();
    const w = v = document.createElement('webview');
    w.setAttribute('partition', 'persist:web');
    w.setAttribute('httpreferrer', 'https://modbench.local/');
    w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
    w.setAttribute('src', `https://www.youtube-nocookie.com/embed/${VIDEO}?autoplay=1&controls=0&loop=1&playlist=${VIDEO}&playsinline=1&rel=0&iv_load_policy=3&disablekb=1&fs=0`);
    // le fondu ne commence que lorsque l'image tourne vraiment
    w.addEventListener('media-started-playing', () => w.classList.add('on'));
    w.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3 && v === w) { toast('Vidéo indisponible : vérifie ta connexion', 'error'); trailer = false; stop(); } });
    box.insertBefore(w, b);
  }
  function stop() {
    label();
    const w = v;
    v = null;
    if (!w) return;
    w.classList.remove('on');
    setTimeout(() => w.remove(), 1000);
  }
  box.append(b);
  label();
  if (trailer) start();
  return box;
}
function viewHome() {
  const i = active();
  if (!i) return viewInstalled();
  const mmc = i.source === 'multimc';
  return h('div', { className: 'home' }, h('div', { className: 'hero' }, stage(),
    h('div', { className: 'logo', ariaHidden: 'true' }, 'MODBENCH'),
    h('div', { className: 'playbar' },
      h('label', { className: 'version' }, cube(), h('span', {}, h('b', {}, i.name), h('small', {}, describe(i))), h('i', { className: 'chev' }), picker(i)),
      btn(mmc ? 'JOUER' : 'COPIER', mmc ? busy(async () => { await call('launch', i.id); if (trailer) document.querySelector('.trailer').click(); }) : () => copyDialog(i), 'play'),
      h('b', { className: 'who' }, playerLabel()))), newsBox());
}
let news = null;
/** Actualites officielles de Minecraft: Java Edition. */
function newsBox() {
  const box = h('div', { className: 'news' });
  const fill = () => box.replaceChildren(...news.map((n) => h('button', { type: 'button', className: 'card', onclick: () => quiet(call('openExternal', n.link)) },
    h('img', { src: n.image, alt: '', loading: 'lazy' }), h('span', {}, h('b', {}, n.title), h('small', {}, new Date(n.date).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' })), h('span', {}, n.text)))));
  if (news) fill(); else bench.call('news').then((n) => { news = n; fill(); }).catch(() => {});
  return box;
}
function accountDialog() {
  const name = h('input', { value: S.settings.playerName || '', placeholder: 'Pseudo', maxLength: 16 });
  const [ok, foot] = footer('Enregistrer');
  open('Compte', h('form', { onsubmit: async (e) => { e.preventDefault(); ok.disabled = true; try { await call('setName', name.value.trim()); dlg.close(); await refresh(); } catch { ok.disabled = false; } } },
    h('p', { style: 'margin:0' }, S.accounts.length ? `Connecté : ${S.accounts.map((a) => a.name).join(', ')}` : 'Connecte une fois ton compte Microsoft : dans MultiMC, « Comptes » en haut à droite.'),
    btn(S.accounts.length ? 'Gérer les comptes' : 'Se connecter', () => quiet(call('openAccounts'))),
    h('label', {}, 'Pseudo hors ligne, pour jouer en solo (vide = compte Microsoft)', name), foot));
}

// ---- Multijoueur ----
async function viewMulti() {
  const i = active();
  const m = await call('multiplayer');
  const mmc = i.source === 'multimc';
  const has = mmc && (await call('content', i.id)).some((c) => c.id === 'e4mc' || c.id === 'e4mc_minecraft');
  const addr = h('input', { placeholder: 'Adresse ou lien d\'invitation', ariaLabel: 'Adresse ou lien d\'invitation' });
  const join = async () => {
    const v = addr.value.trim();
    if (/^modbench:|#/i.test(v)) return sharedDialog(await call('readLink', v));
    if (v) await call('launch', i.id, v);
  };
  return [h('h2', { className: 'sec' }, 'Inviter des amis'),
    m.online ? h('div', { className: 'item' }, h('div', { className: 'grow' }, h('div', { className: 't' }, 'Dernier monde ouvert en ligne'), h('p', {}, m.online)), btn('Copier l\'invitation', busy(() => call('invite', m.online)), 'go')) : null,
    has ? h('p', { className: 'sub' }, 'En jeu : Échap, puis « Ouvrir au LAN ». Reviens ici pour copier l\'invitation : elle contient l\'adresse et la liste de mods.')
      : h('div', { className: 'field' }, h('div', { className: 'grow path' }, 'Joue avec des amis à distance, sans serveur ni réglage de box. Utilise le mod libre e4mc, qui relaie la partie par Internet.'), btn('Activer', busy(async () => { await call('enableOnline'); draw(); }), 'go')),
    h('h2', { className: 'sec' }, 'Rejoindre'),
    h('div', { className: 'bar' }, addr, btn('Rejoindre', busy(join), 'go')),
    h('h2', { className: 'sec' }, 'Sur ton réseau local'),
    ...(m.lan.length ? m.lan.map((w) => h('div', { className: 'item' }, h('div', { className: 'grow' }, h('div', { className: 't' }, w.name), h('p', {}, w.address)), btn('Rejoindre', busy(() => call('launch', i.id, w.address)), 'go')))
      : [h('p', { className: 'sub' }, 'Aucun monde ouvert. Ils apparaissent ici dès que quelqu\'un clique sur « Ouvrir au LAN ».')])].filter(Boolean);
}

// ---- Partage ----
function shareDialog(i) {
  const note = h('p', { style: 'margin:0' }, 'Ton ami ouvre le lien ou le fichier : l\'app installe la même version et les mêmes mods.');
  open(`Partager « ${i.name} »`, h('form', {}, note,
    btn('Copier le lien', busy(async () => {
      const p = await call('shareLink', i.id);
      note.textContent = `Lien copié : ${p.mods.length} mods.${p.missing.length ? ` Absents de Modrinth, à envoyer à part : ${p.missing.join(', ')}.` : ''}`;
    }), 'go'),
    btn('Enregistrer un fichier', busy(() => call('shareFile', i.id))), h('div', { className: 'acts' }, btn('Fermer', () => dlg.close()))));
}
function sharedDialog(p) {
  if (!p) return;
  if (dlg.open) dlg.close();
  const [ok, foot] = footer('Installer');
  open(`Installer « ${p.name} » ?`, h('form', { onsubmit: async (e) => {
    e.preventDefault();
    ok.disabled = true;
    ok.textContent = 'Installation…';
    try { const id = await call('importShared', p); dlg.close(); tab = 'home'; await refresh(); if (p.server) await call('launch', id, p.server); } catch { ok.disabled = false; ok.textContent = 'Installer'; }
  } },
  h('p', { style: 'margin:0' }, `Minecraft ${describe(p)}, ${p.mods.length} mods, ${p.resourcepacks.length + p.shaderpacks.length} packs. N'accepte que si tu connais l'expéditeur.`),
  p.server ? h('p', { style: 'margin:0' }, `Le jeu rejoindra ensuite ${p.server}.`) : null,
  p.missing.length ? h('p', { className: 'warn', style: 'margin:0' }, `À ajouter à la main : ${p.missing.join(', ')}`) : null, foot));
}

// ---- Installes ----
let filter = '';
let section = 'mod';
// cle -> [titre, dossier, type dans Parcourir]
const SECTIONS = { mod: ['Mods', 'mods', 'mod'], datapack: ['Data packs', 'datapacks', 'datapack'], shaderpack: ['Shaders', 'shaderpacks', 'shader'], resourcepack: ['Packs de ressources', 'resourcepacks', 'resourcepack'], world: ['Maps', 'saves', null] };
async function viewInstalled() {
  const i = active();
  if (!i) {
    return S.multimcOk
      ? empty('Crée ta première instance', 'Choisis une version de Minecraft et un chargeur de mods. MultiMC téléchargera le jeu au premier lancement.', btn('Nouvelle instance', newDialog, 'go'))
      : empty('Installation en cours', 'Java et MultiMC s\'installent tout seuls. Tu as déjà MultiMC ailleurs ? Indique son dossier.', btn('Choisir le dossier', () => quiet(call('pickFolder', 'multimc')), 'go'));
  }
  const [all, maps] = await Promise.all([call('content', i.id), call('worlds', i.id)]);
  const amount = (k) => (k === 'world' ? maps.length : all.filter((m) => m.folder === k).length);
  const [title, dir, type] = SECTIONS[section];
  const seg = h('div', { className: 'seg', role: 'tablist' }, Object.entries(SECTIONS).map(([k, [t]]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === section), onclick: () => { section = k; filter = ''; draw(); } }, `${t} (${amount(k)})`)));
  const browse = btn('Parcourir', () => { if (!type) return goWeb('https://www.planetminecraft.com/projects/?platform=1&share=world_link'); find.type = type; find.query = ''; tab = 'browse'; draw(); }, 'go');
  const tools = [btn('Ajouter un fichier', () => quiet(call('pickFiles'))), btn('Ouvrir le dossier', () => quiet(call('openFolder', i.id, dir)))];
  if (!amount(section)) return [seg, empty(`${title} : rien ici`, section === 'world' ? 'Dépose le .zip d\'une map dans cette fenêtre : elle est ajoutée à tes mondes.' : 'Cherche dans le catalogue ou dépose un fichier dans cette fenêtre.', browse, ...tools)];
  if (section === 'world') {
    return [seg, h('div', { className: 'bar' }, browse, ...tools), ...maps.map((w) => h('div', { className: 'item' }, picture(w.icon),
      h('div', { className: 'grow' }, h('div', { className: 't' }, w.name), h('p', {}, `Jouée le ${new Date(w.played).toLocaleDateString('fr')}`)),
      btn('Supprimer', () => removeMap(i, w), 'plain small')))];
  }
  const list = all.filter((m) => m.folder === section);
  const ups = list.filter((m) => updates[m.path]);
  const box = h('div');
  const apply = (items) => busy(async () => {
    await call('update', i.id, items.map((m) => ({ path: m.path, file: updates[m.path] })));
    items.forEach((m) => delete updates[m.path]);
    toast(`${items.length} mod(s) mis à jour`);
    await draw();
  });
  const fill = () => {
    const q = filter.toLowerCase();
    const shown = list.filter((m) => `${m.name} ${m.file}`.toLowerCase().includes(q));
    box.replaceChildren(...shown.map((m) => h('div', { className: `item${m.enabled ? '' : ' off'}` },
      h('input', { type: 'checkbox', checked: m.enabled, ariaLabel: `Activer ${m.name}`, onchange: async () => { await quiet(call('toggle', i.id, m.path)); draw(); } }),
      picture(m.icon),
      h('div', { className: 'grow' }, h('div', { className: 't' }, m.name), h('p', { className: m.broken ? 'bad' : '' }, m.broken ? `${m.file} · fichier illisible` : [m.folder === 'datapack' ? (m.world ? `Map : ${m.world}` : 'Dans aucune map') : null, m.version, m.file].filter(Boolean).join(' · '))),
      h('div', { className: 'acts' },
        m.folder === 'datapack' && !m.world && maps.length ? h('select', { ariaLabel: 'Ajouter à une map', onchange: async (e) => { await quiet(call('toWorld', i.id, m.path, e.target.value)); draw(); } }, h('option', { value: '' }, 'Ajouter à une map…'), maps.map((w) => h('option', { value: w.name }, w.name))) : null,
        updates[m.path] ? btn(`Mettre à jour vers ${updates[m.path].version}`, apply([m]), 'small') : null,
        btn('Supprimer', busy(async () => { await call('remove', i.id, m.path); toast(`${m.name} mis à la corbeille`); draw(); }), 'plain small')))));
    if (!shown.length && list.length) box.append(h('p', { className: 'sub' }, 'Aucun résultat.'));
  };
  fill();
  return [seg, h('div', { className: 'bar' },
    h('input', { type: 'search', placeholder: `Filtrer ${list.length} éléments`, ariaLabel: 'Filtrer', value: filter, oninput: (e) => { filter = e.target.value; fill(); } }),
    ups.length ? btn(`Tout mettre à jour (${ups.length})`, apply(ups), 'go') : section === 'mod' && i.loader ? btn('Chercher les mises à jour', busy(async () => {
      updates = await call('updates', i.id);
      if (!Object.keys(updates).length) toast('Aucune mise à jour trouvée sur Modrinth');
      draw();
    })) : null,
    browse, ...tools), box];
}

function removeMap(i, w) {
  const [ok, foot] = footer('Mettre à la corbeille');
  open(`Supprimer « ${w.name} » ?`, h('form', { onsubmit: async (e) => { e.preventDefault(); ok.disabled = true; try { await call('remove', i.id, w.path); dlg.close(); draw(); } catch { ok.disabled = false; } } },
    h('p', { style: 'margin:0' }, 'La map et ta progression iront à la corbeille Windows.'), foot));
}

// ---- Parcourir ----
const cfUrl = (i) => {
  const q = new URLSearchParams({ class: { mod: 'mc-mods', resourcepack: 'texture-packs', shader: 'shaders', datapack: 'data-packs', modpack: 'modpacks' }[find.type], search: find.query, sortBy: 'total downloads' });
  if (i) q.set('version', i.mc);
  if (find.type === 'mod' && i && i.loader) q.set('gameVersionTypeId', { forge: 1, fabric: 4, quilt: 5, neoforge: 6 }[i.loader]);
  return `https://www.curseforge.com/minecraft/search?${q}`;
};
async function viewBrowse() {
  const i = active();
  const list = h('div');
  const status = h('p', { className: 'sub' });
  const more = btn('Afficher plus', () => load(true), 'more');
  const row = (m) => h('div', { className: 'item' }, picture(m.icon),
    h('div', { className: 'grow' }, h('div', { className: 't' }, m.title, h('span', { className: 'sub', style: 'font-weight:400' }, `  ${m.author} · ${num(m.downloads)} téléch.`)), h('p', {}, m.description)),
    h('div', { className: 'acts' }, btn('Page', () => goWeb(m.url), 'small'),
      btn(m.type === 'modpack' ? 'Créer l\'instance' : 'Installer', busy(async (ev) => {
        const b = ev.currentTarget;
        b.textContent = 'Installation…';
        try {
          const r = await call('install', { source: m.source, id: m.id, type: m.type, title: m.title });
          if (r.blocked && r.blocked.length) goWeb(r.blocked[0]);
          b.textContent = 'Installé';
        } catch (e) { b.textContent = 'Réessayer'; throw e; }
      }), 'small go')));
  let request = 0;
  async function load(append) {
    const mine = ++request;
    more.hidden = true;
    if (find.source === 'curseforge' && !S.hasKey) {
      status.textContent = '';
      list.replaceChildren(empty('CurseForge dans l\'app', 'Ouvre la recherche CurseForge filtrée pour cette instance : clique sur Download et le fichier est installé tout seul. Avec une clé API gratuite, les résultats s\'affichent directement ici.',
        btn('Ouvrir la recherche', () => goWeb(cfUrl(i)), 'go'), btn('Ajouter une clé API', () => { tab = 'settings'; draw(); })));
      return;
    }
    if (!append) { list.replaceChildren(); find.hits = []; }
    status.textContent = 'Recherche…';
    try {
      const pack = find.type === 'modpack';
      const r = await bench.call('search', find.source, { query: find.query, type: find.type, mc: pack ? null : i.mc, loader: pack ? null : i.loader, offset: find.hits.length });
      if (mine !== request) return;
      find.hits.push(...r.hits);
      list.append(...r.hits.map(row));
      status.textContent = r.total ? `${new Intl.NumberFormat('fr').format(r.total)} résultats${pack ? '' : ` pour ${i.mc}${find.type === 'mod' && i.loader ? ` ${LOADER[i.loader]}` : ''}`}` : 'Aucun résultat pour cette version.';
      more.hidden = find.hits.length >= r.total;
    } catch (e) { if (mine === request) status.textContent = `Recherche impossible : ${e.message}`; }
  }
  if (find.type === 'modpack' && find.source === 'curseforge') find.type = 'mod';
  const select = (label, opts, value, on) => h('select', { ariaLabel: label, onchange: (e) => on(e.target.value) }, Object.entries(opts).map(([k, v]) => h('option', { value: k, selected: k === value }, v)));
  const types = { ...TYPES };
  if (find.source === 'curseforge') delete types.modpack;
  let timer;
  load(false);
  return [h('div', { className: 'bar' },
    select('Source', { modrinth: 'Modrinth', curseforge: 'CurseForge' }, find.source, (v) => { find.source = v; draw(); }),
    select('Type', types, find.type, (v) => { find.type = v; load(false); }),
    h('input', { type: 'search', placeholder: 'Rechercher', ariaLabel: 'Rechercher', value: find.query, oninput: (e) => { find.query = e.target.value; clearTimeout(timer); timer = setTimeout(() => load(false), 350); } })),
  !i.loader && find.type === 'mod' ? h('p', { className: 'warn' }, 'Cette instance n\'a pas de chargeur : les mods ne peuvent pas y être installés.') : null,
  status, list, more].filter(Boolean);
}

// ---- Sites web ----
let view;
let webReady = false;
function openWeb(url) {
  if (view) {
    // loadURL n'est utilisable qu'une fois la premiere page attachee
    if (url && webReady) view.loadURL(url).catch(() => {});
    else if (url) view.setAttribute('src', url);
    return;
  }
  view = document.createElement('webview');
  view.setAttribute('partition', 'persist:web');
  view.setAttribute('allowpopups', '');
  view.setAttribute('src', url || SITES.CurseForge);
  for (const ev of ['did-navigate', 'did-navigate-in-page']) view.addEventListener(ev, (e) => { if (e.isMainFrame !== false) $('#wb-url').value = e.url; });
  view.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3) toast(`Page inaccessible (${e.errorDescription})`, 'error'); });
  view.addEventListener('dom-ready', () => { webReady = true; });
  $('#wb-frame').append(view);
}
function goWeb(url) { tab = 'web'; openWeb(url); draw(); }
$('#wb-back').onclick = () => webReady && view.canGoBack() && view.goBack();
$('#wb-reload').onclick = () => webReady && view.reload();
$('#wb-ext').onclick = () => quiet(call('openExternal', $('#wb-url').value));
$('#wb-url').onkeydown = (e) => {
  if (e.key !== 'Enter') return;
  const v = e.target.value.trim().replace(/^http:/, 'https:');
  if (v) openWeb(/^https:\/\//.test(v) ? v : `https://${v}`);
};
$('#wb-sites').append(...Object.entries(SITES).map(([n, u]) => btn(n, () => openWeb(u), 'small')));

// ---- Fichiers detectes ----
function viewInbox() {
  const i = active();
  if (!S.inbox.length) return empty('Aucun fichier pour l\'instant', `Les mods et packs qui arrivent dans ${S.settings.watch || 'le dossier surveillé'} apparaissent ici et sont rangés dans l'instance choisie.`);
  const origin = { watch: 'Téléchargements', site: 'Sites web', link: 'Profil CurseForge', drop: 'Ajouté à la main' };
  return S.inbox.map((x) => {
    const t = S.instances.find((k) => k.id === x.target);
    const can = ['held', 'error'].includes(x.status) && i;
    return h('div', { className: 'item' }, h('div', { className: 'grow' },
      h('div', { className: 't' }, x.title || x.name),
      h('p', {}, [KINDS[x.kind], x.name, origin[x.origin]].join(' · ')),
      h('p', { className: { held: 'warn', error: 'bad' }[x.status] || '' }, x.status === 'done' && t ? `${t.name} → ${x.note}` : x.note || 'Installation…')),
    h('div', { className: 'acts' },
      can ? btn(x.kind === 'mrpack' ? 'Créer l\'instance' : `Installer dans ${i.name}`, busy(() => call('resolve', x.id, 'install')), 'small') : null,
      btn('Retirer', () => quiet(call('resolve', x.id, 'dismiss')), 'plain small')));
  });
}

// ---- Reglages ----
function viewSettings() {
  const s = S.settings;
  const folder = (key, label, help) => h('div', { className: 'field' }, h('div', { className: 'grow' }, h('div', {}, label), h('div', { className: 'path' }, s[key] || help)), btn('Changer', () => quiet(call('pickFolder', key))));
  const check = (key, label) => h('div', { className: 'field' }, h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: s[key], onchange: (e) => { s[key] = e.target.checked; quiet(call('set', key, e.target.checked)); } }), label));
  const key = h('input', { type: 'password', placeholder: S.hasKey ? 'Clé enregistrée' : 'Colle ta clé', ariaLabel: 'Clé API CurseForge', autocomplete: 'off' });
  const links = Object.entries(s.links || {});
  const name = (id) => (S.instances.find((i) => i.id === id) || { name: 'instance supprimée' }).name;
  return [h('h2', { className: 'sec' }, 'Dossiers'),
    folder('multimc', 'MultiMC', 'Non défini'), folder('curseforge', 'Profils CurseForge', 'Non défini'), folder('watch', 'Dossier surveillé', 'Non défini'),
    h('h2', { className: 'sec' }, 'Installation automatique'),
    check('auto', 'Installer dès qu\'un fichier compatible arrive dans le dossier surveillé'),
    check('trashOriginal', 'Mettre l\'original à la corbeille après installation'),
    h('h2', { className: 'sec' }, 'Clé API CurseForge'),
    h('div', { className: 'field' }, h('div', { className: 'grow' }, h('div', { className: 'path' }, 'Facultative. Elle affiche les résultats CurseForge dans « Parcourir » et reste chiffrée sur ce PC.')),
      btn('Obtenir une clé', () => quiet(call('openExternal', 'https://console.curseforge.com/')))),
    h('div', { className: 'field' }, key, btn('Enregistrer', () => key.value.trim() && quiet(call('setKey', key.value)), 'go'), S.hasKey ? btn('Oublier la clé', () => quiet(call('setKey', '')), 'plain') : null),
    links.length ? h('h2', { className: 'sec' }, 'Profils synchronisés') : null,
    ...links.map(([a, b]) => h('div', { className: 'field' }, h('div', { className: 'grow' }, `${name(a)} (CurseForge) → ${name(b)} (MultiMC)`), btn('Arrêter', () => quiet(call('unlink', a)))))].filter(Boolean);
}

// ---- Dialogues ----
const dlg = $('#dialog');
function open(title, form) { dlg.replaceChildren(h('h2', {}, title), form); dlg.showModal(); }
const footer = (label) => {
  const ok = h('button', { type: 'submit', className: 'go' }, label);
  return [ok, h('div', { className: 'acts' }, btn('Annuler', () => dlg.close()), ok)];
};
async function newDialog() {
  let versions;
  try { versions = await call('gameVersions'); } catch { return; }
  const name = h('input', { placeholder: 'Mon instance', maxLength: 60 });
  const mc = h('select');
  const snaps = h('input', { type: 'checkbox' });
  const loader = h('select', {}, h('option', { value: '' }, 'Aucun (vanilla)'), Object.entries(LOADER).map(([k, v]) => h('option', { value: k }, v)));
  const lv = h('select');
  const [ok, foot] = footer('Créer');
  let turn = 0;
  const fillMc = () => mc.replaceChildren(...versions.filter((v) => v.type === 'release' || snaps.checked).map((v) => h('option', { value: v.version }, v.version)));
  const fillLv = async () => {
    const mine = ++turn;
    lv.disabled = true;
    ok.disabled = !!loader.value;
    lv.replaceChildren(h('option', { value: '' }, loader.value ? 'Chargement…' : '—'));
    if (!loader.value) return;
    let r;
    try { r = await call('loaderVersions', loader.value, mc.value); } catch { r = []; }
    if (mine !== turn) return;
    lv.replaceChildren(...(r.length ? r.map((v) => h('option', { value: v.version }, v.version + (v.recommended ? ' (recommandée)' : ''))) : [h('option', { value: '' }, `Indisponible pour ${mc.value}`)]));
    const best = r.find((v) => v.recommended);
    if (best) lv.value = best.version;
    lv.disabled = ok.disabled = !r.length;
  };
  fillMc();
  loader.value = 'fabric';
  mc.onchange = loader.onchange = fillLv;
  snaps.onchange = () => { fillMc(); fillLv(); };
  open('Nouvelle installation', h('form', { onsubmit: async (e) => {
    e.preventDefault();
    ok.disabled = true;
    try { await call('create', { name: name.value, mc: mc.value, loader: loader.value || null, loaderVersion: lv.value }); dlg.close(); tab = 'home'; await refresh(); } catch { ok.disabled = false; }
  } },
  h('label', {}, 'Nom', name), h('label', {}, 'Version de Minecraft', mc), h('label', { className: 'check' }, snaps, 'Afficher les snapshots et anciennes versions'),
  h('label', {}, 'Chargeur de mods', loader), h('label', {}, 'Version du chargeur', lv), foot));
  fillLv();
}
function copyDialog(i) {
  const link = h('input', { type: 'checkbox', checked: true });
  const worlds = h('input', { type: 'checkbox' });
  const [ok, foot] = footer('Copier');
  open(`Copier « ${i.name} »`, h('form', { onsubmit: async (e) => {
    e.preventDefault();
    ok.disabled = true;
    ok.textContent = 'Copie…';
    try { await call('copyProfile', i.id, { link: link.checked, worlds: worlds.checked }); dlg.close(); toast('Profil copié dans MultiMC'); await refresh(); } catch { ok.disabled = false; ok.textContent = 'Copier'; }
  } },
  h('p', { style: 'margin:0' }, `Crée une instance MultiMC ${describe(i)} avec les mods, configs et packs. Le profil CurseForge n'est pas modifié.`),
  h('label', { className: 'check' }, link, 'Copier aussi les mods ajoutés plus tard dans CurseForge'),
  h('label', { className: 'check' }, worlds, 'Copier les mondes'), foot));
}

// ---- Evenements ----
$('#account').onclick = accountDialog;
bench.on('lan', () => { if (tab === 'multi' && document.activeElement.tagName !== 'INPUT') draw(); });
bench.on('shared', async () => sharedDialog(await call('incoming')));
bench.on('toast', (t) => toast(t.text, t.tone));
bench.on('inbox', (x) => { S.inbox = x; drawSide(); if (tab === 'inbox') draw(); });
bench.on('changed', () => { if (tab === 'installed') draw(); });
bench.on('state', async () => {
  const before = JSON.stringify(S);
  const next = await bench.call('state');
  if (JSON.stringify(next) === before) return;
  const moved = next.active !== S.active;
  S = next;
  // Ne pas reconstruire une recherche en cours quand seule la liste laterale change
  if (tab === 'browse' && !moved) { drawSide(); drawHead(); } else draw();
});
bench.on('progress', (p) => {
  $('#progress').hidden = !p;
  if (p) { $('#progress span').textContent = p.name; $('#progress i').style.width = `${Math.round(p.value * 100)}%`; }
});
let depth = 0;
const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('#dropzone').hidden = false; } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#dropzone').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  depth = 0;
  $('#dropzone').hidden = true;
  const files = [...e.dataTransfer.files].map((f) => bench.pathOf(f)).filter(Boolean);
  if (files.length) quiet(call('drop', files));
});
refresh().then(async () => sharedDialog(await call('incoming')));
