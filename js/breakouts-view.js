/* Signal Radar: the Breakouts tab. Shows companies that blew up (big rounds, acquisitions, large funding filings),
   whether the radar flagged each one before the news, how each one keeps growing afterwards, and the study of
   past winners that the newer signals were chosen from. Reads data/breakouts.json and data/winners.json. */
(function () {
  "use strict";
  const SR = window.SR, esc = SR.esc;
  const link = (u, t) => (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : esc(t));
  const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "–");
  const pct = (x) => (x == null ? "–" : Math.round(x * 100) + "%");

  function trackCell(tr) {
    if (!tr || !tr.length) return '<span class="muted small">Starts next week</span>';
    const a = tr[0], z = tr[tr.length - 1], out = [];
    const ch = (i, label, lowerIsBetter) => {
      if (z[i] == null) return;
      let s = label + " " + SR.fmt(z[i]);
      if (a[i] != null && tr.length > 1 && a[i] !== z[i]) s += " (" + ((lowerIsBetter ? a[i] > z[i] : z[i] > a[i]) ? "up" : "down") + " from " + SR.fmt(a[i]) + ")";
      out.push(s);
    };
    ch(1, "Open roles", false); ch(2, "Site rank #", true); ch(3, "GitHub stars", false);
    return out.length ? '<span class="small">' + esc(out.join(", ")) + "</span>" : '<span class="muted small">No public numbers found yet</span>';
  }

  function render(bo, w) {
    const el = document.getElementById("breakouts-body");
    if (!el) return;
    let h = "";
    const st = (bo && bo.stats) || {};
    h += '<p class="lead">Companies that just blew up, and whether the radar had them first. The daily update collects big rounds, acquisitions and large funding filings, checks each one against every company the radar has ranked in its top 100, and keeps tracking each breakout afterwards.</p>';
    h += '<div class="bt-sum">' +
      '<div class="card"><div class="bt-n">' + (st.total != null ? st.total : "–") + '</div><div class="muted small">breakouts tracked</div></div>' +
      '<div class="card"><div class="bt-n">' + (st.flagged != null ? st.flagged : "–") + '</div><div class="muted small">were in the radar\'s top 100 before the news</div></div>' +
      '<div class="card"><div class="bt-n">' + pct(st.hitRate) + '</div><div class="muted small">live hit rate</div></div>' +
      '<div class="card"><div class="bt-n">' + (st.medianLeadDays != null ? st.medianLeadDays + " days" : "–") + '</div><div class="muted small">median head start when flagged</div></div>' +
      "</div>";
    if (!bo || !bo.items || !bo.items.length) {
      h += '<div class="card"><p class="small">No breakouts recorded yet. The daily update fills this in, and the hit rate becomes meaningful after a few weeks, because a company only counts as flagged if the radar ranked it before the news.</p></div>';
    } else {
      h += '<p class="muted small">Tracking since ' + day(bo.since) + ". A company counts as flagged only if it was in the top 100 at least one day before the news.</p>";
      h += '<div class="card"><h3>Recent breakouts</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Radar</th><th>Since then</th></tr></thead><tbody>' +
        bo.items.slice(0, 60).map((b) => "<tr><td><b>" + esc(b.name) + "</b><div class=\"muted small\">" + esc(b.kind === "acquired" ? "Acquired" : b.kind === "filing" ? "Funding filing" : "Round") + (b.amount ? ", " + SR.money(b.amount) : "") + "</div></td><td>" + link(b.url, day(b.date) + ": " + b.headline) + (b.source ? ' <span class="muted small">(' + esc(b.source) + ")</span>" : "") + "</td><td>" +
          (b.flagged ? '<span class="hit">Flagged ' + b.flagged.daysBefore + " days before</span><div class=\"muted small\">best rank #" + b.flagged.best + "</div>" : '<span class="muted">Not flagged first</span>') +
          "</td><td>" + trackCell(b.track) + "</td></tr>").join("") +
        "</tbody></table></div>";
    }
    if (w && w.cases) {
      const by = (f) => w.cases.filter(f);
      h += '<h2>Working backwards from ' + w.total + " winners</h2>" +
        '<p class="lead">' + esc(w.question) + "</p>" +
        '<div class="bt-sum">' +
          '<div class="card"><div class="bt-n">' + w.before + " of " + w.total + '</div><div class="muted small">visible 30+ days early with the original signals</div></div>' +
          '<div class="card"><div class="bt-n">' + w.after + " of " + w.total + '</div><div class="muted small">visible 30+ days early with the new signals added</div></div>' +
          '<div class="card"><div class="bt-n">' + (w.total - w.after) + '</div><div class="muted small">left no public trace in time</div></div>' +
          '<div class="card"><div class="bt-n">' + esc(w.asOf) + '</div><div class="muted small">checked on</div></div>' +
        "</div>" +
        '<div class="card"><h3>How it was done</h3><p class="small">' + esc(w.method) + "</p></div>" +
        '<div class="card"><h3>What each new signal adds</h3><table><thead><tr><th>Signal</th><th>Winners it adds</th><th>Notes</th></tr></thead><tbody>' +
          w.signals.map((s) => "<tr><td><b>" + esc(s.signal) + "</b></td><td>" + s.catches + "</td><td class=\"small\">" + esc(s.note) + "</td></tr>").join("") +
          w.dropped.map((s) => "<tr><td><b>" + esc(s.signal) + '</b> <span class="badge">Not added</span></td><td>–</td><td class="small">' + esc(s.note) + "</td></tr>").join("") +
        "</tbody></table></div>" +
        '<div class="card"><h3>Every winner, and its earliest sign</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Earliest sign the radar can see</th></tr></thead><tbody>' +
          w.cases.map((c) => {
            const s = c.before || c.added;
            return "<tr><td><b>" + esc(c.name) + "</b></td><td class=\"small\">" + esc(c.outcomeDate + ": " + c.outcome) + "</td><td class=\"small\">" +
              (s ? '<span class="' + (c.before ? "hit" : "acc-t") + '">' + esc(s.signal) + (c.before ? "" : " (new)") + "</span> " + link(s.url, s.date + ": " + s.text) : '<span class="miss">Missed</span>') +
              (c.note ? '<div class="muted">' + esc(c.note) + "</div>" : "") + "</td></tr>";
          }).join("") +
        "</tbody></table></div>" +
        '<p class="muted small">' + esc(w.caveat) + "</p>";
    }
    el.innerHTML = h;
  }
  function load() {
    const get = (f) => fetch("data/" + f, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get("breakouts.json"), get("winners.json")]).then(([bo, w]) => render(bo, w));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
