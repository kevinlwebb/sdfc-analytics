/* San Diego FC — Visual-First Matchday Pulse Client */

(function () {
  'use strict';

  const DATA_URL = 'data/sdfc_dashboard.json';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const COLORS = {
    ink: '#0F172A',
    slate: '#64748B',
    grid: '#E6EBF0',
    axis: '#C7D1DC',
    azul: '#003A5D',
    amber: '#C26D1F',
    steel: '#8A99A8',
    pos: '#15803D',
    neg: '#B91C1C',
  };

  const METRIC_EXPLAINERS = {
    xg: {
      title: 'Expected Goals (xG)',
      text: 'Shot quality metric measuring how likely each attempt is to be scored based on location, angle, and buildup.',
    },
    xpts: {
      title: 'Expected Points (xPts)',
      text: 'Points a team would typically earn from its chance quality. Actual Pts minus xPts separates clinical finishing from bad luck.',
    },
    xgd: {
      title: 'Expected Goal Differential (xGD)',
      text: 'SDFC xG minus opponent xG. Positive xGD means San Diego FC created the better scoring chances.',
    },
    gplus: {
      title: 'Goals Added (g+)',
      text: 'Total value added by a player across passing, dribbling, shooting, and defending versus an average MLS player at the same position.',
    },
  };

  let DATA = null;
  let activeCumSeason = null;
  let spotlightMatchNum = null;
  let activePopoverBtn = null;

  const sortState = {
    matchLog: { key: 'match_num', dir: 'asc' },
    roadTrips: { key: 'distance_from_sd_miles', dir: 'desc' },
    payroll: { key: 'guaranteed_comp_usd', dir: 'desc' },
  };

  /* ---------- Formatting Helpers ---------- */

  function fmtSigned(val, decimals = 2) {
    if (val === null || val === undefined || Number.isNaN(val)) return '—';
    const num = Number(val);
    const fixed = Math.abs(num).toFixed(decimals);
    if (num > 0) return `+${fixed}`;
    if (num < 0) return `-${fixed}`;
    return fixed;
  }

  function fmtSignedInt(val) {
    if (val === null || val === undefined) return '—';
    const num = Math.round(Number(val));
    if (num > 0) return `+${num}`;
    return `${num}`;
  }

  function fmtUsd(val) {
    if (val === null || val === undefined) return '—';
    return '$' + Math.round(val).toLocaleString('en-US');
  }

  function fmtUsdCompact(val) {
    if (val === null || val === undefined) return '—';
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${Math.round(val / 1_000)}k`;
    return `$${val}`;
  }

  function fmtInt(val) {
    if (val === null || val === undefined) return '—';
    return Math.round(val).toLocaleString('en-US');
  }

  function fmtShortDate(iso) {
    if (!iso) return '—';
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3) return iso;
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }

  function deltaClass(val) {
    if (val === null || val === undefined || val === 0) return 'muted';
    return val > 0 ? 'pos-text' : 'neg-text';
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function svgEl(tag, attrs = {}, text = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (text !== null) el.textContent = text;
    return el;
  }

  function positionTooltip(tooltip, wrap, clientX, clientY) {
    const rect = wrap.getBoundingClientRect();
    let x = clientX - rect.left + 12;
    let y = clientY - rect.top - 12;
    tooltip.classList.remove('hidden');
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    if (x + tw > rect.width - 8) x = Math.max(8, clientX - rect.left - tw - 12);
    if (y < 8) y = clientY - rect.top + 14;
    if (y + th > rect.height - 8) y = Math.max(8, rect.height - th - 8);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  }

  /* ---------- Plain-English Metric Popovers (?) ---------- */

  function showMetricPopover(btn) {
    const info = METRIC_EXPLAINERS[btn.dataset.metric];
    if (!info) return;
    const pop = document.getElementById('metricPopover');
    pop.innerHTML = `<strong>${esc(info.title)}</strong>${esc(info.text)}`;
    pop.classList.remove('hidden');

    const rect = btn.getBoundingClientRect();
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    let left = rect.left + rect.width / 2 - pw / 2;
    let top = rect.top - ph - 10;

    if (left < 10) left = 10;
    if (left + pw > window.innerWidth - 10) left = window.innerWidth - pw - 10;
    if (top < 10) top = rect.bottom + 10;

    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    activePopoverBtn = btn;
    btn.classList.add('active');
  }

  function hideMetricPopover() {
    document.getElementById('metricPopover').classList.add('hidden');
    if (activePopoverBtn) {
      activePopoverBtn.classList.remove('active');
      activePopoverBtn = null;
    }
  }

  function initMetricPopovers() {
    document.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('.help-tip');
      if (btn) showMetricPopover(btn);
    });
    document.addEventListener('mouseout', (e) => {
      const btn = e.target.closest('.help-tip');
      if (btn && activePopoverBtn === btn && !btn.dataset.pinned) hideMetricPopover();
    });
    document.addEventListener('focusin', (e) => {
      const btn = e.target.closest('.help-tip');
      if (btn) showMetricPopover(btn);
    });
    document.addEventListener('focusout', (e) => {
      const btn = e.target.closest('.help-tip');
      if (btn && activePopoverBtn === btn) {
        delete btn.dataset.pinned;
        hideMetricPopover();
      }
    });
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.help-tip');
      if (btn) {
        e.stopPropagation();
        if (activePopoverBtn === btn && btn.dataset.pinned) {
          delete btn.dataset.pinned;
          hideMetricPopover();
        } else {
          if (activePopoverBtn) delete activePopoverBtn.dataset.pinned;
          btn.dataset.pinned = '1';
          showMetricPopover(btn);
        }
      } else if (activePopoverBtn) {
        delete activePopoverBtn.dataset.pinned;
        hideMetricPopover();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && activePopoverBtn) {
        delete activePopoverBtn.dataset.pinned;
        hideMetricPopover();
      }
    });
    window.addEventListener('scroll', () => {
      if (activePopoverBtn) {
        delete activePopoverBtn.dataset.pinned;
        hideMetricPopover();
      }
    }, { passive: true });
  }

  /* ---------- CSV Export Helper ---------- */

  function downloadCsv(filename, headers, rows) {
    const escapeCell = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(escapeCell).join(','),
      ...rows.map((r) => r.map(escapeCell).join(',')),
    ];
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /* ---------- Tabs & Sorting ---------- */

  function initTabs() {
    const links = document.querySelectorAll('.tab-link');
    const panels = document.querySelectorAll('.tab-panel');
    links.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        links.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        panels.forEach((p) => {
          p.classList.toggle('active', p.id === `tab-${target}`);
        });
        hideMetricPopover();
      });
    });
  }

  function sortRows(rows, key, dir) {
    const mult = dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * mult;
      }
      return String(av).localeCompare(String(bv)) * mult;
    });
  }

  function wireSortableTable(tableId, stateKey, renderFn) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const headers = table.querySelectorAll('thead th[data-sort]');
    function updateHeaderIcons() {
      const st = sortState[stateKey];
      headers.forEach((th) => {
        th.classList.remove('sort-asc', 'sort-desc');
        if (th.dataset.sort === st.key) {
          th.classList.add(st.dir === 'asc' ? 'sort-asc' : 'sort-desc');
        }
      });
    }
    headers.forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        const st = sortState[stateKey];
        if (st.key === key) {
          st.dir = st.dir === 'asc' ? 'desc' : 'asc';
        } else {
          st.key = key;
          st.dir = th.classList.contains('num') ? 'desc' : 'asc';
        }
        updateHeaderIcons();
        renderFn();
      });
    });
    updateHeaderIcons();
  }

  /* ======================================================
     TOP-OF-PAGE MATCHDAY PULSE STRIP
     ====================================================== */

  function selectMatchSpotlight(matchNum) {
    const target = DATA.match_log.find((m) => m.match_num === matchNum) || DATA.latest_match;
    if (!target) return;
    spotlightMatchNum = target.match_num;
    renderSpotlight(target);
    renderMomentumChips();
    renderMatchXgdChart();
    renderMatchLogTable();
  }

  function renderSpotlight(match) {
    if (!match) return;
    const isLatest = DATA.latest_match && match.match_num === DATA.latest_match.match_num;

    document.getElementById('spotlightKicker').textContent = isLatest ? 'Latest Match' : 'Match Spotlight';
    document.getElementById('spotlightMatchNum').textContent = `M${match.match_num}`;
    document.getElementById('resetSpotlightBtn').classList.toggle('hidden', isLatest);

    const resEl = document.getElementById('spotlightResult');
    resEl.textContent = match.result;
    resEl.className = `res-pill res-${match.result}`;

    document.getElementById('spotlightScore').textContent =
      `SD ${match.sdfc_goals} – ${match.opp_goals} ${match.opponent_abbr}`;
    document.getElementById('spotlightDateVenue').textContent =
      `${fmtShortDate(match.date)} · ${match.venue === 'H' ? 'Home' : 'Away'}`;

    const sXg = Number(match.sdfc_xg || 0);
    const oXg = Number(match.opp_xg || 0);
    const totalXg = sXg + oXg;
    const sdfcPct = totalXg > 0 ? Math.max(8, Math.min(92, (sXg / totalXg) * 100)) : 50;

    document.getElementById('spotlightSdfcXg').textContent = `SD ${sXg.toFixed(2)} xG`;
    document.getElementById('spotlightOppXg').textContent = `${oXg.toFixed(2)} xG ${match.opponent_abbr}`;

    const xgdEl = document.getElementById('spotlightXgd');
    xgdEl.textContent = `xGD ${fmtSigned(match.xg_diff, 2)}`;
    xgdEl.className = `tug-xgd mono ${deltaClass(match.xg_diff)}`;

    document.getElementById('tugBarSdfc').style.width = `${sdfcPct.toFixed(1)}%`;
    document.getElementById('tugBarOpp').style.width = `${(100 - sdfcPct).toFixed(1)}%`;

    const tagEl = document.getElementById('spotlightMicroTag');
    tagEl.textContent = match.micro_tag || `${match.result} vs ${match.opponent_abbr}`;
    let tagTone = '';
    if (match.result === 'W') tagTone = 'tag-pos';
    else if (match.result === 'L' && match.xg_diff >= 0.25) tagTone = 'tag-amber';
    else if (match.result === 'L') tagTone = 'tag-neg';
    else if (match.xg_diff >= 0.5) tagTone = 'tag-amber';
    tagEl.className = `micro-tag ${tagTone}`;

    const att = match.attendance ? ` · ${fmtInt(match.attendance)}` : '';
    document.getElementById('spotlightVenueMeta').textContent = `${match.stadium || ''}${att}`;
  }

  function renderMomentumChips() {
    const form = DATA.recent_form;
    document.getElementById('momentumRecord').textContent =
      `${form.record} · ${form.points}/${form.max_points} pts`;

    const avgEl = document.getElementById('momentumAvgXgd');
    avgEl.textContent = `Avg xGD ${fmtSigned(form.avg_xg_diff, 2)}`;
    avgEl.className = `mono momentum-avg-xgd ${deltaClass(form.avg_xg_diff)}`;

    const maxAbs = Math.max(1.8, ...form.matches.map((m) => Math.abs(m.xg_diff)));
    const container = document.getElementById('momentumChips');
    container.innerHTML = form.matches
      .map((m) => {
        const pct = Math.min(50, (Math.abs(m.xg_diff) / maxAbs) * 50);
        const barStyle =
          m.xg_diff >= 0
            ? `left:50%;width:${Math.max(4, pct).toFixed(1)}%;background:${COLORS.pos};`
            : `left:${(50 - Math.max(4, pct)).toFixed(1)}%;width:${Math.max(4, pct).toFixed(1)}%;background:${COLORS.neg};`;
        const isSel = m.match_num === spotlightMatchNum;
        return `
          <button type="button" class="form-chip ${isSel ? 'selected' : ''}" data-match-num="${m.match_num}" title="${esc(m.date)} ${m.venue === 'H' ? 'vs' : '@'} ${esc(m.opponent_name)} · xGD ${fmtSigned(m.xg_diff, 2)}">
            <span class="form-dot res-${m.result}">${m.result}</span>
            <span class="form-opp">${m.venue === 'A' ? '@' : ''}${esc(m.opponent_abbr)}</span>
            <span class="form-score">${esc(m.score)}</span>
            <span class="mini-xgd-track">
              <span class="mini-xgd-center"></span>
              <span class="mini-xgd-fill" style="${barStyle}"></span>
            </span>
            <span class="form-xgd-num ${deltaClass(m.xg_diff)}">${fmtSigned(m.xg_diff, 1)}</span>
          </button>
        `;
      })
      .join('');

    container.querySelectorAll('.form-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectMatchSpotlight(Number(btn.dataset.matchNum));
      });
    });
  }

  function renderSeasonGauge() {
    const currYr = DATA.meta.current_season;
    const prevYr = DATA.meta.previous_season;
    const curr = DATA.seasons[String(currYr)];
    const prev = prevYr ? DATA.seasons[String(prevYr)] : null;

    document.getElementById('gaugeSeasonLabel').textContent = `${currYr} Season`;
    document.getElementById('gaugePpg').textContent = `${curr.ppg.toFixed(2)} PPG`;
    document.getElementById('gaugeRecord').textContent =
      `${curr.wins}W · ${curr.draws}D · ${curr.losses}L · ${curr.points} pts`;
    document.getElementById('gaugeXpts').textContent = `${curr.xpoints.toFixed(1)} xPts`;

    const clampPct = (val) => {
      const clamped = Math.max(-15, Math.min(15, val));
      return ((clamped + 15) / 30) * 100;
    };

    const currDiff = curr.points_minus_xpoints;
    const currPct = clampPct(currDiff);
    const dotCurr = document.getElementById('luckDotCurr');
    dotCurr.style.left = `${currPct.toFixed(1)}%`;
    document.getElementById('luckLabelCurr').textContent =
      `'${String(currYr).slice(-2)}: ${fmtSigned(currDiff, 1)}`;

    const dotPrev = document.getElementById('luckDotPrev');
    const conn = document.getElementById('luckConnector');
    if (prev) {
      const prevDiff = prev.points_minus_xpoints;
      const prevPct = clampPct(prevDiff);
      dotPrev.classList.remove('hidden');
      dotPrev.style.left = `${prevPct.toFixed(1)}%`;
      document.getElementById('luckLabelPrev').textContent =
        `'${String(prevYr).slice(-2)}: ${fmtSigned(prevDiff, 1)}`;

      conn.classList.remove('hidden');
      conn.style.left = `${Math.min(currPct, prevPct).toFixed(1)}%`;
      conn.style.width = `${Math.abs(currPct - prevPct).toFixed(1)}%`;
    } else {
      dotPrev.classList.add('hidden');
      conn.classList.add('hidden');
    }
  }

  /* ======================================================
     TAB 1: SEASON PULSE (OVERVIEW)
     ====================================================== */

  function renderSeasonToggle() {
    const group = document.getElementById('seasonToggleGroup');
    const yrs = [...DATA.meta.available_seasons].reverse();
    group.innerHTML = yrs
      .map(
        (yr) => `
        <button type="button" class="seg-btn ${String(yr) === activeCumSeason ? 'active' : ''}" data-season="${yr}">${yr}</button>
      `
      )
      .join('');

    group.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCumSeason = btn.dataset.season;
        group.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderCumulativeChart();
      });
    });
  }

  function renderCumulativeChart() {
    const seasonObj = DATA.seasons[activeCumSeason];
    if (!seasonObj) return;
    const ptsSeries = seasonObj.cumulative;
    const svg = document.getElementById('cumPointsSvg');
    const tooltip = document.getElementById('cumTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    document.getElementById('cumLegend').innerHTML = `
      <span class="legend-item"><span class="swatch-line primary"></span>Actual Points (${seasonObj.points})</span>
      <span class="legend-item"><span class="swatch-line secondary"></span>Expected Points (${seasonObj.xpoints.toFixed(1)} xPts)</span>
      <span class="legend-item muted">Net Luck: <strong class="mono ${deltaClass(seasonObj.points_minus_xpoints)}">${fmtSigned(seasonObj.points_minus_xpoints, 1)} pts</strong></span>
    `;

    const W = 920;
    const H = 320;
    const pad = { top: 22, right: 82, bottom: 34, left: 44 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const maxVal = Math.max(
      40,
      Math.ceil(Math.max(...ptsSeries.map((d) => Math.max(d.cum_points, d.cum_xpoints))) / 10) * 10
    );
    const n = ptsSeries.length;
    const xScale = (md) => pad.left + (n === 1 ? cw / 2 : ((md - 1) / (n - 1)) * cw);
    const yScale = (val) => pad.top + ch - (val / maxVal) * ch;

    const step = maxVal <= 50 ? 10 : 15;
    for (let v = 0; v <= maxVal; v += step) {
      const y = yScale(v);
      svg.appendChild(svgEl('line', { x1: pad.left, x2: W - pad.right, y1: y, y2: y, stroke: COLORS.grid, 'stroke-width': 1 }));
      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8,
          y: y + 4,
          'text-anchor': 'end',
          fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 11,
        }, String(v))
      );
    }

    const tickSet = new Set([1, 5, 10, 15, 20, 25, 30, n].filter((m) => m <= n));
    [...tickSet].sort((a, b) => a - b).forEach((md) => {
      const x = xScale(md);
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: pad.top + ch, y2: pad.top + ch + 4, stroke: COLORS.axis }));
      svg.appendChild(
        svgEl('text', {
          x,
          y: pad.top + ch + 18,
          'text-anchor': 'middle',
          fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 11,
        }, `M${md}`)
      );
    });

    svg.appendChild(svgEl('line', { x1: pad.left, x2: W - pad.right, y1: pad.top + ch, y2: pad.top + ch, stroke: COLORS.axis }));

    // Per-segment shaded area: soft green when Actual >= Expected, soft red/amber when Actual < Expected
    const fillPos = 'rgba(21, 128, 61, 0.16)';
    const fillNeg = 'rgba(185, 28, 28, 0.14)';
    for (let i = 0; i < n - 1; i++) {
      const a = ptsSeries[i];
      const b = ptsSeries[i + 1];
      const x1 = xScale(a.matchday);
      const x2 = xScale(b.matchday);
      const ya1 = yScale(a.cum_points);
      const ye1 = yScale(a.cum_xpoints);
      const ya2 = yScale(b.cum_points);
      const ye2 = yScale(b.cum_xpoints);

      const d1 = a.cum_points - a.cum_xpoints;
      const d2 = b.cum_points - b.cum_xpoints;

      if ((d1 >= 0 && d2 >= 0) || (d1 <= 0 && d2 <= 0)) {
        const fill = (d1 + d2) >= 0 ? fillPos : fillNeg;
        svg.appendChild(
          svgEl('polygon', {
            points: `${x1.toFixed(1)},${ya1.toFixed(1)} ${x2.toFixed(1)},${ya2.toFixed(1)} ${x2.toFixed(1)},${ye2.toFixed(1)} ${x1.toFixed(1)},${ye1.toFixed(1)}`,
            fill,
          })
        );
      } else {
        // Lines cross between i and i+1: split into two triangles at intersection
        const t = d1 / (d1 - d2);
        const xi = x1 + t * (x2 - x1);
        const yi = ya1 + t * (ya2 - ya1);
        svg.appendChild(
          svgEl('polygon', {
            points: `${x1.toFixed(1)},${ya1.toFixed(1)} ${xi.toFixed(1)},${yi.toFixed(1)} ${x1.toFixed(1)},${ye1.toFixed(1)}`,
            fill: d1 >= 0 ? fillPos : fillNeg,
          })
        );
        svg.appendChild(
          svgEl('polygon', {
            points: `${xi.toFixed(1)},${yi.toFixed(1)} ${x2.toFixed(1)},${ya2.toFixed(1)} ${x2.toFixed(1)},${ye2.toFixed(1)}`,
            fill: d2 >= 0 ? fillPos : fillNeg,
          })
        );
      }
    }

    // xPoints dashed line
    const xptsPath = ptsSeries
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${xScale(d.matchday).toFixed(1)},${yScale(d.cum_xpoints).toFixed(1)}`)
      .join(' ');
    svg.appendChild(
      svgEl('path', {
        d: xptsPath,
        fill: 'none',
        stroke: COLORS.steel,
        'stroke-width': 2.1,
        'stroke-dasharray': '5,4',
      })
    );

    // Actual points solid line
    const ptsPath = ptsSeries
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${xScale(d.matchday).toFixed(1)},${yScale(d.cum_points).toFixed(1)}`)
      .join(' ');
    svg.appendChild(
      svgEl('path', {
        d: ptsPath,
        fill: 'none',
        stroke: COLORS.azul,
        'stroke-width': 2.6,
      })
    );

    // End-of-line direct value labels
    const last = ptsSeries[n - 1];
    const lastX = xScale(last.matchday) + 8;
    let yActualLbl = yScale(last.cum_points) + 4;
    let yExpLbl = yScale(last.cum_xpoints) + 4;
    if (Math.abs(yActualLbl - yExpLbl) < 15) {
      if (yActualLbl <= yExpLbl) {
        yActualLbl -= 7;
        yExpLbl += 7;
      } else {
        yActualLbl += 7;
        yExpLbl -= 7;
      }
    }
    svg.appendChild(
      svgEl('text', {
        x: lastX, y: yActualLbl, fill: COLORS.azul,
        'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 11.5, 'font-weight': 800,
      }, `${last.cum_points} pts`)
    );
    svg.appendChild(
      svgEl('text', {
        x: lastX, y: yExpLbl, fill: COLORS.slate,
        'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 11, 'font-weight': 600,
      }, `${last.cum_xpoints.toFixed(1)} xPts`)
    );

    // Interactive hover markers
    const hoverLine = svgEl('line', {
      x1: 0, x2: 0, y1: pad.top, y2: pad.top + ch,
      stroke: COLORS.axis, 'stroke-width': 1, 'stroke-dasharray': '2,2', visibility: 'hidden',
    });
    const dotActual = svgEl('circle', { r: 4.2, fill: COLORS.azul, stroke: '#fff', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotExp = svgEl('circle', { r: 3.6, fill: COLORS.steel, stroke: '#fff', 'stroke-width': 1.5, visibility: 'hidden' });
    svg.appendChild(hoverLine);
    svg.appendChild(dotActual);
    svg.appendChild(dotExp);

    const hitRect = svgEl('rect', { x: pad.left, y: pad.top, width: cw, height: ch, fill: 'transparent', cursor: 'crosshair' });
    hitRect.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const svgX = ((e.clientX - rect.left) / rect.width) * W;
      const ratio = Math.max(0, Math.min(1, (svgX - pad.left) / cw));
      const idx = Math.round(ratio * (n - 1));
      const d = ptsSeries[idx];
      const cx = xScale(d.matchday);
      hoverLine.setAttribute('x1', cx);
      hoverLine.setAttribute('x2', cx);
      hoverLine.setAttribute('visibility', 'visible');
      dotActual.setAttribute('cx', cx);
      dotActual.setAttribute('cy', yScale(d.cum_points));
      dotActual.setAttribute('visibility', 'visible');
      dotExp.setAttribute('cx', cx);
      dotExp.setAttribute('cy', yScale(d.cum_xpoints));
      dotExp.setAttribute('visibility', 'visible');

      const diff = d.cum_points - d.cum_xpoints;
      tooltip.innerHTML = `
        <div class="tt-title">M${d.matchday} &middot; ${d.date} (${d.venue} vs ${esc(d.opponent)})</div>
        <div class="tt-mono">Result: ${d.result} ${d.score} &middot; xGD: ${fmtSigned(d.xg_diff, 2)}</div>
        <div class="tt-mono">Pts: ${d.cum_points} &middot; xPts: ${d.cum_xpoints.toFixed(1)} (${fmtSigned(diff, 1)})</div>
      `;
      positionTooltip(tooltip, wrap, e.clientX, e.clientY);
    });
    hitRect.addEventListener('mouseleave', () => {
      hoverLine.setAttribute('visibility', 'hidden');
      dotActual.setAttribute('visibility', 'hidden');
      dotExp.setAttribute('visibility', 'hidden');
      tooltip.classList.add('hidden');
    });
    svg.appendChild(hitRect);
  }

  function renderExpansionBenchmark() {
    const eb = DATA.expansion_benchmark;
    const clubs = [...eb.clubs].sort((a, b) => b.points - a.points);
    const currYr = DATA.meta.current_season;
    document.getElementById('expansionTitle').textContent = `Expansion-Era Benchmark (2017–${currYr})`;

    const tbody = document.querySelector('#expansionTable tbody');
    tbody.innerHTML = clubs
      .map(
        (c) => `
        <tr class="${c.is_sdfc ? 'row-highlight' : ''}">
          <td>${esc(c.club)}</td>
          <td class="num">${c.season}</td>
          <td class="num">${c.w}-${c.d}-${c.l}</td>
          <td class="num">${c.points}</td>
          <td class="num">${c.ppg.toFixed(2)}</td>
          <td class="num ${deltaClass(c.gd)}">${fmtSignedInt(c.gd)}</td>
          <td>${c.playoffs ? 'Yes' : 'No'}</td>
        </tr>`
      )
      .join('');

    const svg = document.getElementById('expansionSvg');
    svg.innerHTML = '';
    const W = 460;
    const H = 265;
    const pad = { top: 22, right: 44, bottom: 28, left: 90 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;
    const maxPts = Math.max(70, Math.ceil(Math.max(...clubs.map((c) => c.points)) / 10) * 10);
    const xScale = (v) => pad.left + (v / maxPts) * cw;
    const rowH = ch / clubs.length;

    [0, 20, 40, 60].forEach((v) => {
      if (v > maxPts) return;
      const x = xScale(v);
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: pad.top, y2: pad.top + ch, stroke: COLORS.grid }));
      svg.appendChild(
        svgEl('text', { x, y: pad.top + ch + 16, 'text-anchor': 'middle', fill: COLORS.slate, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5 }, String(v))
      );
    });

    const avgX = xScale(eb.historical_avg_points);
    svg.appendChild(
      svgEl('line', {
        x1: avgX, x2: avgX, y1: pad.top - 4, y2: pad.top + ch,
        stroke: COLORS.amber, 'stroke-width': 1.3, 'stroke-dasharray': '4,3',
      })
    );
    svg.appendChild(
      svgEl('text', {
        x: avgX, y: pad.top - 8, 'text-anchor': 'middle',
        fill: COLORS.amber, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10, 'font-weight': 700,
      }, `Debut Avg ${eb.historical_avg_points}`)
    );

    clubs.forEach((c, i) => {
      const cy = pad.top + i * rowH + rowH / 2;
      const barW = Math.max(2, xScale(c.points) - pad.left);
      const fill = c.is_sdfc ? (c.season === 2025 ? COLORS.azul : '#4B779B') : '#CBD5E1';

      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8,
          y: cy + 4,
          'text-anchor': 'end',
          fill: c.is_sdfc ? COLORS.ink : COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 11,
          'font-weight': c.is_sdfc ? 700 : 500,
        }, c.short_name)
      );

      svg.appendChild(
        svgEl('rect', { x: pad.left, y: cy - 7, width: barW, height: 14, rx: 3, fill })
      );

      svg.appendChild(
        svgEl('text', {
          x: pad.left + barW + 6,
          y: cy + 4,
          fill: c.is_sdfc ? COLORS.ink : COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 11,
          'font-weight': c.is_sdfc ? 700 : 500,
        }, String(c.points))
      );
    });
  }

  function renderSeasonLedger() {
    const yrs = [...DATA.meta.available_seasons].reverse();
    const currYr = DATA.meta.current_season;
    const prevYr = DATA.meta.previous_season;
    const tbody = document.querySelector('#seasonSummaryTable tbody');

    let html = yrs
      .map((yr) => {
        const s = DATA.seasons[String(yr)];
        const label = yr === 2025 ? `${yr} Regular Season (Debut)` : `${yr} Regular Season`;
        const cls = yr === currYr ? 'row-highlight' : '';
        return `
          <tr class="${cls}">
            <td>${esc(label)}</td>
            <td class="num">${s.games_played}</td>
            <td class="num">${s.wins}-${s.draws}-${s.losses}</td>
            <td class="num">${s.points}</td>
            <td class="num">${s.xpoints.toFixed(1)}</td>
            <td class="num ${deltaClass(s.points_minus_xpoints)}">${fmtSigned(s.points_minus_xpoints, 1)}</td>
            <td class="num">${s.ppg.toFixed(2)}</td>
            <td class="num">${s.goals_for}</td>
            <td class="num">${s.goals_against}</td>
            <td class="num ${deltaClass(s.goal_diff)}">${fmtSignedInt(s.goal_diff)}</td>
            <td class="num">${s.xg_for.toFixed(2)}</td>
            <td class="num">${s.xg_against.toFixed(2)}</td>
            <td class="num ${deltaClass(s.xg_diff)}">${fmtSigned(s.xg_diff, 2)}</td>
          </tr>
        `;
      })
      .join('');

    if (prevYr && DATA.seasons[String(prevYr)]) {
      const c = DATA.seasons[String(currYr)];
      const p = DATA.seasons[String(prevYr)];
      const dPts = c.points - p.points;
      const dXpts = c.xpoints - p.xpoints;
      const dPpg = c.ppg - p.ppg;
      const dGf = c.goals_for - p.goals_for;
      const dGa = c.goals_against - p.goals_against;
      const dGd = c.goal_diff - p.goal_diff;
      const dXgf = c.xg_for - p.xg_for;
      const dXga = c.xg_against - p.xg_against;
      const dXgd = c.xg_diff - p.xg_diff;
      html += `
        <tr class="row-delta">
          <td>YoY Delta (${currYr} &minus; ${prevYr})</td>
          <td class="num muted">${fmtSignedInt(c.games_played - p.games_played)}</td>
          <td class="num muted">—</td>
          <td class="num ${deltaClass(dPts)}">${fmtSignedInt(dPts)}</td>
          <td class="num ${deltaClass(dXpts)}">${fmtSigned(dXpts, 1)}</td>
          <td class="num muted">—</td>
          <td class="num ${deltaClass(dPpg)}">${fmtSigned(dPpg, 2)}</td>
          <td class="num ${deltaClass(dGf)}">${fmtSignedInt(dGf)}</td>
          <td class="num ${deltaClass(-dGa)}">${fmtSignedInt(dGa)}</td>
          <td class="num ${deltaClass(dGd)}">${fmtSignedInt(dGd)}</td>
          <td class="num ${deltaClass(dXgf)}">${fmtSigned(dXgf, 2)}</td>
          <td class="num ${deltaClass(-dXga)}">${fmtSigned(dXga, 2)}</td>
          <td class="num ${deltaClass(dXgd)}">${fmtSigned(dXgd, 2)}</td>
        </tr>
      `;
    }

    tbody.innerHTML = html;
  }

  /* ======================================================
     TAB 2: MATCHES & xG
     ====================================================== */

  function renderSeasonExtremes() {
    const ext = DATA.season_extremes || {};
    const items = [
      { cls: 'best-win', label: 'Best Win', m: ext.best_win },
      { cls: 'worst-loss', label: 'Worst Loss', m: ext.worst_loss },
      { cls: 'xg-robbery', label: 'Biggest xG Robbery', m: ext.biggest_xg_robbery },
    ].filter((i) => i.m);

    const container = document.getElementById('extremesStrip');
    container.innerHTML = items
      .map(
        ({ cls, label, m }) => `
        <button type="button" class="extreme-chip ${cls}" data-match-num="${m.match_num}">
          <div class="extreme-top">
            <span class="extreme-label">${esc(label)}</span>
            <span class="extreme-xgd ${deltaClass(m.xg_diff)}">xGD ${fmtSigned(m.xg_diff, 2)}</span>
          </div>
          <div class="extreme-main">
            <span class="extreme-matchup">${m.venue === 'H' ? 'vs' : '@'} ${esc(m.opponent_abbr)} &middot; <span class="muted">${m.date}</span></span>
            <span class="extreme-score"><span class="res-mark res-${m.result}">${m.result}</span> ${esc(m.score)}</span>
          </div>
        </button>`
      )
      .join('');

    container.querySelectorAll('.extreme-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectMatchSpotlight(Number(btn.dataset.matchNum));
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function renderMatchXgdChart() {
    const matches = DATA.match_log;
    const svg = document.getElementById('matchXgdSvg');
    const tooltip = document.getElementById('matchTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    document.getElementById('matchChartTitle').textContent =
      `${DATA.meta.current_season} Match-by-Match xG Differential`;

    if (!matches.length) return;

    const W = 920;
    const H = 250;
    const pad = { top: 18, right: 20, bottom: 30, left: 44 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const maxAbs = Math.max(
      2.5,
      Math.ceil(Math.max(...matches.map((m) => Math.abs(m.xg_diff))) * 2) / 2
    );
    const n = matches.length;
    const slotW = cw / n;
    const barW = Math.min(28, Math.max(6, slotW * 0.64));
    const xCenter = (i) => pad.left + i * slotW + slotW / 2;
    const yScale = (v) => pad.top + ((maxAbs - v) / (2 * maxAbs)) * ch;
    const yZero = yScale(0);

    for (let v = -Math.floor(maxAbs); v <= Math.floor(maxAbs); v += 1) {
      const y = yScale(v);
      svg.appendChild(
        svgEl('line', {
          x1: pad.left, x2: W - pad.right, y1: y, y2: y,
          stroke: v === 0 ? COLORS.axis : COLORS.grid,
          'stroke-width': v === 0 ? 1.2 : 1,
        })
      );
      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5,
        }, v === 0 ? '0.0' : fmtSigned(v, 1))
      );
    }

    matches.forEach((m, i) => {
      const cx = xCenter(i);
      const yVal = yScale(m.xg_diff);
      const yTop = Math.min(yZero, yVal);
      const h = Math.max(2, Math.abs(yVal - yZero));
      const isSelected = m.match_num === spotlightMatchNum;

      const rect = svgEl('rect', {
        x: cx - barW / 2,
        y: yTop,
        width: barW,
        height: h,
        fill: m.xg_diff >= 0
          ? (isSelected ? COLORS.pos : 'rgba(21,128,61,0.68)')
          : (isSelected ? COLORS.neg : 'rgba(185,28,28,0.68)'),
        stroke: isSelected ? COLORS.ink : 'none',
        'stroke-width': isSelected ? 1.8 : 0,
        rx: 2,
        cursor: 'pointer',
      });

      rect.addEventListener('mousemove', (e) => {
        tooltip.innerHTML = `
          <div class="tt-title">M${m.match_num} &middot; ${m.date} (${m.venue} vs ${esc(m.opponent_name)})</div>
          <div class="tt-mono">Score: ${m.result} ${m.score} &middot; xG: ${m.sdfc_xg.toFixed(2)} – ${m.opp_xg.toFixed(2)}</div>
          <div class="tt-mono">xGD: ${fmtSigned(m.xg_diff, 2)} &middot; 5G Rolling: ${fmtSigned(m.rolling_5_xgd, 2)}</div>
        `;
        positionTooltip(tooltip, wrap, e.clientX, e.clientY);
      });
      rect.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
      rect.addEventListener('click', () => {
        selectMatchSpotlight(m.match_num);
      });
      svg.appendChild(rect);

      if (m.match_num === 1 || m.match_num % 5 === 0 || m.match_num === n) {
        svg.appendChild(
          svgEl('text', {
            x: cx, y: pad.top + ch + 18, 'text-anchor': 'middle', fill: COLORS.slate,
            'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5,
          }, `M${m.match_num}`)
        );
      }
    });

    const linePath = matches
      .map((m, i) => `${i === 0 ? 'M' : 'L'}${xCenter(i).toFixed(1)},${yScale(m.rolling_5_xgd).toFixed(1)}`)
      .join(' ');
    svg.appendChild(
      svgEl('path', {
        d: linePath,
        fill: 'none',
        stroke: COLORS.azul,
        'stroke-width': 2.3,
        'pointer-events': 'none',
      })
    );
  }

  function getFilteredMatches() {
    const venueF = document.getElementById('matchVenueFilter').value;
    const resF = document.getElementById('matchResultFilter').value;
    const q = document.getElementById('matchSearchInput').value.trim().toLowerCase();

    const rows = DATA.match_log.filter((m) => {
      if (venueF !== 'ALL' && m.venue !== venueF) return false;
      if (resF !== 'ALL' && m.result !== resF) return false;
      if (q && !m.opponent_name.toLowerCase().includes(q) && !m.opponent_abbr.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const st = sortState.matchLog;
    return sortRows(rows, st.key, st.dir);
  }

  function renderMatchLogTable() {
    const rows = getFilteredMatches();
    document.getElementById('matchLogTitle').textContent = `${DATA.meta.current_season} Match Log`;
    document.getElementById('matchCountNote').textContent =
      `Showing ${rows.length} of ${DATA.match_log.length} matches · Click any row to spotlight`;

    const maxXgd = Math.max(2.5, ...DATA.match_log.map((m) => Math.abs(m.xg_diff)));
    const tbody = document.querySelector('#matchLogTable tbody');
    tbody.innerHTML = rows
      .map((m) => {
        const pct = Math.min(50, (Math.abs(m.xg_diff) / maxXgd) * 50);
        const barStyle =
          m.xg_diff >= 0
            ? `left:50%;width:${pct.toFixed(1)}%;background:${COLORS.pos};`
            : `left:${(50 - pct).toFixed(1)}%;width:${pct.toFixed(1)}%;background:${COLORS.neg};`;
        const isSel = m.match_num === spotlightMatchNum;
        return `
          <tr class="${isSel ? 'row-highlight' : ''}" data-match-num="${m.match_num}">
            <td class="num muted">${m.match_num}</td>
            <td class="mono">${m.date}</td>
            <td class="mono">${m.venue}</td>
            <td>${esc(m.opponent_name)}</td>
            <td class="num">${m.score}</td>
            <td><span class="res-mark res-${m.result}">${m.result}</span></td>
            <td class="num">${m.sdfc_xg.toFixed(2)}</td>
            <td class="num">${m.opp_xg.toFixed(2)}</td>
            <td class="num">
              <span class="xgd-cell">
                <span class="${deltaClass(m.xg_diff)}">${fmtSigned(m.xg_diff, 2)}</span>
                <span class="xgd-bar-track"><span class="xgd-bar-center"></span><span class="xgd-bar-fill" style="${barStyle}"></span></span>
              </span>
            </td>
            <td class="num">${m.xpoints.toFixed(2)}</td>
            <td class="num">${m.travel_miles > 0 ? fmtInt(m.travel_miles) : '0'}</td>
            <td class="num ${m.short_rest ? 'neg-text' : ''}">${m.days_rest ?? '—'}</td>
            <td>${esc(m.surface)}</td>
            <td class="num ${m.high_altitude ? 'neg-text' : ''}">${fmtInt(m.elevation_m)}m</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('tr[data-match-num]').forEach((tr) => {
      tr.addEventListener('click', () => {
        selectMatchSpotlight(Number(tr.dataset.matchNum));
      });
    });
  }

  /* ======================================================
     TAB 3: TRAVEL & CONDITIONS
     ====================================================== */

  function renderTravelTab() {
    const tr = DATA.travel;
    const sum = tr.summary;
    const byName = Object.fromEntries(tr.splits.map((s) => [s.split, s]));

    document.getElementById('travelStatStrip').innerHTML = `
      <div class="stat-tile">
        <div class="stat-label">Total Miles</div>
        <div class="stat-value">${fmtInt(sum.total_travel_miles)} mi</div>
        <div class="stat-sub">${(sum.total_travel_miles / 24901).toFixed(1)}× Earth circumference</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Road Trips</div>
        <div class="stat-value">${sum.away_matches}</div>
        <div class="stat-sub">Avg stress ${sum.avg_stress_index}/100</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">TZ Hops</div>
        <div class="stat-value">${sum.total_tz_hops}</div>
        <div class="stat-sub">${sum.turf_matches} turf · ${sum.high_altitude_matches} altitude</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Avg Trip</div>
        <div class="stat-value">${fmtInt(sum.avg_away_distance_miles)} mi</div>
        <div class="stat-sub">One-way from San Diego</div>
      </div>
    `;

    const pairs = [
      { title: 'Home vs. Away', a: byName['Home (Snapdragon)'], b: byName['Away'] },
      { title: 'Grass vs. Turf', a: byName['Natural Grass'], b: byName['Artificial Turf'] },
      { title: 'Sea Level vs. Altitude (>1,000m)', a: byName['Sea Level / Normal (<=1,000m)'], b: byName['High Altitude (>1,000m)'] },
      { title: 'Normal vs. Short Rest (<=4d)', a: byName['Normal Rest (>4 days)'], b: byName['Short Rest (<=4 days)'] },
    ];

    document.getElementById('travelSplitCards').innerHTML = pairs
      .filter((p) => p.a && p.b)
      .map(({ title, a, b }) => {
        const renderRow = (s, isLower) => {
          const pct = Math.min(100, (s.ppg / 2.2) * 100);
          const barCls = s.ppg < 0.6 ? 'warn' : isLower ? 'muted-bar' : '';
          return `
            <div class="split-row">
              <div class="split-row-top">
                <span class="split-name">${esc(s.split)}</span>
                <span class="split-stats"><strong>${s.ppg.toFixed(2)} PPG</strong> &middot; ${s.w}-${s.d}-${s.l} &middot; <span class="${deltaClass(s.xgd_per_game)}">${fmtSigned(s.xgd_per_game, 2)} xGD/G</span></span>
              </div>
              <div class="split-bar-bg">
                <div class="split-bar-fill ${barCls}" style="width:${Math.max(3, pct).toFixed(1)}%"></div>
              </div>
            </div>
          `;
        };
        return `
          <div class="split-card">
            <h4 class="split-card-title">${esc(title)}</h4>
            ${renderRow(a, a.ppg < b.ppg)}
            ${renderRow(b, b.ppg < a.ppg)}
          </div>
        `;
      })
      .join('');

    document.getElementById('roadTripsTitle').textContent =
      `${DATA.meta.current_season} Road-Trip Ledger (${sum.away_matches} Away)`;
    renderRoadTripsTable();
  }

  function renderRoadTripsTable() {
    const st = sortState.roadTrips;
    const rows = sortRows(DATA.travel.road_trips, st.key, st.dir);
    const tbody = document.querySelector('#roadTripsTable tbody');
    tbody.innerHTML = rows
      .map(
        (t) => `
        <tr>
          <td class="num muted">${t.match_num}</td>
          <td class="mono">${t.date}</td>
          <td>${esc(t.opponent_name)}</td>
          <td class="muted">${esc(t.stadium)} &middot; ${esc(t.city)}</td>
          <td class="num">${t.score}</td>
          <td><span class="res-mark res-${t.result}">${t.result}</span></td>
          <td class="num ${deltaClass(t.xg_diff)}">${fmtSigned(t.xg_diff, 2)}</td>
          <td class="num">${fmtInt(t.distance_from_sd_miles)}</td>
          <td class="num">${fmtInt(t.travel_from_prev_miles)}</td>
          <td class="num">${t.tz_hops}</td>
          <td class="num ${t.high_altitude ? 'neg-text' : ''}">${fmtInt(t.elevation_m)}m</td>
          <td>${esc(t.surface)}</td>
          <td class="num ${t.short_rest ? 'neg-text' : ''}">${t.days_rest ?? '—'}</td>
          <td class="num"><strong>${t.stress_index}</strong></td>
        </tr>`
      )
      .join('');
  }

  /* ======================================================
     TAB 4: PAYROLL & VALUE (g+)
     ====================================================== */

  function renderPayrollTab() {
    const pr = DATA.payroll_gplus;
    const sum = pr.summary;
    const currYr = DATA.meta.current_season;

    const fallbackNote = sum.salary_fallback ? ` (${sum.salary_season} salaries)` : '';
    document.getElementById('payrollStatStrip').innerHTML = `
      <div class="stat-tile">
        <div class="stat-label">Total Payroll</div>
        <div class="stat-value">${fmtUsdCompact(sum.total_guaranteed_comp_usd)}</div>
        <div class="stat-sub">${sum.players_with_salary} players · Med ${fmtUsdCompact(sum.median_guaranteed_comp_usd)}${fallbackNote}</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Top Earner</div>
        <div class="stat-value">${fmtUsdCompact(sum.top_earner?.guaranteed_comp_usd)}</div>
        <div class="stat-sub">${esc(sum.top_earner?.name ?? '—')}</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">
          Top g+
          <button type="button" class="help-tip inline" data-metric="gplus" aria-label="Explain g+">?</button>
        </div>
        <div class="stat-value ${deltaClass(sum.top_gplus_player?.gplus_above_avg)}">${fmtSigned(sum.top_gplus_player?.gplus_above_avg, 2)}</div>
        <div class="stat-sub">${esc(sum.top_gplus_player?.name ?? '—')} (${fmtInt(sum.top_gplus_player?.minutes_played)} min)</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Best Value / $100k</div>
        <div class="stat-value pos-text">${fmtSigned(sum.best_value_player?.gplus_per_100k, 2)}</div>
        <div class="stat-sub">${esc(sum.best_value_player?.name ?? '—')} (${fmtUsdCompact(sum.best_value_player?.guaranteed_comp_usd)})</div>
      </div>
    `;

    document.getElementById('payrollTableTitle').textContent = `${currYr} Squad Payroll & g+ Efficiency`;
    document.getElementById('payrollNote').textContent =
      `MLSPA ${sum.mlspa_release}${fallbackNote} (${sum.players_with_salary} salaries) × ASA ${currYr} g+ (${sum.matched_players} matched)`;

    renderPayrollScatter();
    renderPayrollTable();
  }

  function renderPayrollScatter() {
    const pr = DATA.payroll_gplus;
    const pts = pr.players.filter(
      (p) => p.guaranteed_comp_usd && p.guaranteed_comp_usd > 0 && p.gplus_above_avg !== null
    );
    const svg = document.getElementById('payrollScatterSvg');
    const tooltip = document.getElementById('scatterTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    if (!pts.length) {
      svg.appendChild(
        svgEl('text', { x: 460, y: 180, 'text-anchor': 'middle', fill: COLORS.slate, 'font-size': 13 }, 'No matched salary + g+ data yet for this season.')
      );
      return;
    }

    const W = 920;
    const H = 365;
    const pad = { top: 24, right: 28, bottom: 42, left: 54 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const minSal = 70_000;
    const maxSal = Math.max(4_500_000, ...pts.map((p) => p.guaranteed_comp_usd * 1.18));
    const logMin = Math.log10(minSal);
    const logMax = Math.log10(maxSal);

    const maxG = Math.max(2.5, Math.ceil((Math.max(...pts.map((p) => p.gplus_above_avg)) + 0.35) * 2) / 2);
    const minG = Math.min(-1.5, Math.floor((Math.min(...pts.map((p) => p.gplus_above_avg)) - 0.35) * 2) / 2);

    const xScale = (sal) => pad.left + ((Math.log10(sal) - logMin) / (logMax - logMin)) * cw;
    const yScale = (g) => pad.top + ((maxG - g) / (maxG - minG)) * ch;

    const medSal = pr.summary.median_guaranteed_comp_usd || 400_000;
    const mx = xScale(Math.max(minSal, Math.min(maxSal, medSal)));
    const yZero = yScale(0);

    // 4 Quadrant Tints
    svg.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: mx - pad.left, height: yZero - pad.top, fill: 'rgba(21,128,61,0.05)' }));
    svg.appendChild(svgEl('rect', { x: mx, y: pad.top, width: W - pad.right - mx, height: yZero - pad.top, fill: 'rgba(0,58,93,0.04)' }));
    svg.appendChild(svgEl('rect', { x: mx, y: yZero, width: W - pad.right - mx, height: pad.top + ch - yZero, fill: 'rgba(185,28,28,0.045)' }));
    svg.appendChild(svgEl('rect', { x: pad.left, y: yZero, width: mx - pad.left, height: pad.top + ch - yZero, fill: 'rgba(100,116,139,0.03)' }));

    for (let g = Math.ceil(minG); g <= Math.floor(maxG); g += 0.5) {
      if (Math.abs(g * 2 - Math.round(g * 2)) > 0.01) continue;
      if (Math.abs(g % 1) > 0.01 && maxG - minG > 3.5) continue;
      const y = yScale(g);
      const isZero = Math.abs(g) < 0.001;
      svg.appendChild(
        svgEl('line', {
          x1: pad.left, x2: W - pad.right, y1: y, y2: y,
          stroke: isZero ? COLORS.slate : COLORS.grid,
          'stroke-width': isZero ? 1.3 : 1,
          'stroke-dasharray': isZero ? '4,3' : '',
        })
      );
      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8, y: y + 4, 'text-anchor': 'end', fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5,
        }, isZero ? '0.0' : fmtSigned(g, 1))
      );
    }

    [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 4_000_000, 8_000_000].forEach((sal) => {
      if (sal < minSal || sal > maxSal) return;
      const x = xScale(sal);
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: pad.top, y2: pad.top + ch, stroke: COLORS.grid }));
      svg.appendChild(
        svgEl('text', {
          x, y: pad.top + ch + 18, 'text-anchor': 'middle', fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5,
        }, fmtUsdCompact(sal))
      );
    });

    svg.appendChild(
      svgEl('line', {
        x1: mx, x2: mx, y1: pad.top, y2: pad.top + ch,
        stroke: COLORS.steel, 'stroke-width': 1.2, 'stroke-dasharray': '4,3',
      })
    );
    svg.appendChild(
      svgEl('text', {
        x: mx, y: pad.top - 7, 'text-anchor': 'middle', fill: COLORS.slate,
        'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10, 'font-weight': 700,
      }, `Median ${fmtUsdCompact(medSal)}`)
    );

    // Quadrant Labels
    svg.appendChild(svgEl('text', { x: pad.left + 10, y: pad.top + 16, fill: COLORS.pos, 'font-size': 10.5, 'font-weight': 800, 'letter-spacing': '0.05em' }, 'BARGAIN GEMS'));
    svg.appendChild(svgEl('text', { x: W - pad.right - 10, y: pad.top + 16, 'text-anchor': 'end', fill: COLORS.azul, 'font-size': 10.5, 'font-weight': 800, 'letter-spacing': '0.05em' }, 'STAR PRODUCERS'));
    svg.appendChild(svgEl('text', { x: W - pad.right - 10, y: pad.top + ch - 10, 'text-anchor': 'end', fill: COLORS.neg, 'font-size': 10.5, 'font-weight': 800, 'letter-spacing': '0.05em' }, 'UNDERPERFORMING SPEND'));
    svg.appendChild(svgEl('text', { x: pad.left + 10, y: pad.top + ch - 10, fill: COLORS.slate, 'font-size': 10.5, 'font-weight': 800, 'letter-spacing': '0.05em' }, 'DEPTH'));

    svg.appendChild(
      svgEl('text', {
        x: pad.left + cw / 2, y: H - 6, 'text-anchor': 'middle', fill: COLORS.slate,
        'font-size': 11, 'font-weight': 600,
      }, `${pr.summary.salary_season} Guaranteed Compensation (USD, log scale)`)
    );

    const byGplus = [...pts].sort((a, b) => b.gplus_above_avg - a.gplus_above_avg);
    const byComp = [...pts].sort((a, b) => b.guaranteed_comp_usd - a.guaranteed_comp_usd);
    const labelIds = new Set([
      ...byGplus.slice(0, 4).map((p) => p.player_id),
      ...byGplus.slice(-2).map((p) => p.player_id),
      ...byComp.slice(0, 4).map((p) => p.player_id),
    ]);

    const maxMin = Math.max(1, ...pts.map((p) => p.minutes_played));
    pts.forEach((p) => {
      const cx = xScale(p.guaranteed_comp_usd);
      const cy = yScale(p.gplus_above_avg);
      const r = 4.5 + Math.sqrt(p.minutes_played / maxMin) * 5.5;
      const fill = p.gplus_above_avg >= 0 ? COLORS.pos : COLORS.neg;

      const circle = svgEl('circle', {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: r.toFixed(1),
        fill,
        'fill-opacity': 0.82,
        stroke: '#FFFFFF',
        'stroke-width': 1.5,
        cursor: 'pointer',
      });

      circle.addEventListener('mousemove', (e) => {
        tooltip.innerHTML = `
          <div class="tt-title">${esc(p.player_name)} (${esc(p.general_position)})</div>
          <div class="tt-mono">Guaranteed: ${fmtUsd(p.guaranteed_comp_usd)} &middot; Min: ${fmtInt(p.minutes_played)}</div>
          <div class="tt-mono">g+: ${fmtSigned(p.gplus_above_avg, 3)} &middot; g+/$100k: ${fmtSigned(p.gplus_per_100k, 3)}</div>
        `;
        positionTooltip(tooltip, wrap, e.clientX, e.clientY);
      });
      circle.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
      svg.appendChild(circle);

      if (labelIds.has(p.player_id)) {
        const lastName = p.player_name.split(' ').slice(-1)[0];
        const anchorRight = cx > W - pad.right - 95;
        svg.appendChild(
          svgEl('text', {
            x: (anchorRight ? cx - r - 4 : cx + r + 4).toFixed(1),
            y: (cy + 3.5).toFixed(1),
            'text-anchor': anchorRight ? 'end' : 'start',
            fill: COLORS.ink,
            'font-size': 11,
            'font-weight': 600,
            'pointer-events': 'none',
          }, lastName)
        );
      }
    });
  }

  function topActionLabel(actions) {
    const entries = Object.entries(actions || {});
    if (!entries.length) return '—';
    entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const [name, val] = entries[0];
    return `${name} (${fmtSigned(val, 2)})`;
  }

  function getFilteredPayroll() {
    const mode = document.getElementById('payrollFilter').value;
    const q = document.getElementById('payrollSearch').value.trim().toLowerCase();

    const rows = DATA.payroll_gplus.players.filter((p) => {
      if (mode === 'MATCHED' && (p.guaranteed_comp_usd === null || p.gplus_above_avg === null)) return false;
      if (mode === 'GPLUS' && p.gplus_above_avg === null) return false;
      if (q && !p.player_name.toLowerCase().includes(q) && !p.general_position.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const st = sortState.payroll;
    return sortRows(rows, st.key, st.dir);
  }

  function renderPayrollTable() {
    const rows = getFilteredPayroll();
    const tbody = document.querySelector('#payrollTable tbody');
    tbody.innerHTML = rows
      .map(
        (p) => `
        <tr>
          <td><strong>${esc(p.player_name)}</strong></td>
          <td class="mono muted">${esc(p.general_position)}</td>
          <td class="num">${p.minutes_played ? fmtInt(p.minutes_played) : '—'}</td>
          <td class="num">${fmtUsd(p.base_salary_usd)}</td>
          <td class="num">${fmtUsd(p.guaranteed_comp_usd)}</td>
          <td class="num ${deltaClass(p.gplus_above_avg)}">${fmtSigned(p.gplus_above_avg, 3)}</td>
          <td class="num ${deltaClass(p.gplus_per_96)}">${fmtSigned(p.gplus_per_96, 3)}</td>
          <td class="num ${deltaClass(p.gplus_per_100k)}">${fmtSigned(p.gplus_per_100k, 3)}</td>
          <td class="mono muted">${esc(topActionLabel(p.actions))}</td>
        </tr>`
      )
      .join('');
  }

  /* ======================================================
     META, CONTROLS & BOOT
     ====================================================== */

  function renderMeta() {
    const m = DATA.meta;
    const currYr = m.current_season;
    document.title = `San Diego FC — ${currYr} Matchday Pulse & Analytics`;
    document.getElementById('mastheadSubtitle').textContent =
      `MLS Matchday Pulse & Analytics · ${currYr} Season`;
    document.getElementById('metaLatestMatch').textContent = m.last_match_date || '—';
    document.getElementById('metaSourcePill').textContent =
      m.data_mode === 'offline_cache' ? 'Cached ASA Data' : 'Live ASA API';
    document.getElementById('footerSource').textContent = m.data_source;
    document.getElementById('footerSeasons').textContent = (m.available_seasons || []).join(', ');
    document.getElementById('footerMlspa').textContent = m.mlspa_release || '—';
    document.getElementById('footerBuilt').textContent = m.generated_at_utc || '—';
  }

  function wireControls() {
    document.getElementById('resetSpotlightBtn').addEventListener('click', () => {
      if (DATA && DATA.latest_match) {
        selectMatchSpotlight(DATA.latest_match.match_num);
      }
    });

    ['matchVenueFilter', 'matchResultFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('change', renderMatchLogTable);
    });
    document.getElementById('matchSearchInput').addEventListener('input', renderMatchLogTable);

    document.getElementById('payrollFilter').addEventListener('change', renderPayrollTable);
    document.getElementById('payrollSearch').addEventListener('input', renderPayrollTable);

    const toggleBtn = document.getElementById('toggleRoadTripsBtn');
    const tripsWrap = document.getElementById('roadTripsTableWrap');
    toggleBtn.addEventListener('click', () => {
      const collapsed = tripsWrap.classList.toggle('hidden');
      toggleBtn.textContent = collapsed ? 'Expand Table' : 'Collapse Table';
      toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    });

    document.getElementById('downloadMatchesCsv').addEventListener('click', () => {
      if (!DATA) return;
      const rows = getFilteredMatches();
      downloadCsv(
        `sdfc_${DATA.meta.current_season}_match_log.csv`,
        ['Match', 'Date', 'Venue', 'Opponent', 'Score', 'Result', 'xGF', 'xGA', 'xGD', 'xPts', 'Travel_Miles', 'Days_Rest', 'Surface', 'Elevation_m'],
        rows.map((m) => [
          m.match_num, m.date, m.venue, m.opponent_name, m.score, m.result,
          m.sdfc_xg, m.opp_xg, m.xg_diff, m.xpoints, m.travel_miles, m.days_rest ?? '', m.surface, m.elevation_m,
        ])
      );
    });

    document.getElementById('downloadTripsCsv').addEventListener('click', () => {
      if (!DATA) return;
      const st = sortState.roadTrips;
      const rows = sortRows(DATA.travel.road_trips, st.key, st.dir);
      downloadCsv(
        `sdfc_${DATA.meta.current_season}_road_trips.csv`,
        ['Match', 'Date', 'Opponent', 'Stadium', 'City', 'Score', 'Result', 'xGD', 'From_SD_Miles', 'Prev_Leg_Miles', 'TZ_Hops', 'Elevation_m', 'Surface', 'Days_Rest', 'Stress_Index'],
        rows.map((t) => [
          t.match_num, t.date, t.opponent_name, t.stadium, t.city, t.score, t.result, t.xg_diff,
          t.distance_from_sd_miles, t.travel_from_prev_miles, t.tz_hops, t.elevation_m, t.surface, t.days_rest ?? '', t.stress_index,
        ])
      );
    });

    document.getElementById('downloadPayrollCsv').addEventListener('click', () => {
      if (!DATA) return;
      const rows = getFilteredPayroll();
      downloadCsv(
        `sdfc_${DATA.meta.current_season}_payroll_gplus.csv`,
        ['Player', 'Position', 'Minutes', 'Base_Salary_USD', 'Guaranteed_Comp_USD', 'gPlus_Above_Avg', 'gPlus_Per_96', 'gPlus_Per_100k', 'Top_Action'],
        rows.map((p) => [
          p.player_name, p.general_position, p.minutes_played, p.base_salary_usd ?? '',
          p.guaranteed_comp_usd ?? '', p.gplus_above_avg ?? '', p.gplus_per_96 ?? '',
          p.gplus_per_100k ?? '', topActionLabel(p.actions),
        ])
      );
    });

    wireSortableTable('matchLogTable', 'matchLog', renderMatchLogTable);
    wireSortableTable('roadTripsTable', 'roadTrips', renderRoadTripsTable);
    wireSortableTable('payrollTable', 'payroll', renderPayrollTable);
  }

  async function boot() {
    initTabs();
    initMetricPopovers();
    wireControls();
    try {
      const resp = await fetch(DATA_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${DATA_URL}`);
      DATA = await resp.json();
      activeCumSeason = String(DATA.meta.current_season);
      spotlightMatchNum = DATA.latest_match ? DATA.latest_match.match_num : null;

      renderMeta();
      renderSpotlight(DATA.latest_match);
      renderMomentumChips();
      renderSeasonGauge();
      renderSeasonToggle();
      renderCumulativeChart();
      renderExpansionBenchmark();
      renderSeasonLedger();
      renderSeasonExtremes();
      renderMatchXgdChart();
      renderMatchLogTable();
      renderTravelTab();
      renderPayrollTab();
    } catch (err) {
      const banner = document.getElementById('errorBanner');
      banner.textContent = `Unable to load dashboard dataset (${err.message}). Run pipeline/build_site_data.py to generate docs/data/sdfc_dashboard.json.`;
      banner.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
