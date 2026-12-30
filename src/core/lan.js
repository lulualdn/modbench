'use strict';
const dgram = require('dgram');
/** Ecoute les mondes ouverts au reseau local (annonces de Minecraft). */
function listenLan(onChange) {
  const worlds = new Map();
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('message', (buf, from) => {
    const t = buf.toString('utf8').slice(0, 500);
    const port = +(t.match(/\[AD\](?:[^[]*:)?(\d{1,5})\[\/AD\]/) || [])[1];
    if (!port || port > 65535) return;
    const address = `${from.address}:${port}`;
    const isNew = !worlds.has(address);
    worlds.set(address, { address, name: (t.match(/\[MOTD\](.*?)\[\/MOTD\]/s) || [])[1]?.replace(/§./g, '') || 'Monde local', seen: Date.now() });
    if (isNew) onChange([...worlds.values()]);
  });
  s.on('error', () => s.close());
  s.bind(4445, () => { try { s.addMembership('224.0.2.60'); } catch { /* pas de reseau */ } });
  setInterval(() => {
    const before = worlds.size;
    for (const [k, w] of worlds) if (Date.now() - w.seen > 6000) worlds.delete(k);
    if (worlds.size !== before) onChange([...worlds.values()]);
  }, 2000).unref();
}
module.exports = { listenLan };
