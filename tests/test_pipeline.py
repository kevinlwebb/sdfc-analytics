"""Unit tests for the San Diego FC Analytics live ASA API data pipeline."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline.build_site_data import (  # noqa: E402
    DEFAULT_OUTPUT_PATH,
    SDFC_TEAM_ID,
    build_dashboard_data,
    compute_travel_stress_index,
    haversine_miles,
    write_dashboard_json,
)


class TestSDFCDashboardPipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # Load via offline cache of the generated live dataset so tests run fast and deterministically
        cls.data = build_dashboard_data(offline=True, cache_path=DEFAULT_OUTPUT_PATH)

    def test_top_level_schema_and_meta(self) -> None:
        expected_keys = {
            "meta",
            "story",
            "seasons",
            "match_log_2026",
            "travel_2026",
            "payroll_gplus_2026",
            "expansion_benchmark",
        }
        self.assertEqual(set(self.data.keys()), expected_keys)
        meta = self.data["meta"]
        self.assertEqual(meta["club"], "San Diego FC")
        self.assertEqual(meta["short_name"], "SDFC")
        self.assertEqual(meta["team_id"], SDFC_TEAM_ID)
        self.assertEqual(meta["version"], "2.0.0")
        self.assertEqual(meta["seasons"], [2025, 2026])
        self.assertIn("American Soccer Analysis", meta["data_source"])

    def test_haversine_and_stress_index_sanity(self) -> None:
        sd_to_la = haversine_miles(32.7844, -117.1228, 34.0128, -118.2845)
        self.assertGreater(sd_to_la, 95.0)
        self.assertLess(sd_to_la, 130.0)
        self.assertEqual(haversine_miles(32.7844, -117.1228, 32.7844, -117.1228), 0.0)

        low_stress = compute_travel_stress_index(110.0, 0, 50, "Grass")
        high_stress = compute_travel_stress_index(1600.0, 2, 1609, "Turf")
        self.assertGreaterEqual(low_stress, 0)
        self.assertLessEqual(high_stress, 100)
        self.assertGreater(high_stress, low_stress + 40)

    def test_seasons_2025_and_2026(self) -> None:
        seasons = self.data["seasons"]
        for yr in ("2025", "2026"):
            s = seasons[yr]
            self.assertEqual(s["games_played"], 34)
            self.assertEqual(s["wins"] + s["draws"] + s["losses"], 34)
            self.assertEqual(s["points"], s["wins"] * 3 + s["draws"])
            self.assertEqual(s["goal_diff"], s["goals_for"] - s["goals_against"])
            self.assertEqual(len(s["cumulative"]), 34)
            self.assertEqual(s["cumulative"][-1]["cum_points"], s["points"])
            self.assertAlmostEqual(
                s["cumulative"][-1]["cum_xpoints"], s["xpoints"], places=0
            )

        yoy = seasons["yoy_delta"]
        self.assertEqual(yoy["points"], seasons["2026"]["points"] - seasons["2025"]["points"])
        self.assertEqual(
            yoy["goal_diff"], seasons["2026"]["goal_diff"] - seasons["2025"]["goal_diff"]
        )

    def test_match_log_2026(self) -> None:
        log = self.data["match_log_2026"]
        self.assertEqual(len(log), 34)
        dates = [m["date"] for m in log]
        self.assertEqual(dates, sorted(dates), "2026 match log must be chronological")

        for idx, m in enumerate(log, start=1):
            self.assertEqual(m["match_num"], idx)
            self.assertIn(m["venue"], {"H", "A"})
            self.assertIn(m["result"], {"W", "D", "L"})
            self.assertIn(m["surface"], {"Grass", "Turf"})
            self.assertGreaterEqual(m["travel_miles"], 0.0)
            self.assertAlmostEqual(m["xg_diff"], round(m["sdfc_xg"] - m["opp_xg"], 2), delta=0.015)
            if idx == 1:
                self.assertIsNone(m["days_rest"])
            else:
                self.assertIsInstance(m["days_rest"], int)
                self.assertGreaterEqual(m["days_rest"], 1)

    def test_travel_2026_splits_and_road_trips(self) -> None:
        tr = self.data["travel_2026"]
        summary = tr["summary"]
        self.assertEqual(summary["away_matches"], 17)
        self.assertGreater(summary["total_travel_miles"], 15_000.0)
        self.assertEqual(len(tr["road_trips"]), 17)

        split_names = {s["split"] for s in tr["splits"]}
        self.assertIn("Home (Snapdragon)", split_names)
        self.assertIn("Away", split_names)
        self.assertIn("Natural Grass", split_names)
        self.assertIn("Artificial Turf", split_names)
        self.assertIn("High Altitude (>1,000m)", split_names)
        self.assertIn("Short Rest (<=4 days)", split_names)

        by_split = {s["split"]: s for s in tr["splits"]}
        self.assertEqual(by_split["Home (Snapdragon)"]["gp"] + by_split["Away"]["gp"], 34)
        self.assertEqual(by_split["Natural Grass"]["gp"] + by_split["Artificial Turf"]["gp"], 34)

        for trip in tr["road_trips"]:
            self.assertGreaterEqual(trip["stress_index"], 0)
            self.assertLessEqual(trip["stress_index"], 100)
            self.assertGreater(trip["distance_from_sd_miles"], 50.0)

    def test_payroll_and_gplus_2026(self) -> None:
        pr = self.data["payroll_gplus_2026"]
        summary = pr["summary"]
        self.assertGreaterEqual(summary["players_with_salary"], 25)
        self.assertGreaterEqual(summary["players_with_gplus"], 25)
        self.assertGreater(summary["total_guaranteed_comp_usd"], 10_000_000)
        self.assertIsNotNone(summary["top_earner"])
        self.assertIsNotNone(summary["top_gplus_player"])
        self.assertIsNotNone(summary["best_value_player"])

        for p in pr["players"]:
            # Every player_id should resolve to a human-readable name, not raw ASA ID
            self.assertNotEqual(p["player_name"], p["player_id"])
            if p["guaranteed_comp_usd"] and p["gplus_above_avg"] is not None:
                expected = round(p["gplus_above_avg"] / (p["guaranteed_comp_usd"] / 100_000.0), 3)
                self.assertAlmostEqual(p["gplus_per_100k"], expected, places=3)

    def test_expansion_benchmark(self) -> None:
        eb = self.data["expansion_benchmark"]
        clubs = eb["clubs"]
        club_names = {c["club"] for c in clubs}
        required = {
            "Atlanta United FC",
            "Los Angeles FC",
            "Austin FC",
            "Charlotte FC",
            "St. Louis CITY SC",
            "San Diego FC (2025 Debut)",
            "San Diego FC (2026)",
        }
        self.assertTrue(required.issubset(club_names))

        by_name = {c["club"]: c for c in clubs}
        self.assertEqual(
            by_name["San Diego FC (2025 Debut)"]["points"],
            self.data["seasons"]["2025"]["points"],
        )
        self.assertEqual(
            by_name["San Diego FC (2026)"]["points"],
            self.data["seasons"]["2026"]["points"],
        )

    def test_story_narratives_and_form(self) -> None:
        story = self.data["story"]
        self.assertIsInstance(story["hero_headline"], str)
        self.assertGreater(len(story["hero_headline"]), 20)
        self.assertIsInstance(story["hero_dek"], str)
        self.assertGreater(len(story["hero_dek"]), 40)

        form = story["recent_form"]
        self.assertEqual(len(form["matches"]), 5)
        self.assertIsInstance(form["verdict"], str)
        for m in form["matches"]:
            self.assertIn(m["home_away"], {"H", "A"})
            self.assertIn(m["result"], {"W", "D", "L"})

        storylines = story["storylines"]
        self.assertGreaterEqual(len(storylines), 3)
        ids = {s["id"] for s in storylines}
        self.assertTrue({"luck_pendulum", "turf_altitude", "value_watch"}.issubset(ids))

        highlights = story["match_highlights"]
        self.assertIsNotNone(highlights["best_win"])
        self.assertIsNotNone(highlights["toughest_loss"])
        self.assertIsNotNone(highlights["biggest_xg_robbery"])

        narratives = story["section_narratives"]
        self.assertEqual(set(narratives.keys()), {"overview", "matches", "travel", "payroll"})
        for text in narratives.values():
            self.assertGreater(len(text), 30)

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
