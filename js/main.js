// Voyager — turn loop, input handling and boot.

const Game = {

  endCycle() {
    if (G.over || UI.modalOpen || Tutorial.sandboxed) return;
    if (Tutorial.active) { Tutorial.nudge(); return; }
    if (UI.splash) UI.closeSplash();
    if (G.battle && G.battle.phase === 'over') Battle.close(); // a finished battle is put away (the next queued one may start)
    if (G.battle) { UI.screen = 'battle'; UI.render(); return; } // finish the battle first
    Sfx.play('cycle');
    Ships.tickMaint();
    Trade.tick();
    Missions.tick();
    Missions.autoSurvey(); // v0.123: the Exploration AI
    Economy.tick();
    Economy.record();
    Ships.repair();
    Research.tick();
    AI.tick();
    Void.tick(); // v0.128: the endgame
    Battle.checkFactions();
    G.cycle++;
    Achievements.check();
    if (G.battle) UI.screen = 'battle';
    State.save();
    UI.render();
    this.afterModal();
  },

  // Shows the next thing that needs attention: events, then the end screen.
  afterModal() {
    if (UI.modalOpen) return;
    if (Achievements.showNext()) return;
    if (G.pendingEvents.length) { UI.showEvent(); return; }
    if (G.over === 'lose' && !this.overShown) { this.overShown = true; UI.screen = 'gameover'; UI.render(); return; }
    if (G.over && !this.overShown) {
      this.overShown = true;
      const win = G.over === 'win';
      UI.modal(`<h2>${win ? (G.arbiterSlain ? 'The Arbiter Is Dead' : 'The Shroud is Silent') : 'The Covenant Ends'}</h2>
        <p class="flavor">${win
          ? (G.arbiterSlain ? 'The eye closes. Across the galaxy the Void ships go still and drift apart like ash on water. The empires are broken, the dark is quiet, and the frozen faithful in the Ark-holds will wake to a sky that belongs to them. The Covenant has won.' : 'The xenos are dead and their worlds are yours, along with the graves. The Covenant has survived, for now. The void keeps listening.')
          : 'The last colony falls. The frozen souls in the Ark-holds will never wake. Something in the dark sings over the ruins.'}</p>
        <p class="small muted">Cycle ${G.cycle} · ${G.stats.explored} systems charted · ${G.stats.battlesWon} battles won · ${G.stats.coloniesTaken} worlds taken.</p>
        <div class="btnrow">${UI.btn('New galaxy', 'newgame-confirm', '', false, 'gold')}${UI.btn('Look around', 'close')}</div>`);
    }
  },

  newGame(opts) {
    this.overShown = false;
    UI.selSys = null; UI.selShip = null; UI.lastShip = null; UI.lastWeapon = null; UI.closeSplash();
    if (State.slot === 'tester') Tester.newTestGame(opts); else State.newGame();
    UI.selSys = G.homeId;
    UI.screen = 'map';
    State.save();
    UI.render();
    if (State.slot === 'tester') { if (!opts) Tester.setup(true); return; } // first open: offer the setup over the default game
    this.welcome();
  },

  // Bot Lab: a progress overlay (plain DOM: UI.render stands still during the run), then the results.
  async botRun() {
    if (Bot.running || State.slot !== 'tester') return;
    const ov = document.createElement('div');
    ov.id = 'botoverlay';
    ov.innerHTML = `<div class="botbox"><h3>⚗ Bot Lab</h3><p id="botmsg">Starting…</p><div class="ach-bar"><i id="botbar" style="width:0%"></i></div><button class="btn" id="botcancel">Cancel</button></div>`;
    document.body.appendChild(ov);
    ov.querySelector('#botcancel').onclick = () => { Bot.cancel = true; ov.querySelector('#botmsg').textContent = 'Stopping after this game…'; };
    const o = UI.botOpts;
    await Bot.run(o, (done, total, d, i, c) => {
      ov.querySelector('#botmsg').textContent = `${DATA.difficulty[d].name}, game ${i} of ${o.games} · Cycle ${c} · ${done} of ${total} done`;
      ov.querySelector('#botbar').style.width = `${Math.round(((done + Math.min(1, c / o.cycles)) / total) * 100)}%`;
    });
    ov.remove();
    UI.screen = 'botlab';
    UI.render();
  },

  // Combat Lab (tester mode): many auto-battles between generated fleets (js/combatlab.js), with a progress box.
  async clabRun() {
    if (CombatLab.running || Bot.running || State.slot !== 'tester') return;
    const ov = document.createElement('div');
    ov.id = 'botoverlay';
    ov.innerHTML = `<div class="botbox"><h3>⚔ Combat Lab</h3><p id="botmsg">Starting…</p><div class="ach-bar"><i id="botbar" style="width:0%"></i></div><button class="btn" id="botcancel">Cancel</button></div>`;
    document.body.appendChild(ov);
    ov.querySelector('#botcancel').onclick = () => { CombatLab.cancel = true; ov.querySelector('#botmsg').textContent = 'Stopping…'; };
    const o = UI.clabOpts;
    await CombatLab.run(o, (m, total, i) => {
      ov.querySelector('#botmsg').textContent = `Matchup ${m + 1} of ${total} · battle ${i} of ${o.battles}`;
      ov.querySelector('#botbar').style.width = `${Math.round(((m + i / o.battles) / total) * 100)}%`;
    });
    ov.remove();
    UI.screen = 'combatlab';
    UI.render();
  },

  // A new real game opens with the tour, then asks for the difficulty when the tour ends or is skipped
  // (Tutorial.finish). The Assistant wakes you; before the first click the browser blocks sound, so the first click plays it.
  welcome() {
    Tutorial.start();
    if (this.gestured) Voice.trigger('first', true); else this.fresh = true;
  },

  // The difficulty is picked: apply it and the game begins.
  startWith(id) {
    if (!State.setDifficulty(id)) return;
    UI.pickingDifficulty = false;
    UI.modalOpen = false; UI.$('modal').classList.remove('show'); UI.$('modal').innerHTML = '';
    State.save();
    UI.render();
    if (!G.commander) UI.commanderEditor(true); // then you make your commander: a name and a portrait (js/commander.js)
  },

  // While the tutorial runs the game is locked: you can look around, change audio settings and use the tutorial,
  // and on its practice steps fight the practice battle. Anything else nudges the tutorial panel instead.
  tourSafe: new Set(['screen', 'close', 'tradefilter', 'selship', 'gofleets', 'gobattle', 'gocolony', 'colsys', 'colopen', 'colback', 'goyard', 'hangarsort', 'statsmetric', 'statsview', 'statsrange', 'statsscale', 'statspreset',
    'bopen', 'bshow', 'selplanet', 'mapsys', 'opensys', 'mapzoom', 'maphome', 'mapcenter', 'splashclose',
    'rules', 'officerinfo', 'tutorial', 'tutnext', 'tutback', 'tutskip', 'tutmin', 'music', 'musicplay', 'musicskip', 'musiccombat', 'musicperf', 'setopen', 'musicmode', 'voice', 'voicetest', 'sfx', 'subtitles']),
  // Actions that make their own sound (or one that follows right away), so they don't also click.
  ownSound: new Set(['officer', 'buildship', 'buildmany', 'forgemany', 'bpbuild', 'bptrade', 'forge', 'bfire', 'brestore', 'build', 'project', 'buildauto', 'bauto', 'bauto5', 'bplace', 'sfx', 'voicetest', 'difficulty']),
  tourPractice: new Set(['officer', 'bfire', 'bswapnav', 'brestore', 'bswapconfirm', 'battleauto', 'bresolve', 'bretreat', 'bdefend']),
  lockedByTour(act) {
    if (!Tutorial.active || this.tourSafe.has(act)) return false;
    return !(Tutorial.sandboxed && this.tourPractice.has(act));
  },

  // Switch between the real game and tester mode (separate save slots).
  switchSlot(slot) {
    State.save();
    State.slot = slot;
    history.replaceState(null, '', slot === 'tester' ? '#tester' : location.pathname + location.search);
    if (State.load()) { this.overShown = !!G.over; UI.selSys = G.homeId; UI.screen = 'overview'; UI.render(); if (G.difficulty === null && slot === 'main') Game.welcome(); }
    else this.newGame();
  },

  actions: {
    screen: (a) => { if (UI.screen === 'battle' && a !== 'battle' && G.battle && G.battle.phase === 'over') Battle.close(); if (a === 'buildings') UI.bColony = null; UI.screen = a; },
    slot: (a) => { Game.switchSlot(a); },
    close: () => { UI.closeModal(); },
    goach: () => { Achievements.pending = []; UI.closeModal(); UI.screen = 'achievements'; },
    // fleets and ships
    selship: (a) => { UI.selShip = UI.selShip === a ? null : a; if (UI.selShip && UI.narrow()) UI.scrollToShip = true; },
    shift: (a) => { const [sid, d] = a.split('|'); Ships.shift(sid, +d); },
    assign: (a) => { const [sid, fid] = a.split('|'); Ships.assign(sid, fid === 'hangar' ? null : +fid); },
    newfleet: (a) => { if (!Ships.canNewFleet()) return; const f = Ships.newFleet(); f.keep = true; if (a) Ships.assign(a, f.id); delete f.keep; Ships.cleanup(); },
    fit: (a) => { const [sid, slot, wid] = a.split('|'); Ships.fit(sid, +slot, wid); },
    scrap: (a) => {
      const sh = G.ships[a];
      if (!sh) return;
      const weps = sh.weapons.filter(Boolean);
      UI.modal(`<h2>Scrap "${U.esc(sh.name)}"?</h2><p>The ship is broken up and you get back <b>${U.costText(Ships.scrapRefund([sh]))}</b> (${Math.round(DATA.scrapRefund * 100)} % of a ${DATA.sizes[sh.size].name} hull's cost).</p>
        ${weps.length ? `<p class="bad">⚠ Its weapons are destroyed with it:</p><div class="wlist">${weps.map((w) => UI.weaponChip(w)).join('')}</div><p class="small muted">To keep one, swap it for a weapon from the armory first (the weapon you take out goes to the armory).</p>` : ''}
        <div class="btnrow">${UI.btn('Scrap it', 'scrap-confirm', a, false, 'danger')}${UI.btn('Cancel', 'close')}</div>`);
    },
    'scrap-confirm': (a) => { UI.closeModal(); Ships.scrap(a); if (UI.selShip === a) UI.selShip = null; },
    renamefleet: (a) => { const f = Ships.fleet(+a); if (!f) return; const n = window.prompt('Fleet name', f.name); if (n) Ships.rename(f.id, n.trim()); },
    mission: (a) => { const [fid, kind, sid] = a.split('|'); Missions.launch(+fid, kind, +sid); },
    recall: (a) => { Missions.recall(+a); },
    survey: (a) => { Missions.survey(+a); },
    autosurvey: (a) => { if (Research.exploreAI()) { G.autoSurvey = +a || 0; G.autoSurveyBroke = false; G.autoSurveyWarned = false; G.autoSurveyShort = 0; } },
    colonize: (a) => { const [sid, pi] = a.split(':').map(Number); Missions.colonize(sid, pi); },
    resetcolors: () => { Sprites.resetPlayerColors(); },
    gofleets: (a) => { UI.screen = 'fleets'; if (a) UI.selShip = null; },
    // battles
    gobattle: () => { UI.screen = 'battle'; },
    bfire: (a) => {
      const u = Battle.current(), w = u && u.weapons[+a];
      // the Interceptor Missile: first pick the ship to cover (v0.105); anything else fires at once
      // the Virus SLCM (v0.119): first pick the enemy to hack
      const eff = w && (DATA.weaponModels[w.model] || {}).effect;
      if ((eff === 'interceptor' || eff === 'virus') && Battle.ready(w)) { UI.coverPick = { w: +a, key: `${G.battle.round}:${G.battle.turn}`, mode: eff }; return; }
      UI.coverPick = null; Battle.act(+a);
    },
    bcover: (a) => { const [w, t] = String(a).split('|'); UI.coverPick = null; if (t != null && t !== '') Battle.act(+w, +t); },
    bswapnav: (a) => { UI.swapNav(+a); },
    brestore: () => { Battle.restoreTurn(); },
    hangarsort: (a) => { UI.hangarSort = a; },
    statsmetric: (a) => { // toggle a metric on or off; at least one stays, at most DATA.config.statsMax
      const on = UI.statsKeys();
      UI.statsSel = on.includes(a) ? (on.length > 1 ? on.filter((k) => k !== a) : on) : [...on, a].slice(-DATA.config.statsMax);
    },
    statsscale: (a) => { UI.statsScale = a; },
    statspreset: (a) => { const p = DATA.statsPresets[+a]; if (p) { UI.statsSel = [...p[1]]; UI.statsScale = p[1].length > 1 ? 'own' : 'shared'; } },
    statsview: (a) => { UI.statsView = a; },
    statsrange: (a) => { UI.statsRange = +a; },
    scrapf: (a) => {
      const f = Ships.scrapFilter(), [k, v] = a.split(':');
      if (k === 'rarity') f.rarity = v;
      if (k === 'size') f.sizes = f.sizes.includes(v) ? f.sizes.filter((z) => z !== v) : [...f.sizes, v];
      if (k === 'quality') f.quality = +v;
      if (k === 'fleets') f.fleets = v === '1';
      if (k === 'auto') f.auto = v === '1';
    },
    autoscrap: () => {
      const list = Ships.scrapList();
      if (!list.length) return;
      const names = list.slice(0, 8).map((s) => `<span style="color:${DATA.shipRarities[s.rarity].color}">${U.esc(s.name)}</span> <small class="muted">${DATA.shipTypes[s.type].name}</small>`).join(', ');
      UI.modal(`<h2>Scrap ${list.length} ship${list.length > 1 ? 's' : ''}?</h2><p>${names}${list.length > 8 ? ` and ${list.length - 8} more` : ''}.</p>
        <p>You get back <b>${U.costText(Ships.scrapRefund(list))}</b>. <span class="bad">⚠ Their ${Ships.weaponCount(list)} weapons are destroyed with them.</span> This can't be undone.</p>
        <div class="btnrow">${UI.btn('Scrap them', 'autoscrap-confirm', '', false, 'danger')}${UI.btn('Cancel', 'close')}</div>`);
    },
    wscrapf: (a) => {
      const f = Ships.weaponScrapFilter(), [k, v] = a.split(':');
      const tog = (arr) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
      if (k === 'rarity') f.rarity = v;
      if (k === 'size') f.sizes = tog(f.sizes);
      if (k === 'kind') f.kinds = tog(f.kinds);
      if (k === 'auto') f.auto = v === '1';
    },
    wautoscrap: () => {
      const list = Ships.weaponScrapList();
      if (!list.length) return;
      UI.modal(`<h2>Scrap ${list.length} weapon${list.length > 1 ? 's' : ''}?</h2><div class="wlist">${list.slice(0, 16).map((w) => UI.weaponChip(w)).join('')}${list.length > 16 ? ` <small class="muted">and ${list.length - 16} more</small>` : ''}</div>
        <p>You get back <b>${U.costText(Ships.weaponScrapRefund(list))}</b>. This can't be undone.</p>
        <div class="btnrow">${UI.btn('Scrap them', 'wautoscrap-confirm', '', false, 'danger')}${UI.btn('Cancel', 'close')}</div>`);
    },
    'wautoscrap-confirm': () => { UI.closeModal(); Ships.scrapWeapons(Ships.weaponScrapList().map((w) => w.id)); },
    bpbuild: (a) => { const [r, z] = a.split(':'); const s = Ships.buildBlueprint(r, z); if (s) { UI.lastShip = s.id; UI.lastScrapped = null; UI.lastWeapon = null; UI.splashShip(s); Achievements.check(); } },
    bptrade: (a) => { const [f, t] = a.split(':'); if (Ships.tradeBlueprints(f, t)) Sfx.play('rare'); },
    'autoscrap-confirm': () => { UI.closeModal(); Ships.scrapMany(Ships.scrapList().map((s) => s.id)); if (UI.selShip && !G.ships[UI.selShip]) UI.selShip = null; },
    bswapconfirm: () => { if (UI.swapPick && UI.swapPick.lane != null) Battle.swapTurn(UI.swapPick.lane); UI.swapPick = null; },
    battleauto: () => { if (G.battle && Research.canAutoBattle()) G.battle.auto = !G.battle.auto; }, // needs the Combat AI
    bresolve: () => { if (Research.canAutoBattle()) Battle.resolve(); },
    bretreat: () => { Battle.retreat(); },
    bdefend: (a) => { Battle.defendWith(a ? +a : null); },
    settle: (a) => { const [sid, pi] = a.split(':'); Colonies.settle(+sid, +pi); },
    // a = "sysId" (open that system's colonies) or "sysId:planetIdx" (open one colony).
    gocolony: (a) => {
      const [sid, pi] = String(a).split(':').map(Number);
      const s = G.systems[sid];
      if (pi != null && !isNaN(pi) && s.planets[pi] && s.planets[pi].colony) { UI.bColony = `${sid}:${pi}`; UI.screen = 'buildings'; return; } // one colony: its buildings
      UI.colSys = sid; UI.screen = 'colonies';
    },
    colsys: (a) => { UI.colSys = +a; },
    colopen: (a) => { UI.bColony = a; UI.screen = 'buildings'; }, // a colony's buildings, on the Buildings screen
    colback: (a) => { UI.bColony = null; UI.colSys = +String(a).split(':')[0]; UI.screen = 'colonies'; },
    goyard: () => { UI.screen = 'fleets'; UI.selShip = null; }, // the Shipyard is part of the Hangar (v0.82)
    demolish: (a) => {
      const [sid, pi, layer, k] = a.split(':'), { s, p } = Colonies.get(sid + ':' + pi);
      if (!p || !p.colony || !(p.colony[layer][k] > 0)) return;
      const d = DATA.buildings[k], refund = Colonies.demolishRefund(p, layer, k), fx = Colonies.demolishEffect(p, layer, k);
      const warn = fx.short.length
        ? `<p class="bad">This leaves ${fx.short.map((c) => DATA.capacities[c].name).join(' and ')} short: production drops to ${Math.round(fx.eff * 100)} %${fx.effBefore < 1 ? ` (now ${Math.round(fx.effBefore * 100)} %)` : ''}.</p>` : '';
      UI.modal(`<h2>Demolish ${U.esc(d.name)} Lv ${p.colony[layer][k]}?</h2>
        <p>On ${U.esc(Colonies.planetName(s, p))} (${DATA.layers[layer].toLowerCase()}). The slot is freed and you salvage ${Math.round(DATA.demolishRefund * 100)} % of everything invested in it:</p>
        <p><b>${U.costText(refund) || 'nothing'}</b> <span class="muted small">of ${U.costText(Colonies.invested(p, layer, k))} invested</span></p>${warn}
        <div class="btnrow">${UI.btn('Demolish', 'demolish-confirm', a, false, 'danger')}${UI.btn('Cancel', 'close')}</div>`);
    },
    'demolish-confirm': (a) => { UI.closeModal(); const [sid, pi, layer, k] = a.split(':'); Colonies.demolish(sid + ':' + pi, layer, k); },
    tutorial: () => { Tutorial.start(); },
    tutnext: () => { Tutorial.next(); },
    tutback: () => { Tutorial.back(); },
    tutskip: () => { Tutorial.finish(); },
    tutmin: () => { Tutorial.min = !Tutorial.min; },
    build: (a) => { const [sid, pi, layer, k] = a.split(':'); Colonies.build(sid + ':' + pi, layer, k); },
    buildship: (a) => { const s = Ships.build(a); if (s) { UI.lastShip = s.id; UI.lastScrapped = s.scrapped ? s : null; UI.lastWeapon = null; UI.splashShip(s); } },
    buildmany: (a) => { const [z, n] = a.split(':'); const r = Ships.buildMany(z, Math.max(1, +n || 1)); if (r.ships.length) { const last = r.ships[r.ships.length - 1]; UI.lastShip = last.id; UI.lastScrapped = null; UI.lastWeapon = null; UI.splashShips(r.ships, z, r.stop); Achievements.check(); } },
    forgemany: (a) => { const [z, n] = a.split(':'); UI.forgeAsked = Math.max(1, +n || 1); const ws = Ships.forgeMany(z, UI.forgeAsked); if (ws.length) { const last = ws[ws.length - 1]; UI.lastWeapon = last.scrapped ? null : last.id; UI.lastWeaponScrapped = last.scrapped ? last : null; UI.lastShip = null; UI.splashWeapons(ws, z); } },
    splashpick: (a) => { UI.closeSplash(); UI.screen = 'fleets'; if (G.ships[a]) { UI.selShip = a; UI.scrollToShip = true; } },
    splashclose: () => { UI.closeSplash(); },
    rules: () => { UI.rulesModal(); },
    officer: () => { Battle.useOfficer(); },
    officerpick: (a) => { UI.officerPicker(+a); },
    officerset: (a) => { const [key, fid] = a.split('|'); Ships.assignOfficer(key, fid); UI.closeModal(); },
    officeroff: (a) => { Ships.unassignOfficer(a); },
    officerinfo: (a) => { UI.officerModal(a); },
    project: (a) => { const [sid, key] = a.split(':'); Colonies.buildProject(+sid, key); },
    splashhangar: () => { const id = UI.splash; UI.closeSplash(); UI.screen = 'fleets'; if (id && G.ships[id]) UI.selShip = id; },
    forge: (a) => { const w = Ships.forge(a); if (w) { UI.lastWeapon = w.scrapped ? null : w.id; UI.lastWeaponScrapped = w.scrapped ? w : null; UI.lastShip = null; Sfx.play('forge'); if (['epic', 'legendary', 'omega'].includes(w.rarity)) setTimeout(() => Sfx.play('rare', { rate: w.rarity === 'omega' ? 0.84 : 1 }), 450); } },
    research: (a) => { Research.select(a); Research.tick(); },
    bopen: (a) => { UI.bOpen = UI.bOpen === a ? null : a; },
    bshow: (a) => { UI.bOpen = a; UI.screen = 'buildings'; },
    bauto: (a) => { Colonies.buildAuto(a); },
    bauto5: (a) => { Colonies.buildAutoMany(a, DATA.autoBatch); },
    bplace: (a) => { const [sid, pi, layer, k] = a.split(':'); Colonies.build(sid + ':' + pi, layer, k); },
    selplanet: (a) => { UI.selPlanet = UI.selPlanet === +a ? null : +a; },
    mapsys: (a) => { UI.selSys = +a; UI.screen = 'map'; StarMap.centerOn(G.systems[+a]); },
    opensys: () => { UI.openSystem(); },
    mapzoom: (a) => { StarMap.zoomBy(+a); },
    maphome: () => { StarMap.centerOn(G.systems[G.homeId]); },
    mapcenter: () => { if (UI.selSys != null) StarMap.centerOn(G.systems[UI.selSys]); },
    eventchoice: (a) => { Explore.resolveEvent(+a); UI.closeModal(); },
    music: () => { Music.toggle(); },
    musicplay: (a) => { Music.play(a); },
    musicskip: () => { Music.skip(); },
    musiccombat: () => { Music.setCombatMusic(!Music.combatMusic); },
    musicperf: () => { Music.setPerf({ auto: 'light', light: 'full', full: 'auto' }[Music.perf]); }, // Auto → On → Off
    musicmode: (a) => { Music.setMode(a); },
    voice: () => { Voice.toggle(); },
    voicetest: () => { Voice.enabled = true; Voice.savePrefs(); Voice.failedAt = {}; Voice.trigger('test', true); },
    sfx: () => { Sfx.toggle(); if (Sfx.enabled) Sfx.play('blip'); },
    subtitles: () => { Voice.subtitles = !Voice.subtitles; Voice.savePrefs(); },
    save: () => { State.save(); Log.add('Chronicle saved.'); },
    export: () => { UI.saveText = State.exportSave(); },
    tradeship: (a) => { const [p, i] = a.split(':').map(Number); const sh = Trade.buyShip(p, i); if (sh) { UI.lastShip = sh.id; UI.splashShip(sh); Achievements.check(); } },
    tradex: (a) => { const [p, i, n, list] = a.split(':'); if (Trade.exchange(+p, +i, +n || 1, list || 'rates')) Achievements.check(); },
    tradeweapon: (a) => { const [p, i] = a.split(':').map(Number); const w = Trade.buyWeapon(p, i); if (w) { UI.lastWeapon = w.id; Achievements.check(); } },
    tradeofficer: (a) => { const key = Trade.hireOfficer(+a); if (key) { UI.officerModal(key); Achievements.check(); } },
    gotrade: (a) => { UI.tradeSel = a === '' ? null : +a; UI.screen = 'trade'; },
    botdiff: (a) => { const o = UI.botOpts; o.diffs = o.diffs.includes(a) ? o.diffs.filter((d) => d !== a) : ['learning', 'adaptive', 'commander'].filter((d) => d === a || o.diffs.includes(d)); },
    botgames: (a) => { UI.botOpts.games = +a; },
    botcycles: (a) => { UI.botOpts.cycles = +a; },
    botclear: () => { Bot.clearHistory(); },
    // the commander editor (js/commander.js)
    cmdedit: () => { UI.cmdDraft = null; UI.commanderEditor(false); },
    cmdtab: (a) => { UI.commanderSet((d) => { d.tab = a; }); },
    cmdopt: (a) => { UI.commanderSet((d) => {
      if (d.tab === 'marks') { const m = d.face.marks || []; d.face.marks = m.includes(a) ? m.filter((x) => x !== a) : [...m, a]; }
      else d.face[d.tab] = a;
    }); },
    cmdcolor: (a) => { const [k, v] = a.split('|'); UI.commanderSet((d) => { d.face.colors = Object.assign({}, d.face.colors, { [k]: v }); }); },
    cmdrandom: () => { UI.commanderSet((d) => { d.face = Officers.face(); }); },
    cmdrandname: () => { UI.commanderSet((d) => { d.name = Commander.randomName(); }); },
    cmdsave: () => { UI.commanderSave(); },
    cmdcancel: () => { UI.cmdDraft = null; UI.closeModal(); },
    revive: (a) => { Ships.revive(+a); },
    gravedismiss: (a) => { Ships.dismissGrave(+a); },
    botrun: () => { Game.botRun(); },
    clabpreset: (a) => { UI.clabOpts.preset = a; },
    clabn: (a) => { UI.clabOpts.battles = +a; },
    clabrun: () => { Game.clabRun(); },
    clabclear: () => { CombatLab.clearHistory(); },
    // Combat Lab, Custom test: build the two fleets (a = 'a|S' etc.)
    clabadd: (a) => { const [s, z] = a.split('|'), o = UI.clabOpts.custom[s]; if (o.size.length < DATA.fleetMax && Ships.slotsUsed(o.size) + Ships.slotsOf(z) <= DATA.fleetSlots) o.size.push(z); },
    clabpop: (a) => { UI.clabOpts.custom[a].size.pop(); },
    clabempty: (a) => { UI.clabOpts.custom[a].size = []; },
    clabrar: (a) => { const [s, r] = a.split('|'); UI.clabOpts.custom[s].rarity = r; },
    clabkind: (a) => { const [s, k] = a.split('|'); UI.clabOpts.custom[s].kind = k; },
    setopen: (a) => { UI.setOpen = UI.setOpen || {}; UI.setOpen[a] = !UI.setOpen[a]; },
    import: () => {
      try { State.importSave(UI.$('savebox').value); Game.overShown = false; State.save(); Log.add('Save imported.'); }
      catch (e) { alertLog('Import failed: ' + e.message); }
    },
    newgame: () => {
      if (State.slot === 'tester') return Tester.setup(false);
      UI.modal(`<h2>Abandon this galaxy?</h2><p>Your current game will be lost.</p>
        <div class="btnrow">${UI.btn('Yes, start over', 'newgame-confirm', '', false, 'danger')}${UI.btn('Cancel', 'close')}</div>`);
    },
    difficulty: (a) => { Game.startWith(a); },
    // tester setup (v0.115): colonies and ships per rarity
    tset: (a) => { Tester.setStep(a); },
    tpreset: (a) => { Tester.preset(a); },
    tvoid: (a) => { Tester.setVoid(a); },
    tradefilter: (a) => { UI.tradeFilter = a || ''; }, // v1.0.1: the Trade screen's filter by trade type
    tgen: () => { Tester.generate(); },
    'newgame-confirm': () => { UI.modalOpen = false; UI.$('modal').classList.remove('show'); Game.newGame(); },
  },
};

