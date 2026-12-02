// Voyager — the Combat Lab (tester mode): fights many battles between generated fleets with the real battle engine
// (js/battle.js) on Auto for both sides, to measure and balance combat. Nothing in the game changes: G.battle,
// G.techs and the officers are put back after every battle, and Battle.finish (rewards, losses, maintenance) is
// replaced by a stub while the lab runs. Results are kept in this browser (the last 12 runs).

const CombatLab = {
  running: false,
  cancel: false,
  histKey: 'voyager-combatlab',
  last: null,

  // ---- fleets ----
  // spec: { n: 1–5, size: 'S' | 'M' | 'L' | 'mix', rarity: a DATA.shipRarities key, kind: 'any' | 'energy' | 'physical', officer: an Officers.types key or null }
  // size can also be a list of sizes, one per ship (e.g. ['S', 'S', 'S', 'S', 'L', 'L', 'L']); n is then its length.
  fleet(spec, owner) {
    if (Array.isArray(spec.size)) spec = { ...spec, n: spec.size.length };
    const sizes = Array.isArray(spec.size) ? spec.size : spec.size === 'mix' ? ['S', 'M', 'L', 'M', 'S'] : Array(10).fill(spec.size);
    const out = [];
    for (let i = 0; i < spec.n; i++) {
      const z = sizes[i % sizes.length];
      const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === z && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure);
      const sh = Ships.make(U.pick(types), { owner, rarity: spec.rarity, kindBias: spec.kind === 'any' ? null : spec.kind, name: `${owner === 'player' ? 'A' : 'B'}-${i + 1}` });
      if (spec.kind !== 'any') sh.weapons = sh.weapons.map((w) => { let g = 0; while (w && w.kind !== spec.kind && g++ < 40) w = Ships.makeWeapon(sh.size, sh.rarity, spec.kind); return w; });
      out.push(sh);
    }
    // special: one ship (the first with two or more weapons) carries this special weapon in its last slot
    if (spec.special) { const sh = out.find((x) => x.weapons.length >= 2) || out[0]; sh.weapons[sh.weapons.length - 1] = Ships.makeWeapon(sh.size, sh.rarity, null, spec.special); }
    // otherwise no specials at all, unless asked (so the other tests measure the guns)
    else if (!spec.specials) for (const sh of out) sh.weapons = sh.weapons.map((w) => { let g = 0; while (w && w.kind === 'special' && g++ < 40) w = Ships.makeWeapon(sh.size, sh.rarity, spec.kind === 'any' ? null : spec.kind); return w; });
    return out;
  },
  label(spec) {
    const sp = spec.special ? ` + ${DATA.weaponModels[spec.special].name}` : '';
    if (Array.isArray(spec.size)) return sp.length ? this.label({ ...spec, special: null }) + sp : ['S', 'M', 'L'].map((z) => [z, spec.size.filter((x) => x === z).length]).filter(([, k]) => k).map(([z, k]) => `${k} ${DATA.sizes[z].name}`).join(' + ') + ` ${DATA.shipRarities[spec.rarity].name}${spec.officer ? ` + ${Officers.types[spec.officer].name}` : ''}`;
    return `${spec.n}× ${spec.size === 'mix' ? 'mixed' : DATA.sizes[spec.size].name} ${DATA.shipRarities[spec.rarity].name}${spec.kind !== 'any' ? ` (${spec.kind})` : ''}${spec.officer ? ` + ${Officers.types[spec.officer].name}` : ''}`;
  },

  // ---- the presets: each is a list of matchups, side A against side B ----
  presets: {
    sizes: { name: 'Size triangle', desc: 'Full fleets of one hull size against another, same rarity (10 slots, 7 ships: seven Small, five Medium, three Large and a Small). Small should beat Large, Large beat Medium, Medium beat Small; then mixed fleets, then mirrors (should be near 50 %).',
      matchups: () => [['SSSSSSS', 'SLLL'], ['SLLL', 'MMMMM'], ['MMMMM', 'SSSSSSS'], ['SSSSLL', 'SSSSSSS'], ['SSSSLL', 'MMMMM'], ['SSSSLL', 'SLLL'], ['SSSLMM', 'SSSSLL'], ['SSSSMMM', 'SSSSLL'], ['SSSSSSS', 'SSSSSSS'], ['MMMMM', 'MMMMM'], ['SLLL', 'SLLL']]
        .map(([a, b]) => [{ size: [...a], rarity: 'strong', kind: 'any' }, { size: [...b], rarity: 'strong', kind: 'any' }]) },
    rarity: { name: 'Rarity ladder', desc: 'Mixed fleets one rarity apart. How much is one step of rarity worth?',
      matchups: () => { const r = Object.keys(DATA.shipRarities); return r.slice(1).map((x, i) => [{ n: 5, size: 'mix', rarity: x, kind: 'any' }, { n: 5, size: 'mix', rarity: r[i], kind: 'any' }]); } },
    numbers: { name: 'Numbers', desc: 'Fewer but rarer ships against more common ones.',
      matchups: () => [[3, 'epic', 5, 'normal'], [3, 'legendary', 5, 'strong'], [2, 'legendary', 5, 'normal'], [4, 'epic', 5, 'strong'], [1, 'omega', 3, 'strong']].map(([na, ra, nb, rb]) => [{ n: na, size: 'mix', rarity: ra, kind: 'any' }, { n: nb, size: 'mix', rarity: rb, kind: 'any' }]) },
    weapons: { name: 'Weapon kinds', desc: 'Energy against physical weapons, same hulls and rarity.',
      matchups: () => ['S', 'M', 'L', 'mix'].map((z) => [{ n: 5, size: z, rarity: 'strong', kind: 'energy' }, { n: 5, size: z, rarity: 'strong', kind: 'physical' }]) },
    officers: { name: 'Officers', desc: 'The same mixed fleet with each officer type (its ability and signature passive) against no officer.',
      matchups: () => Object.keys(Officers.types).map((t) => [{ n: 5, size: 'mix', rarity: 'strong', kind: 'any', officer: t }, { n: 5, size: 'mix', rarity: 'strong', kind: 'any' }]) },
    specials: { name: 'Special weapons', desc: 'The same mixed fleet with one special weapon on one ship, against the fleet without it; then a Virus fleet against an Overdrive fleet. How much is each worth?',
      matchups: () => [...Object.keys(DATA.weaponModels).filter((k) => DATA.weaponModels[k].kind === 'special').map((k) => [{ size: [...'SSSLMM'], rarity: 'strong', kind: 'any', special: k }, { size: [...'SSSLMM'], rarity: 'strong', kind: 'any' }]),
        [{ size: [...'SSSLMM'], rarity: 'strong', kind: 'any', special: 'virus' }, { size: [...'SSSLMM'], rarity: 'strong', kind: 'any', special: 'overdrive' }]] },
    roundrobin: { name: 'Round robin', desc: 'Six typical full fleets (Strong) each against every other: a table of win rates and each fleet\'s average. A healthy balance has no fleet far above the rest.',
      fleets: ['SSSSSSS', 'MMMMM', 'SLLL', 'SSSSLL', 'SSSLMM', 'SSSSMMM'],
      matchups() { const f = this.fleets, out = []; for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) out.push([{ size: [...f[i]], rarity: 'strong', kind: 'any', key: f[i] }, { size: [...f[j]], rarity: 'strong', kind: 'any', key: f[j] }]); return out; } },
    custom: { name: 'Custom', desc: 'Your own matchup: build both fleets below (hull sizes in lane order, rarity, weapon kind, and an officer for side A).',
      matchups: () => [[{ ...UI.clabOpts.custom.a, size: [...UI.clabOpts.custom.a.size] }, { ...UI.clabOpts.custom.b, size: [...UI.clabOpts.custom.b.size], officer: null }]] },
    raids: { name: 'Raids vs fleets', desc: 'A mixed fleet (five hulls, 9 slots) or a swarm of seven Small ships against a raid composed for that fleet\'s power (AI.composeRaid, as the xenos do).',
      matchups: () => ['normal', 'strong', 'epic', 'legendary'].flatMap((r) => [[{ n: 5, size: 'mix', rarity: r, kind: 'any' }, { raidFor: true }], [{ n: 7, size: 'S', rarity: r, kind: 'any' }, { raidFor: true }]]) },
  },

  // ---- one battle ----
  // A against B (A plays the 'player' side, B the 'enemy'); both on Auto. Returns the result and the stats.
  fight(A, B, officer, stats) {
    const saved = { battle: G.battle, queue: G.battleQueue, techs: G.techs };
    G.techs = {}; // no research bonuses on either side
    let okey = null;
    if (officer) { okey = '__lab'; G.officerDefs[okey] = Officers.generate(1).o1; const d = G.officerDefs[okey], t = Officers.types[officer];
      d.ability = { key: officer, ...Officers.abilities[officer] }; d.type = t.name;
      const sig = Officers.passives.find((p) => p[0] === t.passive); d.passives[0] = { stat: sig[0], value: sig[2], text: sig[3](sig[2]) }; }
    const units = [...A.map((s) => Battle.officerPassives(Battle.unitFrom(s, 'player', s.id), okey)), ...B.map((s, i) => Battle.unitFrom(s, 'enemy', i))];
    for (const u of units) u.hull0 = u.hull;
    const b = G.battle = { kind: 'attack', phase: 'fight', units, order: [], turn: 0, round: 0, log: [], result: null, auto: true, officer: okey ? { key: okey, used: false } : null, lab: true };
    G.battleQueue = [];
    Battle.lanes();
    Battle.newRound();
    let guard = 0;
    while (b.phase === 'fight' && guard++ < 3000) Battle.step();
    const res = { result: b.result || 'draw', rounds: b.round,
      aLeft: units.filter((u) => u.side === 'player' && !u.dead).length, bLeft: units.filter((u) => u.side === 'enemy' && !u.dead).length,
      aHull: units.filter((u) => u.side === 'player').reduce((a, u) => a + Math.max(0, u.hull), 0) / Math.max(1, units.filter((u) => u.side === 'player').reduce((a, u) => a + u.hullMax, 0)),
      used: !!(b.officer && b.officer.used) || units.some((u) => u.side === 'player' && u.weapons.some((w) => w.kind === 'special' && w.fired)) };
    // survivors by size (for "who lives")
    for (const u of units) { const k = 'size:' + u.size; stats.fielded[k] = (stats.fielded[k] || 0) + 1; if (!u.dead) stats.survived[k] = (stats.survived[k] || 0) + 1; }
    if (okey) delete G.officerDefs[okey];
    G.battle = saved.battle; G.battleQueue = saved.queue; G.techs = saved.techs;
    return res;
  },

  // ---- a run ----
  async run(opts, progress) {
    if (this.running || Bot.running) return null;
    const preset = this.presets[opts.preset];
    if (!preset) return null;
    this.running = true; this.cancel = false;
    const t0 = Date.now();
    const finish = Battle.finish, fire = Battle.fire, sfxQuiet = Sfx.quiet;
    const stats = { dmg: {}, shots: {}, kills: {}, fielded: {}, survived: {} };
    const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
    // stand-ins while the lab runs: a battle just ends (no rewards, losses or reports); every shot is counted
    Battle.finish = function (result) { G.battle.phase = 'over'; G.battle.result = result; };
    Battle.fire = function (a, w, t) {
      const before = t.shield + Math.max(0, t.hull), alive = !t.dead;
      const r = fire.call(this, a, w, t);
      const d = before - (t.shield + Math.max(0, t.hull));
      for (const k of ['size:' + a.size, 'kind:' + w.kind, 'rarity:' + a.rarity, 'type:' + a.type]) { add(stats.dmg, k, d); add(stats.shots, k, 1); if (alive && t.dead) add(stats.kills, k, 1); }
      return r;
    };
    Sfx.quiet = true;
    const rows = [];
    try {
      const list = preset.matchups();
      for (let m = 0; m < list.length && !this.cancel; m++) {
        const [A, B] = list[m];
        const row = { a: this.label(A), b: B.raidFor ? 'a raid built for it' : this.label(B), ka: A.key, kb: B.key, n: 0, win: 0, lose: 0, draw: 0, rounds: 0, aLeft: 0, bLeft: 0, aHull: 0, used: 0, powA: 0, powB: 0 };
        for (let i = 0; i < opts.battles && !this.cancel; i++) {
          const fa = this.fleet(A, 'player');
          const fb = B.raidFor ? AI.composeRaid('chorus', Ships.groupPower(fa)) : this.fleet(B, 'chorus');
          row.powA += Ships.groupPower(fa); row.powB += Ships.groupPower(fb);
          const r = this.fight(fa, fb, A.officer, stats);
          row.n++; row[r.result === 'win' ? 'win' : r.result === 'lose' ? 'lose' : 'draw']++;
          row.rounds += r.rounds; row.aLeft += r.aLeft; row.bLeft += r.bLeft; row.aHull += r.aHull; row.used += r.used ? 1 : 0;
          if (i % 10 === 9) { if (progress) progress(m, list.length, i + 1); await new Promise((res) => setTimeout(res, 0)); }
        }
        for (const k of ['rounds', 'aLeft', 'bLeft', 'aHull', 'powA', 'powB']) row[k] = Math.round(row[k] / Math.max(1, row.n) * 100) / 100;
        row.winPct = Math.round(row.win / Math.max(1, row.n) * 100);
        row.usedPct = Math.round(row.used / Math.max(1, row.n) * 100);
        rows.push(row);
      }
    } finally {
      Battle.finish = finish; Battle.fire = fire; Sfx.quiet = sfxQuiet;
      this.running = false;
    }
    // per group: damage per shot, kills per 100 shots, survival
    const groups = {};
    for (const k of Object.keys(stats.shots)) {
      const [g, key] = k.split(':');
      (groups[g] = groups[g] || []).push({ key, dps: Math.round(stats.dmg[k] / stats.shots[k] * 10) / 10, shots: stats.shots[k], kills: Math.round((stats.kills[k] || 0) / stats.shots[k] * 1000) / 10,
        survive: stats.fielded['size:' + key] ? Math.round((stats.survived['size:' + key] || 0) / stats.fielded['size:' + key] * 100) : null });
    }
    const run = { at: new Date().toLocaleString(), version: VERSION.number, preset: opts.preset, fleets: preset.fleets, battles: opts.battles, seconds: Math.round((Date.now() - t0) / 1000), cancelled: this.cancel, rows, groups };
    this.keep(run);
    return run;
  },

  history() { try { return JSON.parse(localStorage.getItem(this.histKey)) || []; } catch (e) { return []; } },
  keep(run) { const h = [run, ...this.history()].slice(0, 12); try { localStorage.setItem(this.histKey, JSON.stringify(h)); } catch (e) { /* full */ } this.last = run; },
  clearHistory() { try { localStorage.removeItem(this.histKey); } catch (e) { /* ignore */ } this.last = null; },
};

