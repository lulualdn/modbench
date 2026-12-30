'use strict';
// Pilote l'app reelle dans un bac a sable : node test/e2e.js <dossier> [profil CurseForge a copier]
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const root = path.resolve(process.argv[2]);
const sample = process.argv[3];
fs.rmSync(root, { recursive: true, force: true });
const P = (...a) => path.join(root, ...a);
for (const d of ['MultiMC/instances', 'cf/Profil', 'dl', 'data']) fs.mkdirSync(P(d), { recursive: true });
fs.writeFileSync(P('MultiMC/MultiMC.exe'), '');
if (sample) for (const f of ['minecraftinstance.json', 'mods', 'options.txt']) fs.cpSync(path.join(sample, f), P('cf/Profil', f), { recursive: true });
fs.writeFileSync(P('data/reglages.json'), JSON.stringify({ multimc: P('MultiMC'), curseforge: P('cf'), watch: P('dl') }));

const app = spawn(process.env.APP_EXE || require('electron'), [...(process.env.APP_EXE ? [] : [path.join(__dirname, '..')]), '--remote-debugging-port=9333'], { env: { ...process.env, MODBENCH_DATA: P('data') }, stdio: ['ignore', 'pipe', 'pipe'] });
app.stderr.on('data', (d) => { if (/Error|TypeError/.test(d) && !/ERROR:/.test(d)) console.log('stderr', String(d).slice(0, 400)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function connect(match) {
  for (let i = 0; i < 60; i++) {
    try {
      const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(match);
      if (t) {
        const ws = new WebSocket(t.webSocketDebuggerUrl);
        await new Promise((r) => { ws.onopen = r; });
        let n = 0; const wait = new Map();
        ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) wait.get(d.id)(d); else if (d.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', d.params.exceptionDetails.exception?.description); };
        const cmd = (method, params = {}) => new Promise((r) => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
        await cmd('Runtime.enable');
        return {
          cmd,
          ev: async (expression) => { const r = (await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
          shot: async (f) => fs.writeFileSync(P(f), Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')),
        };
      }
    } catch { /* pas encore pret */ }
    await sleep(300);
  }
  throw new Error('app injoignable');
}
let failed = 0;
const step = async (name, fn) => { try { console.log('ok  ', name, JSON.stringify(await fn() ?? '')); } catch (e) { failed++; console.log('FAIL', name, e.message); } };
const until = async (fn, what, ms = 25000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`délai dépassé : ${what}`); await sleep(200); } };
const ok = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const ui = await connect((t) => t.type === 'page' && /index\.html/.test(t.url));
  const click = (text, scope = 'body') => ui.ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(scope)}+' button')].find(b=>b.textContent.startsWith(${JSON.stringify(text)})&&!b.disabled);if(!b)throw new Error('bouton absent: '+${JSON.stringify(text)});b.click()})()`);
  const mods = () => { try { return fs.readdirSync(P('MultiMC/instances/Essai/.minecraft/mods')); } catch { return []; } };
  await sleep(800);
  if (sample) await step('profil CurseForge lu', async () => { await ui.shot('0-cf.png'); return ui.ev("bench.call('content','cf:Profil').then(l=>l.length+' contenus, '+l.filter(x=>x.version).length+' avec version')"); });
  await step('création via le dialogue', async () => {
    await click('Installations', '#tabs'); await click('Nouvelle', '#view');
    await until(() => ui.ev("document.querySelectorAll('dialog select').length===3"), 'dialogue');
    await ui.ev("(()=>{const [mc]=document.querySelectorAll('dialog select');mc.value='1.21.1';mc.dispatchEvent(new Event('change'));document.querySelector('dialog input').value='Essai'})()");
    await until(() => ui.ev("!document.querySelector('dialog .go').disabled"), 'versions du chargeur');
    await ui.shot('1-dialogue.png');
    await click('Créer', 'dialog');
    await until(() => ui.ev("S.active==='mmc:Essai'"), 'instance active');
    return fs.readFileSync(P('MultiMC/instances/Essai/instance.cfg'), 'utf8').split('\n').slice(-3).join(' ') + fs.readFileSync(P('MultiMC/instances/Essai/mmc-pack.json'), 'utf8').replace(/\s+/g, '');
  });
  await step('Modrinth : recherche + installation avec dépendances', async () => {
    await click('Parcourir', '#tabs');
    await ui.ev("(()=>{const i=document.querySelector('#view input[type=search]');i.value='mod menu';i.dispatchEvent(new Event('input'))})()");
    await until(() => ui.ev("document.querySelector('#view .t')?.textContent.startsWith('Mod Menu')"), 'résultats');
    await sleep(700);
    await ui.shot('2-parcourir.png');
    await click('Installer', '#view .item');
    await until(() => ui.ev("[...document.querySelectorAll('#view .item button')].some(b=>b.textContent==='Installé')"), 'installation', 40000);
    ok(mods().length >= 2, 'dépendance absente');
    return mods();
  });
  await step('dépendances déjà présentes non retéléchargées', async () => {
    const n = mods().length;
    await ui.ev("bench.call('install',{source:'modrinth',id:'mOgUt4GM',type:'mod'})");
    ok(mods().length === n, `doublons : ${mods()}`);
  });
  const jar = async (slug, loader) => { const q = `loaders=["${loader}"]&game_versions=["1.21.1"]`; const v = (await (await fetch(`https://api.modrinth.com/v2/project/${slug}/version?${q}`)).json())[0]; const f = v.files.find((x) => x.primary) || v.files[0]; return [f.filename, Buffer.from(await (await fetch(f.url)).arrayBuffer())]; };
  await step('détection dans Téléchargements (façon Chrome)', async () => {
    const [n, b] = await jar('lithium', 'fabric');
    fs.writeFileSync(P('dl/x.crdownload'), b);
    fs.renameSync(P('dl/x.crdownload'), P('dl', n));
    await until(() => mods().includes(n), n);
    ok(fs.existsSync(P('dl', n)), 'original disparu');
    return n;
  });
  await step('mauvais chargeur mis en attente, zip quelconque ignoré', async () => {
    const [n, b] = await jar('jei', 'neoforge');
    fs.writeFileSync(P('dl', n), b);
    const zip = new (require('yazl').ZipFile)(); zip.addBuffer(Buffer.from('x'), 'photo.txt'); zip.end(); zip.outputStream.pipe(fs.createWriteStream(P('dl/vacances.zip')));
    await until(() => ui.ev("S.inbox.some(x=>x.status==='held')"), 'attente');
    await sleep(2000);
    ok(!mods().includes(n), 'installé à tort');
    ok(!(await ui.ev("S.inbox.some(x=>x.name==='vacances.zip')")), 'zip non ignoré');
    await click('Fichiers détectés', '#side'); await sleep(400); await ui.shot('3-detectes.png');
    return ui.ev("S.inbox.find(x=>x.status==='held').note");
  });
  await step('mises à jour', async () => {
    const old = (await (await fetch('https://api.modrinth.com/v2/project/sodium/version?loaders=["fabric"]&game_versions=["1.21.1"]')).json()).at(-1).files[0];
    fs.writeFileSync(P('MultiMC/instances/Essai/.minecraft/mods', old.filename), Buffer.from(await (await fetch(old.url)).arrayBuffer()));
    await click('Minecraft', '#side'); await click('Contenu', '#tabs');
    await until(() => ui.ev("[...document.querySelectorAll('#view button')].some(b=>b.textContent.startsWith('Chercher'))&&[...document.querySelectorAll('#view .t')].some(t=>/sodium/i.test(t.textContent))"), 'liste');
    await click('Chercher les mises à jour', '#view');
    await until(() => ui.ev("[...document.querySelectorAll('#view button')].some(b=>b.textContent.startsWith('Tout mettre'))"), 'mise à jour trouvée');
    await ui.shot('4-installes.png');
    await click('Tout mettre', '#view');
    await until(() => !mods().includes(old.filename), 'ancien retiré');
    return [old.filename, mods().filter((m) => /sodium/.test(m))];
  });
  await step('site web : clic de téléchargement → mods', async () => {
    await ui.ev("goWeb('https://modrinth.com/mod/ferrite-core/versions?g=1.21.1&l=fabric')");
    const web = await connect((t) => t.type === 'webview');
    await until(() => web.ev("!!document.querySelector('a[href*=\"ferritecore-7\"]')"), 'lien');
    await ui.shot('5-web.png');
    await web.ev("document.querySelector('a[href*=\"ferritecore-7\"]').click()");
    await until(() => mods().some((m) => /ferrite/i.test(m)), 'jar du site');
    await until(() => !fs.readdirSync(P('data/telechargements')).length, 'zone de transit vidée', 5000);
    return web.ev("typeof require + ' ' + typeof bench");
  });
  await step('CurseForge dans l\'app', async () => {
    await ui.ev("goWeb('https://www.curseforge.com/minecraft/search?class=mc-mods&search=jei&version=1.21.1&gameVersionTypeId=4')");
    await sleep(6000);
    await ui.shot('6-curseforge.png');
    const web = await connect((t) => t.type === 'webview');
    // la verification Cloudflare eventuelle revient a l'utilisateur : on ne la contourne pas
    return web.ev("document.title+' | '+document.body.innerText.slice(0,120)");
  });
  await step('partage : lien puis import', async () => {
    const p = await ui.ev("bench.call('shareLink','mmc:Essai')");
    const id = await ui.ev(`bench.call('importShared',${JSON.stringify(p)})`);
    const n = fs.readdirSync(P('MultiMC/instances', id.slice(4), '.minecraft/mods')).length;
    ok(n === p.mods.length && n > 3, `${n}/${p.mods.length}`);
    await ui.ev("bench.call('activate','mmc:Essai')"); return [n, p.missing];
  });
  await step('multijoueur : activation et monde local', async () => {
    await ui.ev("bench.call('enableOnline')");
    const s = require('dgram').createSocket('udp4'); const t = setInterval(() => s.send('[MOTD]Test LAN[/MOTD][AD]54321[/AD]', 4445, '224.0.2.60'), 500);
    await click('Minecraft', '#side'); await click('Multijoueur', '#tabs');
    await until(() => ui.ev("document.querySelector('#view').textContent.includes('Test LAN')"), 'monde LAN', 8000);
    await ui.shot('8-multi.png'); clearInterval(t); s.close();
    await click('Jouer', '#tabs'); await sleep(500); await ui.shot('9-jouer.png');
    return mods().filter((m) => /e4mc/i.test(m));
  });
  await step('modpack Modrinth → nouvelle instance', async () => {
    const r = await ui.ev("bench.call('search','modrinth',{type:'modpack',query:'adrenaline'}).then(r=>bench.call('install',{source:'modrinth',id:r.hits[0].id,type:'modpack'}))");
    const d = P('MultiMC/instances', r.created.slice(4), '.minecraft');
    ok(fs.readdirSync(path.join(d, 'mods')).length > 0, 'pack vide');
    return [r.created, fs.readdirSync(path.join(d, 'mods')).length + ' mods', fs.readdirSync(d)];
  });
  if (sample) await step('copie liée vers MultiMC puis synchronisation', async () => {
    const id = await ui.ev("bench.call('copyProfile','cf:Profil',{link:true,worlds:false})");
    const dst = P('MultiMC/instances', id.slice(4), '.minecraft/mods');
    ok(fs.readdirSync(dst).length === fs.readdirSync(P('cf/Profil/mods')).length, 'copie incomplète');
    const src = fs.readdirSync(P('cf/Profil/mods')).find((f) => f.endsWith('.jar'));
    fs.rmSync(path.join(dst, src));
    fs.copyFileSync(P('cf/Profil/mods', src), P('cf/Profil/mods/nouveau.jar'));
    await until(() => fs.existsSync(path.join(dst, 'nouveau.jar')), 'synchronisation');
    return id;
  });
  await step('réglages, fichier hors instance refusé', async () => {
    await click('Réglages', '#side-end'); await sleep(300); await ui.shot('7-reglages.png');
    const r = await ui.ev("bench.call('remove','mmc:Essai','C:/Windows/win.ini').then(()=>'supprimé',e=>e.message)");
    ok(/hors/.test(r), r); return r;
  });
  console.log(failed ? `${failed} échec(s)` : 'tout passe');
  app.kill(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); app.kill(); process.exit(1); });