function alertLog(msg) { Log.add(msg, 'bad'); }

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act]');
  // a click on the dark backdrop around the new-ship splash closes it (not in its first moment, so a double click doesn't)
  if (!b && UI.splash && ev.target.closest('.splash') && !ev.target.closest('.sp-box') && Date.now() - UI.splashAt > 600) { UI.closeSplash(); return; }
  if (!b || b.disabled) return;
  const fn = Game.actions[b.dataset.act];
  if (!fn) return;
  if (Game.lockedByTour(b.dataset.act)) { Tutorial.nudge(); return; }
  if (!Game.ownSound.has(b.dataset.act)) Sfx.play('click'); // actions with their own sound skip the click
  fn(b.dataset.a);
  if (G) { State.save(); UI.render(); }
});

// Hover cards on the top bar (resources and capacities). Touch: tap to show, tap elsewhere to hide.
document.addEventListener('pointerover', (ev) => {
  if (ev.pointerType !== 'mouse') return;
  UI.mouse = { x: ev.clientX, y: ev.clientY };
  const el = ev.target.closest && ev.target.closest('#top-res [data-tip]');
  if (el) UI.showTip(el);
});
document.addEventListener('pointerout', (ev) => {
  if (ev.pointerType !== 'mouse') return;
  const el = ev.target.closest && ev.target.closest('#top-res [data-tip]');
  if (el && !(ev.relatedTarget && el.contains(ev.relatedTarget))) UI.hideTip();
});
document.addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'mouse') return;
  const el = ev.target.closest && ev.target.closest('#top-res [data-tip]');
  if (el && UI.tipKey !== el.dataset.tip) UI.showTip(el); else UI.hideTip();
});
document.addEventListener('focusin', (ev) => { const el = ev.target.closest && ev.target.closest('#top-res [data-tip]'); if (el) UI.showTip(el); });
document.addEventListener('focusout', (ev) => { if (ev.target.closest && ev.target.closest('#top-res [data-tip]')) UI.hideTip(); });