Object.assign(UI, {
  clabOpts: { preset: 'sizes', battles: 100, custom: { a: { size: ['S', 'S', 'S', 'L', 'M', 'M'], rarity: 'strong', kind: 'any', officer: null }, b: { size: ['L', 'L', 'L', 'S'], rarity: 'strong', kind: 'any' } } },
  // The Custom test's fleet builder: one side's hull sizes (within DATA.fleetSlots and DATA.fleetMax), rarity, weapon kind, officer.
  clabSide(side) {
    const o = this.clabOpts.custom[side], used = Ships.slotsUsed(o.size), room = (z) => o.size.length < DATA.fleetMax && used + Ships.slotsOf(z) <= DATA.fleetSlots;
    const chips = o.size.map((z, i) => `<span class="clchip z${z}" style="flex:${Ships.slotsOf(z)}" title="Lane ${i + 1}">${z}</span>`).join('') + (DATA.fleetSlots - used > 0 ? `<span class="clchip free" style="flex:${DATA.fleetSlots - used}"></span>` : '');
    const seg = (act, list, cur) => list.map(([v, l]) => this.btn(l, act, `${side}|${v}`, false, 'small' + (cur === v ? ' on' : ''))).join('');
    return `<div class="clside"><h4>Side ${side.toUpperCase()} <small class="muted">${o.size.length} ships · ${used}/${DATA.fleetSlots} slots</small></h4>
      <div class="clchips">${chips}</div>
      <div class="btnrow">${['S', 'M', 'L'].map((z) => this.btn(`+ ${DATA.sizes[z].name}`, 'clabadd', `${side}|${z}`, !room(z), 'small')).join('')}${this.btn('⌫', 'clabpop', side, !o.size.length, 'small')}${this.btn('Clear', 'clabempty', side, !o.size.length, 'small')}</div>
      <div class="btnrow">${seg('clabrar', Object.entries(DATA.shipRarities).map(([k, r]) => [k, r.name]), o.rarity)}</div>
      <div class="btnrow">${seg('clabkind', [['any', 'Any weapons'], ['energy', 'Energy'], ['physical', 'Physical']], o.kind)}</div>
      ${side === 'a' ? `<div class="btnrow"><select data-input="claboff"><option value="">No officer</option>${Object.entries(Officers.types).map(([k, t]) => `<option value="${k}" ${o.officer === k ? 'selected' : ''}>${t.name}</option>`).join('')}</select></div>` : ''}</div>`;
  },
  screen_combatlab() {
    if (State.slot !== 'tester') return this.panel('Combat Lab', '<p class="muted">The Combat Lab is part of tester mode.</p>');
    const o = this.clabOpts, P = CombatLab.presets, hist = CombatLab.history();
    const presetBtns = Object.entries(P).map(([k, p]) => this.btn(p.name, 'clabpreset', k, false, 'small' + (o.preset === k ? ' on' : ''))).join('');
    const nBtns = [50, 100, 250, 500].map((n) => this.btn(String(n), 'clabn', n, false, 'small' + (o.battles === n ? ' on' : ''))).join('');
    const setup = this.panel('⚔ Combat Lab', `<p class="small muted">Fights many battles between generated fleets with the real battle engine, both sides on Auto, without touching your game (no research bonuses on either side, no rewards or losses). Side <b>A</b> is listed first; its win rate is the bar.</p>
      <div class="kv"><span>Test</span><span class="btnrow">${presetBtns}</span></div>
      <p class="small">${P[o.preset].desc}</p>
      ${o.preset === 'custom' ? `<div class="clcustom">${this.clabSide('a')}${this.clabSide('b')}</div>` : ''}
      <div class="kv"><span>Battles per matchup</span><span class="btnrow">${nBtns}</span></div>
      <div class="btnrow">${this.btn(`▶ Run ${P[o.preset].matchups().length} matchup${P[o.preset].matchups().length > 1 ? 's' : ''} × ${o.battles}`, 'clabrun', '', CombatLab.running || (o.preset === 'custom' && (!o.custom.a.size.length || !o.custom.b.size.length)), 'gold')}${hist.length ? this.btn('Clear history', 'clabclear', '', false, 'small danger') : ''}</div>`);
    const bar = (v) => `<span class="blbar ${v >= 60 ? 'good' : v >= 40 ? 'warn' : 'bad'}"><i style="width:${v}%"></i></span>`;
    const card = (run, i) => {
      const prev = hist.slice(i + 1).find((r) => r.preset === run.preset);
      const rows = run.rows.map((r, j) => {
        const p = prev && prev.rows[j] && prev.rows[j].a === r.a && prev.rows[j].b === r.b ? prev.rows[j] : null;
        const d = p ? r.winPct - p.winPct : null;
        return `<tr><td>${U.esc(r.a)}</td><td class="muted">vs</td><td>${U.esc(r.b)}</td>
          <td><b>${r.winPct} %</b> ${bar(r.winPct)}${d != null && Math.abs(d) >= 3 ? ` <small class="${d > 0 ? 'good' : 'bad'}">${d > 0 ? '▲ +' : '▼ '}${d}</small>` : ''}</td>
          <td>${r.draw ? Math.round(r.draw / r.n * 100) + ' %' : '–'}</td><td>${r.rounds}</td><td>${r.aLeft} / ${r.bLeft}</td><td>${Math.round(r.aHull * 100)} %</td>
          <td>${Math.round(r.powA)} / ${Math.round(r.powB)}</td>${run.preset === 'officers' || run.preset === 'specials' ? `<td>${r.usedPct} %</td>` : ''}</tr>`;
      }).join('');
      const grp = (g, title) => {
        const list = (run.groups[g] || []).sort((a, b) => b.dps - a.dps);
        if (!list.length) return '';
        const name = (k) => g === 'size' ? DATA.sizes[k].name : g === 'rarity' ? DATA.shipRarities[k].name : g === 'type' ? DATA.shipTypes[k].name : k;
        return `<div class="clgrp"><h4>${title}</h4><table class="stattable small"><tr><th>${title.split(' ')[0]}</th><th ${this.hint('Average damage (shields and hull) per shot fired', 'Damage per shot')}>Dmg/shot</th><th ${this.hint('Ships destroyed per 100 shots', 'Kills')}>Kills/100</th>${g === 'size' ? `<th ${this.hint('Share of these ships still flying when the battle ended', 'Survival')}>Survive</th>` : ''}<th>Shots</th></tr>
          ${list.map((x) => `<tr><td>${U.esc(name(x.key))}</td><td>${x.dps}</td><td>${x.kills}</td>${g === 'size' ? `<td>${x.survive == null ? '–' : x.survive + ' %'}</td>` : ''}<td>${U.fmt(x.shots)}</td></tr>`).join('')}</table></div>`;
      };
      // Round robin: a table of side A's win rates (row against column) and each fleet's average
      let matrix = '';
      if (run.preset === 'roundrobin' && run.fleets) {
        const F = run.fleets, w = {};
        for (const r of run.rows) { w[r.ka + '>' + r.kb] = r.winPct; w[r.kb + '>' + r.ka] = 100 - r.winPct - Math.round(r.draw / Math.max(1, r.n) * 100); }
        const name = (k) => ['S', 'M', 'L'].map((z) => [z, [...k].filter((x) => x === z).length]).filter(([, n]) => n).map(([z, n]) => `${n}${z}`).join(' ');
        const cell = (v) => (v == null ? '<td class="muted">–</td>' : `<td class="${v >= 65 ? 'good' : v <= 35 ? 'bad' : ''}">${v} %</td>`);
        const avgOf = (a) => { const v = F.filter((b) => b !== a).map((b) => w[a + '>' + b]).filter((x) => x != null); return v.length ? Math.round(v.reduce((p, x) => p + x, 0) / v.length) : null; };
        matrix = `<div class="tablewrap"><table class="stattable small clmatrix"><tr><th>Wins ↓ against →</th>${F.map((b) => `<th>${name(b)}</th>`).join('')}<th>Average</th></tr>
          ${F.map((a) => `<tr><td><b>${name(a)}</b></td>${F.map((b) => (a === b ? '<td class="muted">·</td>' : cell(w[a + '>' + b]))).join('')}<td><b>${avgOf(a)} %</b> ${bar(avgOf(a))}</td></tr>`).join('')}</table></div>
          <p class="small muted">Each cell: how often the row's fleet beat the column's (draws count for neither). S, M, L = Small, Medium, Large ships.</p>`;
      }
      return this.panel(`${i === 0 ? '<span class="lvl">Latest</span> ' : ''}${P[run.preset] ? P[run.preset].name : run.preset} <small class="muted">v${run.version} · ${run.at} · ${run.battles} battles per matchup · ${run.seconds} s${run.cancelled ? ' · cancelled' : ''}</small>`,
        `${matrix}${matrix ? '<details class="blgames"><summary class="small">Every matchup</summary>' : ''}<div class="tablewrap"><table class="stattable small cltable"><tr><th>Side A</th><th></th><th>Side B</th><th ${this.hint('Share of battles side A won', 'A wins')}>A wins</th><th ${this.hint('Battles that hit the round limit', 'Draws')}>Draws</th><th>Rounds</th>
          <th ${this.hint('Ships still flying at the end, A / B (average)', 'Survivors')}>Left A / B</th><th ${this.hint("Side A's hull left, of its total", 'Hull left')}>A hull</th><th ${this.hint('Fleet power (Ships.groupPower), A / B, average', 'Power')}>Power</th>${run.preset === 'officers' || run.preset === 'specials' ? `<th ${this.hint('Share of battles in which side A used its officer\'s ability or its special weapon', 'Used')}>Used</th>` : ''}</tr>${rows}</table></div>${matrix ? '</details>' : ''}
        <details class="blgames" ${i === 0 ? 'open' : ''}><summary class="small">Damage and kills</summary><div class="clgrps">${grp('size', 'Hull size')}${grp('kind', 'Weapon kind')}${grp('rarity', 'Rarity')}${grp('type', 'Ship type')}</div></details>
        ${prev ? '<p class="small muted">▲▼ compare A\'s win rate with the previous run of this test.</p>' : ''}`);
    };
    return setup + (hist.length ? hist.map(card).join('') : '<p class="small muted">No runs yet.</p>');
  },
});
