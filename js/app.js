/* Signal Radar: the interface. */
(function () {
  "use strict";
  const SR = window.SR, esc = SR.esc, $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const CAT_CLASS = { Usage: "c-usage", Momentum: "c-mom", Attention: "c-att", Talent: "c-tal", Research: "c-res", Validation: "c-val" };
  const srcById = (id) => SR.SOURCES.find((s) => s.id === id) || { name: id, category: "" };

  const state = {
    results: {}, status: {}, ents: [], lastScan: SR.LS.get("sr_lastScan", 0), prevScan: SR.LS.get("sr_prevScan", 0),
    server: { latest: null, enrich: {} }, scanning: false, open: {}, timer: null, nextAt: 0,
    filter: Object.assign({ q: "", cats: [], usage: false, multi: false, known: false, people: true, min: 0, sort: "score" }, SR.LS.get("sr_filter", {}))
  };
  SR.state = state;

  // ---------------- small render helpers ----------------
  function spark(pts, w, h, cls) {
    w = w || 90; h = h || 24;
    if (!pts || pts.length < 2) return '<span class="muted small">building history</span>';
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const px = (x) => (x1 === x0 ? w / 2 : ((x - x0) / (x1 - x0)) * (w - 4) + 2);
    const py = (y) => (y1 === y0 ? h / 2 : h - 2 - ((y - y0) / (y1 - y0)) * (h - 4));
    const d = pts.map((p, i) => (i ? "L" : "M") + px(p[0]).toFixed(1) + " " + py(p[1]).toFixed(1)).join(" ");
    return '<svg class="spark ' + (cls || "") + '" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function bars(values, labels) {
    const max = Math.max(1, ...values.map((v) => v || 0));
    return '<div class="bars">' + values.map((v, i) => '<div class="bar-col" title="' + esc(labels[i] + ": " + (v == null ? "?" : SR.fmt(v))) + '"><div class="bar" style="height:' + Math.round(((v || 0) / max) * 100) + '%"></div><span>' + esc(labels[i]) + "</span></div>").join("") + "</div>";
  }
  const link = (u, t) => (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : esc(t));
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2600);
  }

  // ---------------- scanning ----------------
  async function loadServerData() {
    const get = (f) => fetch("data/" + f, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [latest, history, enrich] = await Promise.all([get("latest.json"), get("history.json"), get("enrich.json")]);
    if (latest && latest.results) state.server.latest = latest;
    if (history) SR.mergeServerHistory(history);
    if (enrich && enrich.entities) state.server.enrich = enrich;
  }

  async function scan(force) {
    if (state.scanning) return;
    state.scanning = true;
    if (force) SR.clearCache();
    const t0 = Date.now();
    renderStatus();
    const latest = state.server.latest;
    await Promise.all(SR.SOURCES.map(async (src) => {
      state.status[src.id] = { state: "loading", t: Date.now() };
      renderStatus(); renderSources();
      try {
        const items = await src.run();
        state.results[src.id] = items;
        state.status[src.id] = { state: "ok", n: items.length, t: Date.now(), ms: Date.now() - t0 };
      } catch (e) {
        const snap = latest && latest.results && latest.results[src.id];
        if (snap && snap.length) {
          state.results[src.id] = snap;
          const ps = (latest.status || {})[src.id];
          state.status[src.id] = { state: "snapshot", n: snap.length, t: latest.t, error: ps && ps.ok === false ? "the last daily update could not read it, so these items are from an earlier day: " + ps.error : src.serverOnly ? "" : e.message };
        } else if (src.serverOnly && latest && latest.status && latest.status[src.id]) {
          // Daily-update source with nothing in today's snapshot: say why, from the update's own record.
          const ps = latest.status[src.id];
          state.results[src.id] = [];
          state.status[src.id] = ps.ok
            ? { state: "snapshot", n: 0, t: latest.t, error: "the last daily update found nothing that passed the filters" }
            : { state: "error", error: "the last daily update could not read it: " + ps.error, t: latest.t };
        } else {
          state.results[src.id] = [];
          state.status[src.id] = { state: "error", error: e.message, t: Date.now() };
        }
      }
      rebuild(false);
    }));
    state.prevScan = state.lastScan; state.lastScan = Date.now();
    SR.LS.set("sr_prevScan", state.prevScan); SR.LS.set("sr_lastScan", state.lastScan);
    rebuild(true);
    state.scanning = false;
    renderStatus();
    scheduleRefresh();
  }

  function rebuild(final) {
    state.ents = SR.buildEntities(state.results);
    if (final) SR.recordSnapshot(state.ents);
    renderRadar(); renderSources(); renderPeople(); renderWatch(); renderStatus();
  }

  function scheduleRefresh() {
    clearInterval(state.timer);
    const m = +SR.settings().autoRefreshMinutes;
    if (!m) { state.nextAt = 0; return; }
    state.nextAt = Date.now() + m * 60e3;
    state.timer = setInterval(() => {
      if (Date.now() >= state.nextAt && !document.hidden) scan(false);
      renderStatus();
    }, 15000);
  }

  // ---------------- status bar ----------------
  function renderStatus() {
    const ok = Object.values(state.status).filter((s) => s.state === "ok").length;
    const snap = Object.values(state.status).filter((s) => s.state === "snapshot").length;
    const bad = Object.values(state.status).filter((s) => s.state === "error").length;
    const loading = Object.values(state.status).filter((s) => s.state === "loading").length;
    const gh = SR.rate["github-search"], core = SR.rate["github-core"];
    const parts = [];
    if (state.scanning || loading) parts.push('<span class="pulse"></span> Scanning ' + (SR.SOURCES.length - loading) + " of " + SR.SOURCES.length + " sources");
    else if (state.lastScan) parts.push("Updated " + SR.ago(state.lastScan));
    parts.push(ok + " live" + (snap ? ", " + snap + " from daily snapshot" : "") + (bad ? ', <a href="#sources" class="warn">' + bad + " unavailable</a>" : ""));
    if (core) parts.push("GitHub " + core.remaining + "/" + core.limit + " left this hour" + (SR.settings().githubToken ? "" : ' (<a href="#settings">add a token</a> for more)'));
    if (state.nextAt && !state.scanning) parts.push("next refresh in " + Math.max(1, Math.round((state.nextAt - Date.now()) / 60e3)) + " min");
    $("#status-text").innerHTML = parts.join(" · ");
    $("#rescan").disabled = state.scanning;
    void gh;
  }

  // ---------------- radar ----------------
  function visibleEnts() {
    const f = state.filter, q = f.q.trim().toLowerCase();
    let list = state.ents.filter((e) => {
      if (!f.known && (e.big || e.famous)) return false;
      if (!f.people && e.kind === "person") return false;
      if (e.kind === "person" && e.items.every((x) => x.award)) return false;
      if (f.usage && !e.usage) return false;
      if (f.multi && e.cats.length < 2) return false;
      if (e.score < f.min) return false;
      if (f.cats.length && !f.cats.some((c) => e.cats.indexOf(c) >= 0)) return false;
      if (q && (e.name + " " + e.desc + " " + e.tags.join(" ") + " " + e.items.map((i) => i.text).join(" ")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    const tr = (e) => { const t = SR.trend(e.id); return t.perDay || 0; };
    if (f.sort === "rising") list.sort((a, b) => tr(b) - tr(a) || b.score - a.score);
    else if (f.sort === "newest") list.sort((a, b) => (b.firstDate || 0) - (a.firstDate || 0));
    else if (f.sort === "usage") list.sort((a, b) => ((b.usage && b.usage.s) || 0) - ((a.usage && a.usage.s) || 0) || b.score - a.score);
    else if (f.sort === "corroborated") list.sort((a, b) => b.cats.length - a.cats.length || b.score - a.score);
    return list;
  }

  function renderRadar() {
    const list = visibleEnts();
    const hidden = state.ents.length - list.length;
    $("#radar-count").textContent = list.length + " shown" + (hidden ? ", " + hidden + " filtered out" : "");
    const top = list.slice(0, 150);
    $("#radar-list").innerHTML = top.length ? top.map(rowHtml).join("") : '<div class="empty">' + (state.scanning ? "Pulling live data…" : "Nothing matches these filters.") + "</div>";
    renderHighlights();
  }

  function rowHtml(e, i) {
    const prev = SR.prevScore(e.id), d = prev == null ? null : e.score - prev;
    const isNew = SR.isNewSince(e.id, state.prevScan);
    const tr = SR.trend(e.id);
    const watched = !!SR.LS.get("sr_watch", {})[e.id];
    const chips = Object.keys(e.bySrc).map((s) => { const src = srcById(s); return '<span class="chip ' + (CAT_CLASS[src.category] || "") + '" title="' + esc(src.name + ": strength " + Math.round(e.srcS[s] * 100) + "/100") + '">' + esc(src.name.replace(/^(GitHub|Hugging Face|Hacker News) /, "")) + "</span>"; }).join("");
    const proof = e.usage ? '<div class="proof"><span class="proof-k">Proof of use</span> ' + esc(e.usage.metric) + "</div>" : "";
    const badges = (isNew ? '<span class="badge new">New</span>' : "") + (e.kind === "person" ? '<span class="badge">Person</span>' : "") + (e.famous ? '<span class="badge known">Known</span>' : "") + (e.big ? '<span class="badge known">Big lab</span>' : "") + (e.cats.length >= 3 ? '<span class="badge corr" title="Seen in ' + e.cats.length + ' independent kinds of evidence">Corroborated</span>' : "") + (tr.accelerating ? '<span class="badge acc" title="Score is rising faster than before">Accelerating</span>' : "");
    const open = state.open[e.id];
    return '<article class="row' + (open ? " open" : "") + '" data-id="' + esc(e.id) + '">' +
      '<div class="row-main">' +
        '<div class="rank">' + (i + 1) + "</div>" +
        '<div class="who"><div class="name">' + esc(e.name) + " " + badges + '</div><div class="desc">' + esc(e.desc).slice(0, 170) + '</div><div class="chips">' + chips + "</div>" + proof + "</div>" +
        '<div class="score"><div class="score-n">' + e.score + (d ? '<span class="delta ' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "") + d + "</span>" : "") + '</div><div class="meter"><i style="width:' + e.score + '%"></i></div>' + spark(tr.points, 80, 18) + "</div>" +
        '<div class="acts"><button class="btn small" data-act="toggle">' + (open ? "Hide" : "Evidence") + '</button><button class="btn small ghost" data-act="dive">Deep dive</button><button class="btn small ghost' + (watched ? " on" : "") + '" data-act="watch">' + (watched ? "Watching" : "Watch") + "</button></div>" +
      "</div>" + (open ? detailHtml(e) : "") + "</article>";
  }

  function detailHtml(e) {
    const st = SR.settings();
    const contrib = Object.keys(e.srcS).map((s) => ({ s, w: st.weights[s] != null ? st.weights[s] : 0.5, v: e.srcS[s] })).sort((a, b) => b.w * b.v - a.w * a.v);
    const why = '<div class="why"><b>How the score is built.</b> ' + contrib.map((c) => esc(srcById(c.s).name) + " " + Math.round(c.v * 100) + "/100 × weight " + c.w.toFixed(2)).join("; ") +
      ". Combined so that independent signals stack: " + Math.round(e.base * 100) + ". Different kinds of evidence (" + esc(e.cats.join(", ")) + ") ×" + e.corr.toFixed(2) + ". Thesis fit ×" + e.fit.toFixed(2) + ". Final " + e.score + ".</div>";
    const ev = Object.keys(e.bySrc).map((s) => {
      const src = srcById(s);
      return '<div class="ev-src"><div class="ev-h"><span class="chip ' + (CAT_CLASS[src.category] || "") + '">' + esc(src.category) + "</span> " + esc(src.name) + ' <span class="muted small">via ' + link(src.docs || src.endpoint, src.provider) + (state.status[s] && state.status[s].state === "snapshot" ? ", daily snapshot" : "") + "</span></div><ul>" +
        [].concat(...e.bySrc[s].map((it) => it.evidence)).slice(0, 6).map((x) => "<li>" + link(x.u, x.t) + "</li>").join("") + "</ul></div>";
    }).join("");
    const tr = SR.trend(e.id);
    const hist = tr.n >= 2 ? '<div class="hist"><b>History on this radar:</b> ' + tr.n + " snapshots over " + tr.spanDays.toFixed(1) + " days. Score " + (tr.change >= 0 ? "+" : "") + Math.round(tr.change) + (tr.perDay != null ? " (" + (tr.perDay >= 0 ? "+" : "") + tr.perDay.toFixed(1) + " a day)" : "") + (tr.accelerating ? ", and the climb is speeding up" : "") + "." + usageTrendText(e) + "</div>" : '<div class="hist muted">History starts building from your first scan. Velocity and acceleration appear after a few scans on different days.</div>';
    const deep = state.server.enrich.entities && state.server.enrich.entities[e.id];
    const deepHtml = deep ? '<div class="deep"><div class="ev-h">Deep data from the daily pipeline <span class="muted small">(' + SR.date(state.server.enrich.t) + ")</span></div>" + cardHtml(SR.evidenceCard(e, deep)) + "</div>" : "";
    const ids = [e.domain && "website " + link("https://" + e.domain, e.domain), e.gh && "GitHub " + link("https://github.com/" + e.gh, e.gh), e.hf && "Hugging Face " + link("https://huggingface.co/" + e.hf, e.hf), e.npm && "npm " + link("https://www.npmjs.com/package/" + e.npm, e.npm)].filter(Boolean);
    return '<div class="detail">' + (ids.length ? '<div class="ids">Matched across: ' + ids.join(" · ") + "</div>" : "") + ev + deepHtml + hist + why + "</div>";
  }
  function usageTrendText(e) {
    const out = [];
    [["npm", "npm installs a week"], ["stars", "GitHub stars"], ["hfdl", "Hugging Face downloads"]].forEach(([k, label]) => {
      const t = SR.trend(e.id, k);
      if (t.n >= 2 && t.pct != null && t.spanDays >= 1) out.push(" " + label + " " + (t.pct >= 0 ? "+" : "") + Math.round(t.pct * 100) + "% over " + Math.round(t.spanDays) + " days" + (t.accelerating ? " and accelerating" : ""));
    });
    return out.length ? out.join(".") + "." : "";
  }

  function renderHighlights() {
    const pool = state.ents.filter((e) => !e.big && !e.famous && e.kind !== "person");
    const pick = (arr, n) => arr.slice(0, n).map((e) => '<a href="#" class="hl-item" data-id="' + esc(e.id) + '">' + esc(e.name) + " <b>" + e.score + "</b></a>").join("") || '<span class="muted small">Not enough data yet</span>';
    const usage = pool.filter((e) => e.usage).sort((a, b) => b.usage.s - a.usage.s);
    const corr = pool.filter((e) => e.cats.length >= 2).sort((a, b) => b.cats.length - a.cats.length || b.score - a.score);
    const talent = pool.filter((e) => e.labs.length && (e.bySrc.hiring || e.bySrc.launch || e.bySrc.github || e.bySrc.npm || e.bySrc.hf));
    const rising = pool.map((e) => [e, SR.trend(e.id)]).filter(([, t]) => t.n >= 2 && t.perDay > 0).sort((a, b) => b[1].perDay - a[1].perDay).map((x) => x[0]);
    $("#highlights").innerHTML =
      '<div class="hl"><h3>Most usage evidence</h3>' + pick(usage, 5) + "</div>" +
      '<div class="hl"><h3>Seen on several kinds of evidence</h3>' + pick(corr, 5) + "</div>" +
      '<div class="hl"><h3>Lab talent plus traction</h3>' + pick(talent, 5) + "</div>" +
      '<div class="hl"><h3>Rising fastest since last scans</h3>' + pick(rising, 5) + "</div>";
  }

  // ---------------- sources ----------------
  function renderSources() {
    $("#sources-list").innerHTML = SR.SOURCES.map((s) => {
      const st = state.status[s.id] || { state: "idle" };
      const items = (state.results[s.id] || []).slice().sort((a, b) => b.s - a.s).slice(0, 5);
      const badge = { ok: '<span class="badge ok">Live</span>', loading: '<span class="badge">Loading</span>', error: '<span class="badge err">Unavailable</span>', snapshot: '<span class="badge snap">Daily snapshot</span>', idle: '<span class="badge">Waiting</span>' }[st.state];
      return '<section class="card src"><div class="src-h"><span class="chip ' + (CAT_CLASS[s.category] || "") + '">' + esc(s.category) + "</span><h3>" + esc(s.name) + "</h3>" + badge + "</div>" +
        "<p>" + esc(s.measures) + "</p>" +
        '<dl><dt>Data from</dt><dd>' + link(s.docs || s.endpoint, s.provider) + (s.endpoint ? ' <code>' + esc(s.endpoint.replace(/^https:\/\//, "")) + "</code>" : "") + "</dd>" +
        "<dt>Method</dt><dd>" + esc(s.method) + "</dd><dt>Scoring</dt><dd>" + esc(s.scoring) + "</dd>" +
        "<dt>Last pull</dt><dd>" + (st.t ? SR.ago(st.t) + (st.n != null ? ", " + st.n + " items" : "") : "not yet") + (st.error ? ' <span class="warn">(' + esc(st.error) + ")</span>" : "") + "</dd></dl>" +
        (items.length ? '<div class="src-top"><b>Top right now:</b> ' + items.map((it) => link(it.url, it.name) + ' <span class="muted">' + esc(it.metric || "") + "</span>").join(" · ") + "</div>" : "") + "</section>";
    }).join("");
  }

  // ---------------- people ----------------
  function renderPeople() {
    const st = SR.settings();
    $("#people-departures").innerHTML = '<table><thead><tr><th>Person</th><th>Left</th><th>Now</th><th>Source</th></tr></thead><tbody>' +
      (st.departures || []).map((d) => "<tr><td>" + esc(d.person) + "</td><td>" + esc(d.from) + "</td><td>" + esc(d.now) + ' <span class="badge">' + esc(d.status || "") + "</span></td><td>" + link(d.url, d.source) + "</td></tr>").join("") + "</tbody></table>";
    $("#people-awards").innerHTML = '<table><thead><tr><th>Who</th><th>Award</th></tr></thead><tbody>' +
      (st.awards || []).map((a) => "<tr><td>" + esc(a.who) + "</td><td>" + link(a.url, a.what) + "</td></tr>").join("") + "</tbody></table>";
    const alum = (state.results.alumni || []).slice().sort((a, b) => b.s - a.s);
    $("#people-alumni").innerHTML = alum.length ? "<ul>" + alum.map((a) => "<li>" + a.evidence.map((x) => link(x.u, x.t)).join("") + "</li>").join("") + "</ul>" : '<p class="muted">' + (state.status.alumni && state.status.alumni.state === "error" ? "GitHub search is unavailable right now: " + esc(state.status.alumni.error) : "Loading…") + "</p>";
    const mentions = [].concat(state.results.hiring || [], state.results.launch || []).filter((x) => x.labs && x.labs.length).sort((a, b) => b.s - a.s);
    $("#people-mentions").innerHTML = mentions.length ? "<ul>" + mentions.map((m) => "<li><b>" + esc(m.name) + "</b> (" + esc(m.labs.join(", ")) + "): " + m.evidence.map((x) => link(x.u, x.t)).join("") + "</li>").join("") + "</ul>" : '<p class="muted">No hiring posts or launches mention a top lab in this window.</p>';
  }

  // ---------------- watchlist ----------------
  function watchToggle(e) {
    const w = SR.LS.get("sr_watch", {});
    if (w[e.id]) delete w[e.id];
    else w[e.id] = { name: e.name, added: Date.now(), note: "", gh: e.gh, hf: e.hf, npm: e.npm, domain: e.domain, scoreAtAdd: e.score };
    SR.LS.set("sr_watch", w);
    toast(w[e.id] ? "Added " + e.name + " to your watchlist" : "Removed " + e.name);
    renderRadar(); renderWatch();
  }
  function renderWatch() {
    const w = SR.LS.get("sr_watch", {}), ids = Object.keys(w);
    $("#watch-count").textContent = ids.length ? "(" + ids.length + ")" : "";
    if (!ids.length) { $("#watch-list").innerHTML = '<div class="empty">Press Watch on any company to track it here. Your watchlist and notes stay in this browser; use Export to keep a copy.</div>'; return; }
    $("#watch-list").innerHTML = ids.map((id) => {
      const x = w[id], e = state.ents.find((q) => q.id === id), tr = SR.trend(id);
      return '<div class="card watch" data-id="' + esc(id) + '"><div class="watch-h"><h3>' + esc(x.name) + "</h3><div>" +
        (e ? '<span class="score-n">' + e.score + "</span>" + (x.scoreAtAdd != null ? ' <span class="muted small">(' + (e.score - x.scoreAtAdd >= 0 ? "+" : "") + (e.score - x.scoreAtAdd) + " since added)</span>" : "") : '<span class="muted small">not in this scan</span>') +
        "</div></div>" + spark(tr.points, 220, 36) + (e && e.usage ? '<div class="proof"><span class="proof-k">Proof of use</span> ' + esc(e.usage.metric) + "</div>" : "") +
        '<textarea placeholder="Notes (stay in this browser)" data-act="note">' + esc(x.note || "") + '</textarea><div class="acts"><button class="btn small ghost" data-act="dive">Deep dive</button><button class="btn small ghost" data-act="unwatch">Remove</button><span class="muted small">Added ' + SR.date(new Date(x.added).toISOString()) + "</span></div></div>";
    }).join("");
  }

  // ---------------- deep dive ----------------
  function parseTarget(s, e) {
    s = String(s || "").trim();
    const t = { name: s, gh: "", hf: "", npm: "", domain: "", pypi: "" };
    if (e) Object.assign(t, { name: e.name, gh: e.gh, hf: e.hf, npm: e.npm, domain: e.domain });
    let m;
    if ((m = s.match(/github\.com\/([^/\s?#]+)/i))) { t.gh = m[1]; t.name = m[1]; }
    else if ((m = s.match(/huggingface\.co\/(?:spaces\/|datasets\/)?([^/\s?#]+)/i))) { t.hf = m[1]; t.name = m[1]; }
    else if ((m = s.match(/npmjs\.com\/package\/(@?[^\s?#]+)/i))) { t.npm = m[1]; t.name = m[1]; }
    else if (/^@[\w.-]+\/[\w.-]+$/.test(s)) { t.npm = s; t.name = s.slice(1).split("/")[0]; }
    else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s) || /^https?:\/\//i.test(s)) { t.domain = SR.rootDomain(SR.host(s)); t.name = t.domain.split(".")[0]; }
    if (!e) {
      const match = state.ents.find((x) => x.id === "d:" + t.domain || (t.gh && x.gh && x.gh.toLowerCase() === t.gh.toLowerCase()) || SR.slug(x.name) === SR.slug(t.name));
      if (match) { ["gh", "hf", "npm", "domain"].forEach((k) => { if (!t[k] && match[k]) t[k] = match[k]; }); t.ent = match; }
    } else t.ent = e;
    if (!t.gh && /^[A-Za-z0-9-]{2,39}$/.test(t.name.replace(/\s+/g, ""))) t.ghGuess = t.name.replace(/\s+/g, "");
    if (!t.hf) t.hfGuess = t.gh || t.name.replace(/\s+/g, "");
    t.pypi = (t.name || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    return t;
  }

  async function deepDive(input, ent) {
    location.hash = "#dive";
    const t = parseTarget(input, ent);
    $("#dive-input").value = ent ? ent.name : input;
    const out = $("#dive-out");
    if (!t.name) { out.innerHTML = ""; return; }
    const steps = [
      ["github", "GitHub: repos, star timestamps, commits, contributor backgrounds"],
      ["hn", "Hacker News: mentions by month"],
      ["hf", "Hugging Face: models, datasets, downloads"],
      ["npm", "npm: a year of installs"],
      ["pypi", "PyPI: Python installs"],
      ["jobs", "Job boards: Greenhouse, Ashby, Lever"],
      ["domain", "Domain age: registry and web archive"]
    ];
    out.innerHTML = '<div class="card"><h2>' + esc(t.name) + '</h2><ul class="steps">' + steps.map(([k, l]) => '<li id="step-' + k + '"><span class="pulse"></span> ' + esc(l) + "</li>").join("") + '</ul><div id="dive-card"></div><div id="dive-raw"></div></div>';
    const x = {};
    const done = (k, ok, note) => { const li = $("#step-" + k); if (li) li.innerHTML = (ok ? "✓ " : "– ") + esc(steps.find((s) => s[0] === k)[1]) + (note ? ' <span class="muted small">' + esc(note) + "</span>" : ""); };
    const E = SR.enrich;
    const jobsSlugs = Array.from(new Set([t.name.toLowerCase().replace(/[^a-z0-9]/g, ""), t.domain && t.domain.split(".")[0], t.gh && t.gh.toLowerCase(), SR.slug(t.name)].filter((s) => s && s.length >= 3)));
    await Promise.all([
      (async () => { const login = t.gh || t.ghGuess; if (!login) return done("github", false, "no GitHub account found"); try { x.github = await E.github(login); done("github", true, login); } catch (e) { done("github", false, e.message); } })(),
      (async () => { try { x.hn = await E.hn(t.name); done("hn", true); } catch (e) { done("hn", false, e.message); } })(),
      (async () => { try { const r = await E.hf(t.hf || t.hfGuess); if (r.models || r.spaces || r.datasets) { x.hf = r; done("hf", true, r.author); } else done("hf", false, "nothing published under " + (t.hf || t.hfGuess)); } catch (e) { done("hf", false, e.message); } })(),
      (async () => { try { const pkg = t.npm || (await E.npmFind(t.name)); if (!pkg) return done("npm", false, "no matching package"); x.npm = await E.npm(pkg); done("npm", true, pkg); } catch (e) { done("npm", false, e.message); } })(),
      (async () => { try { x.pypi = await E.pypi(t.pypi); done("pypi", true, t.pypi + (x.pypi.stats ? "" : ", install counts unavailable")); } catch (e) { done("pypi", false, "no package named " + t.pypi); } })(),
      (async () => { try { x.jobs = await E.jobs(jobsSlugs); done("jobs", !!x.jobs.total, x.jobs.total ? x.jobs.total + " open roles" : "no public board found"); } catch (e) { done("jobs", false, e.message); } })(),
      (async () => { if (!t.domain) return done("domain", false, "no website known"); try { x.domain = await E.domain(t.domain); done("domain", !!(x.domain.registered || x.domain.firstSeen), t.domain); } catch (e) { done("domain", false, e.message); } })()
    ]);
    const card = SR.evidenceCard(t.ent, x);
    $("#dive-card").innerHTML = cardHtml(card) + '<div class="acts"><button class="btn" id="copy-memo">Copy as a short memo</button>' + (t.ent ? '<button class="btn ghost" id="dive-watch">Watch</button>' : "") + "</div>";
    $("#copy-memo").onclick = () => {
      const lines = [t.name + (t.domain ? " (" + t.domain + ")" : "")];
      Object.keys(card).forEach((k) => card[k].forEach((l) => lines.push("- " + k + ": " + l.t + (l.u ? " [" + l.u + "]" : ""))));
      lines.push("Pulled " + new Date().toLocaleDateString() + " from public APIs.");
      navigator.clipboard.writeText(lines.join("\n")).then(() => toast("Copied"), () => toast("Copy failed; select the text instead"));
    };
    if (t.ent && $("#dive-watch")) $("#dive-watch").onclick = () => watchToggle(t.ent);
    $("#dive-raw").innerHTML = rawHtml(x);
  }

  function cardHtml(card) {
    const order = ["Usage", "Momentum", "Team", "Validation", "Age"];
    const any = order.some((k) => card[k].length);
    if (!any) return '<p class="muted">No public usage, momentum or team data found for this name. Try its GitHub link, website or package name.</p>';
    return '<div class="evcard">' + order.filter((k) => card[k].length).map((k) => '<div class="evcard-sec"><h4>' + k + "</h4><ul>" + card[k].map((l) => "<li>" + link(l.u, l.t) + ' <span class="src-tag">' + esc(l.src) + "</span></li>").join("") + "</ul></div>").join("") + "</div>";
  }
  function rawHtml(x) {
    const out = [];
    if (x.npm && x.npm.months.length) out.push('<div class="card"><h4>npm installs by month (' + link(x.npm.url, x.npm.pkg) + ")</h4>" + bars(x.npm.months.map((m) => m.n), x.npm.months.map((m) => m.label.slice(5))) + "</div>");
    if (x.hn && x.hn.months) out.push('<div class="card"><h4>Hacker News mentions by month</h4>' + bars(x.hn.months.map((m) => m.n), x.hn.months.map((m) => m.label)) + (x.hn.stories.length ? "<ul>" + x.hn.stories.map((s) => "<li>" + link(s.url, s.title) + ' <span class="muted">' + s.points + " pts, " + SR.date(s.date) + "</span></li>").join("") + "</ul>" : "") + "</div>");
    if (x.github && x.github.commits) out.push('<div class="card"><h4>Commits per week, last 12 weeks</h4>' + bars(x.github.commits.weekly, x.github.commits.weekly.map((_, i) => String(i - 11 || "now"))) + "</div>");
    if (x.github && x.github.top.length) out.push('<div class="card"><h4>Top repos</h4><ul>' + x.github.top.map((r) => "<li>" + link(r.url, r.name) + ' <span class="muted">' + SR.fmt(r.stars) + " stars, created " + SR.date(r.created) + "</span> " + esc(r.desc || "") + "</li>").join("") + "</ul></div>");
    if (x.github && x.github.contributors) out.push('<div class="card"><h4>Top contributors and where they work or worked</h4><ul>' + x.github.contributors.map((c) => "<li>" + link(c.url, c.name || c.login) + ' <span class="muted">' + esc([c.company, c.bio].filter(Boolean).join(" · ").slice(0, 120)) + "</span>" + (c.labs.length || c.alumni.length ? ' <span class="badge corr">' + esc(Array.from(new Set(c.alumni.concat(c.labs))).join(", ")) + "</span>" : "") + "</li>").join("") + "</ul></div>");
    if (x.jobs && x.jobs.total) out.push('<div class="card"><h4>Open roles (' + x.jobs.total + ")</h4><ul>" + x.jobs.sample.map((j) => "<li>" + link(j.url, j.title) + ' <span class="muted">' + esc(j.loc || "") + "</span></li>").join("") + "</ul></div>");
    return '<div class="grid2">' + out.join("") + "</div>";
  }

  // ---------------- export / import ----------------
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function csv(rows) { return rows.map((r) => r.map((v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"').join(",")).join("\n"); }
  function exportRadar() {
    const rows = [["rank", "name", "score", "kinds_of_evidence", "sources", "proof_of_use", "website", "github", "huggingface", "npm", "labs", "top_evidence", "evidence_link"]];
    visibleEnts().forEach((e, i) => {
      const ev = e.items.slice().sort((a, b) => b.s - a.s)[0].evidence[0] || {};
      rows.push([i + 1, e.name, e.score, e.cats.join("; "), Object.keys(e.bySrc).map((s) => srcById(s).name).join("; "), e.usage ? e.usage.metric : "", e.domain, e.gh, e.hf, e.npm, e.labs.join("; "), ev.t, ev.u]);
    });
    download("signal-radar-" + new Date().toISOString().slice(0, 10) + ".csv", csv(rows), "text/csv");
  }

  // ---------------- settings ----------------
  function renderSettings() {
    const s = SR.settings();
    $("#set-token").value = s.githubToken || "";
    $("#set-window").value = s.windowDays; $("#set-cache").value = s.cacheMinutes; $("#set-refresh").value = s.autoRefreshMinutes;
    $("#set-thesis").value = s.thesis.join(", ");
    $("#set-big").value = s.bigOrgs.join(", "); $("#set-famous").value = s.famous.join(", ");
    $("#set-departures").value = JSON.stringify(s.departures, null, 2); $("#set-awards").value = JSON.stringify(s.awards, null, 2);
    $("#set-weights").innerHTML = SR.SOURCES.map((src) => '<label class="wt"><span>' + esc(src.name) + '</span><input type="range" min="0" max="1" step="0.05" data-w="' + src.id + '" value="' + (s.weights[src.id] != null ? s.weights[src.id] : 0.5) + '"><b>' + (s.weights[src.id] != null ? s.weights[src.id] : 0.5).toFixed(2) + "</b></label>").join("");
  }
  function saveSettings() {
    const list = (v) => v.split(",").map((x) => x.trim()).filter(Boolean);
    const patch = {
      githubToken: $("#set-token").value.trim(), windowDays: +$("#set-window").value || 120, cacheMinutes: +$("#set-cache").value || 0,
      autoRefreshMinutes: +$("#set-refresh").value || 0, thesis: list($("#set-thesis").value), bigOrgs: list($("#set-big").value), famous: list($("#set-famous").value), weights: {}
    };
    $$("[data-w]").forEach((r) => { patch.weights[r.dataset.w] = +r.value; });
    try { patch.departures = JSON.parse($("#set-departures").value); patch.awards = JSON.parse($("#set-awards").value); }
    catch (e) { toast("The people lists are not valid JSON: " + e.message); return; }
    SR.saveSettings(patch);
    toast("Saved. Rescanning with the new settings.");
    scan(true);
  }

  // ---------------- tabs and events ----------------
  function showTab() {
    const id = (location.hash || "#radar").slice(1).split("/")[0];
    const tab = $("#tab-" + id) ? id : "radar";
    $$(".tab").forEach((t) => t.classList.toggle("on", t.id === "tab-" + tab));
    $$("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + tab));
    if (tab === "settings") renderSettings();
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }

  function bind() {
    window.addEventListener("hashchange", showTab);
    $("#rescan").onclick = () => scan(true);
    const f = state.filter;
    const saveF = () => { SR.LS.set("sr_filter", f); renderRadar(); };
    $("#f-q").value = f.q; $("#f-q").oninput = (e) => { f.q = e.target.value; saveF(); };
    $("#f-min").value = f.min; $("#f-min-v").textContent = f.min; $("#f-min").oninput = (e) => { f.min = +e.target.value; $("#f-min-v").textContent = f.min; saveF(); };
    $("#f-sort").value = f.sort; $("#f-sort").onchange = (e) => { f.sort = e.target.value; saveF(); };
    ["usage", "multi", "known", "people"].forEach((k) => { const el = $("#f-" + k); el.checked = f[k]; el.onchange = () => { f[k] = el.checked; saveF(); }; });
    $("#f-cats").innerHTML = SR.CATEGORIES.map((c) => '<button class="chip toggle ' + CAT_CLASS[c] + (f.cats.indexOf(c) >= 0 ? " on" : "") + '" data-cat="' + c + '">' + c + "</button>").join("");
    $("#f-cats").onclick = (e) => { const b = e.target.closest("[data-cat]"); if (!b) return; const c = b.dataset.cat, i = f.cats.indexOf(c); if (i >= 0) f.cats.splice(i, 1); else f.cats.push(c); b.classList.toggle("on"); saveF(); };
    $("#export-csv").onclick = exportRadar;
    $("#radar-list").onclick = (ev) => {
      const b = ev.target.closest("[data-act]"); if (!b) return;
      const id = b.closest("[data-id]").dataset.id, e = state.ents.find((x) => x.id === id); if (!e) return;
      if (b.dataset.act === "toggle") { state.open[id] = !state.open[id]; renderRadar(); }
      if (b.dataset.act === "dive") deepDive(e.name, e);
      if (b.dataset.act === "watch") watchToggle(e);
    };
    $("#highlights").onclick = (ev) => {
      const a = ev.target.closest("[data-id]"); if (!a) return; ev.preventDefault();
      const id = a.dataset.id; state.open[id] = true;
      state.filter.q = ""; $("#f-q").value = ""; renderRadar();
      const row = document.querySelector('.row[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      if (row) row.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    $("#dive-form").onsubmit = (ev) => { ev.preventDefault(); deepDive($("#dive-input").value, null); };
    $("#watch-list").addEventListener("input", (ev) => {
      if (ev.target.dataset.act !== "note") return;
      const id = ev.target.closest("[data-id]").dataset.id, w = SR.LS.get("sr_watch", {});
      if (w[id]) { w[id].note = ev.target.value; SR.LS.set("sr_watch", w); }
    });
    $("#watch-list").onclick = (ev) => {
      const b = ev.target.closest("[data-act]"); if (!b || b.dataset.act === "note") return;
      const id = b.closest("[data-id]").dataset.id, w = SR.LS.get("sr_watch", {}), x = w[id];
      if (b.dataset.act === "unwatch") { delete w[id]; SR.LS.set("sr_watch", w); renderWatch(); renderRadar(); }
      if (b.dataset.act === "dive") { const e = state.ents.find((q) => q.id === id); deepDive(x.name, e || Object.assign({ id, items: [] }, x)); }
    };
    $("#watch-export").onclick = () => download("signal-radar-watchlist.json", JSON.stringify({ watch: SR.LS.get("sr_watch", {}), history: SR.history() }, null, 1), "application/json");
    $("#watch-import").onchange = (ev) => {
      const file = ev.target.files[0]; if (!file) return;
      file.text().then((t) => { const d = JSON.parse(t); SR.LS.set("sr_watch", Object.assign(SR.LS.get("sr_watch", {}), d.watch || {})); if (d.history) SR.mergeServerHistory({ entities: d.history }); renderWatch(); toast("Imported"); }).catch((e) => toast("Could not read that file: " + e.message));
    };
    $("#set-save").onclick = saveSettings;
    $("#set-reset").onclick = () => { SR.LS.del("sr_settings"); renderSettings(); toast("Back to defaults"); scan(true); };
    $("#set-clear").onclick = () => { SR.clearCache(); toast("Cache cleared"); };
    $("#set-wipe").onclick = () => { if (confirm("Delete your saved history, watchlist and notes from this browser?")) { ["sr_hist", "sr_seen", "sr_watch", "sr_lastScan", "sr_prevScan"].forEach(SR.LS.del); toast("Deleted"); rebuild(false); } };
    $("#set-weights").addEventListener("input", (ev) => { if (ev.target.dataset.w) ev.target.nextElementSibling.textContent = (+ev.target.value).toFixed(2); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && state.nextAt && Date.now() >= state.nextAt) scan(false); });
  }

  async function init() {
    bind(); showTab(); renderSources(); renderPeople(); renderWatch();
    await loadServerData();
    scan(false);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  SR.app = { scan, deepDive, rebuild, renderRadar };
})();
