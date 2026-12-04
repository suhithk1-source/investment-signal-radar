/* Signal Radar: the Backtest tab. Three tests: working backwards from 43 winners (data/winners.json), a strict
   replay of the June radar on 21 of them, and a forward test of the June 4 picks (both in data/backtest.json). */
(function () {
  "use strict";
  const SR = window.SR, esc = SR.esc;
  const link = (u, t) => (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : esc(t));
  const key = (n) => String(n || "").toLowerCase().replace(/\(.*\)/, "").replace(/[^a-z0-9]/g, "").replace(/ai$/, "");
  const card = (n, label) => '<div class="card"><div class="bt-n">' + n + '</div><div class="muted small">' + label + "</div></div>";

  function winnersPart(w, title) {
    if (!w || !w.cases) return "";
    return "<h2>" + esc(title || "Working backwards from " + w.total + " winners") + "</h2>" +
      '<div class="card"><h3>What each new signal adds</h3><table><thead><tr><th>Signal</th><th>Winners it adds</th><th>Notes</th></tr></thead><tbody>' +
        w.signals.map((s) => "<tr><td><b>" + esc(s.signal) + "</b></td><td>" + s.catches + '</td><td class="small">' + esc(s.note) + "</td></tr>").join("") +
        (w.dropped || []).map((s) => "<tr><td><b>" + esc(s.signal) + '</b> <span class="badge">Not added</span></td><td>–</td><td class="small">' + esc(s.note) + "</td></tr>").join("") +
      "</tbody></table></div>" +
      '<div class="card"><h3>Every winner, and its earliest sign</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Earliest sign the radar can see</th></tr></thead><tbody>' +
        w.cases.map((c) => {
          const s = c.before || c.added;
          return "<tr><td><b>" + esc(c.name) + '</b></td><td class="small">' + esc(c.outcomeDate + ": " + c.outcome) + '</td><td class="small">' +
            (s ? '<span class="' + (c.before ? "hit" : "acc-t") + '">' + esc(s.signal) + (c.before ? "" : " (new)") + "</span> " + link(s.url, s.date + ": " + s.text) : '<span class="miss">Missed</span>') +
            (c.note ? '<div class="muted">' + esc(c.note) + "</div>" : "") + "</td></tr>";
        }).join("") +
      "</tbody></table></div>";
  }

  function render(bt, w) {
    const el = document.getElementById("backtest-body");
    if (!el) return;
    if (!bt) { el.innerHTML = '<p class="lead">No backtest file found in <code>data/backtest.json</code>.</p>'; return; }
    const hits = bt.cases.filter((c) => c.result === "hit"), misses = bt.cases.filter((c) => c.result !== "hit");
    const wBy = {};
    ((w && w.cases) || []).forEach((c) => (wBy[key(c.name)] = c));
    const today = (c) => {
      const x = wBy[key(c.name)];
      if (!x) return "";
      if (x.added) return '<span class="acc-t">Seen by a new source:</span> ' + esc(x.added.signal.toLowerCase());
      if (x.before) return '<span class="muted">A trace was in the original sources, but too weak or too old to flag</span>';
      return '<span class="miss">Still missed</span>';
    };
    const tests = bt.tests || [];
    el.innerHTML =
      '<p class="lead">' + esc(bt.question) + "</p>" +
      '<div class="bt-sum">' +
        (w ? card(w.after + " of " + w.total, "winners left a trace 30+ days early in a source the radar reads now (" + w.before + " with the original sources)") : "") +
        card(hits.length + " of " + bt.cases.length, "winners the June radar would actually have flagged 30+ days early, a median of " + (bt.medianLeadDays != null ? bt.medianLeadDays + " days" : "–") + " ahead") +
        card(esc(bt.flaggedPrecision || "–"), esc(bt.flaggedPrecisionLabel || "")) +
        (w ? card(w.total - w.after + " of " + w.total, "winners left no public trace in time") : "") +
      "</div>" +
      '<p class="muted small">Checked on ' + esc(bt.asOf) + ".</p>" +
      '<div class="card"><h3>How it was tested</h3>' + tests.map((t) => '<p class="small"><b>' + esc(t.name) + ".</b> " + esc(t.text) + "</p>").join("") + "</div>" +
      winnersPart(w, tests[0] && tests[0].name) +
      "<h2>" + esc((tests[1] && tests[1].name) || "Strict replay") + "</h2>" +
      '<div class="card"><h3>Caught early</h3><table><thead><tr><th>Company</th><th>What the radar saw first</th><th>What happened later</th><th>Head start</th></tr></thead><tbody>' +
        hits.map((c) => "<tr><td><b>" + esc(c.name) + "</b></td><td>" + c.signals.map((s) => link(s.url, s.date + ": " + s.text)).join("<br>") + "</td><td>" + link(c.outcomeUrl, c.outcomeDate + ": " + c.outcome) + '</td><td class="hit">' + (c.leadDays != null ? c.leadDays + " days" : "–") + "</td></tr>").join("") +
      "</tbody></table></div>" +
      (misses.length ? '<div class="card"><h3>Missed, late, or seen but not singled out</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Why the June radar missed it</th><th>With today\'s sources</th></tr></thead><tbody>' +
        misses.map((c) => "<tr><td><b>" + esc(c.name) + "</b></td><td>" + link(c.outcomeUrl, c.outcomeDate + ": " + c.outcome) + '</td><td class="small">' + esc(c.why || "") + '</td><td class="small">' + today(c) + "</td></tr>").join("") +
      "</tbody></table></div>" : "") +
      (bt.forward && bt.forward.length ? "<h2>" + esc((tests[2] && tests[2].name) || "Forward test") + '</h2><div class="card"><h3>Picked on June 4, and what happened next</h3><table><thead><tr><th>Company</th><th>What the radar saw by June 4</th><th>What happened later</th><th>Head start</th></tr></thead><tbody>' +
        bt.forward.map((f) => "<tr><td><b>" + esc(f.name) + "</b></td><td>" + link(f.signalUrl, f.signal) + "</td><td>" + link(f.outcomeUrl, f.outcomeDate + ": " + f.outcome) + '</td><td class="hit">' + (f.leadDays != null ? f.leadDays + " days" : "–") + "</td></tr>").join("") +
      '</tbody></table><p class="muted small">The other 22 picks had no round, sale or traction press found by December 3, or only rounds announced before June 4.</p></div>' : "") +
      (bt.lessons ? '<div class="card"><h3>What this changed in the radar</h3><ul>' + bt.lessons.map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul></div>" : "") +
      '<p class="muted small">' + esc(bt.caveat || "") + "</p>";
  }
  function load() {
    const get = (f) => fetch("data/" + f, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get("backtest.json"), get("winners.json")]).then(([bt, w]) => render(bt, w));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
