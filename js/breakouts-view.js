/* Signal Radar: the Breakouts tab. Shows companies that blew up (big rounds, acquisitions, large funding filings),
   whether the radar flagged each one before the news, and how each one keeps growing afterwards.
   Reads data/breakouts.json. The study of past winners is on the Backtest tab. */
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

  function render(bo) {
    const el = document.getElementById("breakouts-body");
    if (!el) return;
    let h = "";
    const st = Object.assign({}, (bo && bo.stats) || {});
    // Older files have no "counted" field: work it out the same way the daily update does.
    if (bo && bo.items) {
      bo.items.forEach((b) => { if (b.counted == null) b.counted = new Date(b.date).getTime() > (bo.since || 0); });
      const c = bo.items.filter((b) => b.counted);
      st.counted = c.length; st.flagged = c.filter((b) => b.flagged).length; st.hitRate = c.length ? st.flagged / c.length : null;
    }
    h += '<p class="lead">Companies that just blew up, and whether the radar had them first. The daily update collects big rounds, acquisitions and large funding filings, checks each one against every company the radar has ranked in its top 100, and keeps tracking each breakout afterwards.</p>';
    h += '<div class="bt-sum">' +
      '<div class="card"><div class="bt-n">' + (st.total != null ? st.total : "–") + '</div><div class="muted small">breakouts tracked</div></div>' +
      '<div class="card"><div class="bt-n">' + (st.counted != null ? st.counted : "–") + '</div><div class="muted small">in the news after tracking began, so they count</div></div>' +
      '<div class="card"><div class="bt-n">' + (st.flagged != null && st.counted ? st.flagged + " (" + pct(st.hitRate) + ")" : "–") + '</div><div class="muted small">were in the radar\'s top 100 at least a day before the news</div></div>' +
      '<div class="card"><div class="bt-n">' + (st.medianLeadDays != null ? st.medianLeadDays + " days" : "–") + '</div><div class="muted small">median head start when flagged</div></div>' +
      "</div>";
    if (!bo || !bo.items || !bo.items.length) {
      h += '<div class="card"><p class="small">No breakouts recorded yet. The daily update fills this in, and the hit rate becomes meaningful after a few weeks, because a company only counts as flagged if the radar ranked it before the news.</p></div>';
    } else {
      h += '<p class="muted small">Tracking since ' + day(bo.since) + ". Only breakouts in the news after that date count toward the hit rate, because the radar has no record of what it ranked before then. A company counts as flagged only if it was in the top 100 at least one day before the news." + (st.counted ? "" : " No breakout has happened since tracking began yet, so there is no hit rate to show.") + "</p>";
      h += '<div class="card"><h3>Recent breakouts</h3><table><thead><tr><th>Company</th><th>What happened</th><th>Radar</th><th>Since then</th></tr></thead><tbody>' +
        bo.items.slice(0, 60).map((b) => "<tr><td><b>" + esc(b.name) + "</b><div class=\"muted small\">" + esc(b.kind === "acquired" ? "Acquired" : b.kind === "filing" ? "Funding filing" : "Round") + (b.amount ? ", " + SR.money(b.amount) : "") + "</div></td><td>" + link(b.url, day(b.date) + ": " + b.headline) + (b.source ? ' <span class="muted small">(' + esc(b.source) + ")</span>" : "") + "</td><td>" +
          (b.flagged ? '<span class="hit">Flagged ' + b.flagged.daysBefore + " days before</span><div class=\"muted small\">best rank #" + b.flagged.best + "</div>" : b.counted === false ? '<span class="muted">Before tracking began</span>' : '<span class="muted">Not flagged first</span>') +
          "</td><td>" + trackCell(b.track) + "</td></tr>").join("") +
        "</tbody></table></div>";
    }
    h += '<p class="muted small">For how the radar would have done on this year\'s past winners, see the <a href="#backtest">Backtest</a> tab.</p>';
    el.innerHTML = h;
  }
  function load() {
    const get = (f) => fetch("data/" + f, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    get("breakouts.json").then(render);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
