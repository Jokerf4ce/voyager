// Voyager — the Void (v0.128): the endgame. Once both alien headquarters have fallen, the Void comes through: raids that
// are always stronger than your best fleet, a slow spread over every system that is not yours (alien leftovers
// included; your worlds only fall to its raids), and no victory but one: find the Arbiter, waiting in an uncharted
// system beyond your charted space, and defeat its three forms (Battle.bossCheck turns it from one form into the next).
// Raids (v1.0.3): every raidEvery Cycles, raidLead × your best fleet, up to raidsAtOnce on their way at once.
// State: G.voidPhase = { start, nextRaid, arbiter (system id), phase (the form you drove it to, 1–3) }; G.arbiterSlain.

const Void = {
  id: 'voidspawn',
  active() { return !!(typeof G !== 'undefined' && G && G.voidPhase); },
  // Your best possible fleet's power: what the Void measures itself against.
  yours() { return Ships.groupPower(Ships.bestFleet(Ships.all())); },

  // ---------- the trigger ----------
  // Both empires broken (their headquarters taken) or gone: the Void wakes. Called with every faction check.
  check() {
    if (this.active() || G.over || G.arbiterSlain) return false;
    if (!AI.ids.every((id) => !G.ai[id].alive || G.ai[id].hqFallen)) return false;
    this.begin();
    return true;
  },
  // quiet: no announcement window (tester mode starts here).
  begin(quiet) {
    G.voidPhase = { start: G.cycle, nextRaid: G.cycle + 3, arbiter: null, phase: 1 };
    const s = this.spawnArbiter();
    // the first foothold (v1.0.2: one alien world, not all of them at once) and a few empty systems around it; the
    // rest of the alien worlds fall step by step (corrupt, every DATA.voidPhase.corruptEvery Cycles)
    const aliens = G.systems.filter((x) => x.owner && x.owner !== 'player' && x.owner !== this.id);
    if (aliens.length) this.take(U.pick(aliens));
    for (let i = 0; i < 3; i++) this.spread(true);
    G.voidPhase.nextCorrupt = G.cycle + DATA.voidPhase.corruptEvery;
    Log.add('☠ The empires are broken, and something has come through the wound they left: the Void. Its raids will always be stronger than your fleets, and it will take every world in the end. Only the Arbiter, waiting somewhere beyond the charted stars, can be killed to stop it.', 'mythic');
    if (!quiet && typeof UI !== 'undefined' && UI.modal) {
      const h = s && this.hint();
      UI.modal(`<h2>☠ The Void Comes</h2><p class="flavor">The xenos are broken. In the silence where their songs were, something else is singing now, and it is not singing to them.</p>
        <p>From now on <b>Void raids</b> come every 3–10 Cycles, sometimes two at a time, always <b>far stronger than your best fleet</b>. The Void spreads from system to system and will take the galaxy, your worlds last. <b>You cannot outlast it.</b></p>
        <p>The only way to win: find and destroy <b>the Arbiter</b>${h ? `, somewhere to the <b>${h.dir}</b> of the Ark-Home, beyond charted space` : ''}. It has three forms.</p>
        <div class="btnrow">${UI.btn('Into the dark', 'close', '', false, 'gold')}</div>`);
    }
    if (typeof Voice !== 'undefined') Voice.trigger('combat', true);
    return s;
  },

  // ---------- fleets ----------
  types(size) { return Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].void && !DATA.shipTypes[k].boss && DATA.shipTypes[k].size === size); },
  // Hull sizes for a Void fleet of about this power (one fleet's space).
  sizesFor(power) { return power < 350 ? ['M', 'S', 'S', 'S'] : power < 800 ? ['L', 'M', 'M', 'S', 'S'] : ['L', 'L', 'M', 'S', 'S']; },
  // Ships raised a rarity at a time (weakest first) to the power, then grown past Omega (like a Citadel Guard).
  raise(ships, power, make) {
    const order = Object.keys(DATA.shipRarities);
    for (let guard = 0; guard < 60 && Ships.groupPower(ships) < power; guard++) {
      const k = ships.map((x, i) => i).filter((i) => !ships[i].boss && order.indexOf(ships[i].rarity) < order.length - 1)
        .sort((a, c) => order.indexOf(ships[a].rarity) - order.indexOf(ships[c].rarity) || Ships.power(ships[a]) - Ships.power(ships[c]))[0];
      if (k == null) break;
      ships[k] = make(ships[k].type, order.indexOf(ships[k].rarity) + 1);
    }
    this.grow(ships, power);
    return ships;
  },
  // Scale hull, shields and guns until the group has the power (both ways for the Arbiter, so it fits its share).
  grow(ships, power, down = false) {
    for (let step = 0; step < 8; step++) {
      const have = Ships.groupPower(ships);
      if (have >= power * 0.98 && (!down || have <= power * 1.02)) break;
      const m = power / Math.max(1, have);
      for (const x of ships) {
        x.hull = Math.max(1, Math.round(x.hull * m)); x.shield = Math.round(x.shield * m); x.hullNow = x.hull;
        for (const w of x.weapons) if (w && w.dmg) w.dmg = Math.max(1, Math.round(w.dmg * m)); // whole numbers (v1.0.11)
      }
    }
  },
  make(type, r) {
    const order = Object.keys(DATA.shipRarities);
    return Ships.make(type, { owner: this.id, rarity: order[r] || 'normal', name: `Void ${DATA.shipTypes[type].name}` });
  },
  fleet(power) {
    const ships = this.sizesFor(power).map((z) => this.make(U.pick(this.types(z)), 0));
    return this.raise(ships, power, (t, r) => this.make(t, r));
  },
  garrison(s) {
    const [a, b] = DATA.voidPhase.garrison;
    s.guard = { owner: this.id, name: 'Void Garrison', ships: this.fleet(Math.max(DATA.voidPhase.raidMin * 0.8, this.yours() * U.rand(a, b))) };
  },

  // ---------- the spread ----------
  // A system goes over to the Void (an alien world keeps its colonies, now corrupted; an empty system is just held).
  take(s) {
    const was = s.owner;
    if (s.owner && s.owner !== 'player') Colonies.capture(s.id, this.id); else s.owner = this.id;
    this.garrison(s);
    if (was && G.ai[was]) Battle.checkFactions();
    return s;
  },
  // One step of the spread: a system next to the Void that is not yours (and not the Arbiter's).
  spread(quiet) {
    const held = G.systems.filter((s) => s.owner === this.id);
    const from = held.length ? held : [G.systems[G.voidPhase.arbiter]].filter(Boolean);
    const near = new Set();
    for (const s of from) for (const n of s.lanes) { const t = G.systems[n]; if (t.owner !== 'player' && t.owner !== this.id && !t.arbiter && t.id !== G.homeId) near.add(n); }
    if (!near.size) return null;
    const t = this.take(G.systems[U.pick([...near])]);
    if (!quiet && (t.explored || Explore.isSeen(t.id))) Log.add(`☠ The Void takes ${t.name}.`, 'bad');
    return t;
  },

  // One alien world goes over to the Void: one next to its systems if there is one, else any.
  corrupt() {
    const aliens = G.systems.filter((x) => x.owner && x.owner !== 'player' && x.owner !== this.id && G.ai[x.owner]);
    if (!aliens.length) return null;
    const near = aliens.filter((x) => x.lanes.some((n) => G.systems[n].owner === this.id));
    const t = this.take(U.pick(near.length ? near : aliens));
    if (t.explored || Explore.isSeen(t.id)) Log.add(`☠ The Void corrupts ${t.name}: the world that was there still answers, but not in its own voice.`, 'bad');
    return t;
  },

  // ---------- raids ----------
  // A target: one of your systems the Void can reach (outer worlds first, the capital last).
  target() {
    const held = G.systems.filter((s) => s.owner === this.id);
    let best = null, capital = null;
    for (const t of Colonies.playerSystems()) {
      let d = Infinity;
      for (const s of held) { const x = U.distances(s.id)[t.id]; if (x != null) d = Math.min(d, x); }
      if (d === Infinity) d = 6; // nothing of the Void connects yet: it comes out of the dark anyway
      if (t.id === G.homeId) { capital = { s: t, d }; continue; }
      if (!best || d < best.d || (d === best.d && Math.random() < 0.5)) best = { s: t, d };
    }
    return best || capital;
  },
  raid() {
    const t = this.target();
    if (!t) return null;
    const [a, b] = DATA.voidPhase.raidLead;
    const ships = this.fleet(Math.max(DATA.voidPhase.raidMin, this.yours() * U.rand(a, b)));
    const eta = Math.max(2, Math.min(6, t.d));
    G.threats.push({ id: 't' + (G.nextThreatId++), owner: this.id, name: 'Void Swarm', target: t.s.id, eta, total: eta, ships });
    Log.add(`☠ A Void Swarm of ${ships.length} ships uncoils toward ${t.s.name} (power ${Ships.groupPower(ships)}, stronger than anything you have). Arrival in ${eta} Cycles.`, 'bad');
    return t.s;
  },

  // ---------- each Cycle ----------
  tick() {
    if (!this.active() || G.over) return;
    const V = G.voidPhase, P = DATA.voidPhase;
    if (G.cycle >= V.nextRaid && G.threats.filter((t) => t.owner === this.id).length < (P.raidsAtOnce || 1)) { // v1.0.3: up to raidsAtOnce on the way
      this.raid();
      V.nextRaid = G.cycle + U.randInt(P.raidEvery[0], P.raidEvery[1]);
    }
    if (Math.random() < P.spread) this.spread();
    // v1.0.2: one alien world goes over every corruptEvery Cycles (one next to the Void first, else any)
    if (G.cycle >= (V.nextCorrupt || 0)) { this.corrupt(); V.nextCorrupt = G.cycle + P.corruptEvery; }
    // the Arbiter keeps pace with you, in the form you drove it to (never during a battle there)
    const s = G.systems[V.arbiter];
    if (s && s.arbiter && !(G.battle && G.battle.sys === s.id)) s.guard = this.arbiterGuard(V.phase);
  },

  // ---------- the Arbiter ----------
  // A far, uncharted system beyond everything you have charted, in a random direction (space is generated to reach it).
  spawnArbiter() {
    const home = G.systems[G.homeId];
    const R = Math.max(200, ...G.systems.filter((s) => s.explored).map((s) => Math.hypot(s.x - home.x, s.y - home.y)));
    const ang = Math.random() * Math.PI * 2, dist = R + DATA.voidPhase.arbiterDist;
    const tx = home.x + Math.cos(ang) * dist, ty = home.y + Math.sin(ang) * dist;
    Galaxy.corridor(home.x, home.y, tx, ty);
    const [cx, cy] = Galaxy.chunkOf(tx, ty);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) Galaxy.ensureChunk(cx + dx, cy + dy);
    const d = U.distances(G.homeId);
    const ok = G.systems.filter((s) => !s.explored && !s.owner && d[s.id] != null && s.id !== G.homeId);
    if (!ok.length) return null;
    const s = ok.reduce((b, x) => (Math.hypot(x.x - tx, x.y - ty) < Math.hypot(b.x - tx, b.y - ty) ? x : b));
    s.arbiter = true; s.owner = null;
    G.voidPhase.arbiter = s.id;
    s.guard = this.arbiterGuard(1);
    return s;
  },
  // The Arbiter in one of its forms: arbiterLead × your best fleet (at least arbiterMin) for the form, the
  // Arbiter itself arbiterShare of it.
  arbiterShip(phase, power) {
    const sh = Ships.make('arbiter' + phase, { owner: this.id, rarity: 'omega', name: DATA.shipTypes['arbiter' + phase].name });
    this.grow([sh], power, true);
    return sh;
  },
  arbiterPower(phase) { const P = DATA.voidPhase; return Math.max(P.arbiterMin[phase - 1], this.yours() * P.arbiterLead[phase - 1]); },
  // v1.0.7: no guard, the Arbiter alone; its Slipspace Summon calls its minions in battle (Void.summon)
  arbiterGuard(phase) {
    const P = DATA.voidPhase, total = this.arbiterPower(phase);
    return { owner: this.id, name: 'The Arbiter', boss: true, phase, ships: [this.arbiterShip(phase, total * P.arbiterShare)] };
  },
  // Slipspace Summon: two Void minions (Small or Medium) of DATA.voidPhase.minion × the form's power each join the
  // enemy row (in wrecked lanes first, else new ones), when none of the Arbiter's minions is left.
  summon(b, a) {
    if (b.units.some((x) => x.side === a.side && !x.dead && x !== a && !x.boss)) { Battle.say(`${a.name} calls into slipspace, but its minions still stand.`, a.side); return 0; }
    const per = this.arbiterPower(a.boss || 1) * DATA.voidPhase.minion;
    let n = 0;
    for (let i = 0; i < 2; i++) {
      const ship = this.raise([this.make(U.pick(this.types(U.pick(['S', 'M']))), 0)], per, (t, r) => this.make(t, r))[0];
      const u = Battle.unitFrom(ship, a.side, 'summon');
      const wreck = b.units.find((x) => x.side === a.side && x.dead && !x.boss && x.ref === 'summon');
      if (wreck) Object.assign(wreck, u, { lane: wreck.lane });
      else { const lane = Battle.rowSize(a.side); if (lane >= DATA.fleetMax) break; u.lane = lane; b.units.push(u); }
      Battle.fx(b.units.indexOf(wreck || u), 'skip', { label: '☠ SUMMONED' });
      n++;
    }
    Battle.say(`${a.name} tears slipspace open: ${n} of its minions crawl through.`, a.side);
    if (typeof Sfx !== 'undefined') Sfx.play('rare', { rate: 0.5 });
    return n;
  },
  // In battle: the Arbiter's unit fell in a form before the last; it rises in the next (its minions stay; it calls new
  // ones with its Slipspace Summon). Returns true if it rose.
  rise(b, u) {
    const next = u.boss + 1;
    if (next > 3) return false;
    const P = DATA.voidPhase, total = this.arbiterPower(next), idx = b.units.indexOf(u);
    Object.assign(u, Battle.unitFrom(this.arbiterShip(next, total * P.arbiterShare), 'enemy', u.ref), { lane: u.lane });
    b.bossPhase = next;
    Battle.fx(idx, 'skip', { label: next === 2 ? '☠ PHASE 2: UNSEALED' : '☠ PHASE 3: UNBOUND' });
    if (typeof Sfx !== 'undefined') Sfx.play('rare', { rate: 0.6 });
    Battle.say(next === 2 ? 'The Arbiter\'s shell splits along its length. The rift pours out between the halves: THE ARBITER, UNSEALED.' : 'Nothing of the ship is left. An eye the size of a moon opens in a crown of tentacles: THE ARBITER, UNBOUND.', 'enemy');
    return true;
  },
  // After a battle at the Arbiter's system (Battle.finish): slain, or it keeps the form you drove it to.
  afterBattle(b, s, won) {
    if (!s.arbiter) return '';
    if (won) {
      G.arbiterSlain = true; s.arbiter = false; G.voidPhase.arbiter = null;
      for (const t of G.threats.filter((x) => x.owner === this.id)) G.threats.splice(G.threats.indexOf(t), 1);
      Log.add('✦ The Arbiter is dead. Across the galaxy the Void ships go still, then drift apart like ash on water. The Covenant has won.', 'mythic');
      return ' ✦ THE ARBITER IS DEAD. The Void falls silent.';
    }
    const reached = Math.max(G.voidPhase.phase, b.bossPhase || 1);
    G.voidPhase.phase = reached;
    s.guard = this.arbiterGuard(reached);
    return reached > 1 ? ` The Arbiter withdraws into the dark in its ${reached === 2 ? 'second' : 'third'} form; it will meet you there again.` : '';
  },

  // Where the Arbiter is, seen from the Ark-Home (for the Overview while it is uncharted).
  hint() {
    const s = G.voidPhase && G.systems[G.voidPhase.arbiter], home = G.systems[G.homeId];
    if (!s || !home) return null;
    const a = Math.atan2(s.y - home.y, s.x - home.x);
    const dirs = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
    return { s, dir: dirs[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8], jumps: U.distances(G.homeId)[s.id], found: s.explored };
  },
};
