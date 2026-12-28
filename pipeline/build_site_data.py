"""San Diego FC Analytics — Live ASA API Data Pipeline.

Fetches real 2025 & 2026 San Diego FC data from the public, zero-auth
American Soccer Analysis (ASA) API and builds `docs/data/sdfc_dashboard.json`:
  1. 2025 & 2026 Season Summaries + Matchday Cumulative Points vs xPoints
  2. Real 2026 Match Log (34 regular-season matches, xG, rolling xGD, travel, rest)
  3. 2026 Travel, Altitude, Surface & Rest Performance Splits + Road-Trip Log
  4. 2026 MLSPA Salaries & Goals Added (g+) Squad Efficiency
  5. Expansion-Era Benchmark (real SDFC 2025 debut & 2026 vs 2017–2023 expansion clubs)

Supports `--offline` fallback using the existing `docs/data/sdfc_dashboard.json`
when network access is unavailable. Uses Python 3.11+ standard library only.
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUTPUT_PATH = REPO_ROOT / "docs" / "data" / "sdfc_dashboard.json"

ASA_API_BASE = "https://app.americansocceranalysis.com/api/v1/mls"
SDFC_TEAM_ID = "zeQZBOzQKw"
USER_AGENT = "sdfc-analytics/2.0 (+https://github.com/kevinwebb/sdfc-analytics)"

# Standard UTC offsets (non-DST baseline) for timezone hop calculations
TZ_OFFSETS: dict[str, int] = {
    "America/Los_Angeles": -8,
    "America/Vancouver": -8,
    "America/Denver": -7,
    "America/Chicago": -6,
    "America/New_York": -5,
    "America/Toronto": -5,
}
SNAPDRAGON_TZ = "America/Los_Angeles"
SNAPDRAGON_COORDS = (32.7844, -117.1228)

# Embedded 30-club MLS stadium metadata (coordinates, elevation_m, surface, timezone)
# sourced from pitchcontext's mls_stadiums.json, keyed by ASA team abbreviation.
MLS_STADIUMS_BY_ABBR: dict[str, dict[str, Any]] = {
    "SD": {
        "stadium": "Snapdragon Stadium",
        "city": "San Diego, CA",
        "lat": 32.7844,
        "lon": -117.1228,
        "elevation_m": 18,
        "surface": "Grass",
        "timezone": "America/Los_Angeles",
    },
    "LAFC": {
        "stadium": "BMO Stadium",
        "city": "Los Angeles, CA",
        "lat": 34.0128,
        "lon": -118.2845,
        "elevation_m": 52,
        "surface": "Grass",
        "timezone": "America/Los_Angeles",
    },
    "LAG": {
        "stadium": "Dignity Health Sports Park",
        "city": "Carson, CA",
        "lat": 33.8644,
        "lon": -118.2611,
        "elevation_m": 12,
        "surface": "Grass",
        "timezone": "America/Los_Angeles",
    },
    "SEA": {
        "stadium": "Lumen Field",
        "city": "Seattle, WA",
        "lat": 47.5952,
        "lon": -122.3316,
        "elevation_m": 6,
        "surface": "Turf",
        "timezone": "America/Los_Angeles",
    },
    "POR": {
        "stadium": "Providence Park",
        "city": "Portland, OR",
        "lat": 45.5215,
        "lon": -122.6917,
        "elevation_m": 38,
        "surface": "Turf",
        "timezone": "America/Los_Angeles",
    },
    "VAN": {
        "stadium": "BC Place",
        "city": "Vancouver, BC",
        "lat": 49.2768,
        "lon": -123.1120,
        "elevation_m": 5,
        "surface": "Turf",
        "timezone": "America/Vancouver",
    },
    "SJE": {
        "stadium": "PayPal Park",
        "city": "San Jose, CA",
        "lat": 37.3514,
        "lon": -121.9250,
        "elevation_m": 20,
        "surface": "Grass",
        "timezone": "America/Los_Angeles",
    },
    "COL": {
        "stadium": "Dick's Sporting Goods Park",
        "city": "Commerce City, CO",
        "lat": 39.8056,
        "lon": -104.8919,
        "elevation_m": 1609,
        "surface": "Grass",
        "timezone": "America/Denver",
    },
    "RSL": {
        "stadium": "America First Field",
        "city": "Sandy, UT",
        "lat": 40.5829,
        "lon": -111.8934,
        "elevation_m": 1360,
        "surface": "Grass",
        "timezone": "America/Denver",
    },
    "FCD": {
        "stadium": "Toyota Stadium",
        "city": "Frisco, TX",
        "lat": 33.1543,
        "lon": -96.8353,
        "elevation_m": 199,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "ATX": {
        "stadium": "Q2 Stadium",
        "city": "Austin, TX",
        "lat": 30.3877,
        "lon": -97.7195,
        "elevation_m": 220,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "HOU": {
        "stadium": "Shell Energy Stadium",
        "city": "Houston, TX",
        "lat": 29.7522,
        "lon": -95.3524,
        "elevation_m": 14,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "SKC": {
        "stadium": "Children's Mercy Park",
        "city": "Kansas City, KS",
        "lat": 39.1216,
        "lon": -94.8232,
        "elevation_m": 287,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "STL": {
        "stadium": "Energizer Park",
        "city": "St. Louis, MO",
        "lat": 38.6312,
        "lon": -90.2108,
        "elevation_m": 145,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "MIN": {
        "stadium": "Allianz Field",
        "city": "Saint Paul, MN",
        "lat": 44.9528,
        "lon": -93.1651,
        "elevation_m": 279,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "CHI": {
        "stadium": "Soldier Field",
        "city": "Chicago, IL",
        "lat": 41.8623,
        "lon": -87.6167,
        "elevation_m": 181,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "CLB": {
        "stadium": "Lower.com Field",
        "city": "Columbus, OH",
        "lat": 39.9685,
        "lon": -83.0171,
        "elevation_m": 224,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "CIN": {
        "stadium": "TQL Stadium",
        "city": "Cincinnati, OH",
        "lat": 39.1114,
        "lon": -84.5222,
        "elevation_m": 165,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "NSH": {
        "stadium": "GEODIS Park",
        "city": "Nashville, TN",
        "lat": 36.1301,
        "lon": -86.7655,
        "elevation_m": 153,
        "surface": "Grass",
        "timezone": "America/Chicago",
    },
    "ATL": {
        "stadium": "Mercedes-Benz Stadium",
        "city": "Atlanta, GA",
        "lat": 33.7554,
        "lon": -84.4009,
        "elevation_m": 314,
        "surface": "Turf",
        "timezone": "America/New_York",
    },
    "CLT": {
        "stadium": "Bank of America Stadium",
        "city": "Charlotte, NC",
        "lat": 35.2258,
        "lon": -80.8528,
        "elevation_m": 225,
        "surface": "Turf",
        "timezone": "America/New_York",
    },
    "MIA": {
        "stadium": "Nu Stadium",
        "city": "Miami, FL",
        "lat": 25.7925,
        "lon": -80.2594,
        "elevation_m": 3,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "ORL": {
        "stadium": "Inter&Co Stadium",
        "city": "Orlando, FL",
        "lat": 28.5411,
        "lon": -81.3893,
        "elevation_m": 28,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "DCU": {
        "stadium": "Audi Field",
        "city": "Washington, DC",
        "lat": 38.8686,
        "lon": -77.0128,
        "elevation_m": 7,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "PHI": {
        "stadium": "Subaru Park",
        "city": "Chester, PA",
        "lat": 39.8328,
        "lon": -75.3788,
        "elevation_m": 6,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "NYRB": {
        "stadium": "Sports Illustrated Stadium",
        "city": "Harrison, NJ",
        "lat": 40.7368,
        "lon": -74.1502,
        "elevation_m": 4,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "NYC": {
        "stadium": "Yankee Stadium",
        "city": "Bronx, NY",
        "lat": 40.8296,
        "lon": -73.9262,
        "elevation_m": 15,
        "surface": "Grass",
        "timezone": "America/New_York",
    },
    "NER": {
        "stadium": "Gillette Stadium",
        "city": "Foxborough, MA",
        "lat": 42.0909,
        "lon": -71.2643,
        "elevation_m": 78,
        "surface": "Turf",
        "timezone": "America/New_York",
    },
    "TOR": {
        "stadium": "BMO Field",
        "city": "Toronto, ON",
        "lat": 43.6332,
        "lon": -79.4186,
        "elevation_m": 78,
        "surface": "Grass",
        "timezone": "America/Toronto",
    },
    "MTL": {
        "stadium": "Stade Saputo",
        "city": "Montreal, QC",
        "lat": 45.5631,
        "lon": -73.5525,
        "elevation_m": 38,
        "surface": "Grass",
        "timezone": "America/Toronto",
    },
}

# Historical MLS expansion debut seasons (regular season, 34 GP)
HISTORICAL_EXPANSION_CLUBS: list[dict[str, Any]] = [
    {
        "club": "Atlanta United FC",
        "short_name": "ATL '17",
        "season": 2017,
        "conference": "Eastern",
        "gp": 34,
        "w": 15,
        "d": 9,
        "l": 10,
        "points": 55,
        "gf": 70,
        "ga": 40,
        "playoffs": True,
    },
    {
        "club": "Los Angeles FC",
        "short_name": "LAFC '18",
        "season": 2018,
        "conference": "Western",
        "gp": 34,
        "w": 16,
        "d": 9,
        "l": 9,
        "points": 57,
        "gf": 68,
        "ga": 52,
        "playoffs": True,
    },
    {
        "club": "Austin FC",
        "short_name": "ATX '21",
        "season": 2021,
        "conference": "Western",
        "gp": 34,
        "w": 9,
        "d": 4,
        "l": 21,
        "points": 31,
        "gf": 35,
        "ga": 56,
        "playoffs": False,
    },
    {
        "club": "Charlotte FC",
        "short_name": "CLT '22",
        "season": 2022,
        "conference": "Eastern",
        "gp": 34,
        "w": 13,
        "d": 3,
        "l": 18,
        "points": 42,
        "gf": 44,
        "ga": 52,
        "playoffs": False,
    },
    {
        "club": "St. Louis CITY SC",
        "short_name": "STL '23",
        "season": 2023,
        "conference": "Western",
        "gp": 34,
        "w": 17,
        "d": 5,
        "l": 12,
        "points": 56,
        "gf": 62,
        "ga": 45,
        "playoffs": True,
    },
]


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance in statute miles between two WGS84 points."""
    earth_radius_miles = 3958.7613
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(earth_radius_miles * c, 1)


