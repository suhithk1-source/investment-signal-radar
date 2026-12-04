// Signal Radar daily pipeline.
// Runs the same source, matching and scoring code as the website, on a server, once a day.
// Writes data/latest.json (every source's items), history.json (score and usage snapshots per company)
// and enrich.json (deeper second-step data for the top companies). The website reads these files on load.
//
// Run:  node pipeline/collect.mjs
// Optional environment variables:
//   GITHUB_TOKEN   raises GitHub's limit (GitHub Actions provides one automatically)
//   ENRICH_TOP     how many top companies get deep data (default 30)
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = ROOT;
const DATA = path.join(SITE, "data");
fs.mkdirSync(DATA, { recursive: true });

// A minimal browser-like environment so the website's own code runs unchanged.
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
  key: (i) => Array.from(store.keys())[i], get length() { return store.size; }
};
const ctx = { console, fetch: (u, o) => fetch(u, Object.assign({}, o, { headers: Object.assign({ "User-Agent": "signal-radar-pipeline" }, (o || {}).headers) })), AbortController, setTimeout, clearTimeout, URL, localStorage, Date, Math, JSON, Promise };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["config", "core", "sources", "engine"]) vm.runInContext(fs.readFileSync(path.join(SITE, "js", f + ".js"), "utf8"), ctx, { filename: f + ".js" });
const SR = ctx.SR;
SR.saveSettings({ githubToken: process.env.GITHUB_TOKEN || "", cacheMinutes: 30 });

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch (e) { return d; } };
const writeJson = (f, d) => fs.writeFileSync(path.join(DATA, f), JSON.stringify(d));
const t0 = Date.now();
const log = (...a) => console.log("[" + ((Date.now() - t0) / 1000).toFixed(1) + "s]", ...a);

// 1. Pull every source. Server-side requests are not limited by browser rules, so sources a browser can't reach work here.
const results = {}, status = {};
for (const src of SR.SOURCES) {
  try {
    results[src.id] = await src.run();
    status[src.id] = { ok: true, n: results[src.id].length };
    log("ok", src.id, results[src.id].length);
  } catch (e) {
    const prev = readJson("latest.json", {}).results || {};
    results[src.id] = prev[src.id] || [];
    status[src.id] = { ok: false, error: e.message, kept: results[src.id].length };
    log("FAIL", src.id, e.message);
  }
}

// 2. Match and score.
const ents = SR.buildEntities(results);
log("companies", ents.length);

// 3. History: append today's snapshot for each company (score + hard usage numbers).
const hist = readJson("history.json", { entities: {} });
const now = Date.now();
ents.slice(0, 600).forEach((e) => {
  const l = (hist.entities[e.id] = hist.entities[e.id] || []);
  const row = [now, e.score, e.metrics];
  if (l.length && now - l[l.length - 1][0] < 12 * 36e5) l[l.length - 1] = row; else l.push(row);
  if (l.length > 180) l.splice(0, l.length - 180);
});
for (const id of Object.keys(hist.entities)) { const l = hist.entities[id]; if (!l.length || now - l[l.length - 1][0] > 120 * 864e5) delete hist.entities[id]; }
hist.t = now;

// 4. Deep data for the top companies (skip big labs and already-famous names).
const topN = +(process.env.ENRICH_TOP || 30);
const targets = ents.filter((e) => !e.big && !e.famous && e.kind !== "person").slice(0, topN);
const enrich = { t: now, entities: {} };
for (const e of targets) {
  const x = {};
  const E = SR.enrich;
  const slugs = Array.from(new Set([e.name.toLowerCase().replace(/[^a-z0-9]/g, ""), e.domain && e.domain.split(".")[0], e.gh && e.gh.toLowerCase()].filter((s) => s && s.length >= 3)));
  await Promise.all([
    e.gh ? E.github(e.gh).then((r) => { x.github = r; }).catch(() => {}) : null,
    E.hn(e.name).then((r) => { x.hn = r; }).catch(() => {}),
    e.hf ? E.hf(e.hf).then((r) => { x.hf = r; }).catch(() => {}) : null,
    (e.npm ? Promise.resolve(e.npm) : E.npmFind(e.name)).then((p) => (p ? E.npm(p).then((r) => { x.npm = r; }) : null)).catch(() => {}),
    E.jobs(slugs).then((r) => { if (r.total) x.jobs = r; }).catch(() => {}),
    e.domain ? E.domain(e.domain).then((r) => { x.domain = r; }).catch(() => {}) : null
  ]);
  enrich.entities[e.id] = x;
  log("enriched", e.name);
}

// 5. Write files. Trim internal fields to keep them small.
const slim = {};
Object.keys(results).forEach((k) => { slim[k] = results[k].map((it) => { const c = Object.assign({}, it); delete c._keys; c.text = (c.text || "").slice(0, 400); return c; }); });
writeJson("latest.json", { t: now, status, results: slim });
writeJson("history.json", hist);
writeJson("enrich.json", enrich);
log("done", "companies", ents.length, "history", Object.keys(hist.entities).length, "enriched", Object.keys(enrich.entities).length);