// The cursor's position: hover cards follow it (UI.placeAtCursor).
document.addEventListener('pointermove', (ev) => {
  if (ev.pointerType && ev.pointerType !== 'mouse') return;
  UI.mouse = { x: ev.clientX, y: ev.clientY };
  if (UI.hintEl) UI.placeAtCursor(UI.$('hint'), UI.hintEl);
  if (UI.tipKey) { const t = UI.$('tip'); if (t && t.classList.contains('show')) UI.placeAtCursor(t, document.querySelector(`#top-res [data-tip="${UI.tipKey}"]`)); }
}, { passive: true });
// Hover cards for every other hover text: title="…" and data-hint (UI.hint / UI.showHint). Mouse only; touch
// devices keep the browser's own long-press behaviour.
document.addEventListener('pointerover', (ev) => {
  if (ev.pointerType && ev.pointerType !== 'mouse') return;
  UI.mouse = { x: ev.clientX, y: ev.clientY };
  const el = ev.target.closest && ev.target.closest('[title], [data-hint]');
  if (!el || el.closest('#top-res [data-tip]') || el.tagName === 'IFRAME') return;
  if (el !== UI.hintEl) UI.showHint(el);
});
document.addEventListener('pointerout', (ev) => {
  const el = UI.hintEl;
  if (el && !(ev.relatedTarget && el.contains(ev.relatedTarget)) && (ev.target === el || el.contains(ev.target))) UI.hideHint();
});
document.addEventListener('pointerdown', () => UI.hideHint(), true);
// a click in progress: UI.render waits for it (see UI.pressStart)
document.addEventListener('pointerdown', () => UI.pressStart(), true);
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => UI.pressEnd(), true);
window.addEventListener('blur', () => UI.pressEnd());
document.addEventListener('scroll', () => UI.hideHint(), true);
document.addEventListener('focusin', (ev) => { const el = ev.target.closest && ev.target.closest('[data-hint], [title]'); if (el && !el.closest('#top-res')) UI.showHint(el); });
document.addEventListener('focusout', () => UI.hideHint());
// a card whose element vanished in a re-render (battles update the board while you hover)
setInterval(() => { if (UI.hintEl && !UI.hintEl.isConnected) UI.hideHint(); }, 300);

