/* Signal Radar: the live data sources.
   Each source says what it measures, where the data comes from, and how it is scored.
   Every source runs in the visitor's browser against a free public API; nothing is stored on a server. */
(function () {
  "use strict";
  const SR = window.SR;
  const enc = encodeURIComponent;

  function item(o) {
    return Object.assign({ kind: "company", s: 0, usage: false, evidence: [], tags: [], text: "" }, o);
  }

  // GitHub search allows 10 requests a minute without a token, so search calls go one at a time.
  let ghChain = Promise.resolve();
  SR.ghSearch = function (url) {
    const cached = SR.peek(url);
    if (cached) return Promise.resolve(cached);
    const run = ghChain.then(async () => {
      try {
        return await SR.http(url);
      } catch (e) {
        const r = SR.rate["github-search"];
        if (e.status === 403 || e.status === 429) {
          const wait = r && r.reset ? r.reset - Date.now() + 1500 : 61000;
          if (wait > 0 && wait < 75000) { await SR.sleep(wait); return SR.http(url); }
        }
        throw e;
      }
    });
    ghChain = run.catch(() => {}).then(() => SR.sleep(SR.settings().githubToken ? 250 : 2200));
    return run;
  };

  const ghQueryUrl = (q, per) => "https://api.github.com/search/repositories?q=" + enc(q) + "&sort=stars&order=desc&per_page=" + (per || 50);

  const SOURCES = [
    // ------------------------------------------------------------------ USAGE
    {
      id: "github", pointInTime: true, name: "GitHub breakout repos", category: "Usage",
      provider: "GitHub", endpoint: "https://api.github.com/search/repositories", docs: "https://docs.github.com/en/rest/search/search#search-repositories",
      measures: "New open-source AI projects that developers are starring and forking fast. Stars and forks are the closest public proxy for developers trying a product.",
      method: "Searches repositories created inside the time window with at least 80 to 150 stars for: llm, agent, inference, mcp and robotics. Speed is stars per day since the repo was created.",
      scoring: "55% star speed (log scale, 300 stars a day is the top), 15% owned by an organization rather than a person, 15% has its own company website, 15% forks (log scale, 2,000 is the top).",
      async run() {
        const st = SR.settings();
        const D = SR.isoDaysAgo(Math.min(st.windowDays, 180));
        const C = SR.asOf ? "created:" + D + ".." + SR.isoDaysAgo(0) : "created:>" + D;
        const qs = [
          "llm in:name,description,topics " + C + " stars:>150",
          "agent in:name,description,topics " + C + " stars:>150",
          "inference in:name,description,topics " + C + " stars:>100",
          "mcp in:name,description,topics " + C + " stars:>100",
          "robotics in:name,description,topics " + C + " stars:>80"
        ];
        const seen = {}, out = [];
        for (const q of qs) {
          let d;
          try { d = await SR.ghSearch(ghQueryUrl(q)); } catch (e) { if (!out.length && q === qs[0]) throw e; continue; }
          (d.items || []).forEach((r) => {
            if (seen[r.full_name]) return; seen[r.full_name] = 1;
            const days = SR.daysSince(r.created_at) || 1;
            const spd = r.stargazers_count / days;
            const host = SR.host(r.homepage);
            const commercial = SR.isCompanyHost(host);
            const isOrg = r.owner && r.owner.type === "Organization";
            const s = 0.55 * SR.lg(spd, 300) + 0.15 * (isOrg ? 1 : 0) + 0.15 * (commercial ? 1 : 0) + 0.15 * SR.lg(r.forks_count, 2000);
            out.push(item({
              src: "github", name: isOrg ? r.owner.login : r.name, kind: isOrg ? "company" : "project",
              gh: r.owner.login, ghIsOrg: isOrg, domain: commercial ? SR.rootDomain(host) : "",
              url: r.html_url, desc: r.description || "", date: r.created_at, s, usage: true,
              big: SR.isBigOrg(r.owner.login),
              metric: SR.fmt(spd) + " stars/day",
              proof: { label: "GitHub stars", value: r.stargazers_count, rate: spd, unit: "stars/day" },
              text: [r.full_name, r.description, (r.topics || []).join(" ")].join(" "),
              tags: (r.topics || []).slice(0, 5),
              evidence: [{ t: r.full_name + ": " + SR.fmt(r.stargazers_count) + " stars and " + SR.fmt(r.forks_count) + " forks since " + SR.date(r.created_at) + " (" + SR.fmt(spd) + " stars a day)", u: r.html_url }]
            }));
          });
        }
        return out;
      }
    },
    {
      id: "hf", pointInTime: false, name: "Hugging Face trending", category: "Usage",
      provider: "Hugging Face", endpoint: "https://huggingface.co/api/models?sort=trendingScore", docs: "https://huggingface.co/docs/hub/api",
      measures: "Models, datasets and demo apps that people are downloading and liking right now, grouped by the team that published them. Downloads are direct usage.",
      method: "Pulls the top trending models (100), datasets (60) and Spaces (60). Big labs and well-known re-uploaders are set aside, then everything is grouped by publisher.",
      scoring: "50% trending strength relative to the top item today, 30% total downloads in the last 30 days (log scale, 1M is the top), 20% likes (log scale, 2,000 is the top).",
      async run() {
        const base = "https://huggingface.co/api/";
        const [models, datasets, spaces] = await Promise.all([
          SR.http(base + "models?sort=trendingScore&limit=100"),
          SR.http(base + "datasets?sort=trendingScore&limit=60").catch(() => []),
          SR.http(base + "spaces?sort=trendingScore&limit=60").catch(() => [])
        ]);
        const all = [];
        (models || []).forEach((m) => all.push({ type: "model", id: m.id || m.modelId, author: m.author || String(m.id || "").split("/")[0], trend: m.trendingScore || 0, dl: m.downloads || 0, likes: m.likes || 0, created: m.createdAt, tag: m.pipeline_tag, url: "https://huggingface.co/" + (m.id || m.modelId) }));
        (datasets || []).forEach((m) => all.push({ type: "dataset", id: m.id, author: m.author || String(m.id || "").split("/")[0], trend: m.trendingScore || 0, dl: m.downloads || 0, likes: m.likes || 0, created: m.createdAt, url: "https://huggingface.co/datasets/" + m.id }));
        (spaces || []).forEach((m) => all.push({ type: "space", id: m.id, author: m.author || String(m.id || "").split("/")[0], trend: m.trendingScore || 0, dl: 0, likes: m.likes || 0, created: m.createdAt, url: "https://huggingface.co/spaces/" + m.id }));
        const maxTrend = Math.max(1, ...all.map((x) => x.trend));
        const by = {};
        all.forEach((x) => {
          if (!x.author) return;
          const a = (by[x.author] = by[x.author] || { author: x.author, items: [], dl: 0, likes: 0, trend: 0 });
          a.items.push(x); a.dl += x.dl; a.likes += x.likes; a.trend = Math.max(a.trend, x.trend);
        });
        return Object.values(by).map((a) => {
          a.items.sort((p, q) => q.trend - p.trend);
          const top = a.items[0];
          const s = 0.5 * Math.sqrt(a.trend / maxTrend) + 0.3 * SR.lg(a.dl, 1e6) + 0.2 * SR.lg(a.likes, 2000);
          return item({
            src: "hf", name: a.author, hf: a.author, url: "https://huggingface.co/" + a.author,
            desc: a.items.length + " trending " + (a.items.length > 1 ? "items" : top.type) + ", led by " + top.id,
            s, usage: a.dl > 0, big: SR.isBigOrg(a.author), date: top.created,
            metric: a.dl ? SR.fmt(a.dl) + " downloads/30d" : SR.fmt(a.likes) + " likes",
            proof: a.dl ? { label: "Hugging Face downloads (30 days)", value: a.dl } : { label: "Hugging Face likes", value: a.likes },
            text: a.items.map((x) => x.id + " " + (x.tag || "")).join(" "),
            evidence: a.items.slice(0, 4).map((x) => ({ t: x.id + " (" + x.type + "): " + (x.dl ? SR.fmt(x.dl) + " downloads in 30 days, " : "") + SR.fmt(x.likes) + " likes, trending score " + SR.fmt(x.trend), u: x.url }))
          });
        });
      }
    },
    {
      id: "npm", pointInTime: false, name: "npm download spikes", category: "Usage",
      provider: "npm", endpoint: "https://api.npmjs.org/downloads/", docs: "https://github.com/npm/registry/blob/main/docs/download-counts.md",
      measures: "JavaScript packages for AI apps that developers are installing more each week. Weekly installs are hard usage, and a jump week over week is the early sign.",
      method: "Searches the npm registry for packages tagged llm, ai-agent, agent and mcp, reads last week's downloads, then for the top 30 reads daily downloads for the last month to compare the latest 7 days with the 7 before.",
      scoring: "50% weekly downloads (log scale, 1M is the top), 50% growth (doubling week over week is the top; a brand-new package with real installs also counts as full growth).",
      async run() {
        const reg = "https://registry.npmjs.org/-/v1/search?size=100&text=";
        const lists = await Promise.all(["keywords:llm", "keywords:ai-agent", "keywords:agent", "keywords:mcp"].map((q) => SR.http(reg + enc(q)).catch(() => ({ objects: [] }))));
        const pk = {};
        lists.forEach((l) => (l.objects || []).forEach((o) => { const p = o.package; if (p && !pk[p.name]) pk[p.name] = p; }));
        const names = Object.keys(pk);
        if (!names.length) throw new Error("npm search returned nothing");
        const weekly = {};
        const unscoped = names.filter((n) => n[0] !== "@");
        for (let i = 0; i < unscoped.length; i += 120) {
          const chunk = unscoped.slice(i, i + 120);
          try {
            const d = await SR.http("https://api.npmjs.org/downloads/point/last-week/" + chunk.join(","));
            if (chunk.length === 1) weekly[chunk[0]] = d.downloads || 0; else Object.keys(d || {}).forEach((k) => { if (d[k]) weekly[k] = d[k].downloads || 0; });
          } catch (e) { /* keep going */ }
        }
        const scoped = names.filter((n) => n[0] === "@").slice(0, 60);
        await SR.pool(scoped, 6, async (n) => {
          const d = await SR.http("https://api.npmjs.org/downloads/point/last-week/" + n);
          weekly[n] = d.downloads || 0;
        });
        const ranked = names.filter((n) => weekly[n] > 200).sort((a, b) => weekly[b] - weekly[a]);
        const top = ranked.slice(0, 30), growth = {};
        await SR.pool(top, 6, async (n) => {
          const d = await SR.http("https://api.npmjs.org/downloads/range/last-month/" + n);
          const days = (d.downloads || []).map((x) => x.downloads);
          if (days.length < 14) return;
          const last7 = days.slice(-7).reduce((a, b) => a + b, 0), prev7 = days.slice(-14, -7).reduce((a, b) => a + b, 0);
          const firstNonZero = days.findIndex((x) => x > 0);
          growth[n] = { last7, prev7, isNew: firstNonZero > 7, ratio: prev7 > 0 ? last7 / prev7 : null, series: days };
        });
        return ranked.slice(0, 120).map((n) => {
          const p = pk[n], w = weekly[n], g = growth[n];
          let gs = 0;
          if (g) gs = g.isNew && g.last7 > 500 ? 1 : g.ratio ? SR.clamp((g.ratio - 1) / 1, 0, 1) : 0;
          const s = 0.5 * SR.lg(w, 1e6) + 0.5 * gs;
          const scope = n[0] === "@" ? n.slice(1).split("/")[0] : "";
          const links = p.links || {};
          const repo = (links.repository || "").match(/github\.com\/([^/]+)/i);
          const host = SR.host(links.homepage);
          const commercial = SR.isCompanyHost(host);
          const gtxt = g ? (g.isNew ? "new this month, " : g.ratio ? (g.ratio >= 1 ? "+" : "") + Math.round((g.ratio - 1) * 100) + "% week over week, " : "") : "";
          return item({
            src: "npm", name: scope || n, npm: n, gh: repo ? repo[1] : "", domain: commercial ? SR.rootDomain(host) : "",
            kind: scope || commercial ? "company" : "project",
            url: links.npm || "https://www.npmjs.com/package/" + n, desc: p.description || "", date: p.date,
            s, usage: true, big: SR.isBigOrg(scope) || SR.isFamous(scope || n),
            metric: SR.fmt(w) + " installs/wk" + (g && g.ratio && g.ratio > 1.15 ? " ↑" + Math.round((g.ratio - 1) * 100) + "%" : g && g.isNew ? " (new)" : ""),
            proof: { label: "npm installs last week", value: w, growth: g ? g.ratio : null, series: g ? g.series : null },
            text: n + " " + (p.description || "") + " " + (p.keywords || []).join(" "),
            evidence: [{ t: n + ": " + SR.fmt(w) + " downloads last week" + (gtxt ? ", " + gtxt.replace(/, $/, "") : "") + ". Latest version " + (p.version || "?") + " published " + SR.date(p.date), u: "https://npm-stat.com/charts.html?package=" + enc(n) }]
          });
        });
      }
    },
    // ------------------------------------------------------------------ MOMENTUM
    {
      id: "ghorg", pointInTime: true, name: "New GitHub organizations", category: "Momentum",
      provider: "GitHub", endpoint: "https://api.github.com/search/users?q=type:org", docs: "https://docs.github.com/en/rest/search/search#search-users",
      measures: "Brand-new company accounts on GitHub that are already pulling followers. Teams often open a GitHub organization weeks before they announce anything.",
      method: "Searches organizations created inside the time window with more than 30 followers, sorted by followers, then reads the profile of the top 12 for their website, description and repo count.",
      scoring: "60% followers gained per day since the account opened (log scale, 50 a day is the top), 20% has its own company website, 20% number of public repos (log scale, 30 is the top).",
      async run() {
        const st = SR.settings();
        const D = SR.isoDaysAgo(Math.min(st.windowDays, 365));
        const d = await SR.ghSearch("https://api.github.com/search/users?q=" + enc("type:org " + (SR.asOf ? "created:" + D + ".." + SR.isoDaysAgo(0) : "created:>" + D) + " followers:>30") + "&sort=followers&order=desc&per_page=30");
        const logins = (d.items || []).map((x) => x.login).filter((l) => !SR.isBigOrg(l)).slice(0, 12);
        const det = await SR.pool(logins, 4, (l) => SR.http("https://api.github.com/orgs/" + l));
        return det.filter((o) => o && !o.__error).map((o) => {
          const days = SR.daysSince(o.created_at) || 1;
          const host = SR.host(o.blog), commercial = SR.isCompanyHost(host);
          const s = 0.6 * SR.lg(o.followers / days, 50) + 0.2 * (commercial ? 1 : 0) + 0.2 * SR.lg(o.public_repos, 30);
          return item({
            src: "ghorg", name: o.name || o.login, gh: o.login, ghIsOrg: true, domain: commercial ? SR.rootDomain(host) : "",
            url: o.html_url, desc: o.description || "", date: o.created_at, s,
            metric: SR.fmt(o.followers) + " followers in " + Math.round(days) + "d",
            text: [o.name, o.login, o.description].join(" "),
            evidence: [{ t: "GitHub organization " + o.login + " opened " + SR.date(o.created_at) + " and has " + SR.fmt(o.followers) + " followers and " + o.public_repos + " public repos" + (o.blog ? ". Website: " + host : ""), u: o.html_url }]
          });
        });
      }
    },
    {
      id: "launch", pointInTime: true, name: "Hacker News launches", category: "Attention",
      provider: "Hacker News (Algolia search)", endpoint: "https://hn.algolia.com/api/v1/search_by_date?tags=show_hn", docs: "https://hn.algolia.com/api",
      measures: "AI products that launched on Hacker News and got real traction with developers. A launch that takes off brings in a wave of early users.",
      method: "Pulls every Show HN post with more than 40 points and every Launch HN post with more than 20 points in the last 60 days, plus front-page stories over 150 points whose title names a product and link to that product's own site or GitHub repo (added after the backtest: Herdr's breakout post was a plain story, not a Show HN). Keeps the ones about AI, and notes when the post says the team came from a top lab.",
      scoring: "60% points (log scale, 800 is the top), 25% comments (log scale, 400 is the top), 15% if it is a Launch HN (a funded company's official launch). Teams that mention a top-lab background get tagged.",
      async run() {
        const T = SR.unixDaysAgo(60);
        const U = SR.asOf ? ",created_at_i<" + Math.floor(SR.asOf / 1000) : "";
        const base = "https://hn.algolia.com/api/v1/search_by_date?";
        const [show, launch, front] = await Promise.all([
          SR.http(base + "tags=show_hn&numericFilters=" + enc("created_at_i>" + T + U + ",points>40") + "&hitsPerPage=400"),
          SR.http(base + "query=" + enc("Launch HN") + "&restrictSearchableAttributes=title&tags=story&numericFilters=" + enc("created_at_i>" + T + U + ",points>20") + "&hitsPerPage=100").catch(() => ({ hits: [] })),
          SR.http(base + "tags=story&numericFilters=" + enc("created_at_i>" + T + U + ",points>150") + "&hitsPerPage=500").catch(() => ({ hits: [] }))
        ]);
        // Front-page stories count only when they are about the product itself: a title like "Name: what it does"
        // that links to the product's own site or GitHub repo (not news coverage).
        const frontHits = (front.hits || []).filter((h) => {
          const m = (h.title || "").match(/^([A-Z][\w.+-]{1,30}(?: [A-Z][\w.+-]{1,20})?):\s/);
          if (!m || /^(show|launch|ask|tell) hn/i.test(h.title)) return false;
          const host = SR.host(h.url), nm = SR.slug(m[1]);
          if (!nm || nm.length < 3) return false;
          if (host === "github.com") return SR.slug(((h.url || "").match(/github\.com\/[^/]+\/([^/?#]+)/) || [])[1] || "").indexOf(nm) >= 0 || SR.slug(((h.url || "").match(/github\.com\/([^/?#]+)/) || [])[1] || "").indexOf(nm) >= 0;
          return SR.isCompanyHost(host) && SR.slug(SR.rootDomain(host).split(".")[0]).indexOf(nm) >= 0;
        }).map((h) => Object.assign({}, h, { __front: true }));
        const hits = (show.hits || []).concat((launch.hits || []).filter((h) => /^launch hn/i.test(h.title || ""))).concat(frontHits);
        const seen = {};
        return hits.filter((h) => !seen[h.objectID] && (seen[h.objectID] = 1)).map((h) => {
          const body = SR.stripHtml(h.story_text || "");
          const full = (h.title || "") + " " + (h.url || "") + " " + body;
          const fit = SR.thesisHits(full).length;
          if (!fit && !/\bAI\b|\bLLMs?\b|GPT|Claude|model/i.test(h.title || "")) return null;
          const isLaunch = /^launch hn/i.test(h.title || ""), kindL = h.__front ? "HN front page" : isLaunch ? "Launch HN" : "Show HN";
          let t = (h.title || "").replace(/^(show|launch) hn:\s*/i, "");
          const yc = (t.match(/\(YC ?([A-Z]\d{2,4}|[A-Za-z]+ ?\d{2,4})\)/) || [])[1] || "";
          t = t.replace(/\s*\(YC[^)]*\)/, "");
          let name = t.split(/\s+[–—-]\s+|:\s+|,\s+|\s+\|\s+/)[0].trim();
          const host = SR.host(h.url);
          const gh = host === "github.com" ? ((h.url || "").match(/github\.com\/([^/?#]+)/) || [])[1] || "" : "";
          if (name.split(/\s+/).length > 4) name = SR.isCompanyHost(host) ? host.split(".")[0] : gh || name.split(/\s+/).slice(0, 3).join(" ");
          const hours = Math.max(1, (SR.now() - h.created_at_i * 1000) / 36e5);
          const alumni = SR.alumniOf(body + " " + (h.title || ""));
          const s = 0.6 * SR.lg(h.points, 800) + 0.25 * SR.lg(h.num_comments, 400) + 0.15 * (isLaunch ? 1 : 0);
          const hn = "https://news.ycombinator.com/item?id=" + h.objectID;
          return item({
            src: "launch", name, domain: SR.isCompanyHost(host) ? SR.rootDomain(host) : "", gh,
            url: h.url || hn, desc: t, date: h.created_at, s,
            metric: SR.fmt(h.points) + " pts, " + SR.fmt(h.num_comments) + " comments",
            tags: [kindL].concat(yc ? ["YC " + yc] : []).concat(alumni.length ? ["Team from " + alumni.join(", ")] : []),
            labs: alumni, text: full.slice(0, 800),
            evidence: [{ t: kindL + " on " + SR.date(h.created_at) + ": " + SR.fmt(h.points) + " points and " + SR.fmt(h.num_comments) + " comments (" + SR.fmt(h.points / Math.min(hours, 48)) + " points an hour over its first day or two)" + (alumni.length ? ". Post says the team came from " + alumni.join(", ") : ""), u: hn }]
          });
        }).filter(Boolean);
      }
    },
    // ------------------------------------------------------------------ TALENT
    {
      id: "alumni", pointInTime: false, name: "Top-lab alumni building", category: "Talent",
      provider: "GitHub", endpoint: "https://api.github.com/search/users?q=in:bio", docs: "https://docs.github.com/en/rest/search/search#search-users",
      measures: "Engineers and researchers whose public profile says they left a top lab (OpenAI, DeepMind, Anthropic and others) and are now founding or in stealth.",
      method: "Searches GitHub profiles whose bio says ex-OpenAI, ex-DeepMind, ex-Anthropic, or stealth/founder, reads the top profiles, and keeps people whose bio or company names a lab as a past employer.",
      scoring: "45% came from a top lab, 25% bio says founder, co-founder or stealth, 15% lists a company website, 15% followers (log scale, 3,000 is the top).",
      async run() {
        const qs = ['"ex-openai" in:bio', '"ex-deepmind" in:bio', '"ex-anthropic" in:bio', 'stealth founder in:bio followers:>50'];
        const logins = [];
        for (const q of qs) {
          try {
            const d = await SR.ghSearch("https://api.github.com/search/users?q=" + enc(q) + "&sort=followers&order=desc&per_page=15");
            (d.items || []).slice(0, 8).forEach((u) => { if (logins.indexOf(u.login) < 0) logins.push(u.login); });
          } catch (e) { if (!logins.length && q === qs[0]) throw e; }
        }
        const det = await SR.pool(logins.slice(0, 20), 4, (l) => SR.http("https://api.github.com/users/" + l));
        return det.filter((u) => u && !u.__error).map((u) => {
          const bio = [u.bio, u.company].filter(Boolean).join(" · ");
          const labs = SR.alumniOf(bio);
          const founder = SR.founderWords(bio);
          if (!labs.length && !founder) return null;
          const host = SR.host(u.blog), commercial = SR.isCompanyHost(host);
          const s = 0.45 * (labs.length ? 1 : 0) + 0.25 * (founder ? 1 : 0) + 0.15 * (commercial ? 1 : 0) + 0.15 * SR.lg(u.followers, 3000);
          const co = String(u.company || "").replace(/^@/, "").trim();
          const coIsLab = co && (SR.labsIn(co).length || SR.isBigOrg(co));
          const useCo = co && !coIsLab && founder;
          return item({
            src: "alumni", name: useCo ? co : u.name || u.login, kind: useCo ? "company" : "person", person: u.name || u.login,
            gh: useCo && /^@/.test(u.company || "") ? co : "", domain: commercial && useCo ? SR.rootDomain(host) : "",
            url: u.html_url, desc: u.bio || "", date: u.created_at, s, labs,
            metric: (labs.length ? "ex-" + labs[0] : "") + (founder ? (labs.length ? ", " : "") + "founder/stealth" : ""),
            tags: labs.map((l) => "ex-" + l).concat(founder ? ["Founder or stealth"] : []),
            text: bio,
            evidence: [{ t: (u.name || u.login) + " on GitHub: “" + String(bio).slice(0, 160) + "”" + (u.blog ? " (website " + host + ")" : "") + ", " + SR.fmt(u.followers) + " followers", u: u.html_url }]
          });
        }).filter(Boolean);
      }
    },
    {
      id: "hiring", pointInTime: true, name: "Hiring posts from small AI teams", category: "Talent",
      provider: "Hacker News 'Who is hiring?' (Algolia search)", endpoint: "https://hn.algolia.com/api/v1/search?tags=comment,story_", docs: "https://hn.algolia.com/api",
      measures: "Small AI companies hiring right now, especially for founding roles, and teams that say they come from top labs. Hiring is the clearest public sign a startup just raised and is growing.",
      method: "Finds this month's and last month's official 'Ask HN: Who is hiring?' threads, reads every top-level post, keeps the AI ones, and checks each for lab backgrounds, founding roles, seed or Series A mentions, and whether the company also posted last month.",
      scoring: "40% an AI company hiring, 30% the post names a top lab, 15% hiring founding roles, 15% mentions a seed, pre-seed or Series A round. Posting two months in a row adds 10%.",
      async run() {
        const list = await SR.http("https://hn.algolia.com/api/v1/search_by_date?tags=" + enc("story,author_whoishiring") + "&hitsPerPage=12" + (SR.asOf ? "&numericFilters=" + enc("created_at_i<" + Math.floor(SR.asOf / 1000)) : ""));
        const threads = (list.hits || []).filter((h) => /who is hiring/i.test(h.title || "")).slice(0, 2);
        if (!threads.length) throw new Error("Could not find this month's hiring thread");
        const comments = await Promise.all(threads.map((t) => SR.http("https://hn.algolia.com/api/v1/search?tags=" + enc("comment,story_" + t.objectID) + "&hitsPerPage=1000").catch(() => ({ hits: [] }))));
        const parse = (c, storyId) => {
          if (+c.parent_id !== +storyId) return null;
          const text = SR.stripHtml(c.comment_text || "");
          const first = text.split("\n")[0];
          const parts = first.split("|").map((x) => x.trim()).filter(Boolean);
          if (parts.length < 2) return null;
          const company = parts[0].replace(/\(.*?\)/g, "").replace(/\s+-\s+.*$/, "").trim().slice(0, 50);
          if (!company || company.length < 2) return null;
          const hrefs = ((c.comment_text || "").match(/href="([^"]+)"/g) || []).map((x) => x.slice(6, -1).replace(/&#x2F;/g, "/"));
          const firstHost = hrefs.map(SR.host).find((h) => SR.isCompanyHost(h) && !/(greenhouse|lever|ashbyhq|workable|wellfound|angel\.co|jobs\.|careers)/.test(h)) || parts.map((p) => (p.match(/\b([a-z0-9-]+\.(ai|com|io|dev|co|so|app|tech|org))\b/i) || [])[1]).find(Boolean) || "";
          return { company, text, first, host: SR.host(firstHost), id: c.objectID, date: c.created_at, yc: /\(YC|\bYC [A-Z]\d{2}/.test(first) };
        };
        const cur = (comments[0].hits || []).map((c) => parse(c, threads[0].objectID)).filter(Boolean);
        const prevSet = {};
        if (threads[1]) (comments[1].hits || []).map((c) => parse(c, threads[1].objectID)).filter(Boolean).forEach((p) => { prevSet[SR.slug(p.company)] = 1; });
        return cur.map((p) => {
          const fit = SR.thesisHits(p.text).length;
          const labs = SR.labsIn(p.text);
          if (!fit && !labs.length && !/\bAI\b|\bML\b|LLM/.test(p.text)) return null;
          const founding = /\bfounding (engineer|team|member|ml|ai|research|designer|product)/i.test(p.text);
          const round = (p.text.match(/\b(pre-?seed|seed round|seed-stage|seed stage|raised (a |our )?(\$[\d.]+ ?[mk]|seed)|series a)\b/i) || [])[0];
          const size = (p.text.match(/\bteam of (\d{1,2})\b|\b(\d{1,2})[- ]person team\b/i) || []);
          const repeat = !!prevSet[SR.slug(p.company)];
          const roles = Math.min(20, (p.text.match(/\b(engineers?|researchers?|scientists?|developers?|designers?)\b/gi) || []).length);
          const s = Math.min(1, 0.4 + 0.3 * (labs.length ? 1 : 0) + 0.15 * (founding ? 1 : 0) + 0.15 * (round ? 1 : 0) + 0.1 * (repeat ? 1 : 0));
          const hn = "https://news.ycombinator.com/item?id=" + p.id;
          return item({
            src: "hiring", name: p.company, domain: SR.isCompanyHost(p.host) ? SR.rootDomain(p.host) : "",
            url: hn, desc: p.first.slice(0, 200), date: p.date, s, labs,
            metric: (founding ? "founding roles" : roles + " role mentions") + (repeat ? ", 2 months running" : ""),
            tags: [].concat(labs.length ? ["Mentions " + labs.join(", ")] : [], founding ? ["Founding roles"] : [], round ? [round.replace(/^./, (c) => c.toUpperCase())] : [], repeat ? ["Hiring 2 months running"] : [], p.yc ? ["YC"] : [], size[1] || size[2] ? ["Team of " + (size[1] || size[2])] : []),
            text: p.text.slice(0, 1500),
            evidence: [{ t: "Hiring post in " + (threads[0].title || "this month's thread").replace(/^Ask HN:\s*/, "") + ": “" + p.first.slice(0, 140) + "”" + (labs.length ? ". Mentions " + labs.join(", ") : "") + (round ? ". Mentions " + round : "") + (repeat ? ". Also posted last month" : ""), u: hn }]
          });
        }).filter(Boolean);
      }
    },
    {
      id: "people", pointInTime: false, name: "Tracked lab departures and award winners", category: "Talent",
      provider: "Curated list (editable in Settings)", endpoint: "", docs: "",
      measures: "Named researchers who publicly left a top lab to start a company, and recent winners of top AI awards and competitions. This is the hand-kept part of the radar.",
      method: "Each entry is copied from a public article or the award's own announcement, which is linked. You can add, edit or remove entries in Settings as news comes in.",
      scoring: "Stealth, pre-seed or just-announced companies score 0.75. Companies already building in public score 0.7. Award winners score 0.45. Companies that already raised large rounds are marked as known and hidden by default.",
      async run() {
        const st = SR.settings(), out = [];
        (st.departures || []).forEach((d) => {
          const stealth = /^(co-?founder|building|founder)/i.test(d.now || "") || /stealth/i.test(d.status || "");
          const company = stealth ? "" : String(d.now || "").split(",")[0].trim();
          const funded = /already funded/i.test(d.status || "");
          out.push(item({
            src: "people", name: company || d.person + " (stealth)", kind: company ? "company" : "person", person: d.person,
            url: d.url, desc: d.person + ", formerly " + d.from + ". Now: " + d.now, s: funded ? 0.6 : /stealth|pre-seed/i.test(d.status || "") ? 0.75 : 0.7,
            famous: funded, labs: SR.labsIn(d.from), metric: d.status || "Building", date: null,
            tags: ["Left " + d.from.split("(")[0].trim(), d.status || ""].filter(Boolean), text: d.now + " " + d.from,
            evidence: [{ t: d.person + " left " + d.from + ". Now: " + d.now + " (source: " + d.source + ")", u: d.url }]
          }));
        });
        (st.awards || []).forEach((a) => {
          const team = /labs?$|ai$|inc\.?$/i.test(a.who) || !/[, ]/.test(a.who.trim());
          out.push(item({
            src: "people", name: a.who, kind: team ? "company" : "person", person: a.who, url: a.url, desc: a.what,
            s: 0.45, metric: "Award " + a.year, tags: ["Award winner"], text: a.what, award: true,
            evidence: [{ t: a.who + ": " + a.what, u: a.url }]
          }));
        });
        return out;
      }
    },
    // ------------------------------------------------------------------ RESEARCH
    {
      id: "papers", pointInTime: true, name: "Research turning into companies", category: "Research",
      provider: "Hugging Face Daily Papers", endpoint: "https://huggingface.co/api/daily_papers", docs: "https://huggingface.co/papers",
      measures: "This week's most upvoted AI papers whose authors point to a company website or publish under a non-university organization. That is often the first public trace of a research team turning into a startup.",
      method: "Reads the daily paper lists for the last 7 days and keeps papers that link a company website (not a university or code host) or are posted by a small organization, plus their code repo's stars.",
      scoring: "40% reader upvotes (log scale, 150 is the top), 25% stars on the paper's code (log scale, 3,000 is the top), 35% links a company website.",
      async run() {
        const dates = Array.from({ length: 7 }, (_, i) => SR.isoDaysAgo(i));
        const days = await Promise.all(dates.map((d) => SR.http("https://huggingface.co/api/daily_papers?limit=100&date=" + d).catch(() => [])));
        const seen = {}, out = [];
        days.forEach((list) => (list || []).forEach((x) => {
          const p = x.paper || x;
          const id = p.id || x.id; if (!id || seen[id]) return; seen[id] = 1;
          const org = x.organization || p.organization || null;
          const page = x.projectPage || p.projectPage || "";
          const repo = x.githubRepo || p.githubRepo || "";
          const stars = x.githubStars || p.githubStars || 0;
          const upvotes = p.upvotes != null ? p.upvotes : x.upvotes || 0;
          const host = SR.host(page), commercial = SR.isCompanyHost(host);
          const orgName = org ? org.fullname || org.name : "";
          const orgUni = /univ|college|institute|school|academy|lab of|laborator|\bmit\b|stanford|berkeley|tsinghua|peking|nus\b|kaist/i.test(orgName);
          const orgOk = org && !SR.isBigOrg(org.name) && !orgUni;
          if (!commercial && !orgOk) return;
          const s = 0.4 * SR.lg(upvotes, 150) + 0.25 * SR.lg(stars, 3000) + 0.35 * (commercial ? 1 : 0);
          const ghOwner = (repo.match(/github\.com\/([^/]+)/) || [])[1] || "";
          const authors = (p.authors || []).map((a) => a.name).filter(Boolean);
          out.push(item({
            src: "papers", name: orgName || (commercial ? host.split(".")[0] : ghOwner), hf: org ? org.name : "", gh: ghOwner,
            domain: commercial ? SR.rootDomain(host) : "", url: "https://huggingface.co/papers/" + id, desc: p.title || x.title || "",
            date: p.publishedAt || x.publishedAt, s, big: org ? SR.isBigOrg(org.name) : false,
            metric: SR.fmt(upvotes) + " upvotes" + (stars ? ", " + SR.fmt(stars) + " code stars" : ""),
            tags: ["Paper"].concat(commercial ? ["Company site"] : []),
            text: (p.title || "") + " " + (p.summary || "").slice(0, 600),
            evidence: [{ t: "Paper “" + (p.title || x.title) + "”" + (authors.length ? " by " + authors.slice(0, 3).join(", ") + (authors.length > 3 ? " and others" : "") : "") + ": " + SR.fmt(upvotes) + " upvotes" + (stars ? ", code has " + SR.fmt(stars) + " stars" : "") + (commercial ? ", links " + host : ""), u: "https://huggingface.co/papers/" + id }].concat(repo ? [{ t: "Code: " + repo.replace(/^https?:\/\//, ""), u: repo }] : [])
          }));
        }));
        return out;
      }
    },
    // ------------------------------------------------------------------ VALIDATION
    {
      id: "yc", pointInTime: false, name: "Newest Y Combinator batches", category: "Validation",
      provider: "YC company directory (yc-oss mirror)", endpoint: "https://yc-oss.github.io/api/meta.json", docs: "https://github.com/yc-oss/api",
      measures: "AI companies in the three newest Y Combinator batches. They are vetted and funded, but most have no traction data public yet, so this source mainly helps confirm and cross-check other signals.",
      method: "Reads the list of batches, then the companies in the newest three, and keeps the AI ones. The mirror is rebuilt daily from YC's public directory.",
      scoring: "30% in a current batch, 20% fits the thesis, 20% hiring now, 15% open source, 15% team of five or fewer.",
      async run() {
        const meta = await SR.http("https://yc-oss.github.io/api/meta.json");
        const b = meta.batches || {};
        let keys = Array.isArray(b) ? b.map((x) => x.slug || x.name || x) : Object.keys(b);
        keys = keys.filter((k) => /^(winter|spring|summer|fall)-\d{4}$/.test(k));
        const order = { winter: 1, spring: 2, summer: 3, fall: 4 };
        keys.sort((p, q) => { const [a, y1] = p.split("-"), [c, y2] = q.split("-"); return y2 - y1 || order[c] - order[a]; });
        const lists = await Promise.all(keys.slice(0, 3).map((k) => SR.http("https://yc-oss.github.io/api/batches/" + k + ".json").catch(() => [])));
        const out = [];
        lists.forEach((list) => (list || []).forEach((c) => {
          const text = [c.one_liner, c.long_description, (c.tags || []).join(" "), (c.industries || []).join(" ")].join(" ");
          const fit = SR.thesisHits(text).length;
          const aiTag = (c.tags || []).concat(c.industries || []).some((t) => /artificial intelligence|\bai\b|machine learning|generative|llm|robotics|developer tools/i.test(t));
          if (!fit && !aiTag) return;
          const host = SR.host(c.website);
          const oss = (c.tags || []).some((t) => /open source/i.test(t));
          const small = c.team_size && c.team_size <= 5;
          const s = 0.3 + 0.2 * Math.min(1, fit / 2) + 0.2 * (c.isHiring ? 1 : 0) + 0.15 * (oss ? 1 : 0) + 0.15 * (small ? 1 : 0);
          out.push(item({
            src: "yc", name: c.name, domain: SR.isCompanyHost(host) ? SR.rootDomain(host) : "", url: c.url || "https://www.ycombinator.com/companies/" + c.slug,
            desc: c.one_liner || "", date: c.launched_at ? new Date(c.launched_at * 1000).toISOString() : null, s,
            metric: (c.batch || "") + (c.team_size ? ", team of " + c.team_size : ""),
            tags: ["YC " + (c.batch || "")].concat(c.isHiring ? ["Hiring"] : [], oss ? ["Open source"] : []),
            text, website: c.website,
            evidence: [{ t: c.name + " is in YC " + (c.batch || "") + ": " + (c.one_liner || "") + (c.team_size ? ". Team of " + c.team_size : "") + (c.isHiring ? ". Hiring" : ""), u: c.url || "https://www.ycombinator.com/companies/" + c.slug }]
          }));
        }));
        return out;
      }
    },
    {
      id: "grants", pointInTime: true, name: "Government research grants", category: "Validation",
      provider: "National Science Foundation award search", endpoint: "https://api.nsf.gov/services/v1/awards.json", docs: "https://resources.research.gov/common/webapi/awardapisearch-v1.htm",
      measures: "Small companies that just won NSF startup grants (SBIR and STTR) for AI work. These are non-dilutive, expert-reviewed bets on very early technical teams, usually before any VC round.",
      method: "Searches NSF awards that started inside the time window for 'artificial intelligence' and 'machine learning', and keeps the ones from the SBIR/STTR small business programs or awarded to a company rather than a university.",
      scoring: "35% won a startup grant, 35% grant size (log scale, $2M is the top), 30% fits the thesis.",
      async run() {
        const st = SR.settings();
        const d = new Date(SR.now() - Math.min(st.windowDays, 365) * 864e5);
        const ds = String(d.getMonth() + 1).padStart(2, "0") + "/" + String(d.getDate()).padStart(2, "0") + "/" + d.getFullYear();
        const fields = "id,title,awardeeName,fundsObligatedAmt,startDate,date,fundProgramName,pdPIName,abstractText,awardeeCity,awardeeStateCode";
        const lists = [];
        for (const kw of ['"artificial intelligence"', '"machine learning"']) {
          try {
            lists.push(await SR.http("https://api.nsf.gov/services/v1/awards.json?keyword=" + enc(kw) + "&dateStart=" + enc(ds) + (SR.asOf ? "&dateEnd=" + enc(new Date(SR.asOf).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" })) : "") + "&printFields=" + fields + "&rpp=100"));
          } catch (e) { if (!lists.length && kw[1] === "a") throw e; }
        }
        const seen = {}, out = [];
        lists.forEach((l) => ((l.response && l.response.award) || []).forEach((a) => {
          if (seen[a.id]) return; seen[a.id] = 1;
          const prog = a.fundProgramName || "";
          const who = a.awardeeName || "";
          const sbir = /SBIR|STTR/i.test(prog);
          const uni = /univ|college|institute|school|foundation|regents|board of|trustees|academy|hospital|center\b/i.test(who);
          if (!sbir && uni) return;
          const amt = +String(a.fundsObligatedAmt || 0).replace(/[^\d.]/g, "") || 0;
          const fit = SR.thesisHits(a.title + " " + (a.abstractText || "").slice(0, 800)).length;
          const s = 0.35 * (sbir ? 1 : 0.5) + 0.35 * SR.lg(amt, 2e6) + 0.3 * Math.min(1, fit / 2);
          const u = "https://www.nsf.gov/awardsearch/showAward?AWD_ID=" + a.id;
          const name = who.replace(/,?\s+(INC|LLC|L\.L\.C|CORP|CORPORATION|CO|LTD|PBC)\.?$/i, "").replace(/\b([A-Z])([A-Z]+)\b/g, (m, x, y) => x + y.toLowerCase());
          out.push(item({
            src: "grants", name, url: u, desc: a.title || "", date: a.startDate ? new Date(a.startDate).toISOString() : null, s,
            metric: SR.money(amt) + " " + (sbir ? prog.replace(/^.*?(SBIR|STTR)/i, "$1").slice(0, 20) : "NSF"),
            tags: [sbir ? "SBIR/STTR" : "NSF award"].concat(a.awardeeCity ? [a.awardeeCity + ", " + (a.awardeeStateCode || "")] : []),
            text: a.title + " " + (a.abstractText || "").slice(0, 800),
            evidence: [{ t: who + " won " + SR.money(amt) + " from NSF (" + (prog || "award") + ") starting " + (a.startDate || "") + " for “" + a.title + "”" + (a.pdPIName ? ". Lead: " + a.pdPIName : ""), u }]
          }));
        }));
        return out;
      }
    }
  ];

  SR.SOURCES = SOURCES;
  SR.CATEGORIES = ["Usage", "Momentum", "Attention", "Talent", "Research", "Validation"];
})();
