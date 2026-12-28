# San Diego FC Analytics Lab (`sdfc-analytics`)

A dedicated, zero-cost (**$0**) San Diego FC personal analytics hub and static GitHub Pages dashboard styled in **Chrome & Azul** (`#00263A` / `#003A5D`, `#C4CED4`, and San Diego coastal gradients).

Built to integrate and showcase:
- **`pitchcontext`** — Western Conference travel distance, timezone hops, altitude (Colorado/RSL), artificial turf (Seattle/Portland/Vancouver), and Snapdragon Stadium's mild coastal climate.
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

When `pitchcontext`, `mls-cap`, `usfootballpy`, or `itscalledsoccer` are installed in the environment, `pipeline/build_site_data.py` automatically detects them and reports their status in `meta.integrations`.

---

## Enable GitHub Pages in 2 Clicks ($0)

1. Push this repository to GitHub and open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose either:
   - **GitHub Actions** (recommended — uses `.github/workflows/update-dashboard.yml` to auto-rebuild `sdfc_dashboard.json` on a weekly cron schedule and deploy `docs/`), **or**
   - **Deploy from a branch** → Branch: `main`, Folder: `/docs` → **Save**.

Your live dashboard will be published at `https://<your-username>.github.io/sdfc-analytics/`.
