// Signal Radar daily pipeline.
// Runs the same source, matching and scoring code as the website, on a server, once a day.
// Writes data/latest.json (every source's items), history.json (score and usage snapshots per company)
// and enrich.json (deeper second-step data for the top companies). The website reads these files on load.
//
// Run:  node pipeline/collect.mjs
// Optional environment variables:
//   GITHUB_TOKEN   raises GitHub's limit (GitHub Actions provides one automatically)
//   ENRICH_TOP     how many top companies get deep data (default 30)
//   SEC_USER_AGENT what to send the SEC as the requester name (the SEC asks for a name and a contact email)
// Also writes data/flags.json (when each company first made the top 100) and data/breakouts.json
// (big rounds and acquisitions in the news, and whether the radar flagged each one first).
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
const UA = (u) => (/(^|\.)sec\.gov\//.test(String(u).replace(/^https?:\/\//, "")) ? process.env.SEC_USER_AGENT || "signal-radar-pipeline research" : "signal-radar-pipeline");
const ctx = { console, fetch: (u, o) => fetch(u, Object.assign({}, o, { headers: Object.assign({ "User-Agent": UA(u) }, (o || {}).headers) })), AbortController, setTimeout, clearTimeout, URL, localStorage, Date, Math, JSON, Promise };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["config", "core", "sources", "engine"]) vm.runInContext(fs.readFileSync(path.join(SITE, "js", f + ".js"), "utf8"), ctx, { filename: f + ".js" });
const SR = ctx.SR;
SR.saveSettings({ githubToken: process.env.GITHUB_TOKEN || "", cacheMinutes: 30 });
SR.server = true;

// Tranco top-million list (free, no account): https://tranco-list.eu. Loaded once per run and kept in memory.
const trancoCache = {};
SR.tranco = async function (daysAgo) {
  const day = new Date(SR.now() - daysAgo * 864e5).toISOString().slice(0, 10);
  if (trancoCache[day] !== undefined) return trancoCache[day];
  try {
    const idUrl = daysAgo === 0 && !SR.asOf ? "https://tranco-list.eu/top-1m-id" : "https://tranco-list.eu/daily_list_id?date=" + day + "&subdomains=false";
    const id = (await (await fetch(idUrl, { headers: { "User-Agent": "signal-radar-pipeline" } })).text()).trim();
    if (!/^[A-Z0-9]{3,8}$/i.test(id)) throw new Error("no list id");
    const csv = await (await fetch("https://tranco-list.eu/download/" + id + "/1000000", { headers: { "User-Agent": "signal-radar-pipeline" } })).text();
    const m = new Map();
    for (const line of csv.split("\n")) { const i = line.indexOf(","); if (i > 0) m.set(line.slice(i + 1).trim().toLowerCase(), +line.slice(0, i)); }
    trancoCache[day] = m.size > 1000 ? m : null;
  } catch (e) { log("tranco", day, e.message); trancoCache[day] = null; }
  return trancoCache[day];
};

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
const trNow = await SR.tranco(0);
if (trNow) ents.slice(0, 600).forEach((e) => { const r = e.domain && trNow.get(e.domain.toLowerCase()); if (r) e.metrics.tranco = r; });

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

// 5. Flags: when each company first made the top 100, and its best rank. Kept for a year, so a later
//    breakout can be checked against what the radar said before the news.
const flags = readJson("flags.json", { ents: {} });
const keyIndex = {};
Object.entries(flags.ents).forEach(([id, f]) => (f.keys || []).forEach((k) => (keyIndex[k] = id)));
const ranked = ents.filter((e) => !e.big && !e.famous && e.kind !== "person").slice(0, 100);
ranked.forEach((e, i) => {
  const keys = e.keys.filter((k) => /^(d|g|h|s|n):/.test(k)).slice(0, 8);
  const id = keys.map((k) => keyIndex[k]).find(Boolean) || e.id;
  const f = (flags.ents[id] = flags.ents[id] || { name: e.name, first: now, best: i + 1, bestScore: e.score, keys: [] });
  f.name = e.name; f.last = now; f.best = Math.min(f.best, i + 1); f.bestScore = Math.max(f.bestScore || 0, e.score);
  f.keys = Array.from(new Set(f.keys.concat(keys))).slice(0, 12); f.keys.forEach((k) => (keyIndex[k] = id));
  if (!f.firstTop10 && i < 10) f.firstTop10 = now;
});
for (const id of Object.keys(flags.ents)) if (now - (flags.ents[id].last || 0) > 400 * 864e5) delete flags.ents[id];
flags.t = now;

