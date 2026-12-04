/* Signal Radar: shows the backtest stored in data/backtest.json. */
(function () {
  "use strict";
  const SR = window.SR, esc = SR.esc;
  const link = (u, t) => (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : esc(t));
  function render(bt) {
    const el = document.getElementById("backtest-body");
    if (!el) return;
    if (!bt) { el.innerHTML = '<p class="lead">No backtest file found in <code>data/backtest.json</code>.</p>'; return; }
    const hits = bt.cases.filter((c) => c.result === "hit"), misses = bt.cases.filter((c) => c.result !== "hit");
    const leads = hits.map((c) => c.leadDays).filter((x) => x != null).sort((a, b) => a - b);
    const median = bt.medianLeadDays != null ? bt.medianLeadDays : leads.length ? (leads.length % 2 ? leads[(leads.length - 1) / 2] : Math.round((leads[leads.length / 2 - 1] + leads[leads.length / 2]) / 2)) : null;
    el.innerHTML =
      '<p class="lead">' + esc(bt.question) + "</p>" +
      '<div class="bt-sum">' +
        '<div class="card"><div class="bt-n">' + hits.length + " of " + bt.cases.length + '</div><div class="muted small">breakout companies flagged 30+ days before the news</div></div>' +
        '<div class="card"><div class="bt-n">' + (median != null ? median + " days" : "–") + '</div><div class="muted small">median head start before the round or press</div></div>' +
        '<div class="card"><div class="bt-n">' + (bt.flaggedPrecision || "–") + '</div><div class="muted small">' + esc(bt.flaggedPrecisionLabel || "") + "</div></div>" +
        '<div class="card"><div class="bt-n">' + esc(bt.asOf) + '</div><div class="muted small">as-of date: only data that existed then was used</div></div>' +
      "</div>" +
      '<div class="card"><h3>How it was tested</h3><p class="small">' + esc(bt.method) + "</p></div>" +
      '<div class="card"><h3>Caught early</h3><table><thead><tr><th>Company</th><th>What the radar saw first</th><th>What happened later</th><th>Head start</th></tr></thead><tbody>' +
        hits.map((c) => "<tr><td><b>" + esc(c.name) + "</b></td><td>" + c.signals.map((s) => link(s.url, s.date + ": " + s.text)).join("<br>") + "</td><td>" + link(c.outcomeUrl, c.outcomeDate + ": " + c.outcome) + "</td><td class=\"hit\">" + (c.leadDays != null ? c.leadDays + " days" : "–") + "</td></tr>").join("") +
      "</tbody></table></div>" +
      (misses.length ? '<div class="card"><h3>Missed, late, or seen but not singled out</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Why the radar missed it</th></tr></thead><tbody>' +
        misses.map((c) => "<tr><td><b>" + esc(c.name) + "</b></td><td>" + link(c.outcomeUrl, c.outcomeDate + ": " + c.outcome) + '</td><td class="small">' + esc(c.why || "") + "</td></tr>").join("") +
      "</tbody></table></div>" : "") +
      (bt.forward && bt.forward.length ? '<div class="card"><h3>Picked on June 4, and what happened next</h3><table><thead><tr><th>Company</th><th>What the radar saw by June 4</th><th>What happened later</th><th>Head start</th></tr></thead><tbody>' +
        bt.forward.map((f) => "<tr><td><b>" + esc(f.name) + "</b></td><td>" + link(f.signalUrl, f.signal) + "</td><td>" + link(f.outcomeUrl, f.outcomeDate + ": " + f.outcome) + '</td><td class="hit">' + (f.leadDays != null ? f.leadDays + " days" : "–") + "</td></tr>").join("") +
      '</tbody></table><p class="muted small">The other 22 picks had no round, sale or traction press found by December 3, or only rounds announced before June 4.</p></div>' : "") +
      (bt.lessons ? '<div class="card"><h3>What this changed in the radar</h3><ul>' + bt.lessons.map((l) => "<li>" + esc(l) + "</li>").join("") + "</ul></div>" : "") +
      '<p class="muted small">' + esc(bt.caveat || "") + "</p>";
  }
  function load() {
    fetch("data/backtest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then(render);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
