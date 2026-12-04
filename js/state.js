// Voyager — game state, empire modifiers, save/load.

let G = null;

const State = {
  // The save format. Bump it when the format changes: saves of another version start a new game instead of breaking.
  saveVersion: 85,
  newGame() {
    G = {
      version: State.saveVersion,
      cycle: 1,
      officerDefs: Officers.generate(1), // this game's officers (one at the start), rolled (js/officers.js); DATA.officers reads them
      officers: null,     // officers you command, by key (set below)
      graveyard: [],      // fallen ships that can be revived (Learning only; Ships.bury)
      pity: { normals: 0, reliefUsed: false }, // pity systems (DATA.pity): Normal hulls in a row, relief fleet sent
      difficulty: null,   // chosen right after the galaxy is made (State.setDifficulty); null = not picked yet
      commander: null,    // you: { name, face } (js/commander.js), made right after the difficulty; null = not made yet
      res: { metal: 500, rare: 100, organics: 150, electronics: 30, chemicals: 200, research: 0, crypto: 1 },
      systems: [],
      ships: {},          // every Covenant ship card, by id (js/ships.js)
      fleets: [],         // [{ id, name, ships: [shipId], mission }]
      armory: [],         // spare weapons
      surveys: [],        // survey probes on their way: [{ target, eta, total }]
      expeditions: [],    // colony expeditions on their way: [{ target, eta, total }]
      threats: [],        // alien raids on their way
      battle: null,       // the battle being fought (js/battle.js)
      battleQueue: [],
      nextFleetId: 1, nextShipId: 1, nextWeaponId: 1, nextThreatId: 1,
      homeId: 0,
      techs: {},
      researching: 'scanning',
      researchProgress: 0,
      ai: {
        chorus: { ore: 40, homeId: null, alive: true, aggro: 1.0 },
        remnant: { ore: 40, homeId: null, alive: true, aggro: 0.8 },
      },
      log: [],
      history: [],
      trade: [],          // trading posts found (js/trade.js)
      nextTradeId: 1,
      cheapOrbitNoted: true, // v0.112.4: no orbit buildings from before the orbit price fix in a new game (State.load)
      pendingEvents: [],
      reports: [],
      lastSeen: Date.now(),
      over: null,
      stats: { explored: 0, battlesWon: 0, battlesLost: 0, coloniesTaken: 0 },
    };
    G.officers = Object.fromEntries(Object.keys(G.officerDefs).map((k) => [k, true]));
    Galaxy.generate();
    Galaxy.placeStarts();
    Log.add('The Covenant fleet arrives at the edge of the Shroud. The homeworld is ash behind it, and the void ahead is full of things that hunger.', 'story');
    Log.add('Send your probes into the dark. Find worlds. Survive.', 'story');
    Log.add('Open the Star Map, pick a "?" system and send a survey probe to chart it.', 'story');
  },

  // Difficulty of this game (DATA.difficulty); saves from before difficulties existed are Learning.
  diff() {
    const d = DATA.difficulty[G && G.difficulty] || DATA.difficulty.learning;
    return d.adapt ? this.adaptive(d) : d;
  },
  // Adaptive: 0 (like Learning) … 1 (like Commander), by colonies founded besides the capital.
  adaptLevel() {
    const d = DATA.difficulty.adaptive;
    const n = (typeof AI !== 'undefined' && G && G.systems) ? AI.foundedColonies() : 0;
    return Math.max(0, Math.min(1, n / d.adapt.colonies));
  },
  adaptive(d) {
    const t = this.adaptLevel(), L = DATA.difficulty.learning, C = DATA.difficulty.commander, mix = (a, b) => a + (b - a) * t;
    return Object.assign({}, d, {
      level: t,
      raids: { graceColonies: L.raids.graceColonies, chance: mix(L.raids.chance, C.raids.chance), cooldown: Math.round(mix(L.raids.cooldown, C.raids.cooldown)), strength: mix(L.raids.strength, C.raids.strength) },
      ai: { income: mix(L.ai.income, C.ai.income), bias: mix(L.ai.bias, C.ai.bias), startOre: d.ai.startOre },
    });
  },
  // A price after the difficulty's cost multiplier (rounded up). what: a price the difficulty may exempt ('colonize').
  cost(c, what) { const d = this.diff(), m = what && (d.exempt || []).includes(what) ? 1 : d.costMult, out = {}; for (const k in c) out[k] = m === 1 ? c[k] : Math.ceil(c[k] * m); return out; },
  // Later achievements can only be unlocked on difficulties that allow them.
  achievementsAllowed() { return !!this.diff().achievements; },
  // Sets the difficulty of a freshly generated game and applies its starting conditions.
  setDifficulty(id) {
    const d = DATA.difficulty[id];
    if (!d || d.locked) return false;
    G.difficulty = id;
    for (const k of Object.keys(G.ai)) G.ai[k].ore = d.ai.startOre;
    Log.add(`Difficulty: ${d.name}.${id === 'commander' ? ' The xenos already know where you are.' : ''}`, id === 'commander' ? 'bad' : 'story');
    return true;
  },
  // A difficulty's text with its live numbers filled in.
  diffText(id, s) {
    const d = DATA.difficulty[id];
    return s.replace('{grace}', d.raids.graceColonies).replace('{from}', d.raids.fromCycle || 1).replace('{mult}', d.costMult);
  },

  // Sum of every bonus source (research).
  mods() {
    const m = { metal: 1, rare: 1, organics: 1, electronics: 1, chemicals: 1, research: 1, crypto: 1, power: 1, infra: 1, compute: 1, atk: 1, hp: 1, bastion: 1, all: 1, aiAggro: 0, upkeep: 1, repair: 1, acc: 1 };
    const add = (mods, scale) => { for (const k in mods) m[k] = (m[k] || 0) + mods[k] * scale; };
    for (const [id, lvl] of Object.entries(G.techs)) if (lvl > 0 && DATA.techs[id]) add(DATA.techs[id].mods, lvl);
    return m;
  },

  // Save slots: 'main' is the real game; 'tester' is a generated test game (js/tester.js) kept separately.
  slot: 'main',
  key() { return DATA.config.saveKey + (this.slot === 'tester' ? '_tester' : ''); },

  save() {
    if (!G || (typeof Tutorial !== 'undefined' && Tutorial.sandboxed)) return; // the tutorial's practice battle is never saved
    G.lastSeen = Date.now();
    try { localStorage.setItem(this.key(), JSON.stringify(G)); } catch (e) { /* storage unavailable */ }
  },

  load() {
    let raw = null;
    try { raw = localStorage.getItem(this.key()); } catch (e) { return false; }
    if (!raw) return false;
    try {
      const data = JSON.parse(raw);
      if (!data || data.version !== State.saveVersion) return false;
      // technologies that no longer exist (e.g. the old hull techs, removed in v0.45) are dropped
      const defs = data.officerDefs || DATA.officerPresets; // the officers of this save (G is not set yet, so not DATA.officers)
      if (!data.officers) { // saves from before v0.66: every officer joins, and the Admiral takes the first fleet
        data.officers = Object.fromEntries(Object.keys(defs).map((k) => [k, true]));
        const first = (data.fleets || []).find((f) => !f.mission);
        if (first) first.officer = 'kroll';
      }
      for (const f of data.fleets || []) if (f.officer && !defs[f.officer]) f.officer = null;
      if (!data.history) data.history = [];
      if (!data.graveyard) data.graveyard = []; // v0.86: fallen ships (Ships.bury)
      if (!data.pity) data.pity = { normals: 0, reliefUsed: false }; // v0.87: pity systems
      // v0.96: the Atmosphere Skimmer (Organics + Rare) split into the Atmospheric Collector (Organics) and the Mining
      // Fleet (Rare). A skimmer becomes whichever of the two its planet yields more of (Organics on a tie), levels and
      // building sites included.
      for (const s of data.systems || []) for (const p of s.planets || []) {
        const c = p.colony;
        if (!c || !c.orbit) continue;
        const to = Economy.rating(p, 'rare') > Economy.rating(p, 'organics') ? 'miningfleet' : 'collector';
        if (c.orbit.skimmer) { c.orbit[to] = (c.orbit[to] || 0) + c.orbit.skimmer; delete c.orbit.skimmer; }
        for (const b of c.build || []) if (b.key === 'skimmer') b.key = to;
      }
      if (!data.trade) { data.trade = []; data.nextTradeId = 1; }
      // v0.112.4: buildings that can stand on either layer cost in orbit what they cost on the surface since v0.112.3;
      // the levels already bought in orbit at the old, cheaper rate are noted (c.cheapOrbit) so demolishing them
      // refunds what was paid, not the new price.
      if (!data.cheapOrbitNoted) {
        for (const s of data.systems || []) for (const p of s.planets || []) {
          const c = p.colony;
          if (!c || !c.orbit || !(p.slots && p.slots.surface) || DATA.habitability[p.hab].surface <= DATA.habitability[p.hab].orbit) continue;
          for (const k in c.orbit) if (c.orbit[k] > 0 && DATA.buildings[k] && DATA.buildings[k].layers.includes('surface')) (c.cheapOrbit || (c.cheapOrbit = {}))[k] = c.orbit[k];
        }
        data.cheapOrbitNoted = true;
      }
      // v0.100: fleets hold at most DATA.fleetMax ships in DATA.fleetSlots of space (Large ships now take 3 slots); a
      // fleet over the limit keeps the ships that fit, in order, and the rest go to the hangar.
      for (const f of data.fleets || []) {
        let used = 0, n = 0;
        f.ships = (f.ships || []).filter((id) => {
          const sh = data.ships && data.ships[id], k = sh ? Ships.slotsOf(sh) : 0;
          if (!sh || (n < DATA.fleetMax && used + k <= DATA.fleetSlots)) { used += k; n += sh ? 1 : 0; return true; }
          return false;
        });
      }
      for (const f of data.fleets || []) if (f.maint != null) { for (const id of f.ships || []) if (data.ships && data.ships[id]) data.ships[id].maint = f.maint; delete f.maint; } // v0.75.1: maintenance per ship
      let dropped = 0;
      if (data.techs) for (const id in data.techs) if (!DATA.techs[id]) { delete data.techs[id]; dropped++; }
      if (data.techs) for (const id in data.techs) data.techs[id] = Math.min(DATA.techs[id].max || DATA.techMax, data.techs[id] | 0); // endless techs (max Infinity) keep every level
      if (dropped) { data.techs = {}; data.researching = 'scanning'; data.researchProgress = 0; } // a save from before v0.61: start the new tree clean
      if (dropped && data.log) data.log.unshift({ c: data.cycle, t: 'The Archives were reordered (v0.61): earlier research is lost, and the new, smaller projects start from nothing.', cls: 'story' });
      if (data.ships) for (const sh of Object.values(data.ships)) if (sh.upkeepRoll == null && DATA.shipTypes[sh.type]) sh.upkeep = Ships.rollUpkeep(sh); // v0.53 upkeep
      if (data.researching && !DATA.techs[data.researching]) { data.researching = 'scanning'; data.researchProgress = 0; }
      G = data;
      Trade.migrate(); // v0.76.1: ship contracts and the full exchange
      // v1.0.11: Void and Citadel Guard guns grown to a power used to keep a decimal; round them to whole numbers
      const roundGuns = (list) => { for (const sh of list || []) for (const w of (sh && sh.weapons) || []) if (w && w.dmg) w.dmg = Math.max(1, Math.round(w.dmg)); };
      roundGuns(Object.values(G.ships || {}));
      for (const s of G.systems || []) if (s.guard) roundGuns(s.guard.ships);
      for (const t of G.threats || []) roundGuns(t.ships);
      for (const id of AI.ids) AI.hqRelocate(id); // v0.126.3: a long-lost headquarters moves to a charted world
      for (const s of G.systems || []) if (s.guard && s.guard.owner === 'monster') s.guard = Galaxy.pirates(Galaxy.danger(s.x, s.y)); // v0.77: Lurkers → pirates
      // v0.118: the Hunt is gone. Its brood leaves its system empty, and a battle against it is called off (fleet home).
      for (const s of G.systems || []) if (s.guard && s.guard.owner === 'leviathan') s.guard = null;
      const gone = (u) => u && !DATA.shipTypes[u.type];
      if (G.battle && (G.battle.units || []).some(gone)) {
        const fid = G.battle.fleetId;
        G.battle = null;
        if (fid != null && Ships.fleet(fid)) Missions.sendHome(fid);
      }
      for (const s of G.systems || []) if (s.guard && s.guard.ships) s.guard.ships = s.guard.ships.filter((x) => !gone(x));
      delete G.hunt;
      if (G.stats) delete G.stats.hunts;
      return true;
    } catch (e) { return false; }
  },

  wipe() {
    try { localStorage.removeItem(this.key()); } catch (e) { /* ignore */ }
  },

  exportSave() { return btoa(unescape(encodeURIComponent(JSON.stringify(G)))); },
  importSave(str) {
    const data = JSON.parse(decodeURIComponent(escape(atob(str.trim()))));
    if (!data || data.version !== State.saveVersion) throw new Error('Not a Voyager save');
    G = data;
  },
};

const Log = {
  add(text, cls = '') {
    G.log.unshift({ c: G.cycle, t: text, cls });
    if (G.log.length > 200) G.log.length = 200;
  },
};