// Sliders and other inputs use data-input instead of data-act.
document.addEventListener('input', (ev) => {
  const el = ev.target.closest('[data-input]');
  if (el && el.dataset.input === 'volume') Music.setVolume(el.value / 100);
  if (el && el.dataset.input === 'voicevol') Voice.setVolume(el.value / 100);
  if (el && el.dataset.input === 'sfxvol') Sfx.setVolume(el.value / 100);
  if (el && el.dataset.input === 'claboff') UI.clabOpts.custom.a.officer = el.value || null; // Combat Lab: side A's officer
  if (el && el.dataset.input === 'cmdname' && UI.cmdDraft) UI.cmdDraft.name = el.value.slice(0, Commander.maxName);
  if (el && el.dataset.input === 'shipcolor') {
    Sprites.setPlayerColor(el.dataset.mat, el.value);
    const prev = document.getElementById('color-preview');
    if (prev) prev.innerHTML = UI.colorPreview();
  }
});

// Hangar: drag a ship card onto a fleet slot (its lane; the others move along) or into the hangar.
document.addEventListener('dragstart', (ev) => {
  const card = ev.target.closest && ev.target.closest('[data-dragship]');
  if (!card) return;
  if (Tutorial.active) { ev.preventDefault(); Tutorial.nudge(); return; }
  ev.dataTransfer.setData('text/plain', 'ship:' + card.dataset.dragship);
  ev.dataTransfer.effectAllowed = 'move';
  UI.dragShip = card.dataset.dragship;
  card.classList.add('dragging');
});
document.addEventListener('dragend', () => { UI.dragShip = null; document.querySelectorAll('.dragging, .dragover').forEach((x) => x.classList.remove('dragging', 'dragover')); });
document.addEventListener('dragover', (ev) => {
  if (!UI.dragShip) return;
  const el = ev.target.closest && ev.target.closest('[data-dropship]');
  if (!el) return;
  ev.preventDefault();
  document.querySelectorAll('.dragover').forEach((x) => x !== el && x.classList.remove('dragover'));
  el.classList.add('dragover');
});
document.addEventListener('drop', (ev) => {
  if (!UI.dragShip) return;
  const el = ev.target.closest && ev.target.closest('[data-dropship]');
  const id = UI.dragShip;
  UI.dragShip = null;
  if (!el || !G) return;
  ev.preventDefault();
  const d = el.dataset.dropship;
  if (d === 'hangar') { if (!Ships.place(id, null)) Log.add('The hangar is full.', 'bad'); }
  else { const [fid, pos] = d.split('|').map(Number); Ships.place(id, fid, pos); }
  UI.selShip = id;
  State.save(); UI.render();
});

