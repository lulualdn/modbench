'use strict';
const fs = require('fs');
const path = require('path');

/** Analyse un rapport de crash ou log pour en extraire un resume lisible en francais. */
function diagnoseCrash(text) {
  const t = String(text || '');
  if (/OutOfMemoryError|Java heap space/i.test(t)) {
    return 'Mémoire insuffisante (OutOfMemoryError). Augmente la RAM allouée à l\'instance dans MultiMC.';
  }
  if (/UnsupportedClassVersionError|class file version/i.test(t)) {
    return 'Version de Java incompatible avec cette version de Minecraft ou un mod.';
  }
  if (/ModResolutionException|Incompatible mod set|Missing or unsupported mandatory dependencies|Requires version/i.test(t)) {
    return 'Conflit ou dépendance manquante entre mods. Vérifie les versions des mods et du chargeur.';
  }
  if (/MixinApplyError|MixinTransformerError|org\.spongepowered\.asm\.mixin/i.test(t)) {
    return 'Erreur de compatibilité Mixin : un mod n\'est probablement pas compatible avec cette version ou un autre mod.';
  }
  if (/GLFW error|Pixel format not accelerated|WGL|OpenGL/i.test(t)) {
    return 'Erreur graphique (OpenGL / pilotes vidéo). Mets à jour tes pilotes graphiques.';
  }
  const desc = t.match(/Description:\s*(.+)/);
  if (desc) return `Erreur : ${desc[1].trim()}`;
  const exc = t.match(/(?:Exception in thread [^\n]+|Caused by:|java\.lang\.\w+Exception)[^\n]*/);
  if (exc) return exc[0].trim();
  return 'Le jeu s\'est fermé de façon inattendue. Consulte les journaux ci-dessous pour plus de détails.';
}

/** Lit les N dernieres lignes d'un fichier texte sans charger un fichier geant en entier. */
function tailLines(file, maxLines = 250) {
  try {
    const st = fs.statSync(file);
    const size = st.size;
    const readBytes = Math.min(size, 128 * 1024);
    const buf = Buffer.alloc(readBytes);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, readBytes, size - readBytes); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines.slice(-maxLines).join('\n');
  } catch { return ''; }
}

/** Cherche un rapport de crash recent ou une erreur fatale dans latest.log apres launchTime. */
function inspectGameCrash(gameDir, launchTime) {
  if (!gameDir) return null;
  const crashDir = path.join(gameDir, 'crash-reports');
  let crashReport = '';
  let crashFile = null;
  try {
    const files = fs.readdirSync(crashDir)
      .filter((f) => /^crash-.*\.(txt|log)$/i.test(f))
      .map((f) => {
        const full = path.join(crashDir, f);
        return { name: f, full, mtime: fs.statSync(full).mtimeMs };
      })
      .filter((f) => f.mtime >= launchTime - 2000)
      .sort((a, b) => b.mtime - a.mtime);
    if (files.length) {
      crashFile = files[0].name;
      crashReport = fs.readFileSync(files[0].full, 'utf8').slice(0, 200000);
    }
  } catch { /* pas de dossier crash-reports */ }

  const logPath = path.join(gameDir, 'logs', 'latest.log');
  let latestLog = '';
  let logCrashed = false;
  try {
    const st = fs.statSync(logPath);
    if (st.mtimeMs >= launchTime - 2000) {
      latestLog = tailLines(logPath, 250);
      logCrashed = /---- Minecraft Crash Report ----|Exception in thread "main"|Failed to start the minecraft|Process exited with exit code [^0]|MixinApplyError|ModResolutionException|OutOfMemoryError/i.test(latestLog);
    }
  } catch { /* pas de latest.log */ }

  if (!crashReport && !logCrashed) return null;
  return {
    crashFile,
    crashReport,
    latestLog,
    summary: diagnoseCrash(crashReport || latestLog),
  };
}

module.exports = { diagnoseCrash, tailLines, inspectGameCrash };
