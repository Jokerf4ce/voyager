// Voyager — the Hunt (v0.113): a late-game goal that never runs out. From DATA.hunt.from a Leviathan Brood wakes in an
// unclaimed system at the edge of your space: a Leviathan with Maws and Lurkers, growing stronger every Cycle it
// lives. Destroy it for an Omega blueprint, Legendary blueprints and Crypto Shards; DATA.hunt.every Cycles later a
// stronger brood wakes. State: G.hunt = { n (broods slain), sys (where the brood is, or null), born, next }.

const Hunt = {
  omegaCap: 1400, // about the most an all-Omega brood can be; past it the brood is an Elder one (bigger numbers)

  state() {
    if (!G.hunt) G.hunt = { n: 0, sys: null, born: 0, next: DATA.hunt.from };
    return G.hunt;
  },

  // The system the brood holds now (or null).
  where() {
    const h = this.state(), s = h.sys != null ? G.systems[h.sys] : null;
    return s && s.guard && s.guard.owner === 'leviathan' ? s : null;
  },

  // The power the brood is built to: base × perHunt per brood slain × growth per Cycle since it woke.
  power(n = this.state().n, age = 0) {
    const H = DATA.hunt;
    return Math.round(H.base * Math.pow(H.perHunt, n) * (1 + H.growth * age));
  },

  // A brood of about `power`: a Leviathan, 2 Maws and 3 Lurkers (exactly one fleet's space), all Normal, then raised
  // one rarity at a time, the weakest first, until it has the power (Omega at most; the Leviathan leads the way after
  // the first brood: Legendary from the second, Omega from the third).
  brood(power) {
    const n = this.state().n, order = Object.keys(DATA.shipRarities);
    const make = (type, r) => Ships.make(type, { owner: 'leviathan', rarity: order[r] });
    const lead = Math.min(order.length - 1, 2 + n); // Epic, Legendary, then Omega
    const ships = [make('leviathan', lead), make('maw', 0), make('maw', 0), make('lurker', 0), make('lurker', 0), make('lurker', 0)];
    for (let guard = 0; guard < 40 && Ships.groupPower(ships) < power; guard++) {
      const k = ships.map((x, i) => i).filter((i) => order.indexOf(ships[i].rarity) < order.length - 1)
        .sort((a, c) => order.indexOf(ships[a].rarity) - order.indexOf(ships[c].rarity) || Ships.power(ships[a]) - Ships.power(ships[c]))[0];
      if (k == null) break;
      ships[k] = make(ships[k].type, order.indexOf(ships[k].rarity) + 1);
    }
    // all Omega and still short (from the third brood on): an Elder brood, its hull, shields and claws grown to match
    for (let step = 0; step < 4; step++) {
      const have = Ships.groupPower(ships);
      if (have >= power * 0.98) break;
      const m = power / have;
      for (const x of ships) {
        x.hull = Math.round(x.hull * m); x.shield = Math.round(x.shield * m); if (x.hullNow != null) x.hullNow = x.hull;
        for (const w of x.weapons) if (w) w.dmg = Math.round(w.dmg * m * 10) / 10;
      }
    }
    if (Ships.groupPower(ships) > Hunt.omegaCap) for (const x of ships) if (!/^Elder /.test(x.name)) x.name = 'Elder ' + x.name;
    return ships;
  },

  // Each Cycle: wake a brood when it is time, and let a living one grow (rebuilt every DATA.hunt.regrow Cycles).
  tick() {
    const h = this.state(), s = this.where();
    if (s) {
      const age = G.cycle - h.born;
      if (age > 0 && age % DATA.hunt.regrow === 0 && !(G.battle && G.battle.sys === s.id)) {
        s.guard.ships = this.brood(this.power(h.n, age));
        Log.add(`☠ The Leviathan Brood at ${s.name} has fed. It is stronger now (power ${Ships.groupPower(s.guard.ships)}).`, 'bad');
      }
      return;
    }
    if (h.sys != null) { h.sys = null; h.next = G.cycle + DATA.hunt.every; } // its system changed hands some other way
    if (G.cycle < h.next) return;
    const lair = this.pickLair();
    if (!lair) return;
    lair.guard = { owner: 'leviathan', name: 'The Leviathan Brood', ships: this.brood(this.power(h.n)) };
    lair.explored = true;
    h.sys = lair.id; h.born = G.cycle;
    Log.add(`☠ Something enormous wakes between the stars at ${lair.name}: a Leviathan Brood (power ${Ships.groupPower(lair.guard.ships)}). Destroy it for an Omega blueprint, ${DATA.hunt.reward.legendary} Legendary blueprints and Crypto Shards. It grows stronger every Cycle it lives.`, 'story');
  },

  // Where a brood wakes: an unclaimed, unguarded system without a trading post, at the far edge of what you know
  // (the farthest third, by hyperlane distance from your systems).
  pickLair() {
    const ok = G.systems.filter((s) => s.explored && !s.owner && !s.guard && !Trade.at(s.id) && s.id !== G.homeId)
      .map((s) => ({ s, d: Missions.distance(s.id) })).filter((x) => x.d < Infinity && x.d >= 2).sort((a, b) => b.d - a.d);
    if (!ok.length) return null;
    return U.pick(ok.slice(0, Math.max(1, Math.ceil(ok.length / 3)))).s;
  },

  // The brood is destroyed (Battle.finish): the reward, and the next one in DATA.hunt.every Cycles. Returns the text.
  slain(s) {
    const h = this.state(), R = DATA.hunt.reward, bp = Ships.bp();
    bp.omega += R.omega; bp.legendary += R.legendary;
    G.res.crypto = Math.round((G.res.crypto + R.crypto) * 100) / 100;
    h.n++; h.sys = null; h.next = G.cycle + DATA.hunt.every;
    G.stats.hunts = (G.stats.hunts || 0) + 1;
    return ` The Leviathan Brood is dead. From its carcass: ${R.omega} Omega and ${R.legendary} Legendary blueprint${R.legendary > 1 ? 's' : ''}, +${R.crypto} Crypto Shards. Another will wake in ${DATA.hunt.every} Cycles, stronger.`;
  },

  // For the Overview: where the brood is and how strong, or when the next one wakes.
  status() {
    const h = this.state(), s = this.where();
    if (s) return { s, power: Ships.groupPower(s.guard.ships), age: G.cycle - h.born };
    return { next: Math.max(0, h.next - G.cycle), n: h.n };
  },
};
