// Voyager — tester mode: a separate save slot with a ready-made empire for testing.
// Open it from Settings or by adding #tester to the address. The real save is never touched.

const Tester = {
  extraColonies: 3,
  explored: 10,
  startCycle: 50, // the tester game opens at this Cycle, after simulating the Cycles before it
  maxColonies: 12, maxShips: 40,
  // The setup (v0.115): how many extra colonies, and ships per rarity (null = the showcase fleets). Kept in localStorage.
  defaults: { colonies: 3, ships: null },
  showcaseShips: { normal: 8, strong: 10, epic: 3, legendary: 1, omega: 1, void: 0 }, // what the showcase fleets hold
  presets: {
    showcase: { label: 'Showcase', ships: null },
    mixed: { label: 'Mixed', ships: { normal: 10, strong: 8, epic: 4, legendary: 2, omega: 1, void: 0 } },
    elite: { label: 'Elite', ships: { normal: 0, strong: 0, epic: 4, legendary: 6, omega: 4, void: 0 } },
    none: { label: 'No ships', ships: { normal: 0, strong: 0, epic: 0, legendary: 0, omega: 0, void: 0 } },
  },
  // every rarity the setup offers: the public ones and the hidden Void (not enumerable in DATA.shipRarities)
  rarities() { return [...Object.keys(DATA.shipRarities), 'void']; },
  loadOpts() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem('voyager_tester_setup')); } catch (e) { o = null; }
    return this.cleanOpts(o || this.defaults);
  },
  saveOpts(o) { try { localStorage.setItem('voyager_tester_setup', JSON.stringify(o)); } catch (e) { /* private mode */ } },
  cleanOpts(o) {
    const clamp = (v, hi) => Math.max(0, Math.min(hi, Math.round(+v) || 0));
    const out = { colonies: clamp(o && o.colonies !== undefined ? o.colonies : this.defaults.colonies, this.maxColonies), ships: null, voidMode: !!(o && o.voidMode) };
    if (o && o.ships) { out.ships = {}; for (const r of this.rarities()) out.ships[r] = clamp(o.ships[r], this.maxShips); }
    return out;
  },

  // The setup window: shown over a fresh tester game (first open) or before regenerating one.
  draft: null,
  setup(first) {
    this.draft = this.loadOpts();
    this.setupFirst = !!first;
    this.showSetup();
  },
  showSetup() {
    const d = this.draft, ships = d.ships || this.showcaseShips;
    const step = (key, v, hi) => `<span class="tstep">${UI.btn('−', 'tset', key + ':-1', v <= 0, 'small')}<b>${v}</b>${UI.btn('+', 'tset', key + ':1', v >= hi, 'small')}</span>`;
    const rows = this.rarities().map((r) => [r, DATA.shipRarities[r]]).map(([r, def]) => `<div class="tsetrow"><span style="color:${def.color}">${def.name}</span>${step(r, ships[r] || 0, this.maxShips)}</div>`).join('');
    const total = Object.values(ships).reduce((a, b) => a + b, 0);
    const presets = Object.entries(this.presets).map(([k, p]) => UI.btn(p.label, 'tpreset', k, false, JSON.stringify(p.ships) === JSON.stringify(d.ships) ? 'small gold' : 'small')).join('');
    UI.modal(`<h2>${this.setupFirst ? 'Set up the tester game' : 'Regenerate the tester game?'}</h2>
      <p>A new random test galaxy${this.setupFirst ? ' (the one behind this window uses the last setup)' : ' replaces this one'}. Your real game is not touched.</p>
      <div class="tsetrow"><span>Extra colonies</span>${step('colonies', d.colonies, this.maxColonies)}</div>
      <div class="tsetrow"><span>Endgame</span><span class="btnrow">${UI.seg('tvoid', [[0, 'Normal'], [1, '☠ Void attack', 'Start with both alien headquarters fallen: the Void attacks, the Arbiter waits somewhere uncharted']], d.voidMode ? 1 : 0)}</span></div>
      <h3>Ships</h3><div class="btnrow">${presets}</div>
      ${rows}
      <p class="muted">${d.ships ? `${total} ship${total === 1 ? '' : 's'} of random hulls, packed into fleets (one per Orbital Shipyard); the rest wait in the hangar.` : 'Showcase: three fleets (mixed, full, a 7-ship swarm) and a hangar of every size and rarity.'}</p>
      <div class="btnrow">${UI.btn(this.setupFirst ? 'Generate' : 'Regenerate', 'tgen', '', false, this.setupFirst ? 'gold' : 'danger')}${UI.btn(this.setupFirst ? 'Keep this one' : 'Cancel', 'close')}</div>`);
  },
  setStep(a) {
    const [key, dv] = a.split(':');
    const d = this.draft;
    if (key === 'colonies') d.colonies = Math.max(0, Math.min(this.maxColonies, d.colonies + +dv));
    else {
      if (!d.ships) d.ships = Object.assign({}, this.showcaseShips); // editing the showcase turns it into a custom setup
      d.ships[key] = Math.max(0, Math.min(this.maxShips, (d.ships[key] || 0) + +dv));
    }
    this.showSetup();
  },
  setVoid(a) { this.draft.voidMode = +a === 1; this.showSetup(); },
  preset(k) { const p = this.presets[k]; if (!p) return; this.draft.ships = p.ships ? Object.assign({}, p.ships) : null; this.showSetup(); },
  generate() {
    const o = this.cleanOpts(this.draft || this.defaults);
    this.saveOpts(o);
    UI.modalOpen = false; UI.$('modal').classList.remove('show'); UI.$('modal').innerHTML = '';
    Game.newGame(o);
  },

  // A fresh galaxy, then: more systems charted, three extra colonies with random buildings, and full stores.
  newTestGame(opts) {
    opts = this.cleanOpts(opts || this.loadOpts());
    const nCol = opts.colonies;
    State.newGame();
    G.difficulty = 'learning';
    G.commander = Commander.random();
    G.techs.econai = 1; // the Economy AI, so Auto building works in tests
    G.techs.exploreai = 1; // the Exploration AI (v0.123), so Auto survey works in tests
    G.techs.combatai = 1; // the Combat AI, so battle Auto and Resolve instantly work
    const home = G.systems[G.homeId];
    const dH = U.distances(home.id);
    const aiHomes = Object.values(G.ai).map((a) => a.homeId);

    // Chart the nearest systems.
    const byDist = G.systems.slice().sort((a, b) => dH[a.id] - dH[b.id]);
    for (const s of byDist.slice(0, this.explored)) if (!s.explored) { s.explored = true; if (s.id !== G.homeId) G.stats.explored++; }
    // a trading post with every service (ships, exchange, officers, weapons) next door, and the usual chance in the other charted systems
    const near = byDist.slice(0, this.explored).filter((s) => s.id !== G.homeId && (!s.owner || s.owner === 'player'));
    near.forEach((s, i) => { const p = Trade.maybeSpawn(s, i === 0); if (p && i === 0) { p.services = Object.keys(DATA.trade.services); Trade.restock(p); } });
    Galaxy.grow();

    // Candidate planets: other worlds at home first, then free worlds in charted neighbouring systems.
    const free = (s) => s.planets.filter((p) => !p.colony && (p.slots.surface || p.slots.orbit));
    const picks = U.shuffle(free(home)).slice(0, Math.min(2, nCol));
    const out = picks.map((p) => ({ s: home, p }));
    for (const s of byDist) {
      if (out.length >= nCol) break;
      if (s.id === home.id || !s.explored || s.owner || aiHomes.includes(s.id) || Missions.guard(s)) continue;
      const ps = free(s);
      if (ps.length) out.push({ s, p: ps[Math.floor(Math.random() * ps.length)] });
    }

    for (const { s, p } of out) {
      Colonies.found(s.id, p.idx, 'player', this.randomLayer(p, 'surface'), this.randomLayer(p, 'orbit'));
      p.colony.founded = 1;
    }
    // Ships of the custom setup: random hulls of each rarity, largest first, packed into as few fleets as fit
    const custom = [];
    if (opts.ships) for (const [r, n] of Object.entries(opts.ships)) for (let i = 0; i < n; i++) custom.push([U.pick(this.hullTypes()), r]);
    custom.sort((a, b) => DATA.sizes[DATA.shipTypes[b[0]].size].slots - DATA.sizes[DATA.shipTypes[a[0]].size].slots);
    const packs = this.pack(custom.map(([t]) => DATA.sizes[DATA.shipTypes[t].size].slots));
    // one fleet per Orbital Shipyard: the Home Guard and the test fleets need a yard each (level 1, on colonies with orbit room)
    const wantYards = Math.ceil((1 + (opts.ships ? packs : 3)) / DATA.fleetsPerYard);
    for (const { p } of [...out, ...Colonies.playerPlanets()]) {
      if (Colonies.yards().length >= wantYards) break;
      if (!p.colony.orbit.shipyard && Colonies.slotsUsed(p, 'orbit') < Colonies.slots(p, 'orbit')) p.colony.orbit.shipyard = 1;
    }
    // not enough free orbit slots: a yard replaces another orbit building (fixCaps below makes up for lost capacity)
    for (const { p } of Colonies.playerPlanets()) {
      if (Colonies.yards().length >= wantYards) break;
      const o = p.colony.orbit, other = Object.keys(o).find((k) => k !== 'shipyard' && o[k] > 0);
      if (!o.shipyard && other && Colonies.slots(p, 'orbit') > 0) { delete o[other]; o.shipyard = 1; }
    }
    this.fixCaps();

    // Ships of every size and rarity: three fleets (one per shipyard) showing the fleet space rules (DATA.fleetSlots,
    // DATA.fleetMax): a mixed fleet with room left, a full one (10 slots) and a swarm at the ship limit (7 Small);
    // plus a hangar, spare weapons and the Graveyard.
    const add = (type, rarity, fleet) => { const sh = Ships.make(type, { rarity }); sh.paid = Ships.buildCost(sh.size); G.ships[sh.id] = sh; if (fleet) fleet.ships.push(sh.id); return sh; };
    const testFleets = [];
    if (opts.ships) {
      // the custom setup: fleets as long as the yards allow, the rest in the hangar
      let f = null;
      for (const [t, r] of custom) {
        const size = DATA.shipTypes[t].size;
        if (!f || !Ships.fits(f, size)) {
          f = testFleets.find((x) => Ships.fits(x, size)) || null;
          if (!f && Ships.canNewFleet()) { f = Ships.newFleet(); testFleets.push(f); }
        }
        add(t, r, f);
      }
      // the Virus SLCM on the first Medium hull
      const m = testFleets.flatMap((x) => Ships.fleetShips(x)).find((s) => s.size === 'M');
      if (m) m.weapons[m.weapons.length - 1] = Ships.makeWeapon('M', m.rarity, null, 'virus');
    } else {
      const strike = Ships.newFleet('Ash Lance'); // 9 of 10 slots
      add('destroyer', 'legendary', strike); add('frigate', 'epic', strike); add('corvette', 'strong', strike); add('heavy', 'strong', strike); add('fighter', 'normal', strike);
      const wolves = Ships.newFleet('Grey Vigil'); // 10 of 10 slots
      add('battleship', 'omega', wolves); add('carrier', 'strong', wolves); add('gunboat', 'normal', wolves); add('scout', 'strong', wolves); add('fighter', 'strong', wolves);
      const swarm = Ships.newFleet('Needle Swarm'); // 7 ships, the limit
      for (const [t, r] of [['fighter', 'strong'], ['scout', 'normal'], ['heavy', 'epic'], ['fighter', 'normal'], ['heavy', 'strong'], ['scout', 'strong'], ['fighter', 'normal']]) add(t, r, swarm);
      for (const [t, r] of [['carrier', 'strong'], ['frigate', 'normal'], ['fighter', 'epic'], ['scout', 'normal'], ['heavy', 'normal'], ['gunboat', 'strong']]) add(t, r, null);
      testFleets.push(strike, wolves, swarm);
      // the armory: every weapon model (guns and specials) once for each hull size, at the lowest rarity that rolls it, to swap in
      for (const z of ['S', 'M', 'L']) for (const [k, m] of Object.entries(DATA.weaponModels)) if (m.weight > 0) G.armory.push(Ships.makeWeapon(z, m.from || 'normal', null, k));
      // blueprints (v0.112): enough of each rarity to build and to trade up
      G.blueprints = { normal: 120, strong: 12, epic: 3, legendary: 10, omega: 2 };
      // special weapons (v0.102): the Ash Lance's Epic Frigate carries a Virus SLCM (the others are in the armory)
      const frig = Ships.fleetShips(strike).find((s) => s.type === 'frigate');
      if (frig) frig.weapons[frig.weapons.length - 1] = Ships.makeWeapon('M', frig.rarity, null, 'virus');
    }

    this.simulate(this.startCycle);
    // the simulated Cycles spend the stores, so the tester starts with full stores again, and with a fresh raid to try a defense battle
    for (const k in G.res) G.res[k] = k === 'crypto' ? 60 : 1500;
    G.pendingEvents = [];
    // a raid composed the way the xenos do it (AI.composeRaid: mixed sizes, one fleet's space), two Cycles out
    const target = AI.pickTarget('chorus');
    if (target) G.threats.push({ id: 't' + (G.nextThreatId++), owner: 'chorus', name: 'Chorus Raid', target: target.s.id, eta: 2, total: 2, ships: AI.composeRaid('chorus', AI.raidPower()) });
    // officers: two more, one of them a Legend, each leading a fleet (the first one leads the Home Guard, if it still exists)
    const fresh = Officers.generate(2);
    let n = Object.keys(G.officerDefs).length + 1;
    const hire = (def) => { let key; do key = 'o' + n++; while (G.officerDefs[key]); G.officerDefs[key] = def; G.officers[key] = true; return key; };
    const legends = Officers.legendsLeft();
    hire(fresh.o1); hire(legends.length ? Officers.legendDef(U.pick(legends)) : fresh.o2);
    const idleOfficers = Object.keys(G.officers).filter((k) => !Ships.officerFleet(k));
    for (const f of testFleets) if (G.fleets.includes(f) && !f.officer && idleOfficers.length) f.officer = idleOfficers.shift();
    // the Graveyard (Learning): two fallen ships to revive
    for (const [t, r] of [['frigate', 'epic'], ['destroyer', 'strong']]) { const sh = Ships.make(t, { rarity: r }); sh.paid = Ships.buildCost(sh.size); Ships.bury(sh, 'a test battle'); }
    // pity: one Normal hull short of the guaranteed Strong one (DATA.pity.hard)
    G.pity = Object.assign(G.pity || {}, { normals: DATA.pity.hard - 2, reliefUsed: false });
    // two construction sites, so the "In construction" list has something in it
    for (const key of ['miningfleet', 'collector', 'mine', 'lab']) {
      if (Colonies.playerPlanets().reduce((a, { p }) => a + (p.colony.build || []).length, 0) >= 2) break;
      const spot = (Colonies.placements(key) || []).find((x) => !x.why);
      if (spot) Colonies.build(spot.ref, spot.layer, key);
    }
    for (const k in G.res) G.res[k] = k === 'crypto' ? 60 : 1500;
    this.fixCaps(); // again: the Combat AI's Compute, new fleets and sites can push a capacity over
    G.tester = true;
    G.log = [];
    const shipNote = opts.ships ? Object.values(opts.ships).reduce((a, b) => a + b, 0) + ' test ships (' + Object.entries(opts.ships).filter(([, n]) => n).map(([r, n]) => n + ' ' + DATA.shipRarities[r].name).join(', ') + ') in ' + testFleets.length + ' fleets and the hangar'
      : 'the Home Guard and three fleets (mixed, full, a 7-ship swarm)';
    // v0.128: start in the Void endgame (both headquarters fallen, the Void awake, the Arbiter placed)
    if (opts.voidMode) {
      for (const id of AI.ids) { G.ai[id].hqFallen = true; G.ai[id].fallenAt = G.cycle; }
      Void.begin(true);
    }
    Log.add('Tester mode: ' + (opts.voidMode ? '☠ the Void endgame (both headquarters fallen); ' : '') + out.length + ' extra colonies with random buildings; ' + shipNote + ', officers incl. a Legend, special weapons (a Virus SLCM), every weapon model in every size in the armory, the Graveyard, a raid on its way, Economy, Combat and Exploration AI researched.');
  },

  // Hull types the shipyards build (no monsters or structures).
  hullTypes() { return Object.keys(DATA.shipTypes).filter((k) => !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure); },
  // How many fleets a list of ship sizes (in slots, largest first) fills, first fit.
  pack(sizes) {
    const bins = [];
    for (const k of sizes) { const b = bins.find((x) => x.n < DATA.fleetMax && x.used + k <= DATA.fleetSlots); if (b) { b.n++; b.used += k; } else bins.push({ n: 1, used: k }); }
    return bins.length;
  },

  // Runs n Cycles with the same turn order as Game.endCycle, but without the screen or sounds: production,
  // missions, research, the xenos and their raids. Cycles are numbered 0..n-1, so the game opens at Cycle n.
  simulate(n) {
    const quiet = Sfx.quiet;
    Sfx.quiet = true;
    try {
      G.cycle = 0;
      for (let i = 0; i < n; i++) {
        Ships.tickMaint();
        Trade.tick();
        Missions.tick();
        Economy.tick();
        Economy.record();
        Ships.repair();
        Research.tick();
        AI.tick();
        Battle.checkFactions();
        this.settleBattles();
        G.cycle++;
      }
    } finally { Sfx.quiet = quiet; }
  },

  // Any battle the simulated Cycles start is fought out on the spot: the strongest free fleet defends, then it resolves.
  settleBattles() {
    for (let guard = 0; G.battle && guard < 40; guard++) {
      const b = G.battle;
      if (b.phase === 'setup') { const f = Ships.byReadiness(G.fleets.filter((x) => !x.mission && x.ships.length))[0]; Battle.defendWith(f ? f.id : null); }
      else if (b.phase === 'fight') Battle.resolve();
      else Battle.close();
      if (G.battle === b && b.phase === 'setup') { b.fleetId = null; b.phase = 'fight'; Battle.begin(); }
    }
  },

  // Random buildings at random levels (1–4) for one layer of a planet, filling its slots.
  randomLayer(p, layer) {
    const out = {};
    const n = p.slots[layer] || 0;
    const fits = Object.keys(DATA.buildings).filter((k) => {
      const d = DATA.buildings[k];
      if (!d.layers.includes(layer)) return false;
      if (d.gathers && !(Economy.rating(p, d.gathers) > 0 || (d.also && Economy.rating(p, d.also) > 0))) return false;
      return true;
    });
    for (let i = 0; i < n && fits.length; i++) {
      const k = fits.splice(Math.floor(Math.random() * fits.length), 1)[0];
      out[k] = 1 + Math.floor(Math.random() * 4);
    }
    return out;
  },

  // Raise capacity buildings until nothing is over its cap, so the test game starts without rationing.
  fixCaps() {
    const providers = { power: ['fusion', 'solar'], infra: ['dome', 'ring'], compute: ['cogitator'] };
    for (let guard = 0; guard < 200; guard++) {
      const c = Economy.caps();
      const short = Object.keys(providers).find((k) => c[k].used > c[k].cap);
      if (!short) return;
      let done = false;
      for (const { p } of U.shuffle(Colonies.playerPlanets().slice())) {
        for (const layer of ['surface', 'orbit']) {
          for (const key of providers[short]) {
            if (!DATA.buildings[key].layers.includes(layer)) continue;
            if (p.colony[layer][key] > 0) { p.colony[layer][key]++; done = true; }
            else if (Colonies.slotsUsed(p, layer) < Colonies.slots(p, layer)) { p.colony[layer][key] = 1; done = true; }
            if (done) break;
          }
          if (done) break;
        }
        if (done) break;
      }
      if (!done) { // no free slot anywhere: grow the capital's power plant
        const cap = G.systems[G.homeId].planets[G.homePlanet].colony;
        const key = { power: 'fusion', infra: 'dome', compute: 'cogitator' }[short];
        const layer = cap.surface[key] ? 'surface' : 'orbit';
        cap[layer][key] = (cap[layer][key] || 0) + 1;
      }
    }
  },
};
