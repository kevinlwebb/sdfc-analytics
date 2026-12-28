"""Unit tests for the auto-rolling San Diego FC Analytics ASA API pipeline."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.build_site_data import (  # noqa: E402
    DEFAULT_OUTPUT_PATH,
    PIPELINE_VERSION,
    SDFC_INAUGURAL_SEASON,
    SDFC_TEAM_ID,
    build_dashboard_data,
    compute_travel_stress_index,
    detect_active_seasons,
    generate_match_micro_tag,
    haversine_miles,
    write_dashboard_json,
)


class TestSDFCDashboardPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.data = build_dashboard_data(offline=True, cache_path=DEFAULT_OUTPUT_PATH)

    def test_top_level_schema_and_meta(self) -> None:
        expected_keys = {
            "meta",
            "seasons",
            "latest_match",
            "recent_form",
            "season_extremes",
            "match_log",
            "travel",
            "payroll_gplus",
            "expansion_benchmark",
        }
        self.assertEqual(set(self.data.keys()), expected_keys)
        meta = self.data["meta"]
        self.assertEqual(meta["club"], "San Diego FC")
        self.assertEqual(meta["short_name"], "SDFC")
        self.assertEqual(meta["team_id"], SDFC_TEAM_ID)
        self.assertEqual(meta["version"], PIPELINE_VERSION)
        self.assertGreaterEqual(meta["current_season"], 2026)
        self.assertEqual(meta["previous_season"], meta["current_season"] - 1)
        self.assertIn(SDFC_INAUGURAL_SEASON, meta["available_seasons"])
        self.assertIn(meta["current_season"], meta["available_seasons"])
        self.assertIsNotNone(meta["last_match_date"])
        self.assertIsNotNone(meta["generated_at_utc"])
        self.assertIn("American Soccer Analysis", meta["data_source"])

    def test_auto_rolling_season_detection(self) -> None:
        fake_by_year = {
            2028: [],
            2027: [{"game_id": "g2027_1"}],
            2026: [{"game_id": "g2026_1"}],
            2025: [{"game_id": "g2025_1"}],
        }

        def fake_fetch(endpoint: str, params: dict | None = None, timeout: int = 25):
            yr = params["season_name"]
            return fake_by_year.get(yr, [])

        with patch("pipeline.build_site_data.fetch_asa_json_optional", side_effect=fake_fetch):
            curr, prev, avail, xg_map = detect_active_seasons(start_year=2028, min_year=2025)
            self.assertEqual(curr, 2027)
            self.assertEqual(prev, 2026)
            self.assertEqual(avail, [2025, 2026, 2027])
            self.assertEqual(set(xg_map.keys()), {2025, 2026, 2027})

    def test_haversine_stress_and_micro_tag(self) -> None:
        sd_to_la = haversine_miles(32.7844, -117.1228, 34.0128, -118.2845)
        self.assertGreater(sd_to_la, 95.0)
        self.assertLess(sd_to_la, 130.0)
        self.assertEqual(haversine_miles(32.7844, -117.1228, 32.7844, -117.1228), 0.0)

        low_stress = compute_travel_stress_index(110.0, 0, 50, "Grass")
        high_stress = compute_travel_stress_index(1600.0, 2, 1609, "Turf")
        self.assertGreaterEqual(low_stress, 0)
        self.assertLessEqual(high_stress, 100)
        self.assertGreater(high_stress, low_stress + 40)

        tag = generate_match_micro_tag("L", "H", 0.72, 0, 1)
        word_count = len(tag.split())
        self.assertGreaterEqual(word_count, 4)
        self.assertLessEqual(word_count, 7)

    def test_seasons_summaries(self) -> None:
        seasons = self.data["seasons"]
        for yr in self.data["meta"]["available_seasons"]:
            s = seasons[str(yr)]
            gp = s["games_played"]
            self.assertGreaterEqual(gp, 1)
            self.assertEqual(s["wins"] + s["draws"] + s["losses"], gp)
            self.assertEqual(s["points"], s["wins"] * 3 + s["draws"])
            self.assertEqual(s["goal_diff"], s["goals_for"] - s["goals_against"])
            self.assertEqual(len(s["cumulative"]), gp)
            self.assertEqual(s["cumulative"][-1]["cum_points"], s["points"])
            self.assertAlmostEqual(s["cumulative"][-1]["cum_xpoints"], s["xpoints"], places=0)

    def test_latest_match_and_recent_form(self) -> None:
        lm = self.data["latest_match"]
        log = self.data["match_log"]
        self.assertIsNotNone(lm)
        self.assertEqual(lm["date"], log[-1]["date"])
        self.assertEqual(lm["score"], log[-1]["score"])
        self.assertIn(lm["venue"], {"H", "A"})
        self.assertIn(lm["result"], {"W", "D", "L"})
        tag_words = len(lm["micro_tag"].split())
        self.assertGreaterEqual(tag_words, 4)
        self.assertLessEqual(tag_words, 7)

        rf = self.data["recent_form"]
        expected_len = min(5, len(log))
        self.assertEqual(len(rf["matches"]), expected_len)
        self.assertEqual(rf["max_points"], expected_len * 3)
        self.assertGreaterEqual(rf["points"], 0)
        self.assertLessEqual(rf["points"], rf["max_points"])

    def test_match_log_and_extremes(self) -> None:
        log = self.data["match_log"]
        curr_yr = self.data["meta"]["current_season"]
        self.assertEqual(len(log), self.data["seasons"][str(curr_yr)]["games_played"])
        dates = [m["date"] for m in log]
        self.assertEqual(dates, sorted(dates), "Match log must be chronological")

        for idx, m in enumerate(log, start=1):
            self.assertEqual(m["match_num"], idx)
            self.assertIn(m["venue"], {"H", "A"})
            self.assertIn(m["result"], {"W", "D", "L"})
            self.assertIn(m["surface"], {"Grass", "Turf"})
            self.assertGreaterEqual(m["travel_miles"], 0.0)
            self.assertAlmostEqual(m["xg_diff"], round(m["sdfc_xg"] - m["opp_xg"], 2), delta=0.015)
            self.assertIsInstance(m["micro_tag"], str)
            if idx == 1:
                self.assertIsNone(m["days_rest"])
            else:
                self.assertIsInstance(m["days_rest"], int)
                self.assertGreaterEqual(m["days_rest"], 1)

        ext = self.data["season_extremes"]
        self.assertEqual(set(ext.keys()), {"best_win", "worst_loss", "biggest_xg_robbery"})
        self.assertIsNotNone(ext["best_win"])
        self.assertIsNotNone(ext["worst_loss"])
        self.assertIsNotNone(ext["biggest_xg_robbery"])

    def test_travel_splits_and_road_trips(self) -> None:
        tr = self.data["travel"]
        summary = tr["summary"]
        gp = len(self.data["match_log"])
        self.assertEqual(len(tr["road_trips"]), summary["away_matches"])
        self.assertGreater(summary["total_travel_miles"], 0.0)

        by_split = {s["split"]: s for s in tr["splits"]}
        self.assertEqual(by_split["Home (Snapdragon)"]["gp"] + by_split["Away"]["gp"], gp)
        self.assertEqual(by_split["Natural Grass"]["gp"] + by_split["Artificial Turf"]["gp"], gp)

        for trip in tr["road_trips"]:
            self.assertGreaterEqual(trip["stress_index"], 0)
            self.assertLessEqual(trip["stress_index"], 100)
            self.assertGreater(trip["distance_from_sd_miles"], 50.0)

    def test_payroll_and_gplus(self) -> None:
        pr = self.data["payroll_gplus"]
        summary = pr["summary"]
        self.assertGreaterEqual(summary["players_with_salary"], 20)
        self.assertGreaterEqual(summary["players_with_gplus"], 20)
        self.assertGreater(summary["total_guaranteed_comp_usd"], 10_000_000)
        self.assertIsNotNone(summary["top_earner"])
        self.assertIsNotNone(summary["top_gplus_player"])
        self.assertIsNotNone(summary["best_value_player"])

        for p in pr["players"]:
            self.assertNotEqual(p["player_name"], p["player_id"])
            if p["guaranteed_comp_usd"] and p["gplus_above_avg"] is not None:
                expected = round(p["gplus_above_avg"] / (p["guaranteed_comp_usd"] / 100_000.0), 3)
                self.assertAlmostEqual(p["gplus_per_100k"], expected, places=3)

    def test_expansion_benchmark(self) -> None:
        eb = self.data["expansion_benchmark"]
        curr_yr = self.data["meta"]["current_season"]
        by_name = {c["club"]: c for c in eb["clubs"]}
        self.assertIn("San Diego FC (2025 Debut)", by_name)
        self.assertIn(f"San Diego FC ({curr_yr})", by_name)
        self.assertEqual(
            by_name["San Diego FC (2025 Debut)"]["points"],
            self.data["seasons"]["2025"]["points"],
        )
        self.assertEqual(
            by_name[f"San Diego FC ({curr_yr})"]["points"],
            self.data["seasons"][str(curr_yr)]["points"],
        )

    def test_offline_roundtrip_and_docs_json(self) -> None:
        self.assertTrue(DEFAULT_OUTPUT_PATH.exists())
        live_json = json.loads(DEFAULT_OUTPUT_PATH.read_text(encoding="utf-8"))
        self.assertEqual(live_json["meta"]["data_mode"], "live_asa_api")

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_cache = Path(tmpdir) / "sdfc_dashboard.json"
            tmp_cache.write_text(json.dumps(live_json), encoding="utf-8")
            written = write_dashboard_json(output_path=tmp_cache, offline=True)
            parsed = json.loads(written.read_text(encoding="utf-8"))
            self.assertEqual(parsed["meta"]["data_mode"], "offline_cache")
            self.assertEqual(parsed["meta"]["short_name"], "SDFC")


if __name__ == "__main__":
    unittest.main()
