/* Signal Radar: the engine.
   1. Entity resolution: the same company shows up under different names on different sources
      (a GitHub org, a Hugging Face org, an npm scope, a website domain, a hiring post). Items are linked
      when they share a domain, an account name or a normalized company name, then merged.
   2. Composite score: independent signals stack (noisy-OR), signals from different kinds of evidence
      earn a corroboration bonus, and thesis fit adjusts the result.
   3. History: every scan is saved as a snapshot, so the site can show velocity (change per day)
      and acceleration (is the change speeding up) for each company's score and usage numbers.
   4. Enrichers: deeper, second-step lookups for one company (star timestamps, where contributors
      used to work, open roles on job boards, domain age, mention trend). Used by Deep dive and the daily pipeline. */
(function () {
  "use strict";
  const SR = window.SR;
  const enc = encodeURIComponent;

  const STOP = new Set(["agent", "agents", "llm", "llms", "model", "models", "chat", "code", "data", "tools", "tool", "awesome",
    "project", "stealth", "openai", "google", "github", "claude", "gemini", "server", "client", "react", "python", "node",
    "core", "sdk", "cli", "app", "apps", "demo", "test", "open", "source", "research", "team", "hello", "world", "mcp",
    "rag", "inference", "robot", "robotics", "vision", "voice", "memory", "search", "browser", "studio", "cloud", "agentic"]);

  function keysOf(it) {
    const k = [];
    const nm = (s) => { const n = SR.slug(s); if (n.length >= 4 && !STOP.has(n)) k.push("n:" + n); };
    if (it.kind === "person") {
      k.push("p:" + SR.slug(it.person || it.name));
      if (it.domain) k.push("d:" + it.domain);
      return k;
    }
    if (it.domain) { k.push("d:" + it.domain); nm(it.domain.split(".")[0]); }
    if (it.gh) {
      k.push("g:" + it.gh.toLowerCase());
      if (it.ghIsOrg || it.kind === "company") nm(it.gh);
    }
    if (it.hf) { k.push("h:" + it.hf.toLowerCase()); nm(it.hf); }
    if (it.npm && it.npm[0] === "@") { const sc = it.npm.slice(1).split("/")[0].toLowerCase(); k.push("s:" + sc); nm(sc); }
    if (it.kind === "company") nm(it.name);
    if (!k.length) k.push("x:" + it.src + ":" + (it.url || it.name));
    return k;
  }
  SR.keysOf = keysOf;

  const KEY_PRIORITY = ["d:", "g:", "h:", "s:", "n:", "p:", "x:"];
  const NAME_PRIORITY = ["yc", "rounds", "hiring", "launch", "grants", "people", "labnews", "formd", "ghorg", "papers", "alumni", "npm", "github", "hf", "traffic"];

  SR.buildEntities = function (results) {
    const st = SR.settings();
    const items = [];
    Object.keys(results).forEach((src) => (results[src] || []).forEach((it) => { it.src = it.src || src; items.push(it); }));
    // union-find over shared keys
    const parent = items.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = {};
    items.forEach((it, i) => {
      it._keys = keysOf(it);
      it._keys.forEach((k) => {
        if (owner[k] == null) owner[k] = i;
        else { const a = find(i), b = find(owner[k]); if (a !== b) parent[a] = b; }
      });
    });
    const groups = {};
    items.forEach((it, i) => { const r = find(i); (groups[r] = groups[r] || []).push(it); });

    const ents = Object.values(groups).map((g) => {
      const keys = Array.from(new Set([].concat(...g.map((x) => x._keys))));
      keys.sort((a, b) => KEY_PRIORITY.indexOf(a.slice(0, 2)) - KEY_PRIORITY.indexOf(b.slice(0, 2)));
      const bySrc = {};
      g.forEach((it) => { (bySrc[it.src] = bySrc[it.src] || []).push(it); });
      Object.values(bySrc).forEach((l) => l.sort((a, b) => b.s - a.s));
      // per-source strength: best item, plus a little for each extra item from the same source
      const srcS = {};
      Object.keys(bySrc).forEach((s) => {
        const l = bySrc[s];
        srcS[s] = Math.min(1, l[0].s + 0.08 * Math.log2(l.length));
      });
      const cats = new Set(Object.keys(bySrc).map((s) => (SR.SOURCES.find((x) => x.id === s) || {}).category).filter(Boolean));
      let miss = 1;
      Object.keys(srcS).forEach((s) => { miss *= 1 - (st.weights[s] != null ? st.weights[s] : 0.5) * srcS[s]; });
      const base = 1 - miss;
      const text = g.map((x) => [x.name, x.desc, x.text].join(" ")).join(" ");
      const fit = SR.fitFactor(text);
      const corr = Math.min(1.25, 1 + 0.08 * (cats.size - 1));
      // Squash into 0..100 so a single strong source lands near 50 and only broad, corroborated evidence nears 100.
      const raw = base * fit * corr;
      const score = Math.round(100 * Math.tanh(1.1 * raw));
      // display name
      let nameItem = null;
      for (const s of NAME_PRIORITY) if (bySrc[s]) { nameItem = bySrc[s].find((x) => x.kind === "company") || (!nameItem && bySrc[s][0]); if (nameItem && nameItem.kind === "company") break; }
      nameItem = nameItem || g[0];
      const pick = (f) => { const x = g.find((i) => i[f]); return x ? x[f] : ""; };
      const kind = g.some((x) => x.kind === "company") ? "company" : g.some((x) => x.kind === "person") ? "person" : "project";
      const usageItems = g.filter((x) => x.usage && x.proof).sort((a, b) => b.s - a.s);
      const labs = Array.from(new Set([].concat(...g.map((x) => x.labs || []))));
      const tags = Array.from(new Set([].concat(...g.map((x) => x.tags || [])))).slice(0, 8);
      const dates = g.map((x) => x.date && new Date(x.date).getTime()).filter((x) => x && !isNaN(x));
      const domain = pick("domain");
      const name = nameItem.name;
      return {
        id: keys[0], keys, name, kind, items: g, bySrc, srcS, cats: Array.from(cats), score, base, fit, corr,
        domain, gh: pick("gh"), hf: pick("hf"), npm: pick("npm"), website: pick("website"),
        labs, tags, desc: (g.find((x) => x.src === "yc") || g.find((x) => x.desc && x.kind !== "person") || g[0]).desc || "",
        usage: usageItems[0] || null, usageAll: usageItems,
        big: g.some((x) => x.big) || SR.isBigOrg(pick("gh")) || SR.isBigOrg(pick("hf")),
        famous: g.some((x) => x.famous) || SR.isFamous(name, domain),
        firstDate: dates.length ? Math.min(...dates) : null,
        multi: Object.keys(bySrc).length, metrics: SR.metricsOf(g)
      };
    });
    ents.sort((a, b) => b.score - a.score);
    return ents;
  };

  // Hard numbers kept per company in each snapshot, so growth can be measured scan to scan.
  SR.metricsOf = function (g) {
    const m = {};
    g.forEach((x) => {
      if (x.src === "github" && x.proof) m.stars = (m.stars || 0) + x.proof.value;
      if (x.src === "hf" && x.proof && /downloads/i.test(x.proof.label)) m.hfdl = (m.hfdl || 0) + x.proof.value;
      if (x.src === "npm" && x.proof) m.npm = (m.npm || 0) + x.proof.value;
      if (x.src === "launch") m.hn = Math.max(m.hn || 0, +((x.metric || "").match(/^[\d.]+/) || [0])[0]);
    });
    return m;
  };

  // ---------------- history: snapshots, velocity, acceleration ----------------
  // Shape: { entityId: [[time, score, metrics], ...] }. Kept in this browser, plus the daily file from the pipeline when present.
  SR.history = function () { return SR.LS.get("sr_hist", {}); };
  SR.mergeServerHistory = function (server) {
    if (!server || !server.entities) return;
    const h = SR.history();
    Object.keys(server.entities).forEach((id) => {
      const list = (h[id] = h[id] || []);
      server.entities[id].forEach((p) => { if (!list.some((q) => Math.abs(q[0] - p[0]) < 3 * 36e5)) list.push(p); });
      list.sort((a, b) => a[0] - b[0]);
      if (list.length > 120) list.splice(0, list.length - 120);
    });
    SR.LS.set("sr_hist", h);
  };
  SR.recordSnapshot = function (ents) {
    const h = SR.history(), now = Date.now(), seen = SR.LS.get("sr_seen", {});
    ents.slice(0, 400).forEach((e) => {
      const list = (h[e.id] = h[e.id] || []);
      const last = list[list.length - 1];
      const row = [now, e.score, e.metrics];
      if (last && now - last[0] < 6 * 36e5) list[list.length - 1] = row; else list.push(row);
      if (list.length > 120) list.splice(0, list.length - 120);
      if (!seen[e.id]) seen[e.id] = now;
    });
    // keep the store small: drop companies not seen for 60 days
    Object.keys(h).forEach((id) => { const l = h[id]; if (!l.length || now - l[l.length - 1][0] > 60 * 864e5) delete h[id]; });
    if (!SR.LS.set("sr_hist", h)) { SR.pruneCache(); SR.LS.set("sr_hist", h); }
    SR.LS.set("sr_seen", seen);
  };
  // Slope per day of a series of [time, value] using least squares.
  function slope(pts) {
    if (pts.length < 2) return null;
    const xs = pts.map((p) => p[0] / 864e5), ys = pts.map((p) => p[1]);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0, den = 0;
    xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) * (x - mx); });
    return den ? num / den : null;
  }
  SR.trend = function (id, key) {
    const list = (SR.history()[id] || []).filter((p) => key ? p[2] && p[2][key] != null : true);
    const val = (p) => (key ? p[2][key] : p[1]);
    const pts = list.map((p) => [p[0], val(p)]);
    const out = { points: pts, n: pts.length };
    if (pts.length < 2) return out;
    const first = pts[0], last = pts[pts.length - 1];
    out.spanDays = (last[0] - first[0]) / 864e5;
    out.change = last[1] - first[1];
    out.pct = first[1] ? (last[1] - first[1]) / Math.abs(first[1]) : null;
    out.perDay = slope(pts);
    if (pts.length >= 4) {
      const mid = Math.floor(pts.length / 2);
      const a = slope(pts.slice(0, mid + 1)), b = slope(pts.slice(mid));
      if (a != null && b != null) { out.accel = b - a; out.accelerating = b > a * 1.15 && b > 0; }
    }
    const weekAgo = pts.filter((p) => p[0] <= last[0] - 6 * 864e5).pop();
    if (weekAgo && weekAgo[1]) out.wow = (last[1] - weekAgo[1]) / Math.abs(weekAgo[1]);
    return out;
  };
  SR.prevScore = function (id) {
    const l = SR.history()[id] || [];
    return l.length >= 2 ? l[l.length - 2][1] : null;
  };
  SR.isNewSince = function (id, t) { const s = SR.LS.get("sr_seen", {})[id]; return s && t && s > t; };

  // ---------------- enrichers (second-step lookups for one company) ----------------
  const E = (SR.enrich = {});

  // GitHub: account, repos, star velocity from star timestamps, commit trend, and where top contributors used to work.
  E.github = async function (login) {
    let acct;
    try { acct = await SR.http("https://api.github.com/orgs/" + login); acct.isOrg = true; }
    catch (e) { acct = await SR.http("https://api.github.com/users/" + login); }
    const repos = await SR.http("https://api.github.com/users/" + login + "/repos?per_page=100&sort=pushed");
    const own = (repos || []).filter((r) => !r.fork);
    own.sort((a, b) => b.stargazers_count - a.stargazers_count);
    const out = {
      login, name: acct.name || login, isOrg: !!acct.isOrg, url: acct.html_url, blog: acct.blog, created: acct.created_at,
      followers: acct.followers, repos: own.length,
      stars: own.reduce((a, r) => a + r.stargazers_count, 0), forks: own.reduce((a, r) => a + r.forks_count, 0),
      pushed30: own.filter((r) => SR.daysSince(r.pushed_at) <= 30).length,
      top: own.slice(0, 5).map((r) => ({ name: r.name, stars: r.stargazers_count, forks: r.forks_count, url: r.html_url, created: r.created_at, desc: r.description }))
    };
    const top = own[0];
    if (top && top.stargazers_count > 0) {
      // Star timestamps: read the newest page of stargazers (GitHub caps paging at 40,000 stars).
      try {
        const per = 100, lastPage = Math.min(400, Math.ceil(top.stargazers_count / per));
        const pages = [lastPage].concat(lastPage > 1 ? [lastPage - 1] : []);
        const times = [];
        for (const p of pages) {
          const d = await SR.http("https://api.github.com/repos/" + top.full_name + "/stargazers?per_page=100&page=" + p, { headers: { Accept: "application/vnd.github.star+json" } });
          (d || []).forEach((x) => x.starred_at && times.push(new Date(x.starred_at).getTime()));
        }
        times.sort((a, b) => a - b);
        const now = Date.now();
        const in7 = times.filter((t) => now - t < 7 * 864e5).length, in14 = times.filter((t) => now - t < 14 * 864e5).length;
        const covered = times.length ? (now - times[0]) / 864e5 : 0;
        out.starVelocity = { repo: top.full_name, last7: in7, prev7: in14 - in7, sampleDays: covered, capped: top.stargazers_count > 40000 };
      } catch (e) { out.starVelocityError = e.message; }
      try {
        const ca = await SR.http("https://api.github.com/repos/" + top.full_name + "/stats/commit_activity", { ttlMin: 360 });
        if (Array.isArray(ca) && ca.length) {
          const w = ca.map((x) => x.total);
          out.commits = { last4: w.slice(-4).reduce((a, b) => a + b, 0), prev4: w.slice(-8, -4).reduce((a, b) => a + b, 0), weekly: w.slice(-12) };
        }
      } catch (e) { /* GitHub computes these lazily; fine to skip */ }
      // Talent magnet: who contributes, and where they came from.
      try {
        const cs = await SR.http("https://api.github.com/repos/" + top.full_name + "/contributors?per_page=12");
        const people = await SR.pool((cs || []).filter((c) => c.type === "User").slice(0, 10), 4, (c) => SR.http("https://api.github.com/users/" + c.login));
        out.contributors = people.filter((u) => u && !u.__error).map((u) => {
          const t = [u.company, u.bio].filter(Boolean).join(" · ");
          return { login: u.login, name: u.name, company: u.company, bio: u.bio, url: u.html_url, labs: SR.labsIn(t), alumni: SR.alumniOf(t), followers: u.followers };
        });
        out.labTalent = out.contributors.filter((c) => c.labs.length || c.alumni.length).length;
      } catch (e) { /* skip */ }
    }
    return out;
  };

  // Hacker News: how often the name is mentioned, month by month, for the last 6 months.
  E.hn = async function (name) {
    const q = '"' + name + '"';
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const a = new Date(); a.setUTCDate(1); a.setUTCHours(0, 0, 0, 0); a.setUTCMonth(a.getUTCMonth() - i);
      const b = new Date(a); b.setUTCMonth(b.getUTCMonth() + 1);
      months.push({ label: a.toLocaleDateString(undefined, { month: "short" }), from: a.getTime() / 1000, to: Math.min(b.getTime(), Date.now()) / 1000 });
    }
    const counts = await Promise.all(months.map((m) => SR.http("https://hn.algolia.com/api/v1/search?query=" + enc(q) + "&hitsPerPage=0&numericFilters=" + enc("created_at_i>" + m.from + ",created_at_i<" + m.to), { ttlMin: 360 }).then((d) => d.nbHits || 0).catch(() => null)));
    const top = await SR.http("https://hn.algolia.com/api/v1/search?query=" + enc(q) + "&tags=story&hitsPerPage=5").catch(() => ({ hits: [] }));
    return {
      months: months.map((m, i) => ({ label: m.label, n: counts[i] })),
      stories: (top.hits || []).map((h) => ({ title: h.title, points: h.points, date: h.created_at, url: "https://news.ycombinator.com/item?id=" + h.objectID }))
    };
  };

  // Hugging Face: everything an account publishes, with downloads and likes.
  E.hf = async function (author) {
    const [models, spaces, datasets] = await Promise.all([
      SR.http("https://huggingface.co/api/models?author=" + enc(author) + "&sort=downloads&limit=50"),
      SR.http("https://huggingface.co/api/spaces?author=" + enc(author) + "&limit=50").catch(() => []),
      SR.http("https://huggingface.co/api/datasets?author=" + enc(author) + "&sort=downloads&limit=50").catch(() => [])
    ]);
    const sum = (l, f) => (l || []).reduce((a, x) => a + (x[f] || 0), 0);
    return {
      author, url: "https://huggingface.co/" + author,
      models: (models || []).length, spaces: (spaces || []).length, datasets: (datasets || []).length,
      downloads: sum(models, "downloads") + sum(datasets, "downloads"), likes: sum(models, "likes") + sum(spaces, "likes") + sum(datasets, "likes"),
      top: (models || []).slice(0, 5).map((m) => ({ id: m.id, downloads: m.downloads, likes: m.likes, url: "https://huggingface.co/" + m.id }))
    };
  };

  // npm: a year of daily installs summed by month, plus last week.
  E.npm = async function (pkg) {
    const d = await SR.http("https://api.npmjs.org/downloads/range/last-year/" + pkg, { ttlMin: 360 });
    const by = {};
    (d.downloads || []).forEach((x) => { const m = x.day.slice(0, 7); by[m] = (by[m] || 0) + x.downloads; });
    const months = Object.keys(by).sort().map((m) => ({ label: m, n: by[m] }));
    const days = (d.downloads || []).map((x) => x.downloads);
    return { pkg, months, last7: days.slice(-7).reduce((a, b) => a + b, 0), prev7: days.slice(-14, -7).reduce((a, b) => a + b, 0), url: "https://www.npmjs.com/package/" + pkg };
  };
  E.npmFind = async function (name) {
    const d = await SR.http("https://registry.npmjs.org/-/v1/search?size=10&text=" + enc(name));
    const s = SR.slug(name);
    const hit = (d.objects || []).map((o) => o.package).find((p) => SR.slug(p.name) === s || (p.name[0] === "@" && SR.slug(p.name.slice(1).split("/")[0]) === s));
    return hit ? hit.name : null;
  };

  // PyPI: does a Python package exist, and how many installs (pypistats).
  E.pypi = async function (name) {
    const meta = await SR.http("https://pypi.org/pypi/" + enc(name) + "/json");
    let stats = null;
    try { stats = (await SR.http("https://pypistats.org/api/packages/" + enc(name.toLowerCase()) + "/recent")).data; } catch (e) { /* may be blocked */ }
    return { name, url: "https://pypi.org/project/" + name, version: meta.info && meta.info.version, home: meta.info && (meta.info.home_page || (meta.info.project_urls || {}).Homepage), stats };
  };

  // Domain: when it was registered and when it first appeared on the web archive.
  E.domain = async function (domain) {
    const out = { domain };
    try {
      const r = await SR.http("https://rdap.org/domain/" + domain, { ttlMin: 1440 });
      const ev = (r.events || []).find((x) => /registration/i.test(x.eventAction));
      if (ev) out.registered = ev.eventDate;
    } catch (e) { out.rdapError = e.message; }
    try {
      const w = await SR.http("https://archive.org/wayback/available?url=" + enc(domain) + "&timestamp=19950101", { ttlMin: 1440 });
      const snap = w.archived_snapshots && w.archived_snapshots.closest;
      if (snap && snap.timestamp) out.firstSeen = snap.timestamp.replace(/^(\d{4})(\d{2})(\d{2}).*/, "$1-$2-$3");
    } catch (e) { out.waybackError = e.message; }
    return out;
  };

  // Job boards: open roles on Greenhouse, Ashby and Lever (public job-board APIs).
  E.jobs = async function (slugs) {
    const found = [];
    for (const s of slugs) {
      const tries = [
        ["Greenhouse", "https://boards-api.greenhouse.io/v1/boards/" + s + "/jobs", (d) => (d.jobs || []).map((j) => ({ title: j.title, loc: j.location && j.location.name, url: j.absolute_url }))],
        ["Ashby", "https://api.ashbyhq.com/posting-api/job-board/" + s, (d) => (d.jobs || []).map((j) => ({ title: j.title, loc: j.location, url: j.jobUrl }))],
        ["Lever", "https://api.lever.co/v0/postings/" + s + "?mode=json", (d) => (Array.isArray(d) ? d : []).map((j) => ({ title: j.text, loc: j.categories && j.categories.location, url: j.hostedUrl }))]
      ];
      const res = await Promise.all(tries.map(([board, url, f]) => SR.http(url, { ttlMin: 360, timeoutMs: 10000 }).then((d) => ({ board, slug: s, jobs: f(d) })).catch(() => null)));
      res.filter((r) => r && r.jobs.length).forEach((r) => found.push(r));
      if (found.length) break;
    }
    if (!found.length) return { boards: [], total: 0 };
    const all = [].concat(...found.map((f) => f.jobs));
    return {
      boards: found.map((f) => ({ board: f.board, slug: f.slug, n: f.jobs.length })), total: all.length,
      founding: all.filter((j) => /founding/i.test(j.title)).length,
      research: all.filter((j) => /research|scientist/i.test(j.title)).length,
      eng: all.filter((j) => /engineer|developer/i.test(j.title)).length,
      gtm: all.filter((j) => /sales|account exec|solutions|customer|success|marketing|growth/i.test(j.title)).length,
      sample: all.slice(0, 8)
    };
  };

  // Turn enrichment into plain-language evidence lines grouped the way an investor reads them.
  SR.evidenceCard = function (ent, x) {
    const L = { Usage: [], Momentum: [], Team: [], Validation: [], Age: [] };
    const add = (k, t, u, src) => L[k].push({ t, u, src });
    if (x.npm) {
      const ms = x.npm.months.filter((m) => m.n > 0);
      const lastFull = ms.length >= 2 ? ms[ms.length - 2] : null, prev = ms.length >= 3 ? ms[ms.length - 3] : null;
      add("Usage", SR.fmt(x.npm.last7) + " npm installs last week" + (x.npm.prev7 ? " (" + (x.npm.last7 >= x.npm.prev7 ? "+" : "") + Math.round((x.npm.last7 / x.npm.prev7 - 1) * 100) + "% vs the week before)" : "") + (lastFull && prev && prev.n ? ". " + lastFull.label + " was " + (lastFull.n >= prev.n ? "+" : "") + Math.round((lastFull.n / prev.n - 1) * 100) + "% vs the month before" : ""), x.npm.url, "npm downloads API");
    }
    if (x.pypi && x.pypi.stats) add("Usage", SR.fmt(x.pypi.stats.last_week) + " Python installs last week, " + SR.fmt(x.pypi.stats.last_month) + " last month (" + x.pypi.name + ")", x.pypi.url, "pypistats.org");
    if (x.hf && (x.hf.downloads || x.hf.likes)) add("Usage", SR.fmt(x.hf.downloads) + " Hugging Face downloads in 30 days across " + x.hf.models + (x.hf.models === 1 ? " model" : " models") + " and " + x.hf.datasets + (x.hf.datasets === 1 ? " dataset" : " datasets") + ", " + SR.fmt(x.hf.likes) + " likes", x.hf.url, "Hugging Face Hub API");
    if (x.github) {
      const g = x.github;
      add("Usage", SR.fmt(g.stars) + " GitHub stars and " + SR.fmt(g.forks) + " forks across " + g.repos + " repos", g.url, "GitHub REST API");
      if (g.starVelocity) {
        const v = g.starVelocity;
        const sampled = v.sampleDays < 7 ? " (newest 200 stars cover only " + v.sampleDays.toFixed(1) + " days, so the real number is higher)" : "";
        add("Momentum", v.last7 + " new stars on " + v.repo + " in the last 7 days vs " + v.prev7 + " the week before" + sampled + (v.capped ? ". GitHub only shows the first 40,000 stars, so this is a floor" : ""), "https://github.com/" + v.repo + "/stargazers", "GitHub star timestamps");
      }
      if (g.commits) add("Momentum", g.commits.last4 + " commits in the last 4 weeks vs " + g.commits.prev4 + " the 4 before, on the main repo", g.url, "GitHub commit activity");
      if (g.contributors && g.contributors.length) {
        const lab = g.contributors.filter((c) => c.labs.length || c.alumni.length);
        add("Team", lab.length + " of the top " + g.contributors.length + " contributors list a top lab or research group in their profile" + (lab.length ? ": " + lab.slice(0, 4).map((c) => (c.name || c.login) + " (" + Array.from(new Set(c.alumni.concat(c.labs))).join(", ") + ")").join("; ") : ""), g.url, "GitHub contributor profiles");
      }
      if (g.created) add("Age", "GitHub account opened " + SR.date(g.created), g.url, "GitHub");
    }
    if (x.hn && x.hn.months) {
      const ns = x.hn.months.map((m) => m.n || 0);
      const recent = ns.slice(-3).reduce((a, b) => a + b, 0), before = ns.slice(0, 3).reduce((a, b) => a + b, 0);
      add("Momentum", "Hacker News mentions by month: " + x.hn.months.map((m) => m.label + " " + (m.n == null ? "?" : m.n)).join(", ") + (before || recent ? ". Last 3 months " + recent + " vs " + before + " before" : ""), "https://hn.algolia.com/?query=" + enc('"' + ent.name + '"'), "Hacker News search");
    }
    if (x.jobs && x.jobs.total) {
      const j = x.jobs;
      add("Team", j.total + " open roles on " + j.boards.map((b) => b.board).join(" and ") + ": " + j.eng + " engineering, " + j.research + " research, " + j.gtm + " go-to-market" + (j.founding ? ", " + j.founding + " founding" : "") + (j.gtm >= 2 ? ". Hiring sales and customer roles usually means paying customers" : ""), j.sample[0] && j.sample[0].url, j.boards[0].board + " job board API");
    }
    if (x.domain) {
      if (x.domain.registered) add("Age", "Domain " + x.domain.domain + " registered " + SR.date(x.domain.registered), "https://rdap.org/domain/" + x.domain.domain, "RDAP domain registry");
      if (x.domain.firstSeen) add("Age", "First saved by the Internet Archive on " + SR.date(x.domain.firstSeen), "https://web.archive.org/web/*/" + x.domain.domain, "Internet Archive");
    }
    (ent ? ent.items : []).forEach((it) => {
      if (it.src === "yc" || it.src === "grants") it.evidence.forEach((e) => add("Validation", e.t, e.u, it.src === "yc" ? "YC directory" : "NSF awards"));
      if (it.src === "people") it.evidence.forEach((e) => add("Team", e.t, e.u, "Public reporting"));
    });
    return L;
  };
})();
