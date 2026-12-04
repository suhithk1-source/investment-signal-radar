/* Signal Radar: shared helpers (fetching, caching, scoring math, text matching). */
(function () {
  "use strict";
  const SR = (window.SR = window.SR || {});

  // ---------- settings (defaults from config.js, overridden by what the visitor saves) ----------
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  SR.LS = LS;

  SR.settings = function () {
    const base = JSON.parse(JSON.stringify(window.SR_CONFIG));
    const saved = LS.get("sr_settings", {});
    const s = Object.assign(base, saved);
    s.weights = Object.assign({}, base.weights, saved.weights || {});
    return s;
  };
  SR.saveSettings = function (patch) {
    const saved = LS.get("sr_settings", {});
    LS.set("sr_settings", Object.assign(saved, patch));
  };

  // ---------- small utils ----------
  SR.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  };
  SR.stripHtml = function (h) {
    return String(h || "")
      .replace(/<p>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
      .replace(/&#x2F;/g, "/").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n));
  };
  // SR.asOf (milliseconds) turns on backtest mode: every "days ago" is measured from that moment instead of now.
  SR.now = function () { return SR.asOf || Date.now(); };
  SR.isoDaysAgo = function (n) { return new Date(SR.now() - n * 864e5).toISOString().slice(0, 10); };
  SR.unixDaysAgo = function (n) { return Math.floor((SR.now() - n * 864e5) / 1000); };
  SR.daysSince = function (iso) { const t = new Date(iso).getTime(); return isNaN(t) ? null : Math.max(0.5, (SR.now() - t) / 864e5); };
  SR.fmt = function (n) {
    if (n == null || isNaN(n)) return "–";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (a >= 1e4) return Math.round(n / 1e3) + "K";
    if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    if (a < 10 && n % 1) return n.toFixed(1);
    return String(Math.round(n));
  };
  SR.money = function (n) { return n == null ? "–" : "$" + SR.fmt(n); };
  SR.date = function (iso) {
    const d = new Date(iso); if (isNaN(d)) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };
  SR.ago = function (ms) {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return Math.round(s / 86400) + " d ago";
  };
  SR.slug = function (s) {
    return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .replace(/\b(inc|llc|ltd|corp|corporation|co|labs?|ai|hq|technologies|technology|systems)\b\.?/g, " ")
      .replace(/[^a-z0-9]+/g, "").replace(/^(.{3,}?)(labs?|ai|hq|inc|dev|app|io|org|team|tech)$/, "$1").slice(0, 40);
  };
  // Return a fresh cached copy without asking the source, or null.
  SR.peek = function (url) {
    const c = LS.get("sr_c_" + url, null);
    return c && Date.now() - c.t < SR.settings().cacheMinutes * 60e3 ? c.d : null;
  };
  SR.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  SR.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // Log-scaled 0..1: lg(x, max) reaches 1 at max.
  SR.lg = function (x, max) { if (!x || x <= 0) return 0; return SR.clamp(Math.log10(1 + x) / Math.log10(1 + max), 0, 1); };

  // ---------- domains ----------
  const NON_COMPANY_HOSTS = [
    "github.com", "github.io", "gitlab.com", "huggingface.co", "hf.co", "arxiv.org", "openreview.net",
    "youtube.com", "youtu.be", "twitter.com", "x.com", "linkedin.com", "medium.com", "substack.com",
    "notion.site", "notion.so", "google.com", "sites.google.com", "docs.google.com", "readthedocs.io",
    "readthedocs.org", "vercel.app", "netlify.app", "pages.dev", "herokuapp.com", "npmjs.com", "pypi.org",
    "discord.gg", "discord.com", "wikipedia.org", "kaggle.com", "colab.research.google.com", "paperswithcode.com",
    "ycombinator.com", "news.ycombinator.com", "producthunt.com", "apple.com", "microsoft.com", "nvidia.com",
    "amazon.com", "meta.com", "openai.com", "anthropic.com", "deepmind.google", "bit.ly", "t.co", "gitee.com",
    "modelscope.cn", "zenodo.org", "researchgate.net", "semanticscholar.org", "dl.acm.org", "ieee.org",
    "streamlit.app", "gradio.live", "replit.app", "web.app", "firebaseapp.com", "githubusercontent.com",
    "workers.dev", "fly.dev", "onrender.com", "railway.app", "up.railway.app", "hf.space", "surge.sh", "replit.dev",
    "lovable.app", "framer.website", "framer.app", "webflow.io", "wixsite.com", "carrd.co", "gitbook.io", "mintlify.app",
    "deno.dev", "azurewebsites.net", "amazonaws.com", "appspot.com", "blogspot.com", "wordpress.com", "ghost.io",
    "reddit.com", "bsky.app", "threads.net", "instagram.com", "tiktok.com", "facebook.com", "figma.com", "calendly.com",
    "typeform.com", "forms.gle", "linktr.ee", "beehiiv.com", "itch.io", "chromewebstore.google.com", "apps.apple.com",
    "play.google.com", "marketplace.visualstudio.com", "codeberg.org", "bitbucket.org", "sourceforge.net"
  ];
  SR.host = function (url) {
    if (!url) return "";
    try {
      const u = new URL(/^https?:\/\//i.test(url) ? url : "https://" + url);
      return u.hostname.replace(/^www\./, "").toLowerCase();
    } catch (e) { return ""; }
  };
  SR.isCompanyHost = function (host) {
    if (!host || host.indexOf(".") < 0) return false;
    if (/\.(edu|ac\.[a-z]{2}|edu\.[a-z]{2}|gov|mil)$/.test(host)) return false;
    if (/(^|\.)(uni|university|univ)[-.]/.test(host)) return false;
    return !NON_COMPANY_HOSTS.some((h) => host === h || host.endsWith("." + h));
  };
  // The "registrable" part of a host (good enough for matching: drops subdomains like docs. or app.)
  SR.rootDomain = function (host) {
    if (!host) return "";
    const p = host.split(".");
    if (p.length <= 2) return host;
    const twoPartTld = /^(co|com|org|net|ac|gov)\.[a-z]{2}$/.test(p.slice(-2).join("."));
    return p.slice(twoPartTld ? -3 : -2).join(".");
  };

  // ---------- text matching ----------
  function termRegex(term) {
    const exact = /[A-Z]/.test(term);
    const e = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(^|[^A-Za-z0-9])" + e + "(?=$|[^A-Za-z0-9])", exact ? "" : "i");
  }
  SR.thesisHits = function (text, thesis) {
    const t = " " + String(text || "").toLowerCase() + " ";
    const hits = [];
    (thesis || SR.settings().thesis).forEach((w) => { if (w && t.indexOf(w.toLowerCase()) >= 0) hits.push(w.trim()); });
    return Array.from(new Set(hits));
  };
  SR.fitFactor = function (text) {
    const n = SR.thesisHits(text).length;
    return 0.85 + 0.3 * Math.min(1, n / 2); // 0.85 (no fit) to 1.15 (strong fit)
  };
  // Lab mentioned at all
  SR.labsIn = function (text) {
    const labs = SR.settings().labs, out = [];
    labs.forEach((l) => { if (l.terms.some((t) => termRegex(t).test(text || ""))) out.push(l.name); });
    return out;
  };
  // ---------- news headlines (Google News RSS, plus TechCrunch's venture feed for live runs) ----------
  // Reads headlines from the last `days` days, in weekly windows so more than one page of results comes back.
  // In backtest mode (SR.asOf), the date window ends on the as-of day, so only headlines from before then count.
  SR.newsHeadlines = async function (queries, days, withTechCrunch) {
    const out = [], seen = new Set();
    const tag = (x, t) => { const m = String(x).match(new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">")); return m ? SR.stripHtml(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "")).trim() : ""; };
    const parse = (xml, srcName) => (String(xml).match(/<item>[\s\S]*?<\/item>/g) || []).forEach((b) => {
      let title = tag(b, "title"); const source = tag(b, "source") || srcName || "";
      if (source && title.endsWith(" - " + source)) title = title.slice(0, -(" - " + source).length);
      const d = new Date(tag(b, "pubDate")); if (isNaN(d)) return;
      if (d.getTime() > SR.now() || SR.now() - d.getTime() > days * 864e5) return;
      const k = title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 70);
      if (!title || seen.has(k)) return; seen.add(k);
      out.push({ title, link: tag(b, "link"), date: d.toISOString(), source });
    });
    const windows = [];
    for (let a = days; a > 0; a -= 7) windows.push([Math.min(days, a), Math.max(0, a - 7)]);
    let ok = 0, lastErr = null;
    for (const q of queries) {
      for (const [a, b] of windows) {
        const qq = q + " after:" + SR.isoDaysAgo(a) + " before:" + SR.isoDaysAgo(b - 1);
        try { parse(await SR.http("https://news.google.com/rss/search?q=" + encodeURIComponent(qq) + "&hl=en-US&gl=US&ceid=US:en", { text: true, ttlMin: 180 })); ok++; }
        catch (e) { lastErr = e; }
      }
    }
    if (withTechCrunch && !SR.asOf) {
      try { parse(await SR.http("https://techcrunch.com/category/venture/feed/", { text: true, ttlMin: 180 }), "TechCrunch"); ok++; } catch (e) { lastErr = lastErr || e; }
    }
    if (!ok && lastErr) throw lastErr;
    return out.sort((x, y) => (y.date > x.date ? 1 : -1));
  };
  // "Acme raises $12M seed to build ..." -> { name: "Acme", amount: 12000000 }. Returns null when no name can be read.
  SR.parseRound = function (title) {
    const t = String(title || "").replace(/^(exclusive|scoop|report|breaking)\s*[:|-]\s*/i, "").replace(/[‘’]/g, "'");
    const m = t.match(/^(.{2,90}?)\s+(?:has\s+)?(raises|raised|lands|landed|secures|secured|bags|nabs|closes|closed|nets|snags|picks up|scores|grabs|emerges from stealth|comes out of stealth|exits stealth|launches out of stealth|debuts|unveils)\b/i);
    const amt = (t.match(/\$\s?(\d+(?:\.\d+)?)\s?(billion|bn|b|million|mn|m|k)\b/i) || []);
    const mult = amt[2] ? (/^b/i.test(amt[2]) ? 1e9 : /^k/i.test(amt[2]) ? 1e3 : 1e6) : 0;
    const amount = amt[1] ? +amt[1] * mult : 0;
    if (!m) return amount ? { name: "", amount } : null;
    let n = m[1].trim().replace(/^[^:]{0,40}:\s+/, "");
    const comma = n.split(/,\s+/);
    const desc = /\b(startup|company|firm|maker|lab|platform)\b/i;
    if (comma.length > 1) n = desc.test(comma[comma.length - 1]) ? comma[comma.length - 1] : desc.test(comma[0]) && !/\b(startup|company)\s+[A-Z]/.test(comma[0]) ? comma[1] : comma[0];
    n = n.replace(/^.*\b(startups?|company|co\.|firm|maker|developer|lab|platform|unicorn|provider|builder|spinout|spin-off|venture)\s+/i, "")
      .replace(/^[\w.]+-(founded|based|backed|born)\s+/i, "").replace(/^(insurtech|fintech|healthtech|edtech|proptech|legaltech|biotech|medtech|cybersecurity|cyber)\s+(?=\S)/i, "")
      .replace(/^(the|a|an)\s+/i, "").replace(/^.*'s\s+/, "").replace(/'s?$/, "").replace(/\s+\(.*\)$/, "").trim();
    // A name is a run of capitalized words: "AI detector Pangram" -> "Pangram"; "Just months old" -> nothing.
    let words = n.split(/\s+/);
    const lower = words.map((w, i) => (/^[a-z]/.test(w) && !/^(of|and|for|de|la|by)$/.test(w) ? i : -1)).filter((i) => i >= 0);
    if (lower.length) { words = words.slice(lower[lower.length - 1] + 1); n = words.join(" "); }
    if (!n || words.length > 4 || !/^[A-Z0-9]/.test(n) || /^(ai|the|this|how|why|what|who|startup|exclusive|former|ex)$/i.test(n)) return amount ? { name: "", amount } : null;
    return { name: n, amount };
  };
  // Headlines that say "raises" but are not a company raising money: "raises questions", "raises its outlook",
  // a price target, or an investment firm raising a fund.
  SR.notFunding = function (title) {
    const t = String(title || "");
    return /\braise[sd]?\s+(?:its\s+|their\s+|the\s+|a\s+|new\s+|bigger\s+|global\s+|systemic\s+)?(questions?|concerns?|fears?|risks?|red flags?|guidance|outlook|forecasts?|revenue|sales|prices?|price target|rates?|stakes|alarm|eyebrows|doubts|bar|hopes|issues|awareness)\b/i.test(t) ||
      /price target|\b(second|third|fourth|debut|new|first|inaugural|\$\s?[\d.]+\s?(?:m|mn|million|b|bn|billion))\s+(venture\s+|growth\s+|seed\s+)?fund\b|\bfund\s+(to back|for)\b|\bfor\s+(early|late|growth)[- ]stage\s+startups\b|\bto back\s+(early-stage\s+)?startups\b/i.test(t);
  };
  // The part of a news roundup headline ("A raises $5M | B launches | C raises $6M") that is about a raise or a sale.
  SR.mainHeadline = function (title) {
    const segs = String(title || "").split(/\s+\|\s+/);
    return segs.find((x) => /\b(raises?|raised|lands|secures|closes|nabs|bags|acquires?|acquired|emerges|exits stealth|out of stealth)\b/i.test(x)) || segs[0];
  };
  // Name of the company an investor vehicle was set up for: "Roo Capital Comp AI Holdings, LLC" -> "Comp AI",
  // "HII Mercor-01" -> "Mercor", "acme a Series of XYZ Fund LLC" -> "acme". Returns "" when no company can be read.
  SR.spvTarget = function (display) {
    let n = String(display || "").replace(/\s*\(CIK[^)]*\)\s*$/i, "").trim();
    if (/real estate|realty|propert|apartment|housing|hotel|land|oil|gas|energy|mortgage|lending|credit|loan|music|film|wine|cattle|farm/i.test(n)) return "";
    const ser = n.match(/^(.+?)\s*,?\s+a\s+series\s+of\s+/i);
    if (ser) n = ser[1];
    else {
      n = n.replace(/[,.]?\s*(l\.?l\.?c\.?|l\.?p\.?|ltd\.?|inc\.?)\s*$/i, "").replace(/\s*-?\s*\d{1,3}$/, "")
        .replace(/\s+(holdings?|spv|co-?invest(ment)?|investment|investors?|vehicle|fund(\s+[ivx]+)?|series\s+\w+)\s*$/i, "").trim();
      const firm = n.match(/^(.*?\b(capital|ventures|vc|partners|fund|funds|investments|angels|syndicate|group|management|advisors|equity))\s+(.+)$/i);
      if (firm) n = firm[3];
      else { const w = n.split(/\s+/); if (w.length >= 2 && /^[A-Z]{2,4}$/.test(w[0])) n = w.slice(1).join(" "); else return ""; }
    }
    n = n.replace(/^(spv|fund)\s+/i, "").trim();
    if (!n || n.length < 3 || n.split(/\s+/).length > 4 || /\b(fund|capital|ventures|partners|holdings|opportunit|growth|secondary|portfolio|diversified|tech|technology|ai)$/i.test(n) && n.split(/\s+/).length === 1) return "";
    if (/^(fund|capital|ventures|partners|holdings|opportunity|opportunities|growth|secondary|portfolio|series|master|feeder|offshore|onshore|global|select|strategic)\b/i.test(n)) return "";
    return n;
  };
  // Pull a company name out of a headline like "Former OpenAI researchers launch Acme" or "... startup called Acme".
  SR.companyFromHeadline = function (title) {
    const t = String(title || "");
    const pats = [/\b(?:startup|company|lab|venture)\s+(?:called|named|dubbed)\s+([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2})/,
      /\b(?:launch(?:es|ed)?|found(?:s|ed)?|start(?:s|ed)?|unveil(?:s|ed)?|debut(?:s|ed)?)\s+(?:new\s+)?(?:AI\s+)?(?:startup\s+)?([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2})/,
      /\bjoins?\s+([A-Z][\w.&-]*(?:\s[A-Z][\w.&-]*){0,2})\b/];
    for (const p of pats) {
      const m = t.match(p);
      if (m && !/^(AI|A|An|The|New|Startup|Stealth|OpenAI|Anthropic|Google|DeepMind|Meta|Nvidia|xAI|Microsoft|Apple|Amazon)$/i.test(m[1])) return m[1].replace(/[,.:;]+$/, "");
    }
    return "";
  };
  // Lab mentioned as a past employer ("ex-OpenAI", "former DeepMind researcher", "prev @Anthropic" ...)
  SR.alumniOf = function (text) {
    const s = String(text || "");
    const labs = SR.settings().labs, out = [];
    const before = "(ex[-\\s]?|former(ly)?\\s+(at\\s+|of\\s+|an?\\s+)?|previously\\s+(at\\s+|@\\s*)?|prev(\\.|iously)?\\s*(at\\s+|@\\s*)?|alum(ni|nus|s)?\\s+(of\\s+)?|came\\s+from\\s+|worked\\s+at\\s+|left\\s+|years?\\s+at\\s+|veterans?\\s+(of|from)\\s+|from\\s+|built\\s+at\\s+|spun\\s+out\\s+of\\s+)";
    labs.forEach((l) => {
      const hit = l.terms.some((t) => {
        const exact = /[A-Z]/.test(t);
        const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const r1 = new RegExp(before + "@?\\s*(the\\s+)?(google\\s+)?" + e + "(?=$|[^A-Za-z0-9])", exact ? "" : "i");
        const r2 = new RegExp("(^|[^A-Za-z0-9])" + e + "\\s+(alum|alumni|alumnus|veterans?)\\b", exact ? "" : "i");
        // "ex-" with case-insensitive prefix but exact term
        const r3 = exact ? new RegExp("(ex[-\\s]|former\\s|prev\\s*@?\\s*)" + e + "(?=$|[^A-Za-z0-9])", "i") : null;
        return r1.test(s) || r2.test(s) || (r3 && r3.test(s.replace(new RegExp(e, "g"), e)));
      });
      if (hit) out.push(l.name);
    });
    return out;
  };
  SR.founderWords = function (text) {
    return /\b(founder|co-?founder|founding|stealth|building something|ceo|cto|starting a company|new company)\b/i.test(text || "");
  };

  SR.isBigOrg = function (login) {
    if (!login) return false;
    const l = String(login).toLowerCase().replace(/^@/, "");
    return SR.settings().bigOrgs.some((b) => b.toLowerCase() === l);
  };
  SR.isFamous = function (name, host) {
    const n = SR.slug(name), h = (host || "").split(".")[0];
    return SR.settings().famous.some((f) => { const fs = SR.slug(f); return fs && (fs === n || fs === SR.slug(h)); });
  };

  // ---------- fetching with cache, timeout and per-host bookkeeping ----------
  SR.rate = {}; // host -> {remaining, limit, reset}
  SR.http = async function (url, opts) {
    opts = opts || {};
    const st = SR.settings();
    const ttl = (opts.ttlMin != null ? opts.ttlMin : st.cacheMinutes) * 60e3;
    const key = "sr_c_" + url;
    if (!opts.noCache && ttl > 0) {
      const c = LS.get(key, null);
      if (c && Date.now() - c.t < ttl) return c.d;
    }
    const headers = Object.assign({}, opts.headers || {});
    const isGh = /^https:\/\/api\.github\.com\//.test(url);
    if (isGh) {
      if (!headers.Accept) headers.Accept = "application/vnd.github+json";
      if (st.githubToken) headers.Authorization = "Bearer " + st.githubToken;
    }
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => ctl && ctl.abort(), opts.timeoutMs || 20000);
    let res;
    try {
      res = await fetch(url, { headers, signal: ctl ? ctl.signal : undefined });
    } catch (e) {
      clearTimeout(timer);
      const err = new Error(e && e.name === "AbortError" ? "Timed out" : "Blocked or offline (the source may not allow browser requests)");
      err.url = url; throw err;
    }
    clearTimeout(timer);
    if (isGh) {
      const rem = res.headers.get("x-ratelimit-remaining"), lim = res.headers.get("x-ratelimit-limit"), rs = res.headers.get("x-ratelimit-reset");
      const res_ = res.headers.get("x-ratelimit-resource") || (url.indexOf("/search/") > 0 ? "search" : "core");
      if (rem != null) SR.rate["github-" + res_] = { remaining: +rem, limit: +lim, reset: +rs * 1000 };
    }
    if (!res.ok) {
      let msg = "HTTP " + res.status;
      if (isGh && (res.status === 403 || res.status === 429)) msg = "GitHub rate limit reached. Add a free GitHub token in Settings, or wait a few minutes.";
      if (res.status === 404) msg = "Not found";
      const err = new Error(msg); err.status = res.status; err.url = url; throw err;
    }
    const d = opts.text ? await res.text() : await res.json();
    if (ttl > 0) {
      if (!LS.set(key, { t: Date.now(), d })) SR.pruneCache();
    }
    return d;
  };
  SR.pruneCache = function () {
    try {
      const ks = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("sr_c_") === 0) ks.push(k); }
      ks.forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* ignore */ }
  };
  SR.clearCache = SR.pruneCache;

  // Run async tasks with limited parallelism and an optional gap (for rate-limited APIs).
  SR.pool = async function (items, n, fn, gapMs) {
    const out = new Array(items.length); let i = 0;
    async function worker() {
      while (i < items.length) {
        const k = i++;
        try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { __error: e }; }
        if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
      }
    }
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
    return out;
  };
})();
