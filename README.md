# Signal Radar

A website that finds breakout AI startups early from public data. It looks at who developers are actually using (installs, downloads, stars), who is gaining momentum, which teams come from top labs, which research is turning into companies, and which young companies just raised money. Every number links to its source, and every score shows how it was built.

Live site: https://suhithk1-source.github.io/investment-signal-radar/

## How it works

- The page reads 15 free public sources. Eleven are asked directly every time the page loads: GitHub repos, organizations and profiles, Hugging Face, npm, Hacker News launches and hiring threads, Hugging Face daily papers, the YC directory, NSF grants, and a list of lab departures.
- Four more run once a day, because they don't allow browser requests: new SEC funding filings (Form D), first rounds and stealth launches in the news, news of lab alumni starting companies, and new websites climbing the Tranco top million.
- The same company is matched across sources, and a company seen in different kinds of evidence ranks higher.
- The Method tab explains every step.

## What's in the repository

- `index.html`, `css/`, `js/`: the website. Plain HTML, CSS and JavaScript, no build step.
- `pipeline/collect.mjs`: the daily update. It runs the website's own code on GitHub's servers and writes the files in `data/`.
- `pipeline/backtest.mjs`: replays the radar at a past date using only data that existed then.
- `.github/workflows/daily.yml`: runs the daily update every morning, for free, and saves `data/`.
- `data/latest.json`: every source's items from the last daily update.
- `data/history.json`: score and usage snapshots for each company, for velocity and acceleration.
- `data/enrich.json`: deeper data for the top companies (star timing, contributors, job boards, domain age).
- `data/flags.json`: when each company first made the radar's top 100.
- `data/breakouts.json`: big rounds and acquisitions in the news, and whether the radar had each company first. This is the live hit rate on the Breakouts tab.
- `data/backtest.json` and `data/winners.json`: the three backtests on the Backtest tab.

## Backtest in one paragraph

Working backwards from 43 AI startups that blew up between June and December 2026, 28 left a trace at least 30 days before the news in a source the radar reads now (17 with the original sources). A trace being there is not the same as the radar ranking it high: in a strict replay of the June radar on 21 of them, it would have flagged 4 at least 30 days early, a median of 60 days ahead. Of 28 companies the radar picked on June 4, 6 raised, sold or reported big revenue by December. The samples are small, and the new sources were chosen from the same 43 winners, so expect less on future winners. From Dec 4, 2026 the Breakouts tab measures the hit rate live.

## Optional settings

- **GitHub token (free):** paste it in the site's Settings tab to raise your own browser's GitHub limit from 60 to 5,000 requests an hour. It stays in your browser. The daily update gets one from GitHub automatically.
- **SEC contact:** the SEC asks every requester for a name and a contact email. Until one is set, the SEC filings source may come back empty. To set one, add a repository secret named `SEC_USER_AGENT` (for example "Your Name you@example.com") and pass it to the daily update in `daily.yml`.
- Sources that would add more but need an account or a paid plan, and are not included: Product Hunt API, Libraries.io, Crunchbase or PitchBook, and the X API. LinkedIn has no public API for job changes.

## Re-run the backtest

```
node pipeline/backtest.mjs 2026-06-04
```

Edit `pipeline/outcomes.json` with the companies that broke out after that date. The script prints which ones the radar had in its top 100 and how many days early.