def compute_travel_stress_index(
    flight_miles: float,
    timezone_hops: int,
    elevation_m: int,
    surface: str,
) -> int:
    """Compute a 0–100 composite travel & environmental stress score.

    Weights:
      - Flight distance from San Diego (up to 40 pts; 2,400 mi saturates)
      - Elevation / altitude (up to 25 pts; >1,000 m triggers altitude penalty)
      - Timezone hops (up to 20 pts; 6.7 pts per hour shift, 3 hrs = 20 pts)
      - Artificial turf surface (15 pts)
    """
    distance_score = min(40.0, (flight_miles / 2400.0) * 40.0)
    if elevation_m > 1000:
        altitude_score = min(25.0, 14.0 + ((elevation_m - 1000) / 700.0) * 11.0)
    else:
        altitude_score = (elevation_m / 1000.0) * 4.0
    tz_score = min(20.0, (abs(timezone_hops) / 3.0) * 20.0)
    turf_score = 15.0 if surface.lower() == "turf" else 0.0
    return int(round(min(100.0, distance_score + altitude_score + tz_score + turf_score)))


def fetch_asa_json(endpoint: str, params: dict[str, Any] | None = None, timeout: int = 25) -> Any:
    """Fetch JSON from the public American Soccer Analysis MLS API."""
    url = f"{ASA_API_BASE}{endpoint}"
    if params:
        query = urllib.parse.urlencode(params, safe=",")
        url = f"{url}?{query}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_players_by_ids(player_ids: list[str], batch_size: int = 40) -> dict[str, dict[str, Any]]:
    """Resolve ASA player_id records in batches so every player has a real name."""
    resolved: dict[str, dict[str, Any]] = {}
    unique_ids = sorted(set(player_ids))
    for idx in range(0, len(unique_ids), batch_size):
        batch = unique_ids[idx : idx + batch_size]
        rows = fetch_asa_json("/players", {"player_id": ",".join(batch)})
        for row in rows:
            pid = row.get("player_id")
            if pid:
                resolved[pid] = row
    return resolved


