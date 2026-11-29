// Assemblage de LeSacAPDF : modules de src/ -> www/js/ (minifiés, découpés en lots
// chargés à la demande) et service worker www/sw.js (liste des fichiers, version du cache).
// Usage : node tools/build.mjs [--watch]
// © 2026 LESACA Julien — Tous droits réservés.
import * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, rmSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const www = join(root, "www"), out = join(www, "js");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const BANNER = "/* LeSacAPDF " + pkg.version + " — © 2026 LESACA Julien — Tous droits réservés. */";

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const result = await esbuild.build({
  entryPoints: { app: join(root, "src", "main.js") },
  outdir: out,
  bundle: true,
  format: "esm",
  splitting: true,                       /* lots chargés à la demande (import()) */
  chunkNames: "lots/[name]-[hash]",
  minify: true,
  target: "es2020",           /* même syntaxe que le code d'origine (non transformé avant la 4.9) */
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  banner: { js: BANNER },
  legalComments: "none",
  charset: "utf8",
  metafile: true,
  logLevel: "warning"
});

/* liste des fichiers produits (pour le fonctionnement hors ligne) */
const files = [];
const walk = d => readdirSync(d).forEach(f => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); });
walk(out);
const js = files.filter(f => f.endsWith(".js")).map(f => relative(www, f).replace(/\\/g, "/")).sort();

/* version du cache : version de l'application + empreinte du code, de la page et du style */
const h = createHash("sha256");
for (const f of [...files.sort(), join(www, "index.html"), join(www, "css", "app.css")]) h.update(readFileSync(f));
const cacheVersion = "lesacapdf-v" + pkg.version + "-" + h.digest("hex").slice(0, 10);
const sw = readFileSync(join(root, "src", "sw.js"), "utf8")
  .replace("__CACHE_VERSION__", cacheVersion)
  .replace("/*__JS_FILES__*/", js.map(f => JSON.stringify(f)).join(", ") + ",");
writeFileSync(join(www, "sw.js"), sw);

/* bilan : ce qui est chargé au démarrage (entrée + lots importés statiquement, en cascade)
   et ce qui n'est chargé qu'à la demande (import()) */
const outs = result.metafile.outputs;
const entry = Object.keys(outs).find(f => outs[f].entryPoint);
const eager = new Set(), stack = [entry];
while (stack.length) { const f = stack.pop(); if (eager.has(f)) continue; eager.add(f);
  for (const im of outs[f].imports || []) if (im.kind === "import-statement" && outs[im.path]) stack.push(im.path); }
const size = f => { const b = readFileSync(join(root, f)); return [b.length, gzipSync(b, { level: 9 }).length]; };
const ko = n => (n / 1024).toFixed(1).replace(".", ",") + " Ko";
const sum = list => list.reduce((a, f) => { const [b, g] = size(f); return [a[0] + b, a[1] + g]; }, [0, 0]);
const js2 = Object.keys(outs).filter(f => f.endsWith(".js"));
const [eb, eg] = sum([...eager]), lazyList = js2.filter(f => !eager.has(f)), [lb, lg] = sum(lazyList);
console.log("LeSacAPDF " + pkg.version + " — cache " + cacheVersion);
console.log("  au démarrage : " + eager.size + " fichier(s), " + ko(eb) + " (" + ko(eg) + " compressé)");
console.log("  à la demande : " + lazyList.length + " fichier(s), " + ko(lb) + " (" + ko(lg) + " compressé)");