// Battle: drag the acting ship onto another of your lanes to swap places.
document.addEventListener('dragstart', (ev) => {
  const card = ev.target.closest && ev.target.closest('[data-drag]');
  if (card && Tutorial.active && !Tutorial.sandboxed) { ev.preventDefault(); Tutorial.nudge(); return; }
  if (card) {
    ev.dataTransfer.setData('text/plain', 'swap'); ev.dataTransfer.effectAllowed = 'move';
    // open the drop slots between your ships (after the browser has taken its drag picture)
    // every drop slot is exactly as big as a ship card, and the cards keep their size (v0.109); if they don't all fit,
    // the row scrolls sideways (the browser scrolls it while you drag near its edge), the dragged card staying put
    const row = document.querySelector('.bside.player');
    const r = card.getBoundingClientRect();
    if (row) { row.style.setProperty('--slot-w', `${Math.round(r.width)}px`); row.style.setProperty('--slot-h', `${Math.round(r.height)}px`); }
    setTimeout(() => {
      card.classList.add('dragging');
      if (!row) return;
      row.classList.add('dragging-ship');
      row.scrollLeft += card.getBoundingClientRect().left - r.left;
    }, 0);
  }
});
document.addEventListener('dragover', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-droplane]');
  const cur = G && G.battle && Battle.current();
  if (!el || !cur || !Battle.waiting() || !Battle.canSwapTo(cur, +el.dataset.droplane)) return;
  ev.preventDefault();
  document.querySelectorAll('.dragover').forEach((x) => x !== el && x.classList.remove('dragover'));
  el.classList.add('dragover');
  if (!el.classList.contains('dropgap')) UI.previewMove(+el.dataset.droplane); // a drop slot already shows where it goes
});
document.addEventListener('dragend', () => { UI.previewMove(null); document.querySelectorAll('.dragging-ship').forEach((x) => { x.classList.remove('dragging-ship'); x.scrollLeft = 0; }); });
document.addEventListener('dragleave', (ev) => { const el = ev.target.closest && ev.target.closest('[data-droplane]'); if (el) el.classList.remove('dragover'); });
document.addEventListener('drop', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-droplane]');
  if (!el || !G || !G.battle) return;
  ev.preventDefault();
  UI.previewMove(null);
  // like the ◀ ▶ arrows: the drop plans the move, and "⇄ Confirm" below makes it (Cancel forgets it)
  const b = G.battle, cur = Battle.current(), lane = +el.dataset.droplane;
  if (cur && Battle.waiting() && Battle.canSwapTo(cur, lane)) UI.swapPick = { key: `${b.round}:${b.turn}`, lane };
  UI.render();
});
// The map draws its names with the VT323 web font: redraw once it has arrived.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (typeof UI !== 'undefined' && G && UI.screen === 'map') { const cv = UI.$('mapcanvas'); if (cv) StarMap.draw(cv); } });
window.addEventListener('resize', () => {
  if (typeof UI === 'undefined' || !G) return;
  if (UI.screen === 'battle') { UI.fitBattle(); UI.sizeOfficerCard(); UI.drawBattleArrow(); }
  if (UI.screen === 'map') {
    const n = UI.narrow();
    if (n !== UI.wasNarrow) { UI.wasNarrow = n; UI.render(); } // the hint text differs on phones
    else { const cv = UI.$('mapcanvas'); if (cv) StarMap.draw(cv); }
  }
});

