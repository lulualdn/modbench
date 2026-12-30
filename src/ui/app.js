'use strict';
const $ = (s) => document.querySelector(s);
const LOADER = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' };
const KINDS = { mod: 'Mod', resourcepack: 'Pack de ressources', shaderpack: 'Shader', datapack: 'Datapack', world: 'Map', mrpack: 'Modpack', cfpack: 'Modpack CurseForge', installer: 'Installeur', unknown: 'Fichier' };
const TYPES = { mod: 'Mods', resourcepack: 'Packs de ressources', shader: 'Shaders', datapack: 'Datapacks', modpack: 'Modpacks' };
const SITES = { CurseForge: 'https://www.curseforge.com/minecraft', 'Planet Minecraft': 'https://www.planetminecraft.com/mods/', OptiFine: 'https://optifine.net/downloads', GitHub: 'https://github.com/search?q=minecraft+mod&type=repositories' };

let S = { accounts: [], instances: [], inbox: [], settings: {}, profile: {}, gallery: [] };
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
const profile = () => S.profile || {};
const playerLabel = () => profile().effectivePseudo || S.settings.playerName || (account() ? account().name : '') || 'Profil ModBench';
function skinFace(skin, size = 28) {
  const c = h('canvas', { width: size, height: size, className: 'skin-face' });
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const drawPreset = (id) => {
    const p = (S.gallery || []).find((x) => x.id === id) || (S.gallery || [])[0] || { skin: '#c6906b', hair: '#4a3222', eyes: '#3b4cca' };
    const u = size / 8;
    g.fillStyle = p.skin; g.fillRect(0, 0, size, size);
    g.fillStyle = p.hair; g.fillRect(0, 0, size, u * 2); g.fillRect(0, u * 2, u, u * 2); g.fillRect(u * 7, u * 2, u, u * 2);
    g.fillStyle = '#fff'; g.fillRect(u, u * 3, u * 2, u); g.fillRect(u * 5, u * 3, u * 2, u);
    g.fillStyle = p.eyes; g.fillRect(u * 2, u * 3, u, u); g.fillRect(u * 5, u * 3, u, u);
    g.fillStyle = p.hair; g.fillRect(u * 3, u * 6, u * 2, u);
  };
  if (skin && skin.skinType === 'microsoft' && (skin.msName || (account() && account().name))) {
    const img = new Image();
    img.onload = () => { g.clearRect(0, 0, size, size); g.drawImage(img, 0, 0, size, size); };
    img.onerror = () => drawPreset(skin.skinId);
    img.src = `https://mc-heads.net/avatar/${encodeURIComponent(skin.msName || account().name)}/${size}`;
    drawPreset(skin.skinId);
  } else if (skin && skin.skinType === 'custom' && (skin.skinData || skin.skinUrl)) {
    const img = new Image();
    img.onload = () => {
      g.clearRect(0, 0, size, size);
      g.drawImage(img, 8, 8, 8, 8, 0, 0, size, size);
      g.drawImage(img, 40, 8, 8, 8, 0, 0, size, size);
    };
    img.onerror = () => drawPreset(skin.skinId);
    img.src = skin.skinData ? `data:image/png;base64,${skin.skinData}` : skin.skinUrl;
  } else {
    drawPreset(skin && skin.skinId);
  }
  return c;
}
const JAVA_TABS = { home: 'Jouer', installs: 'Installations', installed: 'Contenu', browse: 'Parcourir', multi: 'Multijoueur' };
const go = (id) => () => { tab = id; draw(); };
function drawSide() {
  const p = profile();
  const sub = p.useMsName && account() ? 'Compte Microsoft' : (p.friendCode || 'Profil ModBench');
  $('#account').replaceChildren(skinFace(p, 28), h('span', {}, h('b', {}, playerLabel()), h('small', {}, sub)), h('i', { className: 'chev' }));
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
  const p = { ...profile() };
  let skinType = p.skinType || 'gallery';
  let skinId = p.skinId || 'steve';
  let skinModel = p.skinModel || 'classic';
  let skinData = p.skinData || null;
  const ms = account();

  const previewBox = h('div', { className: 'prof-head' });
  const name = h('input', { value: p.pseudo || '', placeholder: 'Pseudo libre (3–16 car.)', maxLength: 16 });
  const modelSel = h('select', { onchange: (e) => { skinModel = e.target.value; } },
    h('option', { value: 'classic', selected: skinModel === 'classic' }, 'Modèle Classique'),
    h('option', { value: 'slim', selected: skinModel === 'slim' }, 'Modèle Fin (Slim)'));
  const useMsName = h('input', { type: 'checkbox', checked: !!p.useMsName, disabled: !ms });
  const useMsSkin = h('input', { type: 'checkbox', checked: !!p.useMsSkin, disabled: !ms });

  const renderPreview = () => {
    const cur = {
      skinType: useMsSkin.checked && ms ? 'microsoft' : skinType,
      skinId,
      skinData,
      msName: ms && ms.name,
    };
    const shownName = useMsName.checked && ms ? ms.name : (name.value.trim() || 'Joueur');
    previewBox.replaceChildren(
      skinFace(cur, 48),
      h('div', { className: 'grow' },
        h('b', {}, shownName),
        h('div', { className: 'sub' }, p.friendCode ? `Code ami : ${p.friendCode}` : 'Profil local (ajoute le service Cloudflare pour les amis)')),
      p.friendCode ? btn('Copier', () => { navigator.clipboard.writeText(p.friendCode); toast('Code ami copié'); }, 'small') : null,
    );
  };

  const galleryGrid = h('div', { className: 'skin-grid' });
  const drawGallery = () => {
    galleryGrid.replaceChildren(...(S.gallery || []).map((g) => {
      const active = skinType === 'gallery' && skinId === g.id && !useMsSkin.checked;
      return h('button', {
        type: 'button',
        className: `skin-opt${active ? ' on' : ''}`,
        onclick: () => { skinType = 'gallery'; skinId = g.id; skinModel = g.model; useMsSkin.checked = false; modelSel.value = g.model; drawGallery(); renderPreview(); },
      }, skinFace({ skinType: 'gallery', skinId: g.id }, 32), h('span', {}, g.name));
    }));
  };

  name.oninput = renderPreview;
  useMsName.onchange = () => { name.disabled = useMsName.checked && !!ms; renderPreview(); };
  useMsSkin.onchange = () => { drawGallery(); renderPreview(); };
  name.disabled = useMsName.checked && !!ms;
  drawGallery();
  renderPreview();

  const [ok, foot] = footer('Enregistrer');
  open('Profil ModBench', h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      ok.disabled = true;
      try {
        await call('saveProfile', {
          pseudo: name.value.trim() || (ms ? ms.name : 'Joueur'),
          skinType: useMsSkin.checked && ms ? 'microsoft' : skinType,
          skinId,
          skinModel,
          skinData,
          useMsName: useMsName.checked && !!ms,
          useMsSkin: useMsSkin.checked && !!ms,
        });
        dlg.close();
        await refresh();
      } catch { ok.disabled = false; }
    },
  },
  previewBox,
  h('label', {}, 'Pseudo en jeu', name),
  h('div', { className: 'sub' }, 'Skin virtuel (galerie ou PNG 64×64)'),
  galleryGrid,
  h('div', { className: 'bar' },
    btn('Créer / Éditer…', async () => {
      const base = skinType === 'custom' && skinData ? skinData : await call('renderGallerySkin', skinId);
      skinEditorDialog(base, (editedBase64) => {
        skinType = 'custom';
        skinData = editedBase64;
        useMsSkin.checked = false;
        drawGallery();
        renderPreview();
        toast('Skin personnalisé prêt ! Enregistre ton profil pour le partager.');
      });
    }, 'go'),
    btn('Importer PNG…', async () => {
      const res = await call('pickSkinPng');
      if (!res) return;
      skinType = 'custom';
      skinData = res.base64;
      useMsSkin.checked = false;
      drawGallery();
      renderPreview();
      toast('Skin PNG importé');
    }),
    modelSel),
  h('div', { className: 'ms-box' },
    h('div', { className: 'bar', style: 'margin-bottom:6px' },
      h('span', { className: 'grow sub' }, ms ? `Compte Microsoft lié : ${ms.name}` : 'Compte Microsoft (optionnel)'),
      btn(ms ? 'Gérer' : 'Lier un compte', () => quiet(call('openAccounts')), 'small')),
    h('label', { className: 'check' }, useMsName, 'Utiliser le pseudo Microsoft'),
    h('label', { className: 'check' }, useMsSkin, 'Utiliser le skin Microsoft')),
  foot));
}

