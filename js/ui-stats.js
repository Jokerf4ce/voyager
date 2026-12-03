// Voyager — the Statistics screen: metrics Cycle by Cycle (G.history) and an inline SVG chart.

Object.assign(UI, {
  // Statistics: the metrics on (resources from DATA.resources, empire metrics from DATA.statsEmpire).
  statsKeys() {
    const ok = (k) => DATA.resources[k] || DATA.statsEmpire[k];
    const sel = (UI.statsSel || (UI.statsMetric ? [UI.statsMetric] : ['metal'])).filter(ok);
    return sel.length ? sel : ['metal'];
  },

  // How to show a metric: name, icon, colour and number format.
  statsMeta(k) {
    const r = DATA.resources[k], e = DATA.statsEmpire[k];
    return r ? { name: r.name, icon: r.icon, color: r.color, fmt: (v) => U.amount(k, v), res: true }
      : { name: e.name, icon: e.icon, color: e.color, fmt: (v) => U.fmt1(v), res: false, desc: e.desc };
  },

  // Statistics: pick metrics, view (per Cycle / stockpile), scale and range; a chart and a summary table.
  screen_stats() {
    const sel = this.statsKeys();
    const view = UI.statsView === 'res' ? 'res' : 'net';
    const scale = sel.length > 1 && UI.statsScale === 'own' ? 'own' : 'shared';
    const range = UI.statsRange ?? 25;
    const all = G.history || [];
    const pts = range ? all.slice(-range) : all;
    const chip = (k) => { const m = this.statsMeta(k), on = sel.includes(k);
      return `<button class="btn small statchip${on ? ' on' : ''}" data-act="statsmetric" data-a="${k}" style="--c:${m.color}"${m.desc ? ` title="${U.esc(m.desc)}"` : ''}><i class="sw"></i>${m.icon} ${m.name}</button>`; };
    const presets = DATA.statsPresets.map(([l], i) => this.btn(l, 'statspreset', String(i), false, 'small')).join('');
    const series = sel.map((k) => {
      const m = this.statsMeta(k);
      const vals = pts.map((p) => (m.res ? (p[view] || {})[k] : (p.emp || {})[k]) ?? null);
      return { k, ...m, vals };
    });
    let body;
    if (pts.length < 2) {
      body = `<p class="muted">No history yet. Every Cycle you end is recorded here, so the chart appears after the second Cycle.</p>`;
    } else {
      const rows = series.map((sr) => {
        const v = sr.vals.filter((x) => x != null);
        if (!v.length) return `<tr><td><i class="sw" style="--c:${sr.color}"></i>${sr.icon} ${sr.name}</td><td colspan="5" class="muted">not recorded in this range</td></tr>`;
        const last = v[v.length - 1], d = last - v[0], avg = v.reduce((a, b) => a + b, 0) / v.length;
        return `<tr><td><i class="sw" style="--c:${sr.color}"></i>${sr.icon} ${sr.name}</td><td><b>${sr.fmt(last)}</b></td><td>${sr.fmt(avg)}</td><td>${sr.fmt(Math.max(...v))}</td><td>${sr.fmt(Math.min(...v))}</td><td class="${d >= 0 ? 'good' : 'bad'}">${d > 0 ? '+' : ''}${sr.fmt(d)}</td></tr>`;
      }).join('');
      body = this.statsChart(pts, series, scale)
        + `<table class="stattable small"><tr><th>Metric</th><th>Latest</th><th>Average</th><th>Highest</th><th>Lowest</th><th>Change</th></tr>${rows}</table>`;
    }
    const what = scale === 'own' ? 'Each line is drawn on its own scale (its lowest to highest value in the range), so you can compare shapes; hover for the real numbers.' : 'All lines share one axis.';
    return this.panel('Statistics', `
      <p class="small muted">The empire, Cycle by Cycle. Pick up to ${DATA.config.statsMax} metrics to compare. ${what} Up to ${DATA.config.historyMax} Cycles are kept.</p>
      <div class="btnrow sortrow"><small class="muted">Compare</small>${presets}</div>
      <div class="btnrow sortrow"><small class="muted">Resources</small>${Object.keys(DATA.resources).map(chip).join('')}</div>
      <div class="btnrow sortrow"><small class="muted">Empire</small>${Object.keys(DATA.statsEmpire).map(chip).join('')}</div>
      <div class="btnrow sortrow"><small class="muted">Resources as</small>${this.seg('statsview', [['net', 'Per Cycle', 'Net change per Cycle, after upkeep'], ['res', 'Stockpile', 'What you hold']], view)}
        <small class="muted">Scale</small>${sel.length > 1 ? this.seg('statsscale', [['shared', 'Shared', 'One axis for every line'], ['own', 'Each own', 'Each line fills the chart, to compare shapes']], scale) : '<small class="muted">one metric</small>'}
        <small class="muted">Range</small>${this.seg('statsrange', [[25, 'Last 25'], [100, 'Last 100'], [0, 'All']], range)}</div>
      ${body}`);
  },

  // An inline SVG line chart of several series over the given Cycles (no libraries). scale 'own' draws each
  // series from its own lowest to highest value; hover a column for every value at that Cycle.
  statsChart(pts, series, scale) {
    const W = 640, H = 260, L = 58, R = 16, T = 14, B = 30, n = pts.length;
    const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
    const span = (vals, zero) => { const v = vals.filter((a) => a != null); let lo = Math.min(...v, ...(zero ? [0] : [])), hi = Math.max(...v, ...(zero ? [0] : []));
      if (!v.length) { lo = 0; hi = 1; } if (hi === lo) { hi += 1; lo -= zero ? 0 : 1; } const pad = (hi - lo) * 0.06; return [lo - (lo < 0 || !zero ? pad : 0), hi + pad]; };
    const shared = span(series.flatMap((s) => s.vals), true);
    const yOf = (lo, hi) => (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let grid = '';
    const [glo, ghi] = scale === 'own' ? [0, 100] : shared, gy = yOf(glo, ghi);
    for (let t = 0; t <= 4; t++) {
      const v = glo + ((ghi - glo) * t) / 4;
      const lab = scale === 'own' ? `${Math.round(v)} %` : (series.length === 1 ? series[0].fmt(v) : U.fmt1(Math.round(v * 10) / 10));
      grid += `<line x1="${L}" x2="${W - R}" y1="${gy(v).toFixed(1)}" y2="${gy(v).toFixed(1)}" class="sgrid"/><text x="${L - 6}" y="${(gy(v) + 4).toFixed(1)}" text-anchor="end" class="saxis">${U.esc(lab)}</text>`;
    }
    if (scale !== 'own' && glo < 0 && ghi > 0) grid += `<line x1="${L}" x2="${W - R}" y1="${gy(0).toFixed(1)}" y2="${gy(0).toFixed(1)}" class="szero"/>`;
    let lines = '';
    for (const s of series) {
      const [lo, hi] = scale === 'own' ? span(s.vals, false) : shared, y = yOf(lo, hi);
      let d = '', pen = false;
      s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; });
      if (series.length === 1 && d) {
        const base = y(Math.max(lo, Math.min(hi, 0))), idx = s.vals.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
        lines += `<path d="${d}L${x(idx[idx.length - 1]).toFixed(1)} ${base.toFixed(1)} L${x(idx[0]).toFixed(1)} ${base.toFixed(1)} Z" fill="${s.color}" fill-opacity="0.14"/>`;
      }
      lines += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
      if (n <= 60) lines += s.vals.map((v, i) => (v == null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.4" fill="${s.color}"/>`)).join('');
    }
    // one invisible column per Cycle, with every value at that Cycle as its tooltip
    const cw = n > 1 ? (W - L - R) / (n - 1) : W - L - R;
    const cols = pts.map((p, i) => `<rect class="scol" x="${(x(i) - cw / 2).toFixed(1)}" y="${T}" width="${cw.toFixed(1)}" height="${H - T - B}"><title>Cycle ${p.c}\n${series.map((s) => `${s.name}: ${s.vals[i] == null ? '—' : s.fmt(s.vals[i])}`).join('\n')}</title></rect>`).join('');
    return `<div class="statchart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${U.esc(series.map((s) => s.name).join(', '))} per Cycle">
      ${grid}${lines}
      <text x="${L}" y="${H - 8}" class="saxis">C${pts[0].c}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="saxis">C${pts[n - 1].c}</text>
      ${cols}</svg></div>`;
  },
});
