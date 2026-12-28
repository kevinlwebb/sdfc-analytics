# San Diego FC Analytics Lab (`sdfc-analytics`)

[![Live Dashboard](https://img.shields.io/badge/Live%20Site-GitHub%20Pages-003A5D?logo=github)](https://kevinlwebb.github.io/sdfc-analytics/)
[![Deploy Dashboard](https://github.com/kevinlwebb/sdfc-analytics/actions/workflows/update-dashboard.yml/badge.svg)](https://github.com/kevinlwebb/sdfc-analytics/actions/workflows/update-dashboard.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live Dashboard:** https://kevinlwebb.github.io/sdfc-analytics/

A zero-cost (**\$0**) San Diego FC data journalism & interactive analytics hub backed by live **2025–2026 American Soccer Analysis (ASA)** data and auto-deployed via GitHub Actions + GitHub Pages.

Built to integrate and showcase:
- **`pitchclimate`** — Western Conference travel distance, timezone hops, altitude (Colorado/RSL), artificial turf (Seattle/Portland/Vancouver), and Snapdragon Stadium's mild coastal climate.
- **`mls-cap`** — MLS salary cap compliance, GAM/TAM flexibility, Designated Player (DP), U22 Initiative, International, Senior, and Supplemental roster slot tracking.
- **`usfootballpy`** & **`itscalledsoccer`** — Matchday fixtures, expansion-era benchmarks, and Opta/ASA 100×100 shot-coordinate maps.

---

## Project Layout

```text
sdfc-analytics/
├── .github/workflows/
│   └── update-dashboard.yml     # $0 scheduled GitHub Actions build + Pages deploy
├── pipeline/
│   ├── __init__.py
│   └── build_site_data.py       # Generates docs/data/sdfc_dashboard.json
├── docs/                        # Standalone GitHub Pages static site (no build step)
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── data/
│       └── sdfc_dashboard.json  # Generated payload read by the browser
├── tests/
│   └── test_pipeline.py         # unittest schema & invariant checks
└── README.md
```

---

## Dashboard Tabs

1. **Overview & Expansion-Era Benchmark** — Interactive SVG chart toggling between *Cumulative Points Trajectory (Matchdays 1–34)* and *PPG vs Goal Differential* comparing San Diego FC against modern MLS expansion debuts (Atlanta United 2017, LAFC 2018, Austin FC 2021, Charlotte FC 2022, St. Louis CITY SC 2023).
2. **Travel, Altitude & Climate Impact** — Snapdragon Stadium home climate profile, road-trip flight mileage bar chart, and filterable/sortable Western Conference away table with composite Travel Stress Index.
3. **Salary Cap & Roster Construction** — Visual slot trackers for DP, U22, International, Senior (1–20), and Supplemental (21–30) slots, salary budget + GAM/TAM bars, positional spend breakdown, and filterable squad cap sheet.
4. **Pitch Shot Map** — Interactive attacking-half SVG soccer pitch plotting shots scaled by xG and color-coded by outcome (`Goal`, `Saved`, `Post`, `Blocked`, `Off Target`) with hover tooltips, player/outcome filters, and shot log.

---

## Local Usage

No third-party dependencies are required for v0.1 (Python 3.11+ standard library only).

```bash
# 1. Regenerate docs/data/sdfc_dashboard.json
python3 pipeline/build_site_data.py

# 2. Run unit tests
python3 -m unittest discover -s tests -v

# 3. Preview the dashboard locally
python3 -m http.server 8000 --directory docs
# Open http://localhost:8000
```

When `pitchclimate`, `mls-cap`, `usfootballpy`, or `itscalledsoccer` are installed in the environment, `pipeline/build_site_data.py` automatically detects them and reports their status in `meta.integrations`.

---

## Enable GitHub Pages in 2 Clicks ($0)

1. Push this repository to GitHub and open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose either:
   - **GitHub Actions** (recommended — uses `.github/workflows/update-dashboard.yml` to auto-rebuild `sdfc_dashboard.json` on a weekly cron schedule and deploy `docs/`), **or**
   - **Deploy from a branch** → Branch: `main`, Folder: `/docs` → **Save**.

Your live dashboard will be published at `https://<your-username>.github.io/sdfc-analytics/`.