def _parse_utc(ts: str) -> datetime:
    cleaned = ts.replace(" UTC", "").strip()
    return datetime.strptime(cleaned, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)


def _resolve_venue(
    home_abbr: str,
    stadium_id: str | None,
    stadia_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Merge ASA stadium coordinates/turf with MLS elevation & timezone metadata."""
    asa_stadium = stadia_by_id.get(stadium_id or "", {})
    fallback = MLS_STADIUMS_BY_ABBR.get(home_abbr, MLS_STADIUMS_BY_ABBR["SD"])

    lat = asa_stadium.get("latitude")
    lon = asa_stadium.get("longitude")
    if lat is None or lon is None:
        lat, lon = fallback["lat"], fallback["lon"]

    turf_flag = asa_stadium.get("turf")
    if isinstance(turf_flag, bool):
        surface = "Turf" if turf_flag else "Grass"
    else:
        surface = fallback["surface"]

    stadium_name = asa_stadium.get("stadium_name") or fallback["stadium"]
    city = asa_stadium.get("city")
    province = asa_stadium.get("province")
    if city and province:
        city_label = f"{city}, {province}"
    else:
        city_label = fallback["city"]

    tz = fallback["timezone"]
    elevation_m = int(fallback["elevation_m"])
    tz_hops = abs(TZ_OFFSETS.get(tz, -8) - TZ_OFFSETS[SNAPDRAGON_TZ])

    return {
        "stadium": stadium_name,
        "city": city_label,
        "lat": float(lat),
        "lon": float(lon),
        "elevation_m": elevation_m,
        "high_altitude": elevation_m > 1000,
        "surface": surface,
        "timezone": tz,
        "tz_hops": tz_hops,
    }


def _build_season_matches(
    season: int,
    games_raw: list[dict[str, Any]],
    xgoals_raw: list[dict[str, Any]],
    teams_by_id: dict[str, dict[str, Any]],
    stadia_by_id: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Build chronological regular-season summary and match log for a single season."""
    xg_by_game = {row["game_id"]: row for row in xgoals_raw}
    regular_games = [g for g in games_raw if not g.get("knockout_game", False)]
    playoff_games = [g for g in games_raw if g.get("knockout_game", False)]
    regular_games.sort(key=lambda g: _parse_utc(g["date_time_utc"]))

    wins = draws = losses = 0
    gf = ga = 0
    xgf = xga = xpts_total = 0.0
    cum_pts = 0
    cum_xpts = 0.0

    cumulative: list[dict[str, Any]] = []
    match_log: list[dict[str, Any]] = []

    prev_coords = SNAPDRAGON_COORDS
    prev_dt: datetime | None = None
    xgd_window: list[float] = []

    for idx, game in enumerate(regular_games, start=1):
        gid = game["game_id"]
        xg_row = xg_by_game.get(gid, {})
        dt = _parse_utc(game["date_time_utc"])
        date_str = dt.strftime("%Y-%m-%d")

        is_home = game["home_team_id"] == SDFC_TEAM_ID
        opp_id = game["away_team_id"] if is_home else game["home_team_id"]
        home_team = teams_by_id.get(game["home_team_id"], {})
        opp_team = teams_by_id.get(opp_id, {})

        opp_name = opp_team.get("team_name", opp_id)
        opp_abbr = opp_team.get("team_abbreviation", opp_id[:3].upper())
        home_abbr = home_team.get("team_abbreviation", "SD" if is_home else opp_abbr)

        # Use official match scores (home_score/away_score includes own goals)
        sdfc_goals = int(game["home_score"] if is_home else game["away_score"])
        opp_goals = int(game["away_score"] if is_home else game["home_score"])
        if sdfc_goals > opp_goals:
            result, pts = "W", 3
            wins += 1
        elif sdfc_goals == opp_goals:
            result, pts = "D", 1
            draws += 1
        else:
            result, pts = "L", 0
            losses += 1

        sdfc_xg = float(
            xg_row.get("home_team_xgoals" if is_home else "away_team_xgoals", 0.0)
        )
        opp_xg = float(
            xg_row.get("away_team_xgoals" if is_home else "home_team_xgoals", 0.0)
        )
        match_xpts = float(
            xg_row.get("home_xpoints" if is_home else "away_xpoints", 0.0)
        )
        xg_diff = round(sdfc_xg - opp_xg, 2)

        gf += sdfc_goals
        ga += opp_goals
        xgf += sdfc_xg
        xga += opp_xg
        xpts_total += match_xpts
        cum_pts += pts
        cum_xpts += match_xpts

        xgd_window.append(xg_diff)
        rolling_5 = round(sum(xgd_window[-5:]) / len(xgd_window[-5:]), 2)

        venue_meta = _resolve_venue(home_abbr, game.get("stadium_id"), stadia_by_id)
        curr_coords = (venue_meta["lat"], venue_meta["lon"])
        travel_miles = (
            0.0
            if (is_home and prev_coords == SNAPDRAGON_COORDS)
            else haversine_miles(prev_coords[0], prev_coords[1], curr_coords[0], curr_coords[1])
        )
        prev_coords = curr_coords

        days_rest: int | None = None
        if prev_dt is not None:
            days_rest = max(1, int(round((dt - prev_dt).total_seconds() / 86400.0)))
        prev_dt = dt
        short_rest = days_rest is not None and days_rest <= 4

        score_str = f"{sdfc_goals}-{opp_goals}"
        cumulative.append(
            {
                "matchday": idx,
                "date": date_str,
                "opponent": opp_abbr,
                "opponent_name": opp_name,
                "venue": "H" if is_home else "A",
                "result": result,
                "score": score_str,
                "points": pts,
                "xpoints": round(match_xpts, 2),
                "cum_points": cum_pts,
                "cum_xpoints": round(cum_xpts, 2),
                "xg_diff": xg_diff,
            }
        )

        match_log.append(
            {
                "match_num": idx,
                "game_id": gid,
                "date": date_str,
                "venue": "H" if is_home else "A",
                "opponent_id": opp_id,
                "opponent_name": opp_name,
                "opponent_abbr": opp_abbr,
                "stadium": venue_meta["stadium"],
                "city": venue_meta["city"],
                "sdfc_goals": sdfc_goals,
                "opp_goals": opp_goals,
                "score": score_str,
                "result": result,
                "points": pts,
                "xpoints": round(match_xpts, 2),
                "sdfc_xg": round(sdfc_xg, 2),
                "opp_xg": round(opp_xg, 2),
                "xg_diff": xg_diff,
                "rolling_5_xgd": rolling_5,
                "travel_miles": travel_miles,
                "days_rest": days_rest,
                "short_rest": short_rest,
                "surface": venue_meta["surface"],
                "elevation_m": venue_meta["elevation_m"],
                "high_altitude": venue_meta["high_altitude"],
                "timezone": venue_meta["timezone"],
                "tz_hops": 0 if is_home else venue_meta["tz_hops"],
                "attendance": game.get("attendance"),
            }
        )

    gp = len(regular_games)
    total_pts = wins * 3 + draws
    gd = gf - ga
    xgd = round(xgf - xga, 2)
    ppg = round(total_pts / gp, 2) if gp else 0.0
    xppg = round(xpts_total / gp, 2) if gp else 0.0

    summary = {
        "season": season,
        "games_played": gp,
        "playoff_games": len(playoff_games),
        "wins": wins,
        "draws": draws,
        "losses": losses,
        "points": total_pts,
        "xpoints": round(xpts_total, 1),
        "points_minus_xpoints": round(total_pts - xpts_total, 1),
        "ppg": ppg,
        "xppg": xppg,
        "goals_for": gf,
        "goals_against": ga,
        "goal_diff": gd,
        "xg_for": round(xgf, 2),
        "xg_against": round(xga, 2),
        "xg_diff": xgd,
        "gd_minus_xgd": round(gd - xgd, 2),
        "cumulative": cumulative,
    }
    return summary, match_log


def _summarize_split(label: str, category: str, matches: list[dict[str, Any]]) -> dict[str, Any]:
    gp = len(matches)
    w = sum(1 for m in matches if m["result"] == "W")
    d = sum(1 for m in matches if m["result"] == "D")
    l = sum(1 for m in matches if m["result"] == "L")
    pts = sum(m["points"] for m in matches)
    xpts = sum(m["xpoints"] for m in matches)
    gf = sum(m["sdfc_goals"] for m in matches)
    ga = sum(m["opp_goals"] for m in matches)
    xgf = sum(m["sdfc_xg"] for m in matches)
    xga = sum(m["opp_xg"] for m in matches)
    xgd = xgf - xga
    return {
        "split": label,
        "category": category,
        "gp": gp,
        "w": w,
        "d": d,
        "l": l,
        "points": pts,
        "xpoints": round(xpts, 1),
        "ppg": round(pts / gp, 2) if gp else 0.0,
        "xppg": round(xpts / gp, 2) if gp else 0.0,
        "goals_for": gf,
        "goals_against": ga,
        "goal_diff": gf - ga,
        "xg_for": round(xgf, 2),
        "xg_against": round(xga, 2),
        "xg_diff": round(xgd, 2),
        "xgd_per_game": round(xgd / gp, 2) if gp else 0.0,
    }


def build_travel_2026(match_log_2026: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute real 2026 travel mileage, road-trip log, and environmental splits."""
    away_matches = [m for m in match_log_2026 if m["venue"] == "A"]
    home_matches = [m for m in match_log_2026 if m["venue"] == "H"]

    road_trips: list[dict[str, Any]] = []
    for m in away_matches:
        venue_meta = MLS_STADIUMS_BY_ABBR.get(m["opponent_abbr"], MLS_STADIUMS_BY_ABBR["SD"])
        dist_from_sd = haversine_miles(
            SNAPDRAGON_COORDS[0],
            SNAPDRAGON_COORDS[1],
            venue_meta["lat"],
            venue_meta["lon"],
        )
        stress = compute_travel_stress_index(
            flight_miles=dist_from_sd,
            timezone_hops=m["tz_hops"],
            elevation_m=m["elevation_m"],
            surface=m["surface"],
        )
        road_trips.append(
            {
                "match_num": m["match_num"],
                "date": m["date"],
                "opponent_name": m["opponent_name"],
                "opponent_abbr": m["opponent_abbr"],
                "stadium": m["stadium"],
                "city": m["city"],
                "score": m["score"],
                "result": m["result"],
                "xg_diff": m["xg_diff"],
                "distance_from_sd_miles": dist_from_sd,
                "travel_from_prev_miles": m["travel_miles"],
                "tz_hops": m["tz_hops"],
                "elevation_m": m["elevation_m"],
                "high_altitude": m["high_altitude"],
                "surface": m["surface"],
                "days_rest": m["days_rest"],
                "short_rest": m["short_rest"],
                "stress_index": stress,
            }
        )

    # Total chronological season travel (including return flight home if last match was away)
    total_travel = sum(m["travel_miles"] for m in match_log_2026)
    if match_log_2026 and match_log_2026[-1]["venue"] == "A":
        last_abbr = match_log_2026[-1]["opponent_abbr"]
        last_venue = MLS_STADIUMS_BY_ABBR.get(last_abbr, MLS_STADIUMS_BY_ABBR["SD"])
        total_travel += haversine_miles(
            last_venue["lat"], last_venue["lon"], SNAPDRAGON_COORDS[0], SNAPDRAGON_COORDS[1]
        )

    avg_away_dist = (
        round(sum(t["distance_from_sd_miles"] for t in road_trips) / len(road_trips), 1)
        if road_trips
        else 0.0
    )
    total_tz_hops = sum(t["tz_hops"] for t in road_trips)

    splits = [
        _summarize_split("Home (Snapdragon)", "Venue", home_matches),
        _summarize_split("Away", "Venue", away_matches),
        _summarize_split(
            "Natural Grass",
            "Surface",
            [m for m in match_log_2026 if m["surface"] == "Grass"],
        ),
        _summarize_split(
            "Artificial Turf",
            "Surface",
            [m for m in match_log_2026 if m["surface"] == "Turf"],
        ),
        _summarize_split(
            "Sea Level / Normal (<=1,000m)",
            "Altitude",
            [m for m in match_log_2026 if not m["high_altitude"]],
        ),
        _summarize_split(
            "High Altitude (>1,000m)",
            "Altitude",
            [m for m in match_log_2026 if m["high_altitude"]],
        ),
        _summarize_split(
            "Normal Rest (>4 days)",
            "Rest",
            [m for m in match_log_2026 if m["days_rest"] is not None and not m["short_rest"]],
        ),
        _summarize_split(
            "Short Rest (<=4 days)",
            "Rest",
            [m for m in match_log_2026 if m["short_rest"]],
        ),
    ]

    return {
        "home_venue": MLS_STADIUMS_BY_ABBR["SD"],
        "summary": {
            "total_travel_miles": round(total_travel, 1),
            "away_matches": len(road_trips),
            "avg_away_distance_miles": avg_away_dist,
            "total_tz_hops": total_tz_hops,
            "high_altitude_matches": sum(1 for m in match_log_2026 if m["high_altitude"]),
            "turf_matches": sum(1 for m in match_log_2026 if m["surface"] == "Turf"),
            "short_rest_matches": sum(1 for m in match_log_2026 if m["short_rest"]),
            "avg_stress_index": round(
                sum(t["stress_index"] for t in road_trips) / len(road_trips), 1
            )
            if road_trips
            else 0.0,
        },
        "splits": splits,
        "road_trips": road_trips,
    }


def build_payroll_gplus_2026(
    salaries_raw: list[dict[str, Any]],
    gplus_raw: list[dict[str, Any]],
    players_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Join 2026 MLSPA salaries and ASA goals-added (g+) by player_id."""
    # Keep latest release per player if multiple exist
    sal_by_pid: dict[str, dict[str, Any]] = {}
    releases: set[str] = set()
    for row in salaries_raw:
        pid = row["player_id"]
        rel = str(row.get("mlspa_release", ""))
        if rel:
            releases.add(rel)
        existing = sal_by_pid.get(pid)
        if existing is None or rel >= str(existing.get("mlspa_release", "")):
            sal_by_pid[pid] = row

    gp_by_pid: dict[str, dict[str, Any]] = {row["player_id"]: row for row in gplus_raw}
    all_pids = sorted(set(sal_by_pid.keys()) | set(gp_by_pid.keys()))

    players: list[dict[str, Any]] = []
    for pid in all_pids:
        pinfo = players_by_id.get(pid, {})
        sal = sal_by_pid.get(pid)
        gp = gp_by_pid.get(pid)

        name = pinfo.get("player_name", pid)
        broad_pos = pinfo.get("primary_broad_position") or (sal.get("position") if sal else None) or "—"
        gen_pos = (
            (gp.get("general_position") if gp else None)
            or pinfo.get("primary_general_position")
            or broad_pos
        )
        nationality = pinfo.get("nationality") or "—"

        base_salary = int(round(sal["base_salary"])) if sal and sal.get("base_salary") is not None else None
        guaranteed_comp = (
            int(round(sal["guaranteed_compensation"]))
            if sal and sal.get("guaranteed_compensation") is not None
            else None
        )

        minutes = int(gp.get("minutes_played", 0)) if gp else 0
        actions: dict[str, float] = {}
        gplus_above_avg: float | None = None
        gplus_raw_total: float | None = None
        gplus_per_96: float | None = None
        if gp and gp.get("data"):
            above_sum = 0.0
            raw_sum = 0.0
            for item in gp["data"]:
                atype = item.get("action_type", "Other")
                val_above = float(item.get("goals_added_above_avg", 0.0))
                val_raw = float(item.get("goals_added_raw", 0.0))
                actions[atype] = round(val_above, 3)
                above_sum += val_above
                raw_sum += val_raw
            gplus_above_avg = round(above_sum, 3)
            gplus_raw_total = round(raw_sum, 3)
            if minutes > 0:
                gplus_per_96 = round((above_sum / minutes) * 96.0, 3)

        gplus_per_100k: float | None = None
        if gplus_above_avg is not None and guaranteed_comp and guaranteed_comp > 0:
            gplus_per_100k = round(gplus_above_avg / (guaranteed_comp / 100_000.0), 3)

        players.append(
            {
                "player_id": pid,
                "player_name": name,
                "position": broad_pos,
                "general_position": gen_pos,
                "nationality": nationality,
                "base_salary_usd": base_salary,
                "guaranteed_comp_usd": guaranteed_comp,
                "minutes_played": minutes,
                "gplus_above_avg": gplus_above_avg,
                "gplus_raw": gplus_raw_total,
                "gplus_per_96": gplus_per_96,
                "gplus_per_100k": gplus_per_100k,
                "actions": actions,
            }
        )

    # Sort by guaranteed compensation descending, then g+ above avg descending
    players.sort(
        key=lambda p: (
            p["guaranteed_comp_usd"] if p["guaranteed_comp_usd"] is not None else -1,
            p["gplus_above_avg"] if p["gplus_above_avg"] is not None else -999.0,
        ),
        reverse=True,
    )

    with_sal = [p for p in players if p["guaranteed_comp_usd"] is not None]
    with_gp = [p for p in players if p["gplus_above_avg"] is not None]
    matched = [
        p
        for p in players
        if p["guaranteed_comp_usd"] is not None and p["gplus_above_avg"] is not None
    ]

    total_base = sum(p["base_salary_usd"] or 0 for p in with_sal)
    total_guaranteed = sum(p["guaranteed_comp_usd"] or 0 for p in with_sal)
    median_guaranteed = (
        int(round(statistics.median(p["guaranteed_comp_usd"] for p in with_sal)))
        if with_sal
        else 0
    )
    total_gplus = round(sum(p["gplus_above_avg"] or 0.0 for p in with_gp), 2)

    top_earner = max(with_sal, key=lambda p: p["guaranteed_comp_usd"]) if with_sal else None
    top_gplus = max(with_gp, key=lambda p: p["gplus_above_avg"]) if with_gp else None
    qualified_value = [p for p in matched if p["minutes_played"] >= 500 and p["gplus_per_100k"] is not None]
    best_value = (
        max(qualified_value, key=lambda p: p["gplus_per_100k"])
        if qualified_value
        else (max(matched, key=lambda p: p["gplus_per_100k"] or -999) if matched else None)
    )

    mlspa_release = max(releases) if releases else "2026"

    return {
        "summary": {
            "mlspa_release": mlspa_release,
            "players_with_salary": len(with_sal),
            "players_with_gplus": len(with_gp),
            "matched_players": len(matched),
            "total_base_salary_usd": total_base,
            "total_guaranteed_comp_usd": total_guaranteed,
            "median_guaranteed_comp_usd": median_guaranteed,
            "total_gplus_above_avg": total_gplus,
            "top_earner": {
                "name": top_earner["player_name"],
                "guaranteed_comp_usd": top_earner["guaranteed_comp_usd"],
            }
            if top_earner
            else None,
            "top_gplus_player": {
                "name": top_gplus["player_name"],
                "gplus_above_avg": top_gplus["gplus_above_avg"],
                "minutes_played": top_gplus["minutes_played"],
            }
            if top_gplus
            else None,
            "best_value_player": {
                "name": best_value["player_name"],
                "gplus_per_100k": best_value["gplus_per_100k"],
                "gplus_above_avg": best_value["gplus_above_avg"],
                "guaranteed_comp_usd": best_value["guaranteed_comp_usd"],
                "minutes_played": best_value["minutes_played"],
            }
            if best_value
            else None,
        },
        "players": players,
    }


def build_expansion_benchmark(
    season_2025: dict[str, Any],
    season_2026: dict[str, Any],
) -> dict[str, Any]:
    """Compare SDFC's real 2025 debut & 2026 seasons against 2017–2023 expansion debuts."""
    clubs: list[dict[str, Any]] = []
    for row in HISTORICAL_EXPANSION_CLUBS:
        gp = row["gp"]
        gd = row["gf"] - row["ga"]
        clubs.append(
            {
                "club": row["club"],
                "short_name": row["short_name"],
                "season": row["season"],
                "conference": row["conference"],
                "gp": gp,
                "w": row["w"],
                "d": row["d"],
                "l": row["l"],
                "points": row["points"],
                "ppg": round(row["points"] / gp, 2),
                "gf": row["gf"],
                "ga": row["ga"],
                "gd": gd,
                "playoffs": row["playoffs"],
                "is_sdfc": False,
            }
        )

    clubs.append(
        {
            "club": "San Diego FC (2025 Debut)",
            "short_name": "SDFC '25",
            "season": 2025,
            "conference": "Western",
            "gp": season_2025["games_played"],
            "w": season_2025["wins"],
            "d": season_2025["draws"],
            "l": season_2025["losses"],
            "points": season_2025["points"],
            "ppg": season_2025["ppg"],
            "gf": season_2025["goals_for"],
            "ga": season_2025["goals_against"],
            "gd": season_2025["goal_diff"],
            "playoffs": season_2025["playoff_games"] > 0,
            "is_sdfc": True,
        }
    )
    clubs.append(
        {
            "club": "San Diego FC (2026)",
            "short_name": "SDFC '26",
            "season": 2026,
            "conference": "Western",
            "gp": season_2026["games_played"],
            "w": season_2026["wins"],
            "d": season_2026["draws"],
            "l": season_2026["losses"],
            "points": season_2026["points"],
            "ppg": season_2026["ppg"],
            "gf": season_2026["goals_for"],
            "ga": season_2026["goals_against"],
            "gd": season_2026["goal_diff"],
            "playoffs": season_2026["playoff_games"] > 0,
            "is_sdfc": True,
        }
    )

    hist_only = [c for c in clubs if not c["is_sdfc"]]
    avg_ppg = round(sum(c["ppg"] for c in hist_only) / len(hist_only), 2)
    avg_pts = round(sum(c["points"] for c in hist_only) / len(hist_only), 1)
    avg_gd = round(sum(c["gd"] for c in hist_only) / len(hist_only), 1)

    return {
        "historical_avg_ppg": avg_ppg,
        "historical_avg_points": avg_pts,
        "historical_avg_gd": avg_gd,
        "clubs": clubs,
    }


def build_dashboard_data(
    offline: bool = False,
    cache_path: Path = DEFAULT_OUTPUT_PATH,
) -> dict[str, Any]:
    """Assemble the complete SDFC analytics payload from live ASA API (or offline cache)."""
    if offline:
        if not cache_path.exists():
            raise FileNotFoundError(f"Offline cache not found at {cache_path}")
        cached = json.loads(cache_path.read_text(encoding="utf-8"))
        cached.setdefault("meta", {})["data_mode"] = "offline_cache"
        return cached

    try:
        teams_raw = fetch_asa_json("/teams")
        stadia_raw = fetch_asa_json("/stadia")
        games_2025 = fetch_asa_json("/games", {"season_name": 2025, "team_id": SDFC_TEAM_ID})
        xgoals_2025 = fetch_asa_json("/games/xgoals", {"season_name": 2025, "team_id": SDFC_TEAM_ID})
        games_2026 = fetch_asa_json("/games", {"season_name": 2026, "team_id": SDFC_TEAM_ID})
        xgoals_2026 = fetch_asa_json("/games/xgoals", {"season_name": 2026, "team_id": SDFC_TEAM_ID})
        salaries_2026 = fetch_asa_json(
            "/players/salaries", {"season_name": 2026, "team_id": SDFC_TEAM_ID}
        )
        gplus_2026 = fetch_asa_json(
            "/players/goals-added", {"season_name": 2026, "team_id": SDFC_TEAM_ID}
        )
        player_ids = [r["player_id"] for r in salaries_2026] + [r["player_id"] for r in gplus_2026]
        players_by_id = fetch_players_by_ids(player_ids)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        if cache_path.exists():
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            cached.setdefault("meta", {})["data_mode"] = "offline_cache"
            cached["meta"]["fallback_reason"] = str(exc)
            return cached
        raise

    teams_by_id = {t["team_id"]: t for t in teams_raw if t.get("team_id")}
    stadia_by_id = {s["stadium_id"]: s for s in stadia_raw if s.get("stadium_id")}

    season_2025, _ = _build_season_matches(2025, games_2025, xgoals_2025, teams_by_id, stadia_by_id)
    season_2026, match_log_2026 = _build_season_matches(
        2026, games_2026, xgoals_2026, teams_by_id, stadia_by_id
    )

    yoy_delta = {
        "points": season_2026["points"] - season_2025["points"],
        "xpoints": round(season_2026["xpoints"] - season_2025["xpoints"], 1),
        "ppg": round(season_2026["ppg"] - season_2025["ppg"], 2),
        "goal_diff": season_2026["goal_diff"] - season_2025["goal_diff"],
        "xg_diff": round(season_2026["xg_diff"] - season_2025["xg_diff"], 2),
        "goals_for": season_2026["goals_for"] - season_2025["goals_for"],
        "goals_against": season_2026["goals_against"] - season_2025["goals_against"],
        "xg_for": round(season_2026["xg_for"] - season_2025["xg_for"], 2),
        "xg_against": round(season_2026["xg_against"] - season_2025["xg_against"], 2),
    }

    travel_2026 = build_travel_2026(match_log_2026)
    payroll_gplus_2026 = build_payroll_gplus_2026(salaries_2026, gplus_2026, players_by_id)
    expansion_benchmark = build_expansion_benchmark(season_2025, season_2026)

    latest_match_date = match_log_2026[-1]["date"] if match_log_2026 else None
    built_utc = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    return {
        "meta": {
            "club": "San Diego FC",
            "short_name": "SDFC",
            "team_id": SDFC_TEAM_ID,
            "version": "2.0.0",
            "data_source": "American Soccer Analysis API",
            "api_base": ASA_API_BASE,
            "data_mode": "live_asa_api",
            "seasons": [2025, 2026],
            "last_built_utc": built_utc,
            "latest_match_date": latest_match_date,
            "mlspa_release": payroll_gplus_2026["summary"]["mlspa_release"],
        },
        "seasons": {
            "2025": season_2025,
            "2026": season_2026,
            "yoy_delta": yoy_delta,
        },
        "match_log_2026": match_log_2026,
        "travel_2026": travel_2026,
        "payroll_gplus_2026": payroll_gplus_2026,
        "expansion_benchmark": expansion_benchmark,
    }


def write_dashboard_json(
    output_path: Path = DEFAULT_OUTPUT_PATH,
    offline: bool = False,
) -> Path:
    """Build and write the dashboard JSON file."""
    payload = build_dashboard_data(offline=offline, cache_path=output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return output_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Build live San Diego FC analytics JSON from ASA API.")
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Destination path for dashboard JSON.",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Use existing cached JSON instead of querying the ASA API.",
    )
    args = parser.parse_args()
    written = write_dashboard_json(output_path=args.output, offline=args.offline)
    data = json.loads(written.read_text(encoding="utf-8"))
    s25 = data["seasons"]["2025"]
    s26 = data["seasons"]["2026"]
    tr = data["travel_2026"]["summary"]
    pr = data["payroll_gplus_2026"]["summary"]
    print(f"Wrote {written} ({data['meta']['data_mode']})")
    print(
        f"  2025: {s25['wins']}-{s25['draws']}-{s25['losses']} "
        f"({s25['points']} pts, {s25['xpoints']} xPts, xGD {s25['xg_diff']:+.2f})"
    )
    print(
        f"  2026: {s26['wins']}-{s26['draws']}-{s26['losses']} "
        f"({s26['points']} pts, {s26['xpoints']} xPts, xGD {s26['xg_diff']:+.2f})"
    )
    print(
        f"  2026 Travel: {tr['total_travel_miles']:,.1f} mi across {tr['away_matches']} away matches "
        f"({tr['total_tz_hops']} TZ hops)"
    )
    print(
        f"  2026 Payroll: ${pr['total_guaranteed_comp_usd']:,} across {pr['players_with_salary']} players "
        f"({pr['matched_players']} matched w/ g+)"
    )


if __name__ == "__main__":
    main()
