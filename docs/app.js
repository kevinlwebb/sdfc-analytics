/* San Diego FC — Editorial Data Ledger Client */

(function () {
  'use strict';

  const DATA_URL = 'data/sdfc_dashboard.json';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const COLORS = {
    ink: '#0B1520',
    slate: '#5A6778',
    grid: '#E6EBF0',
    axis: '#C3CCD6',
    azul: '#003A5D',
    steel: '#8A99A8',
    pos: '#176B45',
    neg: '#B83232',
  };

  let DATA = null;
  let activeCumSeason = '2026';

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

  /* ---------- Tab 1: Season Overview ---------- */

  function renderOverview() {
    const s25 = DATA.seasons['2025'];
    const s26 = DATA.seasons['2026'];
    const yoy = DATA.seasons.yoy_delta;

    document.getElementById('overviewKpis').innerHTML = `
      <div class="kpi-cell">
        <div class="kpi-label">2026 Record</div>
        <div class="kpi-value">${s26.wins}-${s26.draws}-${s26.losses}</div>
        <div class="kpi-sub"><span class="mono">${s26.points}</span> pts &middot; <span class="mono">${s26.ppg.toFixed(2)}</span> PPG (${s26.games_played} GP)</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">2026 Points vs. xPts</div>
        <div class="kpi-value">${s26.points} <span style="font-size:14px;color:#5A6778;font-weight:500">/ ${s26.xpoints.toFixed(1)}</span></div>
        <div class="kpi-sub"><span class="mono ${deltaClass(s26.points_minus_xpoints)}">${fmtSigned(s26.points_minus_xpoints, 1)}</span> pts vs. expected</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">2026 GD vs. xGD</div>
        <div class="kpi-value">${fmtSignedInt(s26.goal_diff)} <span style="font-size:14px;color:#5A6778;font-weight:500">/ ${fmtSigned(s26.xg_diff, 2)}</span></div>
        <div class="kpi-sub">GF <span class="mono">${s26.goals_for}</span> (${s26.xg_for.toFixed(1)} xG) &middot; GA <span class="mono">${s26.goals_against}</span> (${s26.xg_against.toFixed(1)} xGA)</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">YoY Delta (2025 &rarr; 2026)</div>
        <div class="kpi-value ${deltaClass(yoy.points)}">${fmtSignedInt(yoy.points)} pts</div>
        <div class="kpi-sub">xPts <span class="mono ${deltaClass(yoy.xpoints)}">${fmtSigned(yoy.xpoints, 1)}</span> &middot; xGD <span class="mono ${deltaClass(yoy.xg_diff)}">${fmtSigned(yoy.xg_diff, 2)}</span></div>
      </div>
    `;

    // Season summary table
    const tbody = document.querySelector('#seasonSummaryTable tbody');
    tbody.innerHTML = [
      { label: '2026 Regular Season', s: s26, cls: 'row-highlight' },
      { label: '2025 Regular Season (Debut)', s: s25, cls: '' },
    ]
      .map(
        ({ label, s, cls }) => `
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
        </tr>`
      )
      .join('') +
      `
        <tr class="row-delta">
          <td>YoY Delta (2026 &minus; 2025)</td>
          <td class="num muted">0</td>
          <td class="num muted">—</td>
          <td class="num ${deltaClass(yoy.points)}">${fmtSignedInt(yoy.points)}</td>
          <td class="num ${deltaClass(yoy.xpoints)}">${fmtSigned(yoy.xpoints, 1)}</td>
          <td class="num muted">—</td>
          <td class="num ${deltaClass(yoy.ppg)}">${fmtSigned(yoy.ppg, 2)}</td>
          <td class="num ${deltaClass(yoy.goals_for)}">${fmtSignedInt(yoy.goals_for)}</td>
          <td class="num ${deltaClass(-yoy.goals_against)}">${fmtSignedInt(yoy.goals_against)}</td>
          <td class="num ${deltaClass(yoy.goal_diff)}">${fmtSignedInt(yoy.goal_diff)}</td>
          <td class="num ${deltaClass(yoy.xg_for)}">${fmtSigned(yoy.xg_for, 2)}</td>
          <td class="num ${deltaClass(-yoy.xg_against)}">${fmtSigned(yoy.xg_against, 2)}</td>
          <td class="num ${deltaClass(yoy.xg_diff)}">${fmtSigned(yoy.xg_diff, 2)}</td>
        </tr>
      `;

    renderCumulativeChart();
    renderExpansionBenchmark();
  }

  function renderCumulativeChart() {
    const seasonObj = DATA.seasons[activeCumSeason];
    const ptsSeries = seasonObj.cumulative;
    const svg = document.getElementById('cumPointsSvg');
    const tooltip = document.getElementById('cumTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    document.getElementById('cumLegend').innerHTML = `
      <span class="legend-item"><span class="swatch-line primary"></span>Actual Cumulative Points (${seasonObj.points})</span>
      <span class="legend-item"><span class="swatch-line secondary"></span>Cumulative Expected Points (${seasonObj.xpoints.toFixed(1)})</span>
      <span class="legend-item muted">Net Gap: <strong class="mono ${deltaClass(seasonObj.points_minus_xpoints)}">${fmtSigned(seasonObj.points_minus_xpoints, 1)} pts</strong></span>
    `;

    const W = 920;
    const H = 310;
    const pad = { top: 18, right: 64, bottom: 36, left: 46 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const maxVal = Math.max(
      70,
      Math.ceil(Math.max(...ptsSeries.map((d) => Math.max(d.cum_points, d.cum_xpoints))) / 10) * 10
    );
    const n = ptsSeries.length;
    const xScale = (md) => pad.left + ((md - 1) / Math.max(1, n - 1)) * cw;
    const yScale = (val) => pad.top + ch - (val / maxVal) * ch;

    // Horizontal gridlines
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

    // X-axis matchday ticks
    [1, 5, 10, 15, 20, 25, 30, n].forEach((md) => {
      if (md > n) return;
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

    // Shaded delta polygon between actual & xPoints
    const topPts = ptsSeries.map((d) => `${xScale(d.matchday).toFixed(1)},${yScale(d.cum_points).toFixed(1)}`);
    const botPts = [...ptsSeries].reverse().map((d) => `${xScale(d.matchday).toFixed(1)},${yScale(d.cum_xpoints).toFixed(1)}`);
    const fillCol = seasonObj.points_minus_xpoints >= 0 ? 'rgba(23,107,69,0.08)' : 'rgba(184,50,50,0.08)';
    svg.appendChild(svgEl('polygon', { points: [...topPts, ...botPts].join(' '), fill: fillCol }));

    // xPoints dashed line
    const xptsPath = ptsSeries
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${xScale(d.matchday).toFixed(1)},${yScale(d.cum_xpoints).toFixed(1)}`)
      .join(' ');
    svg.appendChild(
      svgEl('path', {
        d: xptsPath,
        fill: 'none',
        stroke: COLORS.steel,
        'stroke-width': 2,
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
        'stroke-width': 2.4,
      })
    );

    // End labels
    const last = ptsSeries[ptsSeries.length - 1];
    const lastX = xScale(last.matchday) + 6;
    const yActual = yScale(last.cum_points);
    const yExp = yScale(last.cum_xpoints);
    const minGap = 13;
    let yActualLbl = yActual + 4;
    let yExpLbl = yExp + 4;
    if (Math.abs(yActualLbl - yExpLbl) < minGap) {
      if (yActualLbl <= yExpLbl) {
        yActualLbl -= 5;
        yExpLbl += 6;
      } else {
        yActualLbl += 6;
        yExpLbl -= 5;
      }
    }
    svg.appendChild(
      svgEl('text', { x: lastX, y: yActualLbl, fill: COLORS.azul, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 11.5, 'font-weight': 700 }, `${last.cum_points} Pts`)
    );
    svg.appendChild(
      svgEl('text', { x: lastX, y: yExpLbl, fill: COLORS.slate, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 11 }, `${last.cum_xpoints.toFixed(1)} xPts`)
    );

    // Interactive hover markers
    const hoverLine = svgEl('line', {
      x1: 0, x2: 0, y1: pad.top, y2: pad.top + ch,
      stroke: COLORS.axis, 'stroke-width': 1, 'stroke-dasharray': '2,2', visibility: 'hidden',
    });
    const dotActual = svgEl('circle', { r: 4, fill: COLORS.azul, stroke: '#fff', 'stroke-width': 1.5, visibility: 'hidden' });
    const dotExp = svgEl('circle', { r: 3.5, fill: COLORS.steel, stroke: '#fff', 'stroke-width': 1.5, visibility: 'hidden' });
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
        <div class="tt-mono">Result: ${d.result} ${d.score} &middot; Match xGD: ${fmtSigned(d.xg_diff, 2)}</div>
        <div class="tt-mono">Cum Pts: ${d.cum_points} &middot; Cum xPts: ${d.cum_xpoints.toFixed(1)} (${fmtSigned(diff, 1)})</div>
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

    // Table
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

    // Horizontal bar/dot chart
    const svg = document.getElementById('expansionSvg');
    svg.innerHTML = '';
    const W = 460;
    const H = 270;
    const pad = { top: 22, right: 44, bottom: 30, left: 92 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;
    const maxPts = 70;
    const xScale = (v) => pad.left + (v / maxPts) * cw;
    const rowH = ch / clubs.length;

    [0, 20, 40, 60].forEach((v) => {
      const x = xScale(v);
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: pad.top, y2: pad.top + ch, stroke: COLORS.grid }));
      svg.appendChild(
        svgEl('text', { x, y: pad.top + ch + 16, 'text-anchor': 'middle', fill: COLORS.slate, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10.5 }, String(v))
      );
    });

    // Historical average dashed vertical rule
    const avgX = xScale(eb.historical_avg_points);
    svg.appendChild(
      svgEl('line', {
        x1: avgX, x2: avgX, y1: pad.top - 4, y2: pad.top + ch,
        stroke: COLORS.slate, 'stroke-width': 1.2, 'stroke-dasharray': '4,3',
      })
    );
    svg.appendChild(
      svgEl('text', {
        x: avgX, y: pad.top - 8, 'text-anchor': 'middle',
        fill: COLORS.slate, 'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10,
      }, `Hist Avg ${eb.historical_avg_points}`)
    );

    clubs.forEach((c, i) => {
      const cy = pad.top + i * rowH + rowH / 2;
      const barW = Math.max(2, xScale(c.points) - pad.left);
      const fill = c.is_sdfc ? (c.season === 2025 ? COLORS.azul : '#3D6B8E') : '#B8C4D0';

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
        svgEl('rect', {
          x: pad.left,
          y: cy - 7,
          width: barW,
          height: 14,
          rx: 1.5,
          fill,
        })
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

  /* ---------- Tab 2: Match Log & xG ---------- */

  function renderMatchXgdChart() {
    const matches = DATA.match_log_2026;
    const svg = document.getElementById('matchXgdSvg');
    const tooltip = document.getElementById('matchTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    const W = 920;
    const H = 250;
    const pad = { top: 16, right: 20, bottom: 32, left: 46 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const maxAbs = Math.max(
      2.5,
      Math.ceil(Math.max(...matches.map((m) => Math.abs(m.xg_diff))) * 2) / 2
    );
    const n = matches.length;
    const slotW = cw / n;
    const barW = Math.max(6, slotW * 0.62);
    const xCenter = (i) => pad.left + i * slotW + slotW / 2;
    const yScale = (v) => pad.top + ((maxAbs - v) / (2 * maxAbs)) * ch;
    const yZero = yScale(0);

    // Gridlines
    for (let v = -Math.floor(maxAbs); v <= Math.floor(maxAbs); v += 1) {
      const y = yScale(v);
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          x2: W - pad.right,
          y1: y,
          y2: y,
          stroke: v === 0 ? COLORS.axis : COLORS.grid,
          'stroke-width': v === 0 ? 1.2 : 1,
        })
      );
      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8,
          y: y + 4,
          'text-anchor': 'end',
          fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 10.5,
        }, v === 0 ? '0.0' : fmtSigned(v, 1))
      );
    }

    // Bars
    matches.forEach((m, i) => {
      const cx = xCenter(i);
      const yVal = yScale(m.xg_diff);
      const yTop = Math.min(yZero, yVal);
      const h = Math.max(1.5, Math.abs(yVal - yZero));
      const rect = svgEl('rect', {
        x: cx - barW / 2,
        y: yTop,
        width: barW,
        height: h,
        fill: m.xg_diff >= 0 ? 'rgba(23,107,69,0.72)' : 'rgba(184,50,50,0.72)',
        rx: 1,
        cursor: 'pointer',
      });
      rect.addEventListener('mousemove', (e) => {
        tooltip.innerHTML = `
          <div class="tt-title">M${m.match_num} &middot; ${m.date} (${m.venue} vs ${esc(m.opponent_name)})</div>
          <div class="tt-mono">Score: ${m.result} ${m.score} &middot; xG: ${m.sdfc_xg.toFixed(2)} – ${m.opp_xg.toFixed(2)}</div>
          <div class="tt-mono">xGD: ${fmtSigned(m.xg_diff, 2)} &middot; 5-Match Rolling: ${fmtSigned(m.rolling_5_xgd, 2)}</div>
        `;
        positionTooltip(tooltip, wrap, e.clientX, e.clientY);
      });
      rect.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
      svg.appendChild(rect);

      if (m.match_num === 1 || m.match_num % 5 === 0 || m.match_num === n) {
        svg.appendChild(
          svgEl('text', {
            x: cx,
            y: pad.top + ch + 18,
            'text-anchor': 'middle',
            fill: COLORS.slate,
            'font-family': 'ui-monospace, Menlo, monospace',
            'font-size': 10.5,
          }, `M${m.match_num}`)
        );
      }
    });

    // 5-match rolling xGD line
    const linePath = matches
      .map((m, i) => `${i === 0 ? 'M' : 'L'}${xCenter(i).toFixed(1)},${yScale(m.rolling_5_xgd).toFixed(1)}`)
      .join(' ');
    svg.appendChild(
      svgEl('path', {
        d: linePath,
        fill: 'none',
        stroke: COLORS.azul,
        'stroke-width': 2.2,
        'pointer-events': 'none',
      })
    );
  }

  function renderMatchLogTable() {
    const venueF = document.getElementById('matchVenueFilter').value;
    const resF = document.getElementById('matchResultFilter').value;
    const q = document.getElementById('matchSearchInput').value.trim().toLowerCase();

    let rows = DATA.match_log_2026.filter((m) => {
      if (venueF !== 'ALL' && m.venue !== venueF) return false;
      if (resF !== 'ALL' && m.result !== resF) return false;
      if (q && !m.opponent_name.toLowerCase().includes(q) && !m.opponent_abbr.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const st = sortState.matchLog;
    rows = sortRows(rows, st.key, st.dir);

    document.getElementById('matchCountNote').textContent = `Showing ${rows.length} of ${DATA.match_log_2026.length} regular-season matches`;

    const maxXgd = Math.max(2.5, ...DATA.match_log_2026.map((m) => Math.abs(m.xg_diff)));
    const tbody = document.querySelector('#matchLogTable tbody');
    tbody.innerHTML = rows
      .map((m) => {
        const pct = Math.min(50, (Math.abs(m.xg_diff) / maxXgd) * 50);
        const barStyle =
          m.xg_diff >= 0
            ? `left:50%;width:${pct.toFixed(1)}%;background:${COLORS.pos};`
            : `left:${(50 - pct).toFixed(1)}%;width:${pct.toFixed(1)}%;background:${COLORS.neg};`;
        return `
          <tr>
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
            <td class="num ${m.high_altitude ? 'neg-text' : ''}">${fmtInt(m.elevation_m)}</td>
          </tr>
        `;
      })
      .join('');
  }

  /* ---------- Tab 3: Travel & Environment ---------- */

  function renderTravelTab() {
    const tr = DATA.travel_2026;
    const sum = tr.summary;

    document.getElementById('travelKpis').innerHTML = `
      <div class="kpi-cell">
        <div class="kpi-label">2026 Total Travel</div>
        <div class="kpi-value">${fmtInt(sum.total_travel_miles)} mi</div>
        <div class="kpi-sub">Chronological leg-to-leg + return to SD</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Away Fixtures</div>
        <div class="kpi-value">${sum.away_matches}</div>
        <div class="kpi-sub">Avg <span class="mono">${fmtInt(sum.avg_away_distance_miles)}</span> mi from San Diego</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Timezone Hops</div>
        <div class="kpi-value">${sum.total_tz_hops}</div>
        <div class="kpi-sub">Avg road stress index <span class="mono">${sum.avg_stress_index}/100</span></div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Environmental Load</div>
        <div class="kpi-value">${sum.turf_matches}T / ${sum.high_altitude_matches}A</div>
        <div class="kpi-sub"><span class="mono">${sum.turf_matches}</span> turf &middot; <span class="mono">${sum.high_altitude_matches}</span> altitude &middot; <span class="mono">${sum.short_rest_matches}</span> short rest</div>
      </div>
    `;

    // Splits table
    const splitsTbody = document.querySelector('#splitsTable tbody');
    splitsTbody.innerHTML = tr.splits
      .map((s) => {
        const ppgPct = Math.min(100, (s.ppg / 3.0) * 100);
        return `
          <tr>
            <td class="muted">${esc(s.category)}</td>
            <td><strong>${esc(s.split)}</strong></td>
            <td class="num">${s.gp}</td>
            <td class="num">${s.w}-${s.d}-${s.l}</td>
            <td class="num">${s.points}</td>
            <td class="num"><strong>${s.ppg.toFixed(2)}</strong></td>
            <td>
              <div class="ppg-bar-track"><div class="ppg-bar-fill" style="width:${ppgPct.toFixed(1)}%"></div></div>
            </td>
            <td class="num">${s.xg_for.toFixed(2)}</td>
            <td class="num">${s.xg_against.toFixed(2)}</td>
            <td class="num ${deltaClass(s.xg_diff)}">${fmtSigned(s.xg_diff, 2)}</td>
            <td class="num ${deltaClass(s.xgd_per_game)}">${fmtSigned(s.xgd_per_game, 2)}</td>
          </tr>
        `;
      })
      .join('');

    renderRoadTripsTable();
  }

  function renderRoadTripsTable() {
    const st = sortState.roadTrips;
    const rows = sortRows(DATA.travel_2026.road_trips, st.key, st.dir);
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
          <td class="num ${t.high_altitude ? 'neg-text' : ''}">${fmtInt(t.elevation_m)}</td>
          <td>${esc(t.surface)}</td>
          <td class="num ${t.short_rest ? 'neg-text' : ''}">${t.days_rest ?? '—'}</td>
          <td class="num"><strong>${t.stress_index}</strong></td>
        </tr>`
      )
      .join('');
  }

  /* ---------- Tab 4: Payroll & Value (g+) ---------- */

  function renderPayrollTab() {
    const pr = DATA.payroll_gplus_2026;
    const sum = pr.summary;

    document.getElementById('payrollKpis').innerHTML = `
      <div class="kpi-cell">
        <div class="kpi-label">2026 Guaranteed Payroll</div>
        <div class="kpi-value">${fmtUsdCompact(sum.total_guaranteed_comp_usd)}</div>
        <div class="kpi-sub"><span class="mono">${fmtUsd(sum.total_guaranteed_comp_usd)}</span> across ${sum.players_with_salary} players</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Median Compensation</div>
        <div class="kpi-value">${fmtUsdCompact(sum.median_guaranteed_comp_usd)}</div>
        <div class="kpi-sub">Top earner: ${esc(sum.top_earner?.name ?? '—')} (<span class="mono">${fmtUsdCompact(sum.top_earner?.guaranteed_comp_usd)}</span>)</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Top g+ Contributor</div>
        <div class="kpi-value ${deltaClass(sum.top_gplus_player?.gplus_above_avg)}">${fmtSigned(sum.top_gplus_player?.gplus_above_avg, 2)}</div>
        <div class="kpi-sub">${esc(sum.top_gplus_player?.name ?? '—')} (<span class="mono">${fmtInt(sum.top_gplus_player?.minutes_played)}</span> min)</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">Best Value (g+ / $100k)</div>
        <div class="kpi-value pos-text">${fmtSigned(sum.best_value_player?.gplus_per_100k, 2)}</div>
        <div class="kpi-sub">${esc(sum.best_value_player?.name ?? '—')} (<span class="mono">${fmtUsdCompact(sum.best_value_player?.guaranteed_comp_usd)}</span> &middot; &ge;500 min)</div>
      </div>
    `;

    document.getElementById('payrollNote').textContent =
      `MLSPA release ${sum.mlspa_release} (${sum.players_with_salary} salaries) joined with ASA 2026 goals-added (${sum.players_with_gplus} players; ${sum.matched_players} matched)`;

    renderPayrollScatter();
    renderPayrollTable();
  }

  function renderPayrollScatter() {
    const pr = DATA.payroll_gplus_2026;
    const pts = pr.players.filter(
      (p) => p.guaranteed_comp_usd && p.guaranteed_comp_usd > 0 && p.gplus_above_avg !== null
    );
    const svg = document.getElementById('payrollScatterSvg');
    const tooltip = document.getElementById('scatterTooltip');
    const wrap = svg.parentElement;
    svg.innerHTML = '';

    const W = 920;
    const H = 340;
    const pad = { top: 20, right: 28, bottom: 42, left: 54 };
    const cw = W - pad.left - pad.right;
    const ch = H - pad.top - pad.bottom;

    const minSal = 70_000;
    const maxSal = Math.max(4_500_000, ...pts.map((p) => p.guaranteed_comp_usd * 1.15));
    const logMin = Math.log10(minSal);
    const logMax = Math.log10(maxSal);

    const maxG = Math.max(2.6, Math.ceil((Math.max(...pts.map((p) => p.gplus_above_avg)) + 0.3) * 2) / 2);
    const minG = Math.min(-1.5, Math.floor((Math.min(...pts.map((p) => p.gplus_above_avg)) - 0.3) * 2) / 2);

    const xScale = (sal) => pad.left + ((Math.log10(sal) - logMin) / (logMax - logMin)) * cw;
    const yScale = (g) => pad.top + ((maxG - g) / (maxG - minG)) * ch;

    // Horizontal gridlines
    for (let g = Math.ceil(minG); g <= Math.floor(maxG); g += 0.5) {
      if (Math.abs(g * 2 - Math.round(g * 2)) > 0.01) continue;
      if (Math.abs(g % 1) > 0.01 && maxG - minG > 3.5) continue;
      const y = yScale(g);
      const isZero = Math.abs(g) < 0.001;
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          x2: W - pad.right,
          y1: y,
          y2: y,
          stroke: isZero ? COLORS.slate : COLORS.grid,
          'stroke-width': isZero ? 1.2 : 1,
          'stroke-dasharray': isZero ? '4,3' : '',
        })
      );
      svg.appendChild(
        svgEl('text', {
          x: pad.left - 8,
          y: y + 4,
          'text-anchor': 'end',
          fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 10.5,
        }, isZero ? '0.0' : fmtSigned(g, 1))
      );
    }

    // X ticks (log scale)
    [100_000, 250_000, 500_000, 1_000_000, 2_000_000, 4_000_000].forEach((sal) => {
      if (sal < minSal || sal > maxSal) return;
      const x = xScale(sal);
      svg.appendChild(svgEl('line', { x1: x, x2: x, y1: pad.top, y2: pad.top + ch, stroke: COLORS.grid }));
      svg.appendChild(
        svgEl('text', {
          x,
          y: pad.top + ch + 18,
          'text-anchor': 'middle',
          fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace',
          'font-size': 10.5,
        }, fmtUsdCompact(sal))
      );
    });

    // Median salary vertical rule
    const medSal = pr.summary.median_guaranteed_comp_usd;
    if (medSal >= minSal && medSal <= maxSal) {
      const mx = xScale(medSal);
      svg.appendChild(
        svgEl('line', {
          x1: mx, x2: mx, y1: pad.top, y2: pad.top + ch,
          stroke: COLORS.steel, 'stroke-width': 1.1, 'stroke-dasharray': '3,3',
        })
      );
      svg.appendChild(
        svgEl('text', {
          x: mx + 4, y: pad.top + 11, fill: COLORS.slate,
          'font-family': 'ui-monospace, Menlo, monospace', 'font-size': 10,
        }, `Median ${fmtUsdCompact(medSal)}`)
      );
    }

    // Axis titles
    svg.appendChild(
      svgEl('text', {
        x: pad.left + cw / 2,
        y: H - 6,
        'text-anchor': 'middle',
        fill: COLORS.slate,
        'font-size': 11,
        'font-weight': 600,
      }, '2026 Guaranteed Compensation (USD, log scale)')
    );

    // Quadrant hint labels
    svg.appendChild(
      svgEl('text', {
        x: pad.left + 8, y: pad.top + 13, fill: COLORS.pos, 'font-size': 10.5, 'font-weight': 600, opacity: 0.85,
      }, 'HIGH VALUE (LOW COST, +g+)')
    );

    // Identify standout players to label directly
    const byGplus = [...pts].sort((a, b) => b.gplus_above_avg - a.gplus_above_avg);
    const byComp = [...pts].sort((a, b) => b.guaranteed_comp_usd - a.guaranteed_comp_usd);
    const labelIds = new Set([
      ...byGplus.slice(0, 4).map((p) => p.player_id),
      ...byGplus.slice(-2).map((p) => p.player_id),
      ...byComp.slice(0, 4).map((p) => p.player_id),
    ]);

    // Draw points
    const maxMin = Math.max(1, ...pts.map((p) => p.minutes_played));
    pts.forEach((p) => {
      const cx = xScale(p.guaranteed_comp_usd);
      const cy = yScale(p.gplus_above_avg);
      const r = 4.2 + Math.sqrt(p.minutes_played / maxMin) * 5.2;
      const fill = p.gplus_above_avg >= 0 ? COLORS.pos : COLORS.neg;

      const circle = svgEl('circle', {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: r.toFixed(1),
        fill,
        'fill-opacity': 0.78,
        stroke: '#FFFFFF',
        'stroke-width': 1.3,
        cursor: 'pointer',
      });

      circle.addEventListener('mousemove', (e) => {
        tooltip.innerHTML = `
          <div class="tt-title">${esc(p.player_name)} (${esc(p.general_position)})</div>
          <div class="tt-mono">Guaranteed: ${fmtUsd(p.guaranteed_comp_usd)} &middot; Min: ${fmtInt(p.minutes_played)}</div>
          <div class="tt-mono">g+ Above Avg: ${fmtSigned(p.gplus_above_avg, 3)} &middot; g+/$100k: ${fmtSigned(p.gplus_per_100k, 3)}</div>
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

  function renderPayrollTable() {
    const mode = document.getElementById('payrollFilter').value;
    const q = document.getElementById('payrollSearch').value.trim().toLowerCase();

    let rows = DATA.payroll_gplus_2026.players.filter((p) => {
      if (mode === 'MATCHED' && (p.guaranteed_comp_usd === null || p.gplus_above_avg === null)) return false;
      if (mode === 'GPLUS' && p.gplus_above_avg === null) return false;
      if (q && !p.player_name.toLowerCase().includes(q) && !p.general_position.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    const st = sortState.payroll;
    rows = sortRows(rows, st.key, st.dir);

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

  /* ---------- Meta & Boot ---------- */

  function renderMeta() {
    const m = DATA.meta;
    document.getElementById('metaSource').textContent = m.data_source;
    document.getElementById('metaLatestMatch').textContent = m.latest_match_date || '—';
    document.getElementById('footerSource').textContent = m.data_source;
    document.getElementById('footerSeasons').textContent = (m.seasons || [2025, 2026]).join('–');
    document.getElementById('footerMlspa').textContent = m.mlspa_release || '—';
    document.getElementById('footerBuilt').textContent = m.last_built_utc || '—';
  }

  function wireControls() {
    document.querySelectorAll('.seg-btn[data-season]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCumSeason = btn.dataset.season;
        document.querySelectorAll('.seg-btn[data-season]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderCumulativeChart();
      });
    });

    ['matchVenueFilter', 'matchResultFilter'].forEach((id) => {
      document.getElementById(id).addEventListener('change', renderMatchLogTable);
    });
    document.getElementById('matchSearchInput').addEventListener('input', renderMatchLogTable);

    document.getElementById('payrollFilter').addEventListener('change', renderPayrollTable);
    document.getElementById('payrollSearch').addEventListener('input', renderPayrollTable);

    wireSortableTable('matchLogTable', 'matchLog', renderMatchLogTable);
    wireSortableTable('roadTripsTable', 'roadTrips', renderRoadTripsTable);
    wireSortableTable('payrollTable', 'payroll', renderPayrollTable);
  }

  async function boot() {
    initTabs();
    wireControls();
    try {
      const resp = await fetch(DATA_URL, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${DATA_URL}`);
      DATA = await resp.json();
      renderMeta();
      renderOverview();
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
