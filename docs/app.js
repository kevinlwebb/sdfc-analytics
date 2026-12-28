(function () {
  "use strict";

  let DATA = null;
  let activeSeason = null;
  let playerSort = "gplus";

  const fmtMoney = (n) => {
    if (!Number.isFinite(n)) return "—";
    if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(2) + "M";
    return "$" + Math.round(n / 1000) + "k";
  };

  function describeMatch(m) {
    const xgd = Number(m.xg_diff ?? (m.sdfc_xg - m.opp_xg));
    const where = m.venue === "H" ? "at Snapdragon Stadium" : `away at ${m.stadium || m.opponent_name}`;
    if (m.result === "W") {
      return xgd >= 0.4
        ? `San Diego dominated chances (+${xgd.toFixed(2)} xG) and earned a deserved win ${where}.`
        : `Clinical finishing carried San Diego to three points ${where} despite a tight xG battle (${xgd >= 0 ? "+" : ""}${xgd.toFixed(2)}).`;
    }
    if (m.result === "D") {
      return xgd >= 0.6
        ? `San Diego created far better chances (+${xgd.toFixed(2)} xG) ${where} but had to settle for a draw.`
        : `Evenly matched contest ${where} with both sides sharing the points.`;
    }
    return xgd >= 0.4
      ? `Rough break: San Diego out-created ${m.opponent_name} (+${xgd.toFixed(2)} xG) ${where} yet walked away empty-handed.`
      : `${m.opponent_name} had the edge in chance quality (${xgd.toFixed(2)} xG diff) ${where}.`;
  }

  function renderSpotlight(match, isLatest) {
    if (!match) return;
    const xgd = Number(match.xg_diff ?? (match.sdfc_xg - match.opp_xg));
    const where = match.venue === "H" ? "Home · Snapdragon Stadium" : `Away · ${match.stadium || match.city || ""}`;
    document.getElementById("spotMeta").textContent = `Match ${match.match_num} · ${match.date} · ${where}`;
    document.getElementById("spotOppName").textContent = match.opponent_name;
    document.getElementById("spotScore").textContent = `${match.sdfc_goals} – ${match.opp_goals}`;
    document.getElementById("spotSdfcXg").textContent = `${Number(match.sdfc_xg).toFixed(2)} xG`;
    document.getElementById("spotOppXg").textContent = `${Number(match.opp_xg).toFixed(2)} xG`;

    const resWord = match.result === "W" ? "Win" : match.result === "D" ? "Draw" : "Defeat";
    document.getElementById("spotVerdictTag").textContent = `${match.venue === "H" ? "Home" : "Away"} ${resWord}`;
    document.getElementById("spotStory").textContent = match.micro_tag
      ? `${match.micro_tag}. ${describeMatch(match)}`
      : describeMatch(match);

    const totalXg = Math.max(0.01, Number(match.sdfc_xg) + Number(match.opp_xg));
    const sdPct = Math.round((Number(match.sdfc_xg) / totalXg) * 100);
    document.getElementById("xgBarSd").style.width = sdPct + "%";
    document.getElementById("xgBarOpp").style.width = (100 - sdPct) + "%";
    document.getElementById("spotXgdDelta").textContent = `SDFC ${xgd >= 0 ? "+" : ""}${xgd.toFixed(2)} xG`;

    document.getElementById("resetLatestBtn").hidden = !!isLatest;
  }

  function renderRecentForm() {
    const form = DATA.recent_form;
    if (!form || !form.matches) return;
    document.getElementById("formLabel").textContent = `Last ${form.matches.length} matches (${form.record}) · Click any game`;
    const strip = document.getElementById("recentFormStrip");
    strip.innerHTML = form.matches
      .map(
        (m, idx) => `
        <button type="button" class="form-pill ${idx === form.matches.length - 1 ? "is-selected" : ""}" data-match-num="${m.match_num}">
          <span class="res-badge ${m.result}">${m.result}</span>
          <span>${m.venue === "H" ? "vs" : "@"} ${m.opponent_abbr} ${m.score}</span>
        </button>`
      )
      .join("");

    strip.querySelectorAll(".form-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.matchNum);
        const found = (DATA.match_log || []).find((x) => x.match_num === num) ||
          form.matches.find((x) => x.match_num === num);
        strip.querySelectorAll(".form-pill").forEach((b) => b.classList.remove("is-selected"));
        btn.classList.add("is-selected");
        renderSpotlight(found, DATA.latest_match && num === DATA.latest_match.match_num);
      });
    });
  }

  function renderSeasonSummary() {
    const s = DATA.seasons && DATA.seasons[activeSeason];
    if (!s) return;
    document.getElementById("statRecord").textContent = `${s.wins}-${s.draws}-${s.losses}`;
    document.getElementById("statPoints").textContent = String(s.points);
    document.getElementById("statXpoints").textContent = Number(s.xpoints).toFixed(1);

    const diff = Number(s.points_minus_xpoints);
    const pct = Math.max(5, Math.min(95, 50 + (diff / 15) * 45));
    document.getElementById("luckMarker").style.left = pct.toFixed(1) + "%";
    document.getElementById("luckDeltaLabel").textContent =
      diff >= 0 ? `+${diff.toFixed(1)} pts ahead of expected` : `${diff.toFixed(1)} pts behind expected`;

    document.getElementById("luckNarrative").textContent =
      diff < -2
        ? `In ${activeSeason}, San Diego earned ${s.points} points from performances worth ${Number(s.xpoints).toFixed(1)} expected points—meaning their underlying play was stronger than the table showed.`
        : diff > 2
        ? `In ${activeSeason}, San Diego turned ${Number(s.xpoints).toFixed(1)} expected points into ${s.points} actual points thanks to clinical finishing and big stops.`
        : `In ${activeSeason}, San Diego's ${s.points} points tracked right in line with their ${Number(s.xpoints).toFixed(1)} expected points.`;
  }

  function renderExtremes() {
    const ex = DATA.season_extremes;
    if (!ex) return;
    const cards = [
      { label: "Best win", m: ex.best_win },
      { label: "Biggest xG robbery", m: ex.biggest_xg_robbery },
      { label: "Toughest night", m: ex.worst_loss },
    ].filter((c) => c.m);

    const row = document.getElementById("extremesRow");
    row.innerHTML = cards
      .map(
        ({ label, m }) => `
        <article class="highlight-item" data-jump-match="${m.match_num}">
          <div class="hl-label">${label}</div>
          <div class="hl-title">${m.score} ${m.venue === "H" ? "vs" : "@"} ${m.opponent_name}</div>
          <div class="hl-meta">${m.date} · ${Number(m.sdfc_xg).toFixed(2)} vs ${Number(m.opp_xg).toFixed(2)} xG</div>
        </article>`
      )
      .join("");

    row.querySelectorAll("[data-jump-match]").forEach((el) => {
      el.addEventListener("click", () => {
        const num = Number(el.dataset.jumpMatch);
        const found = (DATA.match_log || []).find((x) => x.match_num === num);
        if (found) {
          renderSpotlight(found, DATA.latest_match && num === DATA.latest_match.match_num);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });
  }

  function renderTimeline() {
    const log = DATA.match_log || [];
    const maxAbs = Math.max(...log.map((m) => Math.abs(Number(m.xg_diff ?? (m.sdfc_xg - m.opp_xg)))), 2.5);
    const wrap = document.getElementById("matchTimeline");

    wrap.innerHTML = log
      .map((m) => {
        const diff = Number(m.xg_diff ?? (m.sdfc_xg - m.opp_xg));
        const hPct = Math.max(6, (Math.abs(diff) / maxAbs) * 44);
        const style = diff >= 0 ? `bottom:50%;height:${hPct.toFixed(1)}%` : `top:50%;height:${hPct.toFixed(1)}%`;
        return `
          <button type="button" class="t-col" data-t-match="${m.match_num}" title="Match ${m.match_num}: ${m.venue === "H" ? "vs" : "@"} ${m.opponent_name} (${m.score}, ${diff >= 0 ? "+" : ""}${diff.toFixed(2)} xGD)">
            <span class="t-bar ${m.result}" style="${style}"></span>
          </button>`;
      })
      .join("");

    wrap.querySelectorAll("[data-t-match]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.tMatch);
        const found = log.find((x) => x.match_num === num);
        if (found) {
          renderSpotlight(found, DATA.latest_match && num === DATA.latest_match.match_num);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });
  }

  function renderTravel() {
    const tr = DATA.travel;
    if (!tr) return;
    if (tr.summary) {
      document.getElementById("statMiles").textContent = Math.round(tr.summary.total_travel_miles).toLocaleString("en-US");
      document.getElementById("statTz").textContent = String(tr.summary.total_tz_hops);
      document.getElementById("statShortRest").textContent = String(tr.summary.short_rest_matches);
    }

    const wanted = ["Home (Snapdragon)", "Away", "Natural Grass", "Artificial Turf", "High Altitude (>1,000m)", "Short Rest (<=4 days)"];
    const splits = (tr.splits || []).filter((s) => wanted.includes(s.split));
    document.getElementById("splitsGrid").innerHTML = splits
      .map(
        (s) => `
        <div class="split-card">
          <div class="split-name">${s.split}</div>
          <div class="split-ppg">${Number(s.ppg).toFixed(2)} PPG</div>
          <div class="split-sub">${s.w}-${s.d}-${s.l} (${s.gp} games) · ${s.xgd_per_game >= 0 ? "+" : ""}${Number(s.xgd_per_game).toFixed(2)} xGD/gm</div>
        </div>`
      )
      .join("");
  }

  function renderPayroll() {
    const pg = DATA.payroll_gplus;
    if (!pg) return;
    const sum = pg.summary || {};

    const spots = [
      sum.top_gplus_player && {
        label: "Highest on-field impact",
        name: sum.top_gplus_player.name,
        meta: `+${Number(sum.top_gplus_player.gplus_above_avg).toFixed(2)} Goals Added · ${Number(sum.top_gplus_player.minutes_played).toLocaleString()} mins`,
      },
      sum.best_value_player && {
        label: "Best value contract",
        name: sum.best_value_player.name,
        meta: `${fmtMoney(sum.best_value_player.guaranteed_comp_usd)} salary · +${Number(sum.best_value_player.gplus_above_avg).toFixed(2)} g+`,
      },
      sum.top_earner && {
        label: "Top earner",
        name: sum.top_earner.name,
        meta: `${fmtMoney(sum.top_earner.guaranteed_comp_usd)} guaranteed compensation`,
      },
    ].filter(Boolean);

    document.getElementById("playerSpotlights").innerHTML = spots
      .map(
        (s) => `
        <div class="spot-player">
          <div class="hl-label">${s.label}</div>
          <div class="hl-title">${s.name}</div>
          <div class="hl-meta">${s.meta}</div>
        </div>`
      )
      .join("");

    const players = (pg.players || []).filter((p) => p.guaranteed_comp_usd || p.minutes_played > 0);
    const sorted = players.slice().sort((a, b) => {
      if (playerSort === "salary") return (b.guaranteed_comp_usd || 0) - (a.guaranteed_comp_usd || 0);
      if (playerSort === "value") return (b.gplus_per_100k ?? -99) - (a.gplus_per_100k ?? -99);
      return (b.gplus_above_avg ?? -99) - (a.gplus_above_avg ?? -99);
    });

    document.querySelector("#payrollTable tbody").innerHTML = sorted
      .slice(0, 12)
      .map((p) => {
        const gp = p.gplus_above_avg != null ? `${p.gplus_above_avg >= 0 ? "+" : ""}${Number(p.gplus_above_avg).toFixed(2)}` : "—";
        return `
          <tr>
            <td><strong>${p.player_name}</strong></td>
            <td>${p.position || "—"}</td>
            <td class="num">${Number(p.minutes_played || 0).toLocaleString("en-US")}</td>
            <td class="num">${fmtMoney(p.guaranteed_comp_usd)}</td>
            <td class="num"><strong>${gp}</strong></td>
          </tr>`;
      })
      .join("");
  }

  function renderExpansion() {
    const eb = DATA.expansion_benchmark;
    if (!eb || !eb.clubs) return;
    const clubs = eb.clubs.slice().sort((a, b) => b.ppg - a.ppg);
    const maxPpg = Math.max(...clubs.map((c) => c.ppg), 2.0);

    document.getElementById("expansionBars").innerHTML = clubs
      .map((c) => {
        const pct = Math.max(8, (c.ppg / maxPpg) * 100);
        return `
          <div class="exp-row ${c.is_sdfc ? "is-sdfc" : ""}">
            <strong>${c.short_name || c.club}</strong>
            <div class="exp-track"><div class="exp-fill" style="width:${pct.toFixed(1)}%"></div></div>
            <span class="exp-val">${Number(c.ppg).toFixed(2)} PPG</span>
          </div>`;
      })
      .join("");
  }

  document.querySelectorAll(".sort-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".sort-btn").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      playerSort = btn.dataset.sort;
      renderPayroll();
    });
  });

  document.getElementById("resetLatestBtn").addEventListener("click", () => {
    if (DATA && DATA.latest_match) renderSpotlight(DATA.latest_match, true);
  });

  fetch("data/sdfc_dashboard.json")
    .then((r) => r.json())
    .then((data) => {
      DATA = data;
      const seasons = (data.meta && data.meta.available_seasons) || Object.keys(data.seasons || {});
      activeSeason = String((data.meta && data.meta.current_season) || seasons[seasons.length - 1]);

      if (data.meta && data.meta.last_match_date) {
        document.getElementById("metaUpdated").textContent = `Updated through ${data.meta.last_match_date}`;
      }

      const sw = document.getElementById("seasonSwitch");
      sw.innerHTML = seasons
        .slice()
        .reverse()
        .map(
          (yr) => `<button type="button" class="season-btn ${String(yr) === activeSeason ? "is-active" : ""}" data-yr="${yr}">${yr}</button>`
        )
        .join("");

      sw.querySelectorAll(".season-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeSeason = btn.dataset.yr;
          sw.querySelectorAll(".season-btn").forEach((b) => b.classList.remove("is-active"));
          btn.classList.add("is-active");
          renderSeasonSummary();
        });
      });

      renderSpotlight(data.latest_match, true);
      renderRecentForm();
      renderSeasonSummary();
      renderExtremes();
      renderTimeline();
      renderTravel();
      renderPayroll();
      renderExpansion();
    })
    .catch((err) => {
      console.error("Failed to load sdfc_dashboard.json", err);
      document.getElementById("spotStory").textContent = "Unable to load match data right now.";
    });
})();
