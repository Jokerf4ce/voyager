// Voyager — alien AI empires. They grow, spread, garrison their worlds with ship cards and send raids.
// Garrisons live on the system (s.guard); raids travel as threats (js/missions.js) and are fought as battles.

const AI = {
  ids: ['chorus', 'remnant'],
  weapons: { chorus: 'energy', remnant: 'physical' }, // each faction leans toward one damage type
  shipCost: { S: 14, M: 30, L: 65 },

  // Better rarities and bigger hulls as the game goes on.
  bias() { return Math.min(5, G.cycle / 35) + State.diff().ai.bias; },
  // Garrison hulls: Small at first, then a mix; never more than about a third Large.
  pickSize() {
    const c = G.cycle, r = Math.random();
    if (c > 60 && r < 0.3) return 'L';
    if (c > 30 && r < 0.65) return 'M';
    return 'S';
  },
  makeShip(id, size = this.pickSize()) {
    const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure && k !== 'scout');
    const type = U.pick(types);
    return Ships.make(type, { owner: id, kindBias: this.weapons[id], bias: this.bias(), name: `${DATA.factions[id].short} ${DATA.shipTypes[type].name}` });
  },
  team(id, n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(this.makeShip(id));
    return out;
  },
  setGuard(s, id, n) { s.guard = { owner: id, name: DATA.factions[id].short + ' Garrison', ships: this.team(id, n) }; },

  // ---------- headquarters (v0.124, DATA.hq) ----------
  // The empire whose headquarters this system is (still held by it), or null (v0.126.2).
  hqOf(s) { return this.ids.find((id) => G.ai[id] && G.ai[id].alive && !G.ai[id].hqFallen && G.ai[id].homeId === s.id && s.owner === id) || null; },

  // ---------- a fallen headquarters (v0.127, DATA.hq.fallen) ----------
  // You took an empire's headquarters: the spoils (randomized), and the empire is broken for good. Returns
  // { text, res, bp, weapons } for the battle report.
  hqFall(id, s) {
    const ai = G.ai[id], F = DATA.hq.fallen.spoils, roll = ([a, b]) => U.randInt(a, b);
    ai.hqFallen = true; ai.fallenAt = G.cycle;
    const res = {};
    for (const k of ['metal', 'rare', 'organics', 'electronics', 'chemicals']) { res[k] = roll(F.res); G.res[k] += res[k]; }
    res.crypto = roll(F.crypto); G.res.crypto = Math.round((G.res.crypto + res.crypto) * 100) / 100;
    const bp = {}, store = Ships.bp();
    for (const [r, span] of Object.entries(F.bp)) { const n = roll(span); if (n) { bp[r] = n; store[r] = (store[r] || 0) + n; } }
    const weapons = [];
    for (let i = roll(F.weapons); i > 0; i--) {
      const w = Ships.makeWeapon(U.pick(['S', 'M', 'L']), Math.random() < 0.3 ? 'omega' : 'legendary');
      weapons.push(`${DATA.shipRarities[w.rarity].name} ${w.name}${Ships.armoryAdd(w) ? '' : ' (auto-scrapped)'}`);
    }
    Log.add(`♛ The headquarters of ${DATA.factions[id].name} has fallen at ${s.name}! Its vaults are yours, its raids will be weaker, and its worlds will break away one by one.`, 'mythic');
    const text = ` ♛ The headquarters of ${DATA.factions[id].name} has fallen! Spoils: ${Object.entries(res).map(([k, v]) => `${v} ${DATA.resources[k].name}`).join(', ')}; ${Ships.bpText(bp)} blueprints; ${weapons.join(', ')}. Its raids are weaker from now on (×${DATA.hq.fallen.raid}), and its worlds will break away, faster with every Cycle.`;
    return { text, res, bp, weapons };
  },
  // Each Cycle a broken empire's worlds break away, faster and faster (v1.0.4, DATA.hq.fallen.collapse): the colonists
  // scatter and the system stands empty (never one you are fighting over right now). Its last world going ends it.
  hqCollapse(id) {
    const ai = G.ai[id], C = DATA.hq.fallen.collapse;
    const age = G.cycle - (ai ? ai.fallenAt : 0);
    if (!ai || !ai.alive || !ai.hqFallen || age <= 0) return null;
    ai.collapseDebt = (ai.collapseDebt || 0) + C.start * Math.pow(C.growth, age - 1);
    let lost = null;
    while (ai.collapseDebt >= 1) {
      ai.collapseDebt -= 1;
      const owned = G.systems.filter((s) => s.owner === id && !(G.battle && G.battle.sys === s.id) && !G.fleets.some((f) => f.mission && f.mission.target === s.id && f.mission.phase === 'battle'));
      if (!owned.length) break;
      const s = U.pick(owned);
      for (const p of s.planets) if (p.colony) p.colony = null;
      s.owner = null; s.guard = null; s.projectBuild = [];
      if (s.explored || Explore.isSeen(s.id)) Log.add(`${s.name} breaks away from ${DATA.factions[id].name}: with its headquarters gone, the colony scatters and the system stands empty.`, 'good');
      lost = s;
    }
    return lost;
  },
  // Where an empire's headquarters lies seen from the Ark-Home: a compass direction and the jumps along every lane.
  hqHint(id) {
    const h = G.systems[G.ai[id].homeId], home = G.systems[G.homeId];
    if (!h || !home) return null;
    const a = Math.atan2(h.y - home.y, h.x - home.x); // map y grows downward (south)
    const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
    const dir = dirs[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
    const d = U.distances(G.homeId)[h.id];
    return { dir, jumps: d == null ? null : d, found: h.explored, s: h };
  },
  // The power an empire's home system guard is held to: at least DATA.hq.min, and DATA.hq.lead × your best fleet.
  hqTarget() { const H = DATA.hq; return Math.round(Math.max(H.min, Ships.groupPower(Ships.bestFleet(Ships.all())) * H.lead)); },
  // A Citadel Guard of about `power`: DATA.hq.sizes hulls, all Normal, raised a rarity at a time (weakest first),
  // then grown past Omega if still short.
  hqFleet(id, power) {
    const order = Object.keys(DATA.shipRarities);
    const make = (size, r) => {
      const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure && k !== 'scout');
      const type = U.pick(types);
      return Ships.make(type, { owner: id, kindBias: this.weapons[id], rarity: order[r], name: `${DATA.factions[id].short} Citadel ${DATA.shipTypes[type].name}` });
    };
    const ships = DATA.hq.sizes.map((z) => make(z, 0));
    for (let guard = 0; guard < 60 && Ships.groupPower(ships) < power; guard++) {
      const k = ships.map((x, i) => i).filter((i) => order.indexOf(ships[i].rarity) < order.length - 1)
        .sort((a, c) => order.indexOf(ships[a].rarity) - order.indexOf(ships[c].rarity) || Ships.power(ships[a]) - Ships.power(ships[c]))[0];
      if (k == null) break;
      ships[k] = make(ships[k].size, order.indexOf(ships[k].rarity) + 1);
    }
    for (let step = 0; step < 6; step++) { // all Omega and still short: grow hull, shields and guns to match
      const have = Ships.groupPower(ships);
      if (have >= power) break;
      const m = power / have;
      for (const x of ships) {
        x.hull = Math.round(x.hull * m); x.shield = Math.round(x.shield * m); x.hullNow = x.hull;
        for (const w of x.weapons) if (w && w.dmg) w.dmg = Math.max(1, Math.round(w.dmg * m)); // whole numbers (v1.0.11)
      }
    }
    return ships;
  },
  // v0.126.3: an uncharted headquarters moves to a charted world of the empire once you have charted a lot (DATA.hq.relocateAfter):
  // the one nearest the old seat, so the war goes on from the same side. The old seat keeps an ordinary garrison.
  hqRelocate(id) {
    const ai = G.ai[id], old = ai && G.systems[ai.homeId];
    if (!ai || !ai.alive || ai.hqMoved || !old || old.explored || (G.stats.explored || 0) < DATA.hq.relocateAfter) return false;
    const seen = G.systems.filter((s) => s.owner === id && s.explored && s.id !== old.id && s.planets.some((p) => p.colony));
    if (!seen.length) return false;
    const d = U.distances(old.id), to = seen.reduce((b, s) => ((d[s.id] ?? 1e9) < (d[b.id] ?? 1e9) ? s : b));
    ai.homeId = to.id; ai.hqMoved = true;
    if (old.owner === id) this.setGuard(old, id, 3); // the old seat: an ordinary garrison
    to.guard = null;
    this.hqGuard(id);
    Log.add(`♛ ${DATA.factions[id].name} moves its seat of power to ${to.name}: its headquarters and Citadel Guard now stand there.`, 'bad');
    return true;
  },
  // Each Cycle (and at the start): rebuild an empire's home guard when it has fallen behind (never during a battle there).
  hqGuard(id) {
    const ai = G.ai[id], s = ai && G.systems[ai.homeId];
    if (!s || s.owner !== id || (G.battle && G.battle.sys === s.id)) return false;
    const target = this.hqTarget(), have = s.guard ? Ships.groupPower(s.guard.ships) : 0;
    if (have >= target * (1 - DATA.hq.slack)) return false;
    s.guard = { owner: id, name: DATA.factions[id].short + ' Citadel Guard', ships: this.hqFleet(id, target), hq: true };
    return true;
  },

  // Colonies the player founded besides the capital (the grace period lasts until raids().graceColonies).
  foundedColonies() { return Colonies.playerPlanets().filter(({ p }) => !p.colony.capital).length; },
  // This game's raid settings (they depend on the difficulty, see DATA.difficulty).
  raids() { return State.diff().raids; },
  // One sentence on when raids start in this game (tutorial and Overview).
  raidRule() {
    if (G.difficulty == null && State.slot === 'main') { // the tour runs before the difficulty is picked
      const L = DATA.difficulty.learning.raids, C = DATA.difficulty.commander.raids;
      return `On <b>Learning</b> the xenos ignore you until you have founded <b>${L.graceColonies}</b> colonies besides your capital; on <b>Commander</b> raids can come from Cycle <b>${C.fromCycle}</b>. You choose the difficulty when this tour ends.`;
    }
    const R = this.raids();
    if (R.graceColonies) return `The xenos ignore you at first. Raids only begin once you have founded <b>${R.graceColonies}</b> colonies besides your capital.`;
    return `On <b>${State.diff().name}</b> there is no grace period: the xenos know where you are, and raids can come from Cycle <b>${R.fromCycle || 1}</b>.`;
  },
  // Raids are possible once the grace period is over. The first time, the player is warned.
  raidsOpen() {
    if (G.raidsOpen) return true;
    const R = this.raids();
    if (this.foundedColonies() < (R.graceColonies || 0) || G.cycle < (R.fromCycle || 0)) return false;
    G.raidsOpen = true;
    Log.add('⚠ The Covenant has grown loud enough to be heard. The xenos have noticed you: from now on, expect raids on your colonies.', 'bad');
    if (typeof Voice !== 'undefined' && VoiceLines.signatures) Voice.say('signatures', (VoiceTriggers.combat || {}).style);
    return true;
  },

  tick() {
    const aggro = State.mods().aiAggro;
    this.updateThreat();
    for (const id of this.ids) {
      const ai = G.ai[id];
      if (!ai.alive) continue;
      const owned = G.systems.filter((s) => s.owner === id);
      ai.ore += owned.length * (3 + G.cycle * 0.06) * State.diff().ai.income;

      // garrisons repair a little each Cycle
      for (const s of owned) if (s.guard) for (const sh of s.guard.ships) sh.hullNow = Math.min(sh.hull, sh.hullNow + Math.ceil(sh.hull * 0.1));

      // Expand to neighbouring empty, unguarded systems.
      if (!ai.hqFallen && ai.ore >= 55 && Math.random() < 0.2) { // a broken empire (v0.127) no longer expands
        const targets = new Set();
        for (const s of owned) for (const n of s.lanes) { const t = G.systems[n]; if (!t.owner && !Missions.guard(t)) targets.add(n); }
        if (targets.size) {
          const t = G.systems[U.pick([...targets])];
          ai.ore -= 55;
          Colonies.found(t.id, Galaxy.bestPlanet(t), id, Math.random() < 0.5 ? { bastion: 1 } : {});
          this.setGuard(t, id, 1);
          if (Explore.isSeen(t.id)) Log.add(`${DATA.factions[id].name} spreads to ${t.name}.`, 'bad');
        }
      }

      // The headquarters keeps its Citadel Guard ahead of your best fleet (v0.124, DATA.hq). It still costs ore, about
      // what the old home garrison's reinforcements and refits did, so raids are paid for as before: a rebuild takes up
      // to 60, and the Citadel's upkeep a ship's price now and then.
      this.hqCollapse(id); // v0.127: a broken empire loses a world every few Cycles
      this.hqRelocate(id); // v0.126.3
      if (this.hqGuard(id)) ai.ore = Math.max(0, ai.ore - 60);
      if (ai.ore > 90 && Math.random() < 0.2) ai.ore -= this.shipCost[this.pickSize()];
      // Reinforce garrisons: other worlds up to two or three ships' space (the home system has its Citadel Guard).
      const order = owned.filter((s) => s.id !== ai.homeId);
      for (const s of order) {
        if (!s.guard) s.guard = { owner: id, name: DATA.factions[id].short + ' Garrison', ships: [] };
        const want = s.id === ai.homeId ? DATA.fleetSlots : (G.cycle > 40 ? 3 : 2) * 2; // fleet space (Small 1, Medium/Large 2)
        while (Ships.slotsUsed(s.guard.ships) < want && s.guard.ships.length < DATA.fleetMax) {
          let size = this.pickSize();
          const room = want - Ships.slotsUsed(s.guard.ships);
          if (Ships.slotsOf(size) > room) size = Ships.slotsOf('M') <= room && Math.random() < 0.5 ? 'M' : 'S';
          if (ai.ore < this.shipCost[size]) break;
          ai.ore -= this.shipCost[size];
          s.guard.ships.push(this.makeShip(id, size));
        }
      }

      // Raids on the Covenant (after the grace period; see DATA.raids and DATA.difficulty).
      const R = this.raids();
      if (this.raidsOpen() && !G.threats.some((t) => t.owner === id) && G.cycle - (ai.lastRaid || -999) >= R.cooldown
          && Math.random() < R.chance * (ai.aggro + aggro)) {
        const ships = this.composeRaid(id, this.raidPower() * (ai.hqFallen ? DATA.hq.fallen.raid : 1)), n = ships.length; // v0.127: a broken empire raids weaker
        const cost = Math.round(Ships.groupPower(ships) / 5);
        const target = this.pickTarget(id);
        if (target && ai.ore >= cost) {
          ai.ore -= cost;
          ai.lastRaid = G.cycle;
          const eta = Math.max(2, target.d);
          G.threats.push({ id: 't' + (G.nextThreatId++), owner: id, name: `${DATA.factions[id].short} Raid`, target: target.s.id, eta, total: eta, ships });
          Log.add(`⚠ Long-range augurs detect a ${DATA.factions[id].short} raid of ${n} ships moving toward ${target.s.name}. Arrival in ${eta} Cycles.`, 'bad');
        }
      }
    }
  },

  // ---- raid strength follows the player (DATA.raidScale) ----
  // Your strength: the power of your 5 strongest ships, the best fleet you could put together.
  // The starting fleet doesn't count for the first DATA.raidScale.starterGrace Cycles, so the first raids stay small.
  playerStrength() { const early = G.cycle <= DATA.raidScale.starterGrace; return Ships.groupPower(Ships.bestFleet(Ships.all().filter((s) => !(early && s.starter)))); },
  // Once per Cycle: the threat level moves toward your strength (fast up, slow down) and creeps up a little.
  updateThreat() {
    const S = DATA.raidScale, P = this.playerStrength();
    if (G.threatLevel == null) G.threatLevel = Math.max(S.floor, P);
    const L = G.threatLevel;
    G.threatLevel = P > L ? L + (P - L) * S.rise : L - (L - P) * S.fall;
    if (G.raidsOpen) G.threatLevel *= 1 + S.creep;
    G.threatLevel = Math.max(S.floor, G.threatLevel);
  },
  // The power the next raid is built to.
  raidPower() {
    const S = DATA.raidScale;
    return Math.max(S.floor, (G.threatLevel || S.floor) * (this.raids().strength || 1) * (1 + (Math.random() * 2 - 1) * S.spread));
  },
  // Ships for a raid of about this power (at least 2, at most a full fleet), each given a rarity to fit its share
  // of what is still missing. Hull sizes are mixed (v0.96.1): a raid of three or more ships always brings smaller
  // escorts (a Medium and a Small in a full fleet, one of them in a smaller raid), and every other ship picks among
  // the sizes whose rarities can reach its share, sizes the raid doesn't have yet first. (Before, the size followed
  // the share alone, so any raid above ~400 power was all Large ships, easy to counter with Small ones.)
  composeRaid(id, power) {
    power *= DATA.raidScale.mixed || 1; // a mixed raid fights better than its power says, so it is built a little lighter
    // v0.111: Omega is never fitted to a share (it was the cap and the fallback, so from ~300 power about every raid had
    // one); it only comes from the rare roll at the end (DATA.raidOmega). Escorts stop at DATA.raidOmega.escortMax.
    const base = { S: 32, M: 70, L: 170 }, rar = Object.entries(DATA.shipRarities).filter(([k]) => k !== 'omega').sort((a, b) => a[1].mult - b[1].mult);
    const maxMult = rar[rar.length - 1][1].mult, escortMult = DATA.shipRarities[DATA.raidOmega.escortMax].mult;
    // n places (a Medium or Large ship, or a pair of Small ones), within the fleet's space and ship limit
    // (DATA.fleetSlots, DATA.fleetMax; Small 1 slot, Medium 2, Large 3)
    let n = 2;
    while (n < DATA.fleetSlots / 2 && power / n > base.M * 1.5) n++;
    const ships = [];
    let left = power, used = 0;
    const slot = (z) => Ships.slotsOf(z);
    const make = (size, share) => {
      const want = share / base[size];
      const rarity = (rar.find(([, r]) => r.mult >= want * 0.95) || rar[rar.length - 1])[0];
      const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure && k !== 'scout');
      const type = U.pick(types);
      const s = Ships.make(type, { owner: id, kindBias: this.weapons[id], rarity, name: `${DATA.factions[id].short} ${DATA.shipTypes[type].name}` });
      ships.push(s);
      used += slot(size);
      left -= Ships.power(s);
    };
    const escorts = n >= 5 ? ['M', 'S'] : n >= 3 ? [U.pick(['S', 'M'])] : [];
    for (const z of escorts) make(z, Math.min(power / n, base[z] * escortMult));
    for (let i = escorts.length; i < n; i++) {
      const rest = n - i - 1; // places still to fill after this one (each needs a slot and a ship at least)
      const room = DATA.fleetSlots - used - rest, crew = DATA.fleetMax - ships.length - rest;
      if (room < 1 || crew < 1) break;
      const per = left / (n - i);
      // v0.104: a raid of DATA.raidScale.largeFrom power or more always brings a Large ship (its first free place;
      // the share is raised so that it can be a Normal hull), so the Small-beats-Large counter has something to hit
      if (power >= (DATA.raidScale.largeFrom || Infinity) && !ships.some((s) => s.size === 'L') && slot('L') <= room) { make('L', Math.max(per, base.L * 0.8)); continue; }
      const ok = (z) => slot(z) <= room;
      const fits = ['S', 'M', 'L'].filter((z) => ok(z) && per / base[z] >= 0.6 && per / base[z] / (z === 'S' ? 2 : 1) <= maxMult * 1.1); // Small: a pair
      const fresh = fits.filter((z) => !ships.some((s) => s.size === z));
      const z = fits.length ? U.pick(fresh.length ? fresh : fits) : ['L', 'M', 'S'].find((x) => ok(x) && (x !== 'L' || per > base.L)) || 'S';
      // Small ships fly in pairs: a place holds two of them, each with half the share
      if (z === 'S' && per / 2 / base.S >= 0.6 && room >= 2 * slot('S') && crew >= 2) { const was = left; make('S', per / 2); make('S', per - (was - left)); } else make(z, per);
    }
    // top-up (v0.111): power still missing (the shares hit the Legendary ceiling) goes into upgrades, commonest ship
    // first, one rarity at a time, as long as an upgrade doesn't overshoot by more than half its gain
    const order = rar.map(([k]) => k);
    for (let guard = 0; guard < 20 && left > 0; guard++) {
      const pick = ships.map((sh, k) => [sh, k]).filter(([sh]) => order.indexOf(sh.rarity) < order.length - 1)
        .sort((a, c) => order.indexOf(a[0].rarity) - order.indexOf(c[0].rarity))[0];
      if (!pick) break;
      const [o, k] = pick, up = Ships.make(o.type, { owner: id, kindBias: this.weapons[id], rarity: order[order.indexOf(o.rarity) + 1], name: o.name });
      const gain = Ships.power(up) - Ships.power(o);
      if (gain <= 0 || gain - left > gain / 2) break;
      ships[k] = up; left -= gain;
    }
    // the rare Omega (v0.111): now and then one ship of the raid is an Omega hull, more often as the Cycles pass
    if (ships.length && Math.random() < this.omegaChance()) {
      const k = Math.floor(Math.random() * ships.length), o = ships[k];
      ships[k] = Ships.make(o.type, { owner: id, kindBias: this.weapons[id], rarity: 'omega', name: o.name });
    }
    return U.shuffle(ships);
  },
  // The chance that a raid brings one Omega ship: DATA.raidOmega.perCycle for every Cycle past `from`, up to `max`.
  omegaChance() { const O = DATA.raidOmega; return Math.min(O.max, Math.max(0, (G.cycle || 0) - O.from) * O.perCycle); },

  // The Covenant system nearest to this faction's worlds. Raids go for the outlying colonies first: the capital
  // system is only targeted when it is the only one left (or the only one they can reach).
  pickTarget(id) {
    const mine = G.systems.filter((s) => s.owner === id);
    let best = null, capital = null;
    for (const s of mine) {
      const d = U.distances(s.id);
      for (const t of Colonies.playerSystems()) {
        if (d[t.id] == null) continue;
        if (t.id === G.homeId) { if (!capital || d[t.id] < capital.d) capital = { s: t, d: d[t.id] }; continue; }
        if (!best || d[t.id] < best.d) best = { s: t, d: d[t.id] };
      }
    }
    return best || capital;
  },
};