document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'TEXTAREA' || (ev.target.tagName === 'INPUT' && ev.target.type === 'text')) return; // typing (the commander's name)
  if (UI.splash && ['Space', 'Enter', 'Escape'].includes(ev.code)) { ev.preventDefault(); if (Date.now() - UI.splashAt > 400) UI.closeSplash(); return; }
  if (ev.code === 'Space' || ev.code === 'Enter') { ev.preventDefault(); if (!UI.modalOpen) Game.endCycle(); }
  if (ev.code === 'Escape' && UI.modalOpen && !UI.pickingDifficulty && UI.$('modal').querySelector('.rules')) { UI.closeModal(); return; }
  if (ev.code === 'Escape') { if (UI.selShip) UI.selShip = null; else if (UI.selPlanet != null) UI.selPlanet = null; else UI.selSys = null; UI.render(); }
});

window.addEventListener('DOMContentLoaded', () => {
  UI.$('version').textContent = `v${VERSION.number}`;
  UI.$('version').title = `Voyager v${VERSION.number} · ${VERSION.date}`;
  UI.$('btn-end').onclick = () => Game.endCycle();
  // Music: browsers only allow sound after the first click or key press.
  Music.loadPrefs();
  UI.$('btn-music').onclick = (ev) => { ev.stopPropagation(); if (!Music.timer && Music.enabled) Music.start(); else Music.toggle(); UI.renderTop(); if (UI.screen === 'settings') UI.render(); };
  // Only refresh the top bar here: a full re-render would replace the element being clicked and swallow the click.
  Voice.init();
  Sfx.loadPrefs();
  // The first click or key: music starts and the Assistant greets you (a new game gets its own greeting).
  const firstGesture = () => { Game.gestured = true; Voice.activated = true; Sfx.warm(); Music.start(); if (!UI.pickingDifficulty) Voice.trigger(Game.fresh ? 'first' : 'start'); Game.fresh = false; UI.renderTop(); };
  document.addEventListener('pointerdown', firstGesture, { once: true });
  document.addEventListener('keydown', firstGesture, { once: true });
  // Side menu: only ☰ opens or closes it (it never collapses on its own); the choice is kept in this browser.
  try { if (localStorage.getItem('voyager-nav') === 'collapsed') document.body.classList.add('nav-collapsed'); } catch (e) { /* no storage */ }
  UI.$('btn-menu').onclick = () => {
    const c = document.body.classList.toggle('nav-collapsed');
    try { localStorage.setItem('voyager-nav', c ? 'collapsed' : 'open'); } catch (e) { /* no storage */ }
  };
  if (location.hash === '#tester' || location.hash === '#admin') { // #admin: the old name
    State.slot = 'tester';
    if (location.hash === '#admin') history.replaceState(null, '', '#tester');
  }
  if (State.load()) {
    UI.selSys = G.homeId;
    UI.render();
    if (G.over) Game.overShown = true;
    if (G.over === 'lose') { UI.screen = 'gameover'; UI.render(); }
    if (G.difficulty === null && State.slot === 'main') Game.welcome(); // closed before the game was set up: tour, then difficulty
  } else {
    Game.newGame(); // starts the tutorial
  }
  setInterval(() => State.save(), 10000);
  // Battles: enemy ships (and yours on Auto) act one at a time so you can follow along.
  setInterval(() => {
    if (Bot.running) return;
    if (G && G.battle && G.battle.phase === 'over' && G.battleQueue.length && !UI.modalOpen) {
      G.battle.overTicks = (G.battle.overTicks || 0) + 1;
      if (G.battle.overTicks >= 5) { Battle.close(); State.save(); UI.render(); } // the next battle starts on its own (about 3 s)
      return;
    }
    if (Bot.running || !G || !G.battle || G.battle.phase !== 'fight' || UI.screen !== 'battle' || UI.modalOpen) return;
    // a new fight on screen holds for DATA.battleStartMs before the first shot, so it doesn't land on the warning
    if (Battle.heldFor !== G.battle) { Battle.heldFor = G.battle; Battle.holdUntil = Date.now() + DATA.battleStartMs; }
    if (Date.now() < Battle.holdUntil) return;
    // v0.109: after every action (yours too) the board pauses (DATA.battlePace) so each shot and move can be followed
    const beat = G.battle.beat;
    if (beat && Date.now() < beat.t + beat.ms) return;
    if (Battle.step()) { State.save(); UI.render(); }
  }, 150);
  window.addEventListener('beforeunload', () => State.save());
});

// Letting go of the effects slider plays a blip at the new volume.
document.addEventListener('change', (ev) => { const el = ev.target.closest && ev.target.closest('[data-input="sfxvol"]'); if (el) Sfx.play('blip'); });
// the commander editor's colour pickers (redraw once a colour is chosen, not while dragging)
document.addEventListener('change', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-input="cmdcolor"]');
  if (el && UI.cmdDraft) UI.commanderSet((d) => { d.face.colors = Object.assign({}, d.face.colors, { [el.dataset.key]: el.value }); });
});
