// Voyager — the Bot Lab screen (tester mode): runs whole games with the playtest bot (js/botlab.js) and reports them.
// A run, in plain words: one card per difficulty (verdict, colonies over time, raids, fleet, economy, combat), the
// change since the previous run of the same difficulty, and the games one by one on request.

{
  // small numbers helpers, private to this file (the block keeps them out of the global scope)
  const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((p, x) => p + x, 0) / v.length : null; };
  const range = (a) => { const v = a.filter((x) => x != null); return v.length > 1 && Math.min(...v) !== Math.max(...v) ? `${Math.min(...v)}–${Math.max(...v)}` : ''; };
  const pct = (w, all) => (all ? Math.round(w / all * 100) : null);
  // the change since the previous run: green if it went the good way (good = 1: up is good, -1: down is good)
  const delta = (now, before, unit = '', good = 1) => {
    if (now == null || before == null) return '';
    const d = Math.round((now - before) * 10) / 10;
    if (Math.abs(d) < 0.5) return '<small class="muted"> (same as last run)</small>';
    return ` <small class="${d * good > 0 ? 'good' : 'bad'}">(${d > 0 ? '▲ +' : '▼ '}${d}${unit} vs last run)</small>`;
  };
  const row = (label, value, hint) => `<tr><th>${label}${hint ? `<br><small class="muted">${hint}</small>` : ''}</th>${value}</tr>`;
  const bar = (v, cls) => (v == null ? '' : `<span class="blbar ${cls}"><i style="width:${v}%"></i></span>`);
  const grade = (v) => (v >= 60 ? 'good' : v >= 40 ? 'warn' : 'bad');

  Object.assign(UI, {
    screen_botlab() {
      if (State.slot !== 'tester') return this.panel('Bot Lab', '<p class="muted">The Bot Lab is part of tester mode (Settings → Open tester mode).</p>');
      const o = this.botOpts || (this.botOpts = { diffs: ['learning', 'commander'], games: 5, cycles: 200 });
      const diffs = ['learning', 'adaptive', 'commander'].map((d) => `<button class="btn small${o.diffs.includes(d) ? ' on' : ''}" data-act="botdiff" data-a="${d}">${DATA.difficulty[d].name}</button>`).join('');
      const est = Math.max(1, Math.round(o.diffs.length * o.games * o.cycles * 0.03));
      const hist = Bot.history();
      return this.panel('Bot Lab', `
        <p class="small muted">Runs whole games with the playtest bot, in this tab and in memory: your tester game is saved first and comes back untouched afterwards. The bot expands steadily, balances its economy, builds a fleet once raids are near, defends with its most rested fleet and fights on auto. It plays worse than a person, so compare runs with each other (before and after a change) rather than reading them as absolute. The same bot runs headless with <code>tools/playtest/playtest.py</code>.</p>
        <div class="btnrow sortrow"><small class="muted">Difficulties</small>${diffs}</div>
        <div class="btnrow sortrow"><small class="muted">Games each</small>${this.seg('botgames', [[1, '1'], [3, '3'], [5, '5'], [10, '10']], o.games)}</div>
        <div class="btnrow sortrow"><small class="muted">Cycles</small>${this.seg('botcycles', [[50, '50'], [100, '100'], [200, '200'], [300, '300']], o.cycles)}</div>
        <div class="btnrow">${this.btn(`▶ Run ${o.diffs.length * o.games} game${o.diffs.length * o.games > 1 ? 's' : ''}`, 'botrun', '', !o.diffs.length, 'gold')}<small class="muted">about ${est < 60 ? est + ' s' : Math.round(est / 60) + ' min'}; the tab is busy meanwhile</small></div>
        <h4>Runs ${hist.length ? `<small class="muted">(newest first, kept in this browser)</small> ${this.btn('Clear', 'botclear', '', false, 'small')}` : ''}</h4>
        ${hist.length ? `<p class="small muted">How to read it: each difficulty gets a card. The colour says how it went (green fine, amber shaky, red games lost). Colony counts are averages with the range across games in brackets. ▲▼ compare with the previous run of the same difficulty, so run once before a change and once after. <b>Each game</b> opens the games one by one.</p>` : ''}
        ${hist.length ? hist.map((r, i) => this.botRunCard(r, i, hist)).join('') : '<p class="small muted">No runs yet.</p>'}`);
    },

    // One run (newest first in hist): its header, then a card per difficulty, compared with that difficulty's previous run.
    botRunCard(run, i, hist) {
      const prevOf = (d) => hist.slice(i + 1).find((r) => r.diffs[d]);
      return `<div class="botrun ${i === 0 ? 'latest' : ''}"><div class="botrun-h">${i === 0 ? '<span class="lvl">Latest</span> ' : ''}<b>v${run.version}</b> <small class="muted">${run.at} · ${run.games} game${run.games > 1 ? 's' : ''} per difficulty, up to ${run.cycles} Cycles each · took ${run.seconds} s${run.cancelled ? ' · cancelled' : ''}</small></div>
        <div class="blcards">${Object.entries(run.diffs).map(([d, x]) => { const pr = prevOf(d); return this.botDiffCard(d, x, pr && pr.diffs[d], run.cycles); }).join('')}</div></div>`;
    },

    // One difficulty of a run: the verdict and the main numbers, then Economy, Combat and Each game (folding).
    botDiffCard(d, x, prev, cycles) {
      const g = x.digest, p = prev && prev.digest;
      const surv = g.survived / g.n, defP = pct(g.defWin, g.defAll), pDefP = p ? pct(p.defWin, p.defAll) : null;
      const verdict = surv < 1 ? ['bad', `Lost ${g.n - g.survived} of ${g.n} games`] : defP != null && defP < 40 ? ['warn', 'Survives, but loses most raid defences'] : ['good', `Survived all ${g.n} game${g.n > 1 ? 's' : ''}`];
      const mile = (c) => { const a = g['c' + c] || []; const m = avg(a); return m == null ? '<td class="muted">not reached</td>'
        : `<td><b>${Math.round(m)}</b>${range(a) ? ` <small class="muted">(${range(a)})</small>` : ''}${delta(m, p && avg(p['c' + c] || []), '', 1)}</td>`; };
      const fr = avg(g.firstRaid || []);
      return `<div class="blcard">
        <div class="blhead"><b class="diff-name d-${d}">${DATA.difficulty[d].name}</b><span class="blverdict ${verdict[0]}">${verdict[1]}</span>${g.won ? `<small class="good">✠ ${g.won} won outright</small>` : ''}</div>
        ${g.lostAt.length ? `<p class="small bad">Fell at Cycle ${g.lostAt.join(', ')}.</p>` : ''}
        <table class="bltable small">
          ${[50, 100, 200, 300].filter((c) => c <= (cycles || 200)).map((c, k) => row(`Colonies at Cycle ${c}`, mile(c), k ? '' : 'average, range in brackets')).join('')}
          ${row('First raid', fr == null ? '<td class="muted">no raids</td>' : `<td>Cycle <b>${Math.round(fr)}</b>${range(g.firstRaid || []) ? ` <small class="muted">(${range(g.firstRaid)})</small>` : ''}</td>`, 'when the xenos first attacked')}
          ${row('Raid defences won', g.defAll ? `<td><b>${g.defWin} of ${g.defAll}</b> (${defP} %) ${bar(defP, grade(defP))}${delta(defP, pDefP, ' %', 1)}</td>` : '<td class="muted">no raids fought</td>', 'all games together')}
          ${row('Colonies lost to raids', `<td><b>${g.lostColonies}</b> <small class="muted">(${(g.lostColonies / g.n).toFixed(1)} per game)</small>${delta(g.lostColonies / g.n, p && p.lostColonies / p.n, '', -1)}</td>`)}
          ${row('Attacks won', g.attAll ? `<td><b>${g.attWin} of ${g.attAll}</b></td>` : '<td class="muted">none launched</td>', 'pirate dens and xeno worlds')}
          ${row('Ships at the end', `<td><b>${g.ships}</b> <small class="muted">per game</small></td>`)}
          ${g.xenos != null ? row('Xeno systems at the end', `<td><b>${g.xenos}</b> <small class="muted">per game, both empires</small></td>`, 'fewer is better for you') : ''}
          ${g.trades != null ? row('Trades', `<td><b>${g.trades}</b> <small class="muted">lots per game</small></td>`) : ''}
          ${g.late ? row('Late game', `<td>Ship Fabrication level <b>${g.late.advfab}</b> · officers <b>${g.late.officers}</b> (${g.late.hired} hired) · ships with a special weapon <b>${g.late.specials}</b> (${g.late.fitted} fitted from the armory)${g.late.blueprints != null ? ` · blueprints gained <b>${g.late.blueprints}</b>, ships built from them <b>${g.late.bpBuilt}</b>, trade-ups <b>${g.late.bpTrades}</b>` : ''}</td>`, 'per game, at the end') : ''}
          ${g.errors.length ? row('Script errors', `<td class="bad">⚠ ${g.errors.length}: ${U.esc(g.errors[0])}</td>`) : ''}
        </table>
        ${g.econ ? this.botEconTable(g, prev) : ''}
        ${g.combat ? this.botCombatTable(g, p) : ''}
        ${this.botGamesTable(x.games || [])}
      </div>`;
    },

    // Economy per material: net per Cycle at C50/C100/C200, share of output, how often low or blocking, stock at the end.
    botEconTable(g, prev) {
      return `<details class="blgames bleco" open><summary class="small">Economy</summary><div class="tablewrap"><table class="stattable small">
        <tr><th>Material</th><th ${this.hint('Net change per Cycle (income minus refinery inputs and upkeep), average over the games', 'Net per Cycle')}>Net C50</th><th>C100</th><th>C200</th>
        <th ${this.hint('Share of everything gathered or made over the run', 'Share of output')}>Share</th><th ${this.hint('Share of Cycles its stock was low (Metals under 60, Organics under 30, the rest under 15–20)', 'Low stock')}>Low</th>
        <th ${this.hint('How often per game it was the material a wanted building lacked', 'Blocked builds')}>Blocked</th><th>Stock at end</th></tr>
        ${Bot.econRes.map((r) => { const e = g.econ[r], p = prev && prev.digest.econ && prev.digest.econ[r];
          const f = (v) => (v == null ? '<span class="muted">–</span>' : `${v > 0 ? '+' : ''}${v}`);
          return `<tr><td class="res-${r}">${DATA.resources[r].icon} ${DATA.resources[r].name}</td><td>${f(e.net50)}</td><td>${f(e.net100)}</td><td>${f(e.net200)}</td><td>${e.share} %</td>
            <td class="${e.low >= 40 ? 'bad' : e.low >= 15 ? 'warn' : ''}">${e.low} %${p ? delta(e.low, p.low, ' %', -1) : ''}</td><td class="${e.short >= 20 ? 'bad' : ''}">${e.short}</td><td>${e.end == null ? '–' : U.fmt(e.end)}</td></tr>`; }).join('')}
      </table></div><p class="small muted">A healthy economy has no material that is low most of the time or blocks most builds.</p></details>`;
    },

    // Raid defences by how strong the raid was against the fleet, battle length and hull sizes.
    botCombatTable(g, p) {
      const c = g.combat, pc = p && p.combat;
      const band = (b) => (b.n ? `<b>${b.won} of ${b.n}</b> (${pct(b.won, b.n)} %) ${bar(pct(b.won, b.n), grade(pct(b.won, b.n)))}` : '<span class="muted">none</span>');
      const mix = (a) => (a ? `${a[0]} S · ${a[1]} M · ${a[2]} L` : '–');
      return `<details class="blgames blcombat" open><summary class="small">Combat (raid defences)</summary><table class="bltable small">
        ${row('Raid power vs your fleet', c.ratio == null ? '<td class="muted">–</td>' : `<td><b>${c.ratio} %</b>${delta(c.ratio, pc && pc.ratio, ' %', -1)}</td>`, 'the raid\'s power as a share of the defending fleet\'s, average')}
        ${row('Won when the raid was weaker', `<td>${band(c.weaker)}</td>`, 'raid under 85 % of your fleet')}
        ${row('… about even', `<td>${band(c.even)}</td>`, '85–115 %')}
        ${row('… stronger', `<td>${band(c.stronger)}</td>`, 'over 115 %')}
        ${c.nofleet && c.nofleet.n ? row('No fleet at home', `<td>${band(c.nofleet)}</td>`, 'only the Planetary Defenses fought') : ''}
        ${row('Rounds per battle', `<td><b>${c.rounds}</b></td>`, 'average')}
        ${row('Hull sizes in battle', `<td>yours ${mix(c.mine)}<br>raids ${mix(c.raid)}</td>`, 'ships per side, average')}
        ${row('Your ships at the end', `<td>${mix(c.sizes)}</td>`, 'per game; the bot builds towards 3 S, 2 M, 1 L per fleet')}
      </table><p class="small muted">Pairs with the Combat Lab: if defences are lost against weaker raids, the fight itself is off; if only against stronger ones, the raid size is.</p></details>`;
    },

    // Each game of a difficulty, one row each (folded).
    botGamesTable(list) {
      const games = list.map((m, i) => `<tr><td>Game ${i + 1}</td><td class="${m.over === 'lose' ? 'bad' : 'good'}">${m.over === 'lose' ? `☠ fell at Cycle ${m.cycle}` : m.over === 'win' ? `✠ won at Cycle ${m.cycle}` : `alive at Cycle ${m.cycle}`}</td>
        <td>${m.planets}</td><td>${m.ships}</td><td>${m.raids}${m.firstRaid ? ` <small class="muted">(first C${m.firstRaid})</small>` : ''}</td>
        <td>${m.def ? `${m.def.win} won, ${m.def.lose} lost` : ''}</td><td>${m.lost}</td><td>${m.att ? `${m.att.win} won, ${m.att.lose} lost` : ''}</td><td>${(m.ai || []).join(' / ')}</td>${m.errors && m.errors.length ? `<td class="bad" title="${U.esc(m.errors.join(' | '))}">⚠ error</td>` : ''}</tr>`).join('');
      return games ? `<details class="blgames"><summary class="small">Each game</summary><div class="tablewrap"><table class="stattable small"><tr><th>Game</th><th>Result</th><th>Colonies</th><th>Ships</th><th>Raids</th><th>Defences</th><th>Colonies lost</th><th>Attacks</th><th>Xeno systems</th></tr>${games}</table></div></details>` : '';
    },
  });
}
