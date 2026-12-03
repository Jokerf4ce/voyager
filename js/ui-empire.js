// Voyager — the empire's own screens: Overview, Game Over, Research, Chronicle and Achievements.

Object.assign(UI, {
  // Overview: the Covenant at a glance, a panel each (the commander and totals, income, construction, buildings, the
  // xenos, threats and missions, battle reports).
  screen_overview() {
    return `<div class="grid2">
      ${this.panel('The Last Covenant', this.overviewCovenant())}
      ${this.panel('Per Cycle', this.overviewIncome())}
      ${this.panel('Construction', this.constructionList())}
      ${this.panel('Buildings', this.buildingSummary())}
      ${this.panel('Xenos', ['chorus', 'remnant'].map((id) => this.overviewFaction(id)).join('') + this.overviewVoid() + `<p class="muted small">${Void.active() ? 'The Void cannot be outlasted. Find and destroy the Arbiter to win.' : 'Take both alien headquarters to break the empires. Lose all your colonies and the Covenant ends.'}</p>`)}
      ${this.panel('Threats & Missions', this.overviewThreats(), 'threats')}
      ${this.panel('Battle Reports', this.reportList(5))}
    </div>`;
  },

  // The commander's card and the empire's totals.
  overviewCovenant() {
    const cols = Colonies.playerPlanets(), power = Ships.groupPower(Ships.all());
    return `
        ${G.commander ? `<div class="cmdcard">${Commander.portrait(160)}<div class="cmd-info"><small class="cmd-k">Commander</small><b class="cmd-n">${U.esc(G.commander.name)}</b>
            <small class="muted">${State.diff().name} · Cycle ${G.cycle}</small>${this.btn('✎ Edit', 'cmdedit', '', false, 'small')}</div></div>`
          : `<div class="cmdcard none"><p class="small muted">The Covenant has no face yet.</p>${this.btn('Create your commander', 'cmdedit', '', false, 'small gold')}</div>`}
        <p class="flavor">The homeworld burned. The Covenant fled into the Shroud carrying ten thousand frozen souls, and now it has to find somewhere to survive.</p>
        <div class="stats">
          <div><small>Systems held</small><b>${Colonies.playerSystems().length}</b></div>
          <div><small>Planets settled</small><b>${cols.length}</b></div>
          <div><small>Fleets</small><b>${G.fleets.length}</b></div>
          <div><small>Ships</small><b>${Ships.all().length}</b></div>
          <div><small>Fleet power</small><b>${U.fmt(power)}</b></div>
          <div><small>Expeditions</small><b>${G.surveys.length + G.expeditions.length}</b></div>
          <div><small>Systems charted</small><b>${G.stats.explored}</b></div>
          <div><small>Battles won</small><b>${G.stats.battlesWon}</b></div>
          <div><small>Worlds taken</small><b>${G.stats.coloniesTaken}</b></div>
        </div>`;
  },

  // What each resource gains per Cycle, upkeep, and the capacities with their bars.
  overviewIncome() {
    const net = Economy.net(), inc = Economy.income(), c = net.caps;
    return `
        ${['metal', 'rare', 'organics'].map((k) => `<div class="kv"><span>${DATA.resources[k].name} <small class="muted">(gathered ${U.fmt1(inc[k])}${inc.inputs[k] ? `, refining uses ${U.fmt1(inc.inputs[k])}` : ''})</small></span><b class="res-${k}">${net[k] >= 0 ? '+' : ''}${U.fmt1(net[k])}</b></div>`).join('')}
        <div class="kv"><span>Electronics <small class="muted">(refined)</small></span><b class="res-electronics">+${U.fmt1(net.electronics)}</b></div>
        <div class="kv"><span>Chemicals <small class="muted">(refined)</small></span><b class="res-chemicals">+${U.fmt1(net.chemicals)}</b></div>
        <div class="kv"><span>Research <small class="muted">(Research Labs)</small></span><b class="res-research">+${U.fmt1(net.research)}</b></div>
        <div class="kv"><span>Crypto Shards <small class="muted">(Finance Districts, Crypto Mining Platforms)</small></span><b class="res-crypto">+${U.rate('crypto', net.crypto)}</b></div>
        ${net.upkeep ? `<div class="kv"><span>Fleet upkeep <small class="muted">(included above)</small></span><b class="neg">−${U.fmt1(net.upkeep)} ${DATA.resources.metal.icon} −${U.fmt1(net.upkeep * DATA.upkeep.chemShare)} ${DATA.resources.chemicals.icon}</b></div>` : ''}
        <h4>Capacities</h4>
        ${Object.entries(DATA.capacities).map(([k, d]) => `<div class="kv"><span class="res-${k}">${d.icon} ${d.name}</span><b>${U.fmt1(c[k].used)} / ${U.fmt1(c[k].cap)}</b></div>
          <div class="small muted">buildings ${U.fmt1(c[k].buildings)}</div>
          ${this.progressBar(Math.min(100, c[k].used / Math.max(1, c[k].cap) * 100), `cap-${k} ${c[k].used > c[k].cap ? 'over' : ''}`)}`).join('')}
        ${c.eff < 1 ? `<p class="bad small">Over capacity. Rationing has cut all production to ${Math.round(c.eff * 100)}%.</p>` : `<p class="muted small">You cannot build past a capacity.</p>`}`;
  },

  // An alien empire: its name once one of its worlds is charted, and how many worlds it holds.
  overviewFaction(id) {
    const f = DATA.factions[id], ai = G.ai[id];
    const known = G.systems.some((s) => s.owner === id && s.explored);
    const n = G.systems.filter((s) => s.owner === id).length;
    // v0.126.2: where its headquarters is, or (not charted yet) the augurs' bearing on it from the Ark-Home
    const hq = ai.alive && AI.hqHint(id);
    const hqLine = !hq ? '' : hq.found && hq.s.owner === id
      ? `<div class="small" style="margin-left:18px">♛ Headquarters: <b>${U.esc(hq.s.name)}</b> ${this.btn('Star Map', 'mapsys', hq.s.id, false, 'small')}</div>`
      : `<div class="small muted" style="margin-left:18px">♛ Headquarters not charted yet. The augurs place it to the <b>${hq.dir}</b> of the Ark-Home${hq.jumps ? `, about ${hq.jumps} jumps out` : ''}.</div>`;
    return `<div class="row"><span class="dot" style="background:${f.color}"></span><b style="color:${f.color}">${known ? f.name : 'Unknown signal'}</b>
        <span class="muted">${!ai.alive ? 'EXTINCT' : known ? `${n} known worlds` : 'not yet found'}</span></div>${hqLine}`;
  },

  // The Void (v0.128): how much it holds, and where the Arbiter is (its bearing until charted) and in which form.
  overviewVoid() {
    if (!Void.active()) return '';
    const f = DATA.factions.voidspawn, n = G.systems.filter((s) => s.owner === 'voidspawn').length, h = Void.hint();
    const form = ['', 'enthroned', 'unsealed (second form)', 'unbound (last form)'][G.voidPhase.phase] || '';
    const arb = G.arbiterSlain ? '<span class="good">✦ The Arbiter is dead.</span>'
      : !h ? '' : h.found ? `☠ The Arbiter: <b>${U.esc(h.s.name)}</b>, ${form} ${this.btn('Star Map', 'mapsys', h.s.id, false, 'small')}`
      : `☠ The Arbiter waits beyond charted space, to the <b>${h.dir}</b> of the Ark-Home${h.jumps ? `, about ${h.jumps} jumps out` : ''}.`;
    return `<div class="row"><span class="dot" style="background:${f.color}"></span><b style="color:${f.color}">${f.name}</b> <span class="muted">${n} worlds · next raid ${G.voidPhase.nextRaid > G.cycle ? `in ${this.cycles(G.voidPhase.nextRaid - G.cycle)}` : 'soon'}</span></div>
      <div class="small" style="margin-left:18px">${arb}</div>`;
  },

  // Raids on their way (or when they will start), then the fleets away on missions.
  overviewThreats() {
    const threats = G.threats.map((t) => `<div class="report bad"><b>⚠ ${U.esc(t.name)}</b> → ${U.esc(G.systems[t.target].name)} in ${this.cycles(t.eta)}<br><small>${t.ships.length} ships · power ${Ships.groupPower(t.ships)}</small></div>`).join('');
    const away = G.fleets.filter((f) => f.mission).map((f) => `<div class="small"><b>${U.esc(f.name)}</b> <span class="muted">${U.esc(Missions.label(f.mission))}</span></div>`).join('');
    const R = AI.raids();
    const quiet = G.raidsOpen ? '<p class="muted small">No raids detected.</p>'
      : R.graceColonies ? `<p class="muted small">The xenos have not noticed you yet. Raids begin once you have founded ${R.graceColonies} colonies besides your capital (${Math.min(AI.foundedColonies(), R.graceColonies)}/${R.graceColonies}).</p>`
      : `<p class="muted small bad">No grace period on ${State.diff().name}: raids can come from Cycle ${R.fromCycle || 1}.</p>`;
    return (threats || quiet) + (away || '<p class="muted small">All fleets are home.</p>');
  },

  // The end: every colony is lost. Shows what the Covenant achieved and offers a new start.
  screen_gameover() {
    const st = G.stats, n = (v) => `<b>${U.fmt(v)}</b>`;
    const best = G.reports.filter((r) => r.won).length;
    return `<div class="gameover">
      <div class="go-skull">☠</div>
      <h1>The Covenant Ends</h1>
      <p class="flavor">The last colony falls. The frozen souls in the Ark-holds will never wake.<br>Something in the dark sings over the ruins.</p>
      <div class="stats go-stats">
        <div><small>Difficulty</small><b>${State.diff().name}${State.diff().level != null ? ` <small title="How far Adaptive has hardened toward Commander">${Math.round(State.diff().level * 100)} %</small>` : ''}</b></div>
        <div><small>Cycles endured</small>${n(G.cycle)}</div>
        <div><small>Systems charted</small>${n(st.explored)}</div>
        <div><small>Worlds taken</small>${n(st.coloniesTaken)}</div>
        <div><small>Battles won</small>${n(st.battlesWon)}</div>
        <div><small>Battles lost</small>${n(st.battlesLost)}</div>
        <div><small>Ships still flying</small>${n(Ships.all().length)}</div>
      </div>
      <p>The void is wide, and there are other galaxies. Wake a new Ark and try again.</p>
      <div class="btnrow go-btns">${this.btn('☩ Begin anew', 'newgame-confirm', '', false, 'gold big')}${this.btn('Look at the ruins', 'screen', 'map')}</div>
      <p class="small muted">Starting anew replaces this save. The tutorial opens again; you can skip it.</p>
    </div>`;
  },

  // Research: the current project, then every project by group with its levels and cost.
  screen_research() {
    const cur = G.researching;
    // levels: pips up to the cap; an endless project (no cap, v0.103) shows its level as a number
    const pips = (id) => (Research.endless(id) ? '<span class="lvl endless">∞</span>' : `<span class="pips">${Array.from({ length: Research.max(id) }, (_, i) => `<i class="${i < Research.level(id) ? 'on' : ''}"></i>`).join('')}</span>`);
    const of = (id, n) => (Research.endless(id) ? `level ${n}` : `${n}/${Research.max(id)}`);
    const curHtml = cur ? `<div class="kv"><span><b>${DATA.techs[cur].name}</b> ${of(cur, Research.level(cur) + 1)} <small class="muted">${DATA.techs[cur].desc}</small></span><span>${U.fmt(G.researchProgress)} / ${U.fmt(Research.cost(cur))}</span></div>
      <div class="bar"><i style="width:${Math.min(100, G.researchProgress / Research.cost(cur) * 100)}%"></i></div>
      <p class="small muted">${Research.endless(cur) ? 'It has no last level: it keeps going, each level costing more, until you pick another project.' : `When a level is done, the next level follows on its own until it reaches ${Research.max(cur)}.`}</p>` : '<p class="muted">Nothing selected. Research is piling up.</p>';
    const row = (id) => {
      const t = DATA.techs[id], lvl = Research.level(id), max = Research.maxed(id), lock = Research.locked(id);
      return `<div class="tech ${cur === id ? 'cur' : ''} ${max ? 'done' : ''} ${lock ? 'locked' : ''}">
        <div><b>${t.name}</b> ${pips(id)} <span class="lvl">${of(id, lvl)}</span>${Research.endless(id) ? ' <small class="lvl">late game · no level cap</small>' : ''}<br>
          <small class="muted">${Research.max(id) === 1 ? `${t.desc}.${lvl ? ' <b class="good">Unlocked.</b>' : ''}` : `${t.desc} per level${lvl ? ` · now <b class="good">${Research.total(id)}</b>` : ''}`}</small>${lock ? `<br><small class="bad">🔒 ${lock}</small>` : ''}</div>
        <div class="right">${max ? '<span class="lvl">Complete</span>' : `<span class="res-research">${DATA.resources.research.icon}${U.fmt(Research.cost(id))}</span><br>${this.btn(cur === id ? 'Researching' : lock ? 'Locked' : 'Research', 'research', id, cur === id || !!lock)}`}</div></div>`;
    };
    const group = (g) => Object.keys(DATA.techs).filter((id) => DATA.techs[id].group === g).map(row).join('');
    return this.panel('Current Project', curHtml)
      + this.panel('Archives of the Covenant · Systems', `<p class="muted small">One-time unlocks. The Economy AI builds for you (<b>Auto</b> on the Buildings screen) and runs on ${DATA.econAI.base} Compute, +1 for every ${DATA.econAI.perColonies} colonies you hold${Research.econAI() ? ` (now ${Research.econAICompute()})` : ''}. The Exploration AI launches survey probes for you (<b>Auto survey</b> on the Star Map) for a flat fee per Cycle.</p>${group('systems')}`)
      + this.panel('Archives of the Covenant · Economy', `<p class="muted small">Research is made by Research Labs. Each project gives a small bonus and can be researched up to ${DATA.techMax} times; every level costs more than the last.</p>${group('economy')}`)
      + this.panel('Archives of the Covenant · War', group('military'));
  },

  // The Chronicle: everything that happened, newest first.
  screen_log() {
    return this.panel('Chronicle', G.log.map((l) => `<div class="log ${l.cls}"><i>C${l.c}</i> ${U.esc(l.t)}</div>`).join(''));
  },

  // Achievements (js/achievements.js): every one, unlocked or with its progress.
  screen_achievements() {
    const u = Achievements.load(), all = Object.entries(Achievements.list), done = all.filter(([id]) => u[id]).length;
    const why = State.slot === 'tester' ? 'Tester mode never earns achievements.'
      : !State.achievementsAllowed() ? `This game is on <b>${State.diff().name}</b>: achievements are earned on <b>Commander</b> only.`
      : G.over ? 'This voyage is over.' : 'This game earns achievements. Each pays its Crypto Shards into the game where you earn it.';
    const tiles = all.map(([id, a]) => {
      const got = u[id];
      let prog = '';
      if (!got && a[5]) { try { const [h, n] = a[5](G); const pc = Math.max(0, Math.min(100, (h / n) * 100)); prog = `<div class="ach-bar"><i style="width:${pc}%"></i></div><small class="muted">${U.fmt1(Math.min(h, n))} / ${U.fmt1(n)}</small>`; } catch (e) { /* no progress */ } }
      return `<div class="ach ${got ? 'got' : ''}"><span class="ach-i">${a[1]}</span><div class="ach-b"><b>${U.esc(a[0])}</b><small>${U.esc(a[2])}</small>
        ${got ? `<small class="good">✓ Cycle ${got.cycle} · ${got.date}</small>` : prog}${a[3] ? `<small class="res-crypto">${DATA.resources.crypto.icon} ${a[3]}</small>` : ''}</div></div>`;
    }).join('');
    return this.panel(`Achievements (${done} / ${all.length})`, `<p class="small ${Achievements.active() ? 'muted' : 'bad'}">${why} Unlocks are kept in this browser across games.</p><div class="achgrid">${tiles}</div>`);
  },
});