// 6. Breakouts: big rounds (Series B and later, or $40M+), acquisitions and large Form D filings. Each one is checked
//    against flags.json: was it in the radar's top 100 before the news? That is the live hit rate.
const old = readJson("breakouts.json", { items: [] });
const bo = Object.assign({}, old, { items: [] });
const seenBo = new Set();
// Turn a news headline into a breakout, or null when it is not one (a fund, a price target, "raises questions").
const NOT_A_NAME = /^(israeli|indian|french|german|chinese|british|uk|us|european|japanese|korean|canadian|ai|startup|the|a|an)\b/i;
const breakoutFromNews = (n) => {
  const title = SR.mainHeadline(n.title);
  if (SR.notFunding(title)) return null;
  const acq = title.match(/\bacquires?\b[^,]*?\b(?:startup|company|firm|maker|platform|developer|provider)\s+([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2})/) ||
    title.match(/\bacquires?\s+(?:AI\s+)?(?:startup\s+)?([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2})/) || title.match(/^([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2}),?\s+(?:is\s+)?acquired by\b/);
  if (acq) return NOT_A_NAME.test(acq[1]) ? null : { name: acq[1], kind: "acquired", date: n.date, headline: title, url: n.link, source: n.source };
  const r = SR.parseRound(title);
  if (!r || !r.name || NOT_A_NAME.test(r.name) || /\b(capital|ventures|partners|vc|fund)$/i.test(r.name)) return null;
  if (r.amount >= 4e7 || /series [b-z]\b|unicorn|\$\d+(\.\d+)?\s?(b|bn|billion) valuation/i.test(title))
    return { name: r.name, kind: "round", amount: r.amount, date: n.date, headline: title, url: n.link, source: n.source };
  return null;
};
const addBreakout = (b, kept) => {
  if (!b) return;
  b.slug = SR.slug(b.name);
  if (!b.slug || b.slug.length < 3 || seenBo.has(b.slug) || SR.isFamous(b.name) || SR.isBigOrg(b.slug)) return;
  // The same deal under two names ("Aikido" and "Aikido Security") is kept once.
  if (bo.items.some((x) => x.amount && x.amount === b.amount && (x.slug.startsWith(b.slug) || b.slug.startsWith(x.slug)))) return;
  const id = keyIndex["n:" + b.slug] || keyIndex["d:" + b.slug];
  const f = id && flags.ents[id];
  const when = new Date(b.date).getTime();
  b.flagged = f && f.first < when - 864e5 ? { first: f.first, daysBefore: Math.round((when - f.first) / 864e5), best: f.best } : null;
  b.seen = kept ? kept.seen : now; if (kept && kept.track) b.track = kept.track;
  seenBo.add(b.slug); bo.items.push(b);
};
// Re-check what earlier runs saved with today's rules, so old junk drops out and names get cleaned up.
for (const b of old.items || []) addBreakout(b.kind === "filing" ? Object.assign({}, b) : breakoutFromNews({ title: b.headline, date: b.date, link: b.url, source: b.source }), b);
try {
  const news = await SR.newsHeadlines(['(raises OR "Series B" OR "Series C" OR acquires OR "acquired by" OR unicorn) (AI OR agents OR LLM OR robotics)'], 7, true);
  news.forEach((n) => addBreakout(breakoutFromNews(n)));
} catch (e) { log("breakouts news", e.message); }
(results.formd || []).filter((x) => x.formd && x.formd.sold >= 3e7 && !x.formd.vehicle).forEach((x) =>
  addBreakout({ name: x.name, kind: "filing", amount: x.formd.sold, date: x.date, headline: x.desc, url: x.evidence[0].u, source: "SEC Form D" }));
// Keep tracking each breakout afterwards: open roles, website rank and GitHub stars, once a week.
for (const b of bo.items.filter((b) => now - b.seen < 365 * 864e5)) {
  b.track = b.track || [];
  if (b.track.length && now - b.track[b.track.length - 1][0] < 6.5 * 864e5) continue;
  const id = keyIndex["n:" + b.slug];
  const e = ents.find((x) => x.keys.includes("n:" + b.slug));
  const jobs = await SR.enrich.jobs([b.slug, e && e.domain && e.domain.split(".")[0]].filter(Boolean)).catch(() => null);
  const dom = e && e.domain;
  b.track.push([now, jobs && jobs.total ? jobs.total : null, dom && trNow ? trNow.get(dom) || null : null, e && e.metrics.stars ? e.metrics.stars : null]);
  if (b.track.length > 60) b.track.splice(0, b.track.length - 60);
  if (id && !b.flagged && flags.ents[id] && flags.ents[id].first < new Date(b.date).getTime() - 864e5) b.flagged = { first: flags.ents[id].first, daysBefore: Math.round((new Date(b.date).getTime() - flags.ents[id].first) / 864e5), best: flags.ents[id].best };
}
bo.items = bo.items.filter((b) => now - new Date(b.date).getTime() < 400 * 864e5).sort((a, b) => (b.date > a.date ? 1 : -1));
bo.since = bo.since || now; bo.t = now;
// Only breakouts in the news after tracking began can count: before that, the radar had no record of what it ranked.
bo.items.forEach((b) => { b.counted = new Date(b.date).getTime() > bo.since; });
const counted = bo.items.filter((b) => b.counted), fl = counted.filter((b) => b.flagged);
const leads = fl.map((b) => b.flagged.daysBefore).sort((a, b) => a - b);
bo.stats = { total: bo.items.length, counted: counted.length, flagged: fl.length, hitRate: counted.length ? fl.length / counted.length : null, medianLeadDays: leads.length ? leads[Math.floor(leads.length / 2)] : null, trackingSince: bo.since };
log("breakouts", bo.items.length, "flagged first", fl.length);

// 7. Write files. Trim internal fields to keep them small.
const slim = {};
Object.keys(results).forEach((k) => { slim[k] = results[k].map((it) => { const c = Object.assign({}, it); delete c._keys; c.text = (c.text || "").slice(0, 400); return c; }); });
writeJson("latest.json", { t: now, status, results: slim });
writeJson("history.json", hist);
writeJson("enrich.json", enrich);
writeJson("flags.json", flags);
writeJson("breakouts.json", bo);
log("done", "companies", ents.length, "history", Object.keys(hist.entities).length, "enriched", Object.keys(enrich.entities).length);