// ---- Multijoueur & Amis ----
async function viewMulti() {
  const i = active();
  const [m, f] = await Promise.all([call('multiplayer'), call('friends').catch(() => ({ configured: false, friends: [], incoming: [], outgoing: [], invites: [] }))]);
  const mmc = i.source === 'multimc';
  const items = mmc ? await call('content', i.id) : [];
  const hasE4mc = items.some((c) => c.id === 'e4mc' || c.id === 'e4mc_minecraft');
  const hasCsl = items.some((c) => /customskinloader/i.test(c.id || c.name || ''));
  const addr = h('input', { placeholder: 'Adresse ou lien d\'invitation', ariaLabel: 'Adresse ou lien d\'invitation' });
  const join = async () => {
    const v = addr.value.trim();
    if (/^modbench:|#/i.test(v)) return sharedDialog(await call('readLink', v));
    if (v) await call('launch', i.id, v);
  };
  const joinFriend = async (address, packShare) => {
    if (packShare) {
      const p = await call('readLink', `modbench://${packShare}`);
      if (i.mc === p.mc && i.loader === p.loader) return call('launch', i.id, address);
      return sharedDialog(p);
    }
    await call('launch', i.id, address);
  };

  const friendCodeInput = h('input', { placeholder: 'Code ami (ex: MB-ABCD-1234)', ariaLabel: 'Code ami' });
  const addFriend = async () => {
    const code = friendCodeInput.value.trim();
    if (!code) return;
    await call('addFriend', code);
    friendCodeInput.value = '';
    draw();
  };

  const sortedFriends = [...(f.friends || [])].sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName));
  const friendRows = sortedFriends.map((fr) => {
    const statusText = fr.e4mcAddress
      ? `Héberge : ${fr.instanceName || 'une partie'}${fr.mcVersion ? ` (${fr.mcVersion})` : ''}`
      : fr.status === 'playing'
        ? `En jeu : ${fr.instanceName || 'Minecraft'}`
        : fr.online ? 'En ligne' : 'Hors ligne';
    return h('div', { className: 'item' },
      skinFace(fr, 36),
      h('div', { className: 'grow' },
        h('div', { className: 't' }, h('span', { className: `dot ${fr.online ? (fr.e4mcAddress ? 'host' : 'on') : ''}` }), fr.displayName),
        h('p', {}, statusText)),
      fr.e4mcAddress ? btn('Rejoindre', busy(() => joinFriend(fr.e4mcAddress, fr.packShare)), 'go') : null,
      !fr.e4mcAddress && m.online && fr.online ? btn('Inviter', busy(() => call('inviteFriend', fr.id, m.online)), 'small') : null,
      btn('×', async () => { await call('removeFriend', fr.id); draw(); }, 'plain'));
  });

  const friendsSection = !f.configured
    ? [
      h('h2', { className: 'sec' }, 'Amis ModBench'),
      h('div', { className: 'field' },
        h('div', { className: 'grow path' }, 'Configure l\'adresse du service Cloudflare dans Réglages pour ajouter des amis, voir qui est en ligne et rejoindre leur partie en un clic.'),
        btn('Ouvrir les réglages', go('settings'))),
    ]
    : [
      h('h2', { className: 'sec' }, 'Amis ModBench'),
      h('div', { className: 'bar' },
        profile().friendCode ? h('span', { className: 'code-pill' }, `Mon code : ${profile().friendCode}`) : null,
        profile().friendCode ? btn('Copier', () => { navigator.clipboard.writeText(profile().friendCode); toast('Code ami copié'); }, 'small') : null,
        friendCodeInput,
        btn('Ajouter', busy(addFriend), 'go')),
      ...(f.invites || []).map((inv) => h('div', { className: 'item' },
        h('div', { className: 'grow' },
          h('div', { className: 't' }, `Invitation de ${(inv.from && inv.from.displayName) || inv.fromName || 'un ami'}`),
          h('p', {}, `${inv.instanceName || 'Partie en ligne'} · ${inv.e4mcAddress}`)),
        btn('Rejoindre', busy(async () => { await joinFriend(inv.e4mcAddress, inv.packShare); await call('dismissInvite', inv.id); draw(); }), 'go'),
        btn('Ignorer', async () => { await call('dismissInvite', inv.id); draw(); }, 'plain'))),
      ...(f.incoming || []).map((req) => h('div', { className: 'item' },
        skinFace(req, 36),
        h('div', { className: 'grow' }, h('div', { className: 't' }, req.displayName), h('p', {}, `Demande d'ami · ${req.friendCode}`)),
        btn('Accepter', busy(async () => { await call('respondFriend', req.id, true); draw(); }), 'go'),
        btn('Refuser', async () => { await call('respondFriend', req.id, false); draw(); }, 'plain'))),
      ...(friendRows.length ? friendRows : [h('p', { className: 'sub' }, 'Aucun ami pour l\'instant. Partage ton code ami ou ajoutes-en un ci-dessus.')]),
    ];

  return [
    ...friendsSection,
    h('h2', { className: 'sec' }, 'Héberger une partie (e4mc)'),
    m.online ? h('div', { className: 'item' }, h('div', { className: 'grow' }, h('div', { className: 't' }, 'Dernier monde ouvert en ligne'), h('p', {}, m.online)), btn('Copier l\'invitation', busy(() => call('invite', m.online)), 'go')) : null,
    hasE4mc ? h('p', { className: 'sub' }, 'En jeu : Échap, puis « Ouvrir au LAN ». Tes amis verront automatiquement le bouton « Rejoindre ».')
      : h('div', { className: 'field' }, h('div', { className: 'grow path' }, 'Joue avec des amis à distance, sans serveur ni réglage de box. Utilise le mod libre e4mc, qui relaie la partie par Internet.'), btn('Activer e4mc', busy(async () => { await call('enableOnline'); draw(); }), 'go')),
    mmc && !hasCsl ? h('div', { className: 'field' }, h('div', { className: 'grow path' }, 'Pour voir les skins virtuels de tes amis en jeu, installe CustomSkinLoader sur cette instance.'), btn('Activer les skins', busy(async () => { await call('enableSkins'); draw(); }))) : null,
    h('h2', { className: 'sec' }, 'Rejoindre par adresse ou lien'),
    h('div', { className: 'bar' }, addr, btn('Rejoindre', busy(join), 'go')),
    h('h2', { className: 'sec' }, 'Sur ton réseau local'),
    ...(m.lan.length ? m.lan.map((w) => h('div', { className: 'item' }, h('div', { className: 'grow' }, h('div', { className: 't' }, w.name), h('p', {}, w.address)), btn('Rejoindre', busy(() => call('launch', i.id, w.address)), 'go')))
      : [h('p', { className: 'sub' }, 'Aucun monde ouvert. Ils apparaissent ici dès que quelqu\'un clique sur « Ouvrir au LAN ».')]),
  ].filter(Boolean);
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
  const socialUrl = h('input', { value: s.socialApi || '', placeholder: 'https://modbench-social.<sous-domaine>.workers.dev', ariaLabel: 'Service Cloudflare Amis' });
  const links = Object.entries(s.links || {});
  const name = (id) => (S.instances.find((i) => i.id === id) || { name: 'instance supprimée' }).name;
  return [h('h2', { className: 'sec' }, 'Dossiers'),
    folder('multimc', 'MultiMC', 'Non défini'), folder('curseforge', 'Profils CurseForge', 'Non défini'), folder('watch', 'Dossier surveillé', 'Non défini'),
    h('h2', { className: 'sec' }, 'Installation automatique'),
    check('auto', 'Installer dès qu\'un fichier compatible arrive dans le dossier surveillé'),
    check('trashOriginal', 'Mettre l\'original à la corbeille après installation'),
    h('h2', { className: 'sec' }, 'Amis & Profils (Cloudflare)'),
    h('div', { className: 'field' }, h('div', { className: 'grow' }, h('div', { className: 'path' }, 'Petit service serverless qui relie les joueurs (code ami, statut en ligne, invitations). La partie reste hébergée sur ton PC via e4mc.'))),
    h('div', { className: 'field' }, socialUrl, btn('Enregistrer', () => quiet(call('setSocialApi', socialUrl.value)), 'go')),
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

function skinEditorDialog(initialBase64, onSave) {
  const ed = document.createElement('dialog');
  ed.className = 'wide-dlg';
  document.body.append(ed);

  const tex = document.createElement('canvas');
  tex.width = 64;
  tex.height = 64;
  const tg = tex.getContext('2d', { willReadFrequently: true });

  const PARTS = [
    { id: 'face', label: 'Visage', x: 8, y: 8, w: 8, h: 8 },
    { id: 'head_back', label: 'Tête (dos)', x: 24, y: 8, w: 8, h: 8 },
    { id: 'torso', label: 'Torse', x: 20, y: 20, w: 8, h: 12 },
    { id: 'torso_back', label: 'Torse (dos)', x: 32, y: 20, w: 8, h: 12 },
    { id: 'arm', label: 'Bras', x: 44, y: 20, w: 4, h: 12, pair: { x: 36, y: 52 } },
    { id: 'leg', label: 'Jambes', x: 4, y: 20, w: 4, h: 12, pair: { x: 20, y: 52 } },
    { id: 'all', label: 'Tout (64×64)', x: 0, y: 0, w: 64, h: 64 },
  ];
  const PALETTE = ['#111111', '#ffffff', '#c6906b', '#8d5524', '#4a3222', '#ef4444', '#f97316', '#eab308', '#22c55e', '#059669', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#64748b'];

  let part = PARTS[0];
  let tool = 'draw';
  let color = '#22c55e';
  let mirror = true;
  let painting = false;

  const editorCanvas = h('canvas', { width: 256, height: 256, className: 'ed-canvas' });
  const eg = editorCanvas.getContext('2d');
  const prevFront = h('canvas', { width: 96, height: 192, className: 'ed-prev' });
  const prevBack = h('canvas', { width: 96, height: 192, className: 'ed-prev' });

  const renderPreview = () => {
    const drawChar = (c, back) => {
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, c.width, c.height);
      const u = 6; // 16 * 6 = 96, 32 * 6 = 192
      // Tete (8x8)
      g.drawImage(tex, back ? 24 : 8, 8, 8, 8, 4 * u, 0, 8 * u, 8 * u);
      // Torse (8x12)
      g.drawImage(tex, back ? 32 : 20, 20, 8, 12, 4 * u, 8 * u, 8 * u, 12 * u);
      // Bras (4x12)
      g.drawImage(tex, back ? 52 : 44, 20, 4, 12, 0, 8 * u, 4 * u, 12 * u);
      g.drawImage(tex, back ? 44 : 36, 52, 4, 12, 12 * u, 8 * u, 4 * u, 12 * u);
      // Jambes (4x12)
      g.drawImage(tex, back ? 12 : 4, 20, 4, 12, 4 * u, 20 * u, 4 * u, 12 * u);
      g.drawImage(tex, back ? 28 : 20, 52, 4, 12, 8 * u, 20 * u, 4 * u, 12 * u);
    };
    drawChar(prevFront, false);
    drawChar(prevBack, true);
  };

  const renderEditor = () => {
    eg.imageSmoothingEnabled = false;
    eg.clearRect(0, 0, 256, 256);
    // Damier de fond
    const cellW = 256 / part.w;
    const cellH = 256 / part.h;
    const cell = Math.min(cellW, cellH);
    const ox = Math.floor((256 - part.w * cell) / 2);
    const oy = Math.floor((256 - part.h * cell) / 2);
    for (let y = 0; y < part.h; y++) {
      for (let x = 0; x < part.w; x++) {
        eg.fillStyle = (x + y) % 2 ? '#262626' : '#1f1f1f';
        eg.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
    eg.drawImage(tex, part.x, part.y, part.w, part.h, ox, oy, part.w * cell, part.h * cell);
    eg.strokeStyle = 'rgba(255,255,255,0.08)';
    eg.lineWidth = 1;
    if (part.w <= 16) {
      for (let x = 0; x <= part.w; x++) { eg.beginPath(); eg.moveTo(ox + x * cell, oy); eg.lineTo(ox + x * cell, oy + part.h * cell); eg.stroke(); }
      for (let y = 0; y <= part.h; y++) { eg.beginPath(); eg.moveTo(ox, oy + y * cell); eg.lineTo(ox + part.w * cell, oy + y * cell); eg.stroke(); }
    }
    renderPreview();
  };

  const plot = (px, py, hex, erase = false) => {
    if (px < 0 || py < 0 || px >= 64 || py >= 64) return;
    if (erase) tg.clearRect(px, py, 1, 1);
    else { tg.fillStyle = hex; tg.fillRect(px, py, 1, 1); }
  };

  const floodFill = (rx, ry, targetHex, erase) => {
    const start = tg.getImageData(part.x + rx, part.y + ry, 1, 1).data;
    const key = (d) => `${d[0]},${d[1]},${d[2]},${d[3]}`;
    const startKey = key(start);
    const stack = [[rx, ry]];
    const seen = new Set();
    while (stack.length) {
      const [cx, cy] = stack.pop();
      const k = `${cx},${cy}`;
      if (seen.has(k) || cx < 0 || cy < 0 || cx >= part.w || cy >= part.h) continue;
      const d = tg.getImageData(part.x + cx, part.y + cy, 1, 1).data;
      if (key(d) !== startKey) continue;
      seen.add(k);
      plot(part.x + cx, part.y + cy, targetHex, erase);
      if (part.pair && mirror) plot(part.pair.x + cx, part.pair.y + cy, targetHex, erase);
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
  };

  const applyAt = (ev) => {
    const rect = editorCanvas.getBoundingClientRect();
    const cell = Math.min(256 / part.w, 256 / part.h);
    const ox = Math.floor((256 - part.w * cell) / 2);
    const oy = Math.floor((256 - part.h * cell) / 2);
    const rx = Math.floor(((ev.clientX - rect.left) * (256 / rect.width) - ox) / cell);
    const ry = Math.floor(((ev.clientY - rect.top) * (256 / rect.height) - oy) / cell);
    if (rx < 0 || ry < 0 || rx >= part.w || ry >= part.h) return;
    if (tool === 'pick') {
      const d = tg.getImageData(part.x + rx, part.y + ry, 1, 1).data;
      if (d[3] > 0) {
        color = '#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join('');
        colorInput.value = color;
      }
      tool = 'draw';
      drawTools();
      return;
    }
    if (tool === 'fill') {
      floodFill(rx, ry, color, false);
      renderEditor();
      return;
    }
    const erase = tool === 'erase';
    plot(part.x + rx, part.y + ry, color, erase);
    if (mirror) {
      if (part.pair) plot(part.pair.x + (part.w - 1 - rx), part.pair.y + ry, color, erase);
      else if (part.w <= 16) plot(part.x + (part.w - 1 - rx), part.y + ry, color, erase);
    }
    renderEditor();
  };

  editorCanvas.onpointerdown = (e) => { painting = true; editorCanvas.setPointerCapture(e.pointerId); applyAt(e); };
  editorCanvas.onpointermove = (e) => { if (painting && (tool === 'draw' || tool === 'erase')) applyAt(e); };
  editorCanvas.onpointerup = () => { painting = false; };

  const partBar = h('div', { className: 'seg' });
  const drawParts = () => partBar.replaceChildren(...PARTS.map((p) => btn(p.label, () => { part = p; drawParts(); renderEditor(); }, p === part ? 'on' : '')));
  partBar.onclick = (e) => {
    const idx = [...partBar.children].indexOf(e.target);
    if (idx >= 0) [...partBar.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === idx)));
  };

  const colorInput = h('input', { type: 'color', value: color, oninput: (e) => { color = e.target.value; tool = 'draw'; drawTools(); } });
  const toolBar = h('div', { className: 'bar' });
  const drawTools = () => {
    toolBar.replaceChildren(
      ...[['draw', 'Crayon'], ['erase', 'Gomme'], ['fill', 'Remplir'], ['pick', 'Pipette']].map(([id, label]) =>
        btn(label, () => { tool = id; drawTools(); }, tool === id ? 'go small' : 'small')),
      h('label', { className: 'check', style: 'margin-left:auto' }, h('input', { type: 'checkbox', checked: mirror, onchange: (e) => { mirror = e.target.checked; } }), 'Miroir'),
    );
  };
  const palBar = h('div', { className: 'pal' }, colorInput, ...PALETTE.map((c) => h('button', {
    type: 'button', className: 'swatch', style: `background:${c}`, title: c,
    onclick: () => { color = c; colorInput.value = c; if (tool === 'erase' || tool === 'pick') { tool = 'draw'; drawTools(); } },
  })));

  drawParts();
  partBar.firstChild.setAttribute('aria-selected', 'true');
  drawTools();

  const img = new Image();
  img.onload = () => { tg.clearRect(0, 0, 64, 64); tg.drawImage(img, 0, 0, 64, 64); renderEditor(); };
  img.src = `data:image/png;base64,${initialBase64}`;

  ed.replaceChildren(
    h('h2', {}, 'Éditeur de skin ModBench'),
    partBar,
    h('div', { className: 'ed-wrap' },
      h('div', { className: 'ed-left' }, toolBar, editorCanvas, palBar),
      h('div', { className: 'ed-right' },
        h('div', { className: 'sub' }, 'Aperçu en direct (visible par les autres joueurs)'),
        h('div', { className: 'ed-prevs' }, prevFront, prevBack))),
    h('div', { className: 'acts', style: 'margin-top:14px' },
      btn('Annuler', () => { ed.close(); ed.remove(); }),
      btn('Appliquer ce skin', () => {
        const b64 = tex.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
        ed.close();
        ed.remove();
        onSave(b64);
      }, 'go')),
  );
  ed.onclose = () => ed.remove();
  ed.showModal();
}

function crashDialog(info) {
  const cd = document.createElement('dialog');
  cd.className = 'wide-dlg';
  document.body.append(cd);
  let mode = info.crashReport ? 'report' : 'log';
  const pre = h('pre', { className: 'crash-log' });
  const tabs = h('div', { className: 'seg' });
  const renderLog = () => {
    const text = mode === 'report' ? (info.crashReport || 'Aucun rapport de crash.') : (info.latestLog || 'Journal vide.');
    pre.textContent = text;
    tabs.replaceChildren(
      info.crashReport ? h('button', { type: 'button', 'aria-selected': String(mode === 'report'), onclick: () => { mode = 'report'; renderLog(); } }, info.crashFile || 'Rapport de crash') : null,
      h('button', { type: 'button', 'aria-selected': String(mode === 'log'), onclick: () => { mode = 'log'; renderLog(); } }, 'latest.log'),
    );
    if (mode === 'log') pre.scrollTop = pre.scrollHeight;
  };
  renderLog();
  cd.replaceChildren(
    h('h2', {}, `Minecraft a planté — ${info.instanceName}`),
    h('p', { className: 'sub', style: 'margin:0 0 10px' }, `${info.mc}${info.loader ? ` · ${LOADER[info.loader] || info.loader}` : ''}${info.exitCode ? ` · code ${info.exitCode}` : ''}`),
    h('div', { className: 'crash-summary' }, info.summary),
    tabs,
    pre,
    h('div', { className: 'acts', style: 'margin-top:12px' },
      btn('Ouvrir le dossier logs', () => quiet(call('openFolder', info.instanceId, info.crashReport ? 'crash-reports' : 'logs'))),
      btn('Copier les logs', () => { navigator.clipboard.writeText(pre.textContent); toast('Logs copiés'); }, 'go'),
      btn('Fermer', () => { cd.close(); cd.remove(); })),
  );
  cd.onclose = () => cd.remove();
  cd.showModal();
}

// ---- Evenements ----
$('#account').onclick = accountDialog;
bench.on('crash', crashDialog);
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
