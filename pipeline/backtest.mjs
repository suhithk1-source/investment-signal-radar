// Signal Radar backtest: replay the radar at a past date using only data that existed then,
// then check it against what actually happened afterwards.
//
// Run:  node pipeline/backtest.mjs 2026-06-04
// Reads pipeline/outcomes.json: [{ "name": "...", "date": "YYYY-MM-DD", "what": "Raised $X seed led by Y", "url": "..." }]
// Writes data/backtest-radar-<date>.json (the replayed radar) and prints hits, rank and head start for each outcome.
//
// Only sources that can be filtered by date are replayed (GitHub repos and orgs by creation date, Hacker News launches
// and hiring threads, Hugging Face daily papers, NSF grants). Live-only sources (Hugging Face trending, npm search,
// GitHub profiles, YC directory) are skipped. GitHub star counts are today's, which flatters older repos; treat
// GitHub hits as weaker evidence. The SEC filing, funding news and lab alumni news sources are replayed too
// (by filing date and by news date). Website traffic ranks are not replayed.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const asOfStr = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfStr || "")) { console.error("Usage: node pipeline/backtest.mjs YYYY-MM-DD"); process.exit(1); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = ROOT;
const store = new Map();
const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: (i) => Array.from(store.keys())[i], get length() { return store.size; } };
const UA = (u) => (/(^|\.)sec\.gov\//.test(String(u).replace(/^https?:\/\//, "")) ? process.env.SEC_USER_AGENT || "signal-radar-pipeline research" : "signal-radar-backtest");
const ctx = { console, fetch: (u, o) => fetch(u, Object.assign({}, o, { headers: Object.assign({ "User-Agent": UA(u) }, (o || {}).headers) })), AbortController, setTimeout, clearTimeout, URL, localStorage, Date, Math, JSON, Promise };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["config", "core", "sources", "engine"]) vm.runInContext(fs.readFileSync(path.join(SITE, "js", f + ".js"), "utf8"), ctx, { filename: f + ".js" });
const SR = ctx.SR;
SR.saveSettings({ githubToken: process.env.GITHUB_TOKEN || "", cacheMinutes: 0, windowDays: 120 });
SR.asOf = new Date(asOfStr + "T23:59:59Z").getTime();
SR.server = true;

const results = {};
for (const src of SR.SOURCES.filter((s) => s.pointInTime)) {
  try { results[src.id] = (await src.run()).filter((it) => !it.date || new Date(it.date).getTime() <= SR.asOf); console.log("ok", src.id, results[src.id].length); }
  catch (e) { results[src.id] = []; console.log("FAIL", src.id, e.message); }
}
const ents = SR.buildEntities(results).filter((e) => !e.big && !e.famous);
const top = ents.slice(0, 100).map((e, i) => ({
  rank: i + 1, name: e.name, score: e.score, id: e.id, domain: e.domain, gh: e.gh, cats: e.cats,
  signals: e.items.map((it) => ({ src: it.src, date: it.date, metric: it.metric, evidence: it.evidence[0] }))
}));
fs.writeFileSync(path.join(SITE, "data", "backtest-radar-" + asOfStr + ".json"), JSON.stringify({ asOf: asOfStr, sources: Object.keys(results), top }, null, 1));

const outFile = path.join(ROOT, "pipeline", "outcomes.json");
if (fs.existsSync(outFile)) {
  const outcomes = JSON.parse(fs.readFileSync(outFile, "utf8"));
  let hits = 0;
  for (const o of outcomes) {
    const s = SR.slug(o.name);
    const i = ents.findIndex((e) => SR.slug(e.name) === s || e.keys.indexOf("n:" + s) >= 0 || (o.domain && e.domain === o.domain));
    const e = ents[i];
    if (e && i < 100) {
      hits++;
      const first = Math.min(...e.items.map((x) => (x.date ? new Date(x.date).getTime() : SR.asOf)));
      const lead = Math.round((new Date(o.date).getTime() - first) / 864e5);
      console.log("HIT ", o.name, "rank", i + 1, "score", e.score, "head start", lead, "days");
    } else console.log("MISS", o.name, e ? "(ranked " + (i + 1) + ")" : "(not seen)");
  }
  console.log(hits + " of " + outcomes.length + " later breakouts were in the top 100 on " + asOfStr);
}
