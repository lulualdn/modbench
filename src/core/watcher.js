'use strict';
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Signale les fichiers .jar/.zip/.mrpack qui arrivent dans un dossier, une fois leur ecriture terminee. */
class FolderWatcher {
  constructor(dir, onFile, { settle = 700 } = {}) {
    Object.assign(this, { dir, onFile, settle, seen: new Set(), closed: false });
    for (const [k] of this.scan()) this.seen.add(k);
    try {
      this.w = fs.watch(dir, () => this.kick());
      this.w.on('error', () => this.close());
    } catch { this.closed = true; }
  }
  scan() {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return out; }
    for (const n of names) {
      if (!/\.(jar|zip|mrpack)$/i.test(n)) continue;
      const f = path.join(this.dir, n);
      try { const s = fs.statSync(f); if (s.isFile()) out.push([`${n}|${s.size}|${s.mtimeMs}`, f, s.size]); } catch { /* disparu */ }
    }
    return out;
  }
  kick() {
    this.dirty = true;
    if (!this.running) this.running = this.loop().finally(() => { this.running = null; });
  }
  async loop() {
    // La cle contient taille + date : tant qu'elle change, le fichier est encore en cours d'ecriture
    let previous = new Set();
    while (!this.closed) {
      this.dirty = false;
      const fresh = this.scan().filter(([k]) => !this.seen.has(k));
      for (const [k, f, size] of fresh) {
        if (size > 0 && previous.has(k)) { this.seen.add(k); this.onFile(f); }
      }
      previous = new Set(fresh.filter(([k, , size]) => size > 0 && !this.seen.has(k)).map(([k]) => k));
      if (!previous.size && !this.dirty) return;
      await sleep(this.settle);
    }
  }
  close() { this.closed = true; if (this.w) this.w.close(); }
}
module.exports = { FolderWatcher };
