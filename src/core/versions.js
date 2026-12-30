'use strict';
// Comparaison de versions Minecraft et lecture des plages declarees par les mods.
// Toutes les fonctions rendent null quand la plage n'est pas interpretable (snapshots, etc.).
const clean = (v) => String(v).trim().replace(/[-+].*$/, '');
const isNumeric = (v) => /^\d+(\.\d+)*$/.test(v);

function cmp(a, b) {
  const x = clean(a).split('.').map(Number);
  const y = clean(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

// Plage Maven : [1.20,1.21) — utilisee par Forge et NeoForge
function inMavenRange(range, version) {
  if (!range || !isNumeric(clean(version))) return null;
  const r = String(range).trim();
  if (r === '*' || r === '') return true;
  const groups = [...r.matchAll(/([[(])([^\])]*)([\])])/g)];
  if (!groups.length) return isNumeric(clean(r)) ? cmp(version, r) >= 0 : null;
  for (const [, open, body, close] of groups) {
    const parts = body.split(',').map((s) => clean(s));
    if (parts.some((p) => p && !isNumeric(p))) return null;
    if (parts.length === 1) {
      if (!parts[0] || cmp(version, parts[0]) === 0) return true;
      continue;
    }
    const [lo, hi] = parts;
    const okLo = !lo || (open === '[' ? cmp(version, lo) >= 0 : cmp(version, lo) > 0);
    const okHi = !hi || (close === ']' ? cmp(version, hi) <= 0 : cmp(version, hi) < 0);
    if (okLo && okHi) return true;
  }
  return false;
}

// Predicat Fabric : ">=1.21 <1.22", "~1.21.1", "1.21.x", ou tableau (= OU)
function inFabricRange(pred, version) {
  if (pred == null || !isNumeric(clean(version))) return null;
  if (Array.isArray(pred)) {
    const res = pred.map((p) => inFabricRange(p, version));
    return res.includes(true) ? true : res.includes(null) ? null : false;
  }
  if (typeof pred !== 'string') return null;
  let ok = true;
  for (const tok of pred.trim().split(/\s+/)) {
    if (!tok || tok === '*') continue;
    const m = tok.match(/^(>=|<=|>|<|=|~|\^)?(.+)$/);
    const op = m[1] || '=';
    let v = clean(m[2]);
    if (/\.[xX*]$/.test(v)) {
      const prefix = v.replace(/(\.[xX*])+$/, '');
      if (!isNumeric(prefix)) return null;
      const n = prefix.split('.').length;
      const head = clean(version).split('.').concat(['0', '0', '0']).slice(0, n).join('.');
      if (cmp(head, prefix) !== 0) ok = false;
      continue;
    }
    if (!isNumeric(v)) return null;
    const c = cmp(version, v);
    const p = v.split('.').map(Number);
    const t = {
      '>=': c >= 0, '<=': c <= 0, '>': c > 0, '<': c < 0, '=': c === 0,
      '~': c >= 0 && cmp(version, `${p[0]}.${(p[1] || 0) + 1}`) < 0,
      '^': c >= 0 && cmp(version, `${p[0] + 1}`) < 0,
    };
    if (!t[op]) ok = false;
  }
  return ok;
}

function javaFor(mc) {
  const v = clean(mc);
  if (!isNumeric(v)) return null;
  if (cmp(v, '26') >= 0) return 25;
  if (cmp(v, '1.20.5') >= 0) return 21;
  if (cmp(v, '1.17') >= 0) return 17;
  return 8;
}

module.exports = { cmp, inMavenRange, inFabricRange, javaFor };
