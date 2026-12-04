// Voyager — the playtest bot and the Bot Lab (v0.81). One bot, used two ways:
//   • tools/playtest/playtest.py drives it headless (Bot.hooks(), Bot.reset(), Bot.step(), Bot.summary());
//   • the Bot Lab screen in tester mode runs whole games in this tab, in memory, and reports per difficulty.
// The bot plays sensibly but simply: it expands steadily, keeps its economy balanced, builds a fleet once raids are
// near, defends with its most rested fleet, attacks weak targets and fights every battle on auto.

const Bot = {
  T: null,        // statistics of the game being played (null: the hooks record nothing)
  running: false, // a Bot Lab run is under way (the battle loop and saving stand still)

  // Hooks on the game's own functions, installed once; they record into Bot.T while a bot game runs.
  hooks() {
    if (this.hooked) return;
    this.hooked = true;
    const tick = AI.tick.bind(AI);
    AI.tick = () => {
      const before = G.threats.length;
      tick();
      if (Bot.T) for (const t of G.threats.slice(before)) Bot.T.raids.push({ c: G.cycle, n: t.ships.length, owner: t.owner, power: Math.round(Ships.groupPower(t.ships)), mine: Math.round(AI.playerStrength()) });
    };
    const cap = Colonies.capture.bind(Colonies);
    Colonies.capture = (sid, owner) => {
      const s = G.systems[sid];
      if (Bot.T && s.owner === 'player' && owner !== 'player') Bot.T.captured.push({ c: G.cycle, sys: s.name, planets: s.planets.filter((p) => p.colony).length });
      return cap(sid, owner);
    };
    const fin = Battle.finish.bind(Battle);
    Battle.finish = (r) => {
      const b = G.battle;
      if (Bot.T && b && b.phase !== 'over') {
        Bot.T[b.kind === 'defend' ? 'defended' : 'attacks'][r === 'win' ? 'win' : 'lose']++;
        // endgame battles (v1.0.9): the alien headquarters and the Arbiter
        const s = G.systems[b.sys], E = Bot.T.end;
        if (b.kind !== 'defend' && s && (s.arbiter || AI.hqOf(s))) {
          const mine = E.sent || 0; E.sent = null; // the strike fleet's power when it set out
          (s.arbiter ? E.boss : E.hq).push({ c: G.cycle, won: r === 'win', mine: Math.round(mine), enemy: Math.round(Ships.groupPower(s.guard ? s.guard.ships : [])), phase: s.arbiter ? (b.bossPhase || 1) : undefined });
        }
      }
      return fin(r);
    };
    const bld = Ships.build.bind(Ships);
    Ships.build = (z) => { const s = bld(z); if (s && Bot.T) Bot.T.built++; return s; };
  },

  // opts.endgame (v1.0.9, playtest --endgame): the bot also storms the alien headquarters and hunts the Arbiter.
  reset(opts = {}) {
    this.endgame = !!opts.endgame;
    this.T = { raids: [], captured: [], built: 0, defended: { win: 0, lose: 0 }, attacks: { win: 0, lose: 0 }, snaps: {}, defLog: [], econ: { cycles: 0, low: {}, short: {}, made: {} },
      end: { hq: [], boss: [], hqFell: {}, voidStart: null, arbiterFound: null, slain: null } };
  },
  // Economy tracking (v0.93): the five materials the economy runs on, and when a stock counts as "low".
  econRes: ['metal', 'rare', 'organics', 'electronics', 'chemicals'],
  econLow: { metal: 60, rare: 15, organics: 30, electronics: 20, chemicals: 20 },

  // One Cycle of the bot: orders, then End Cycle.
  step() {
    const T = this.T;
    if (UI.splash) UI.closeSplash();
    if (!G.commander || UI.pickingCommander) { G.commander = G.commander || Commander.random(); UI.cmdDraft = null; UI.pickingCommander = false; if (UI.modalOpen) UI.closeModal(); } // the bot doesn't sit for a portrait
    if (UI.modalOpen && !this.running) { const b = document.querySelector('#modal [data-act]'); if (b) b.click(); else UI.closeModal(); }
    // battles: defend with the most rested (then strongest) fleet at home, then let it play out
    let g = 0;
    while (G.battle && g++ < 10) {
      if (G.battle.phase === 'setup') {
        const f = Ships.byReadiness(Ships.idleFleets())[0];
        const th = G.battle.threat;
        const sz = (list) => ['S', 'M', 'L'].map((z) => list.filter((s) => s.size === z).length); // ships per size
        T.defLog.push(T.pendingDef = { c: G.cycle, mine: f ? Math.round(Ships.groupPower(Ships.fleetShips(f))) : 0, raid: th ? Math.round(Ships.groupPower(th.ships)) : null, home: G.battle.sys === G.homeId,
          mineSz: f ? sz(Ships.fleetShips(f)) : [0, 0, 0], raidSz: th ? sz(th.ships) : null });
        Battle.defendWith(f ? f.id : null);
      }
      if (G.battle.phase === 'fight') Battle.resolve();
      const fought = T.pendingDef; // the defence this bot set up, now decided
      if (fought && G.battle && G.battle.phase === 'over' && G.battle.kind === 'defend') { fought.won = G.battle.result === 'win'; fought.rounds = G.battle.round; T.pendingDef = null; }
      if (G.battle && G.battle.phase === 'over') Battle.close();
    }
    const caps = Economy.caps(), net = Economy.net();
    const planets = Colonies.playerPlanets().length;
    const yard = Colonies.yards().length > 0;
    const raidsSoon = G.raidsOpen || (AI.raids().fromCycle && G.cycle > AI.raids().fromCycle - 8);

    // the starting scout only costs upkeep: break it up on the first Cycle
    if (G.cycle === 1) for (const sh of Ships.all()) if (sh.type === 'scout') Ships.scrap(sh.id);
    // while expanding, keep enough in store for the next colony expedition
    const expanding = planets < 8 && !G.expeditions.length; // from the start: don't spend the first expedition's Electronics on buildings
    const cc = Missions.colonizeCost({ hab: 3 }), reserve = expanding ? { metal: cc.metal + 20, electronics: cc.electronics, chemicals: cc.chemicals, rare: 15 } : { metal: 40, rare: 10 }; // the expedition's price, a float of Metals so the refineries don't stall, Rare for the refineries
    const afford = (c) => Object.entries(c).every(([k, v]) => G.res[k] - (reserve[k] || 0) >= v);
    // expansion first: survey nearby, send colonists, settle planets in owned systems
    const cands = G.systems.filter((s) => s.explored && !s.owner && !Missions.guard(s)).length;
    if (!G.surveys.length && (cands < 2 || (G.res.metal > 140 && afford(State.cost(DATA.survey.cost))))) { // surveys don't eat the expedition's Electronics
      const sv = G.systems.filter((s) => !Missions.surveyBlocker(s.id)).sort((a, b) => Missions.distance(a.id) - Missions.distance(b.id))[0];
      if (sv) Missions.survey(sv.id);
    }
    if (!G.expeditions.length) {
      const c = G.systems.filter((s) => s.explored && !s.owner && !Missions.colonizeBlocker(s.id, Galaxy.bestPlanet(s))).sort((a, b) => Missions.distance(a.id) - Missions.distance(b.id))[0];
      if (c) Missions.colonize(c.id, Galaxy.bestPlanet(c));
    }
    const tryBuild = (k) => {
      const x = Colonies.best(k);
      if (!x || x.why) return false;
      if (!afford(x.cost)) { const lack = Object.keys(x.cost).find((r) => G.res[r] - (reserve[r] || 0) < x.cost[r]); if (lack) T.econ.short[lack] = (T.econ.short[lack] || 0) + 1; return false; } // what held the build back
      return Colonies.build(x.ref, x.layer, k);
    };
    for (const s of Colonies.playerSystems()) for (const p of s.planets) if (!p.colony && afford(Colonies.settleCost(p, s.id)) && G.res.metal > 120) Colonies.settle(s.id, p.idx);
    // economy: capacity first, then a fixed priority, a couple of builds per Cycle
    const want = [];
    if (caps.power.free < 2) want.push('fusion', 'solar');
    if (caps.infra.free < 2) want.push('dome', 'ring');
    if (caps.compute && caps.compute.free < 1) want.push('cogitator');
    if (!yard) want.push('shipyard');
    // one fleet per shipyard: when ships wait in the hangar and no fleet can be formed, raise a shipyard on a new colony
    if (yard && !Ships.canNewFleet() && Ships.hangar().length >= 2) {
      const spot = Colonies.placements('shipyard').find((x) => !x.lvl && !x.why && afford(x.cost));
      if (spot) Colonies.build(spot.ref, spot.layer, 'shipyard');
    }
    if (net.metal < 4) want.push('mine');
    if (net.rare < 1.5) want.push('drill');
    if (net.electronics < 3) want.push('refinery');
    if (net.organics < 1) want.push('harvester');
    if (net.chemicals < 1 || G.res.chemicals < this.econLow.chemicals * 3) want.unshift('chemplant'); // Chemicals pay a quarter of the upkeep
    if (G.res.rare > 150 && G.res.metal > 150) want.unshift('refinery'); // turn piled-up Rare into Electronics
    want.push('drill', 'mine', 'lab', 'refinery', 'chemplant');
    if (raidsSoon) want.unshift('bastion');
    if (G.cycle > 40) want.push('platform', 'finance');
    let builds = 0;
    for (const k of want) { if (builds >= 2) break; if (tryBuild(k)) builds++; }
    // military: once raids are near, keep building while the economy carries the upkeep
    const power = Ships.groupPower(Ships.all());
    // endgame (v1.0.9): a strike fleet has only so much room, so quality wins there: build on while the economy
    // allows (more hulls, more lucky rolls) and break up the weakest once there are plenty (endgameStep)
    const goal = this.endgame && G.cycle > 60 && net.metal > 15 ? Infinity : raidsSoon ? 60 + G.cycle * 4 : 30;
    for (let n = 0; n < (goal === Infinity ? 3 : 1); n++) if (yard && power < goal && net.metal > 2 && net.chemicals > 0.3) {
      // aim for the mixed fleet that does best in the Combat Lab (Bot.fleetMix: 3 Small, 2 Medium, 1 Large per fleet):
      // build the size furthest below its share, then the others
      const have = { S: 0, M: 0, L: 0 };
      for (const s of Ships.all()) have[s.size] = (have[s.size] || 0) + 1;
      const total = Object.values(this.fleetMix).reduce((a, v) => a + v, 0), all = Ships.all().length + 1;
      const order = ['S', 'M', 'L'].sort((a, c) => (have[a] - this.fleetMix[a] / total * all) - (have[c] - this.fleetMix[c] / total * all));
      if (goal === Infinity) order.sort(() => Math.random() - 0.5); // endgame: every size alike, the strike fleet picks the best
      // blueprints first (v0.112.4): a Strong or better ship of exactly that rarity for the same hull price
      const bp = Ships.bp(), best = ['omega', 'legendary', 'epic', 'strong'].find((r) => bp[r] >= DATA.blueprints.build);
      for (const z of order) {
        if (Ships.blocker(z) || !afford(Ships.buildCost(z)) || G.res.metal <= 80) continue;
        if (best && !Ships.bpBuildBlocker(best, z) && Ships.buildBlueprint(best, z)) { T.bpBuilt = (T.bpBuilt || 0) + 1; break; }
        Ships.build(z); break;
      }
    }
    // fleets: hangar ships fill fleets
    for (const s of Ships.hangar()) { let f = G.fleets.find((x) => !x.mission && Ships.fits(x, s)); if (!f) { if (!Ships.canNewFleet()) break; f = Ships.newFleet(); } Ships.assign(s.id, f.id); } // fleets: one per shipyard
    if (this.endgame) this.endgameStep();
    // attack weak targets, but always keep the strongest fleet at home once raids are possible
    const idle = Ships.idleFleets().sort((a, b) => Ships.groupPower(Ships.fleetShips(b)) - Ships.groupPower(Ships.fleetShips(a)));
    const free = raidsSoon ? idle.slice(1) : idle;
    for (const f of free) {
      const p = Ships.groupPower(Ships.fleetShips(f));
      const t = G.systems.filter((s) => s.explored && Missions.hostile(s) && !Missions.targeted(s.id, 'attack'))
        .map((s) => ({ s, e: Missions.guard(s) ? Ships.groupPower(Missions.guard(s).ships) : 10 })).filter((x) => p > x.e * 1.5).sort((a, b) => a.e - b.e)[0];
      if (t) Missions.launch(f.id, 'attack', t.s.id);
    }
    this.trade();
    this.lateGame();
    Game.endCycle();
    // economy: low stocks and what was made (gross income) this Cycle
    const E = T.econ, inc = Economy.income(), netNow = Economy.net();
    E.cycles++;
    for (const r of this.econRes) { if (G.res[r] < this.econLow[r]) E.low[r] = (E.low[r] || 0) + 1; E.made[r] = (E.made[r] || 0) + Math.max(0, inc[r] || 0); }
    for (const c of [25, 50, 100, 150, 200, 300, 400, 500]) if (G.cycle === c) T.snaps[c] = { planets: Colonies.playerPlanets().length, systems: Colonies.playerSystems().length,
      power: Math.round(Ships.groupPower(Ships.all())), ships: Ships.all().length, metalNet: +netNow.metal.toFixed(1), upkeep: +Ships.upkeep().toFixed(1),
      net: Object.fromEntries(this.econRes.map((r) => [r, +(netNow[r] || 0).toFixed(1)])), stock: Object.fromEntries(this.econRes.map((r) => [r, Math.round(G.res[r])])),
      ai: AI.ids.map((id) => G.systems.filter((s) => s.owner === id).length).join('/') };
  },

  // Trading: swap a pile-up for what is short, at any open post with an exchange (gathered ↔ gathered,
  // crafted ↔ crafted); a few lots per Cycle at most.
  // Late-game systems (v0.104): research choices, officers and special weapons, which the bot used to leave alone.
  lateGame() {
    const T = this.T;
    // research: between levels (never mid-level, so no progress is lost) pick the cheapest available project by a
    // weighted price. Once raids are near, the path to Advanced Ship Fabrication (its prerequisites, then the project
    // itself) counts at half price; it never ends, so picking it level by level keeps it from running forever.
    const levels = Object.values(G.techs).reduce((a, v) => a + v, 0);
    if (!G.researching || levels !== T.levels) { // a level was just finished (its overflow may already be in the next)
      T.levels = levels;
      const ids = Object.keys(DATA.techs).filter((id) => Research.available(id) && !(DATA.techs[id].max === 1 && DATA.techs[id].group === 'systems'));
      const req = DATA.techs.advfab.req || {}, late = G.raidsOpen || G.cycle > 60;
      const score = (id) => Research.cost(id) * (late && (id === 'advfab' || (req[id] && Research.level(id) < req[id])) ? (this.endgame ? 0.2 : 0.5) : 1);
      const pick = ids.sort((a, c) => score(a) - score(c))[0];
      if (pick && pick !== G.researching) Research.select(pick);
    }
    // officers: hire one at a trading post when the shards are spare (Legends included), and give every officer a fleet
    for (const post of G.trade || []) if (post.officer && !Trade.officerBlocker(post) && G.res.crypto >= post.officer.price + 2) { if (Trade.hireOfficer(post.id)) T.hired = (T.hired || 0) + 1; }
    const idleOfficers = Ships.officers().filter((k) => !Ships.officerFleet(k));
    for (const f of G.fleets.filter((x) => !x.mission && x.ships.length && !x.officer).sort((a, c) => Ships.groupPower(Ships.fleetShips(c)) - Ships.groupPower(Ships.fleetShips(a)))) {
      if (!idleOfficers.length) break;
      Ships.assignOfficer(idleOfficers.shift(), f.id);
    }
    // blueprints (v0.112.4): Normal ones only pay off traded up (5 → 1 Strong); ten Legendary make an Omega
    while (Ships.tradeBlueprints('normal', 'strong')) T.bpTrades = (T.bpTrades || 0) + 1;
    while (Ships.tradeBlueprints('legendary', 'omega')) T.bpTrades = (T.bpTrades || 0) + 1;
    // spare guns: melt down Normal physical and energy weapons as they come in (never specials)
    if (G.cycle === 1) Object.assign(Ships.weaponScrapFilter(), { rarity: 'normal', sizes: ['S', 'M', 'L'], kinds: ['physical', 'energy'], auto: true });
    // weapons for sale (v0.108): buy a special one at a post when the shards are spare
    for (const post of G.trade || []) (post.weapons || []).forEach((o, i) => { if (o.w.kind === 'special' && !Trade.buyWeaponBlocker(post, i) && G.res.crypto >= o.price + 2 && Trade.buyWeapon(post.id, i)) T.boughtWeapons = (T.boughtWeapons || 0) + 1; });
    // special weapons: fit any from the armory onto a ship of the right size at home (not its first slot, one per
    // ship), in place of its weakest gun
    for (const w of G.armory.filter((x) => x.kind === 'special')) {
      const ship = Ships.all().filter((s) => s.size === w.size && !(Ships.fleetOf(s.id) && Ships.fleetOf(s.id).mission) && s.weapons.length >= 2 && !s.weapons.some((x) => x && x.kind === 'special'))
        .sort((a, c) => Ships.power(c) - Ships.power(a))[0];
      if (!ship) continue;
      let slot = 1;
      for (let i = 2; i < ship.weapons.length; i++) if ((ship.weapons[i] || { dmg: 0 }).dmg < (ship.weapons[slot] || { dmg: 0 }).dmg) slot = i;
      if (Ships.fit(ship.id, slot, w.id)) T.fitted = (T.fitted || 0) + 1;
    }
  },

  // ---------- the endgame (v1.0.9, playtest --endgame) ----------
  // Gather the best ships of the idle fleets and the hangar into one strike fleet (the strongest idle fleet, which
  // keeps its officer); the rest fill the other idle fleets, and whatever doesn't fit waits in the hangar.
  regroup() {
    const idle = Ships.idleFleets().sort((a, c) => Ships.groupPower(Ships.fleetShips(c)) - Ships.groupPower(Ships.fleetShips(a)));
    if (!idle.length) return null;
    const pool = idle.flatMap((f) => Ships.fleetShips(f)).concat(Ships.hangar());
    const best = Ships.bestFleet(pool), ids = new Set(best.map((x) => x.id)), strike = idle[0], others = idle.slice(1);
    strike.ships = best.map((x) => x.id);
    for (const f of others) f.ships = [];
    for (const sh of pool.filter((x) => !ids.has(x.id)).sort((a, c) => Ships.power(c) - Ships.power(a))) { const f = others.find((x) => Ships.fits(x, sh)); if (f) f.ships.push(sh.id); }
    Ships.cleanup();
    return strike;
  },
  // Forge weapons with spare Rare and Electronics, and give the best ships (those a strike fleet would take) the best
  // guns of their size from the armory, slot by slot (special weapons stay where they are); keep the armory trim.
  arm() {
    const val = (w) => (!w ? 0 : w.kind === 'special' ? Ships.weaponValue(w) : w.dmg / (1 + w.cd * 0.6));
    if (G.cycle > 60 && G.res.rare > 400 && G.res.electronics > 300) for (const z of ['S', 'M', 'L']) Ships.forgeMany(z, 3);
    const home = Ships.all().filter((x) => !(Ships.fleetOf(x.id) && Ships.fleetOf(x.id).mission));
    for (const ship of Ships.bestFleet(home)) ship.weapons.forEach((w, slot) => {
      if (w && w.kind === 'special') return;
      const better = G.armory.filter((x) => x.size === ship.size && x.kind !== 'special' && val(x) > val(w) * 1.05).sort((a, c) => val(c) - val(a))[0];
      if (better && Ships.fit(ship.id, slot, better.id)) this.T.armed = (this.T.armed || 0) + 1;
    });
    const plain = G.armory.filter((x) => x.kind !== 'special').sort((a, c) => val(c) - val(a));
    if (plain.length > 30) Ships.scrapWeapons(plain.slice(30).map((x) => x.id), true);
  },
  // A probe toward a far system: the one it can survey nearest to it (the target itself once it is in sight).
  surveyToward(t) {
    if (!t || t.explored || G.surveys.length >= 2) return;
    const sv = G.systems.filter((x) => !x.explored && !Missions.surveyBlocker(x.id)).sort((a, c) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(c.x - t.x, c.y - t.y))[0];
    if (sv) Missions.survey(sv.id);
  },
  // Each Cycle: find the alien headquarters (then the Arbiter), and send the strike fleet in, rested, every few Cycles.
  endgameStep() {
    const E = this.T.end;
    // the weakest idle ships go once there are plenty (they hold back the upkeep and the hangar)
    const spare = Ships.all().filter((x) => !(Ships.fleetOf(x.id) && Ships.fleetOf(x.id).mission)).sort((a, c) => Ships.power(a) - Ships.power(c));
    for (let n = Ships.all().length - 40, i = 0; n > 0 && i < spare.length; n--, i++) Ships.scrap(spare[i].id);
    this.arm();
    for (const id of AI.ids) if (G.ai[id].hqFallen && E.hqFell[id] == null) E.hqFell[id] = G.cycle;
    let targets;
    if (Void.active()) {
      if (E.voidStart == null) E.voidStart = G.voidPhase.start;
      const a = G.systems[G.voidPhase.arbiter];
      if (!a) return;
      if (a.explored && E.arbiterFound == null) E.arbiterFound = G.cycle;
      this.surveyToward(a);
      targets = [a];
    } else {
      targets = AI.ids.map((id) => G.ai[id].alive && !G.ai[id].hqFallen && G.systems[G.ai[id].homeId]).filter(Boolean);
      for (const t of targets) this.surveyToward(t);
    }
    targets = targets.filter((t) => t.explored && Missions.guard(t) && !Missions.targeted(t.id, 'attack') && Missions.distance(t.id) != null);
    if (!targets.length || G.cycle < (E.next || 0) || G.threats.some((t) => t.eta <= 2)) return; // never with a raid at the door
    const strike = this.regroup();
    if (!strike || Ships.fleetShips(strike).some((x) => x.hullNow < x.hull * 0.9)) return; // rested first
    const t = targets.sort((a, c) => Ships.groupPower(a.guard.ships) - Ships.groupPower(c.guard.ships))[0];
    const p = Ships.groupPower(Ships.fleetShips(strike));
    if (p < Ships.groupPower(t.guard.ships) * 0.8) return; // only when close
    if (Missions.launch(strike.id, 'attack', t.id)) E.sent = p, E.next = G.cycle + Missions.distance(t.id) * 2 + 4;
  },

  trade() {
    const surplus = { metal: 600, rare: 250, organics: 400, electronics: 300, chemicals: 400 };
    const short = (list) => list.slice().sort((a, b) => G.res[a] / surplus[a] - G.res[b] / surplus[b])[0];
    let lots = 0;
    for (const post of G.trade || []) {
      if (!Trade.open(post)) continue;
      (post.rates || []).forEach((r, i) => {
        if (lots >= 3 || !(r.stock > 0) || G.res[r.from] - r.give < surplus[r.from]) return;
        const list = DATA.trade.gathered.includes(r.from) ? DATA.trade.gathered : DATA.trade.crafted;
        if (r.to !== short(list.filter((k) => k !== r.from)) || G.res[r.to] > surplus[r.to] / 2) return;
        if (Trade.exchange(post.id, i)) { lots++; this.T.trades = (this.T.trades || 0) + 1; }
      });
    }
  },

  // The fleet the bot builds towards (per fleet): 3 Small + 2 Medium + 1 Large = 10 slots, 6 ships.
  fleetMix: { S: 3, M: 2, L: 1 },

  summary() {
    const T = this.T;
    return { cycle: G.cycle, over: G.over, planets: Colonies.playerPlanets().length, systems: Colonies.playerSystems().length,
      late: { advfab: Research.level('advfab'), hired: T.hired || 0, fitted: T.fitted || 0, officers: Ships.officers().length, specials: Ships.all().filter((s) => s.weapons.some((w) => w && w.kind === 'special')).length,
        blueprints: G.stats.blueprints || 0, bpBuilt: T.bpBuilt || 0, bpTrades: T.bpTrades || 0 },
      ships: Ships.all().length, sizes: Ships.all().reduce((a, s) => { a[s.size] = (a[s.size] || 0) + 1; return a; }, { S: 0, M: 0, L: 0 }), built: T.built, raids: T.raids, captured: T.captured, defended: T.defended, attacks: T.attacks, snaps: T.snaps,
      defLog: T.defLog, trades: T.trades || 0, econ: T.econ, firstRaid: T.raids.length ? T.raids[0].c : null, stats: G.stats,
      ai: AI.ids.map((id) => G.systems.filter((s) => s.owner === id).length), aiAlive: AI.ids.filter((id) => G.ai[id].alive).length,
      res: Object.fromEntries(Object.entries(G.res).map(([k, v]) => [k, Math.round(v)])),
      end: Object.assign({}, T.end, { slain: G.arbiterSlain ? G.cycle : null, phase: G.voidPhase ? G.voidPhase.phase : null, best: Math.round(Ships.groupPower(Ships.bestFleet(Ships.all()))), armed: T.armed || 0 }) };
  },

  // ---------- Bot Lab (tester mode): runs in this tab, in memory ----------
  histKey: 'voyager-botlab',
  history() { try { return JSON.parse(localStorage.getItem(this.histKey)) || []; } catch (e) { return []; } },
  keep(run) { const h = [run, ...this.history()].slice(0, 12); try { localStorage.setItem(this.histKey, JSON.stringify(h)); } catch (e) { /* full: keep it in memory only */ } this.last = run; },
  clearHistory() { try { localStorage.removeItem(this.histKey); } catch (e) { /* ignore */ } this.last = null; },

  // Per difficulty: survival, colonies at milestones, raids, defences and attacks.
  digest(games) {
    const n = games.length, lost = games.filter((g) => g.over === 'lose'), won = games.filter((g) => g.over === 'win');
    const snap = (c) => games.map((g) => (g.snaps[c] ? g.snaps[c].planets : null));
    const sum = (f) => games.reduce((a, g) => a + f(g), 0);
    return { n, survived: n - lost.length, won: won.length, lostAt: lost.map((g) => g.cycle).sort((a, b) => a - b),
      c50: snap(50), c100: snap(100), c200: snap(200), c300: snap(300), firstRaid: games.map((g) => g.firstRaid), raids: sum((g) => g.raids.length),
      defWin: sum((g) => g.defended.win), defAll: sum((g) => g.defended.win + g.defended.lose), attWin: sum((g) => g.attacks.win), attAll: sum((g) => g.attacks.win + g.attacks.lose),
      lostColonies: sum((g) => g.captured.length), ships: Math.round(sum((g) => g.ships) / n), trades: Math.round(sum((g) => g.trades || 0) / n),
      xenos: Math.round(sum((g) => (g.ai || []).reduce((a, v) => a + v, 0)) / n), planets: games.map((g) => g.planets), errors: games.flatMap((g) => g.errors || []).slice(0, 3),
      econ: this.econDigest(games), combat: this.combatDigest(games),
      late: ['advfab', 'officers', 'hired', 'specials', 'fitted', 'blueprints', 'bpBuilt', 'bpTrades'].reduce((o, k) => { o[k] = Math.round(games.reduce((a, g) => a + ((g.late || {})[k] || 0), 0) / n * 10) / 10; return o; }, {}) };
  },
  // Raid defences in detail: how strong the raids were against the fleet that met them, how often a defence was won
  // when the raid was weaker / about even / stronger, rounds per battle, and the hull sizes on both sides (average).
  combatDigest(games) {
    const log = games.flatMap((g) => g.defLog || []).filter((x) => x.raid != null && x.won != null);
    if (!log.length) return null;
    const avg = (a) => (a.length ? a.reduce((p, v) => p + v, 0) / a.length : null);
    const ratio = (x) => x.raid / Math.max(1, x.mine);
    const band = (lo, hi) => { const b = log.filter((x) => x.mine > 0 && ratio(x) >= lo && ratio(x) < hi); return { n: b.length, won: b.filter((x) => x.won).length }; };
    const mix = (key) => [0, 1, 2].map((i) => Math.round(avg(log.filter((x) => x[key]).map((x) => x[key][i])) * 10) / 10);
    const sizes = ['S', 'M', 'L'].map((z) => Math.round(avg(games.map((g) => (g.sizes || {})[z] || 0)) * 10) / 10);
    const fleet = log.filter((x) => x.mine > 0), none = log.filter((x) => !(x.mine > 0));
    return { n: log.length, ratio: fleet.length ? Math.round(avg(fleet.map(ratio)) * 100) : null, weaker: band(0, 0.85), even: band(0.85, 1.15), stronger: band(1.15, 1e9),
      nofleet: { n: none.length, won: none.filter((x) => x.won).length },
      rounds: Math.round(avg(log.map((x) => x.rounds || 0)) * 10) / 10, mine: mix('mineSz'), raid: mix('raidSz'), sizes };
  },
  // Per material, over all games: net per Cycle at Cycle 50 / 100 / 200 (average), the share of Cycles its stock
  // was low (Bot.econLow), how often it was the one a wanted building lacked (per game), its share of everything
  // gathered or made, and the stock at the end (average).
  econDigest(games) {
    const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? Math.round(v.reduce((p, x) => p + x, 0) / v.length * 10) / 10 : null; };
    const madeAll = games.reduce((a, g) => a + this.econRes.reduce((b, r) => b + ((g.econ && g.econ.made[r]) || 0), 0), 0) || 1;
    const out = {};
    for (const r of this.econRes) {
      const cyc = games.reduce((a, g) => a + ((g.econ && g.econ.cycles) || 0), 0) || 1;
      out[r] = {
        net50: avg(games.map((g) => g.snaps[50] && g.snaps[50].net && g.snaps[50].net[r])), net100: avg(games.map((g) => g.snaps[100] && g.snaps[100].net && g.snaps[100].net[r])),
        net200: avg(games.map((g) => g.snaps[200] && g.snaps[200].net && g.snaps[200].net[r])),
        low: Math.round(games.reduce((a, g) => a + ((g.econ && g.econ.low[r]) || 0), 0) / cyc * 100),
        short: Math.round(games.reduce((a, g) => a + ((g.econ && g.econ.short[r]) || 0), 0) / games.length),
        share: Math.round(games.reduce((a, g) => a + ((g.econ && g.econ.made[r]) || 0), 0) / madeAll * 100),
        end: avg(games.map((g) => g.res && g.res[r])),
      };
    }
    return out;
  },

  // Runs the games one Cycle at a time, yielding to the page between slices so the progress shows.
  async run(opts, progress) {
    if (this.running) return null;
    this.hooks();
    State.save(); // the tester game as it is, before anything is touched
    const keep = { G, render: UI.render, modal: UI.modal, splash: UI.splashShip, save: State.save, say: Voice.say, trigger: Voice.trigger, sfx: Sfx.play, music: Music.battle, screen: UI.screen };
    const quiet = () => {};
    UI.render = quiet; UI.modal = quiet; UI.splashShip = quiet; State.save = quiet; Voice.say = quiet; Voice.trigger = quiet; Sfx.play = quiet; Music.battle = quiet;
    this.running = true; this.cancel = false;
    const t0 = Date.now(), run = { at: new Date().toISOString().slice(0, 16).replace('T', ' '), version: VERSION.number, games: opts.games, cycles: opts.cycles, diffs: {} };
    const total = opts.diffs.length * opts.games;
    let done = 0;
    try {
      for (const d of opts.diffs) {
        const games = [];
        for (let i = 0; i < opts.games && !this.cancel; i++) {
          State.newGame();
          State.setDifficulty(d);
          UI.modalOpen = false;
          this.reset();
          let err = null;
          for (let c = 0; c < opts.cycles && !G.over && !this.cancel; c++) {
            try { this.step(); } catch (e) { err = String(e && e.message || e); break; }
            if (c % 10 === 9) { progress(done, total, d, i + 1, G.cycle); await new Promise((r) => setTimeout(r, 0)); }
          }
          const r = this.summary();
          if (err) r.errors = [err];
          games.push(r);
          done++;
          progress(done, total, d, i + 1, G.cycle);
          await new Promise((r) => setTimeout(r, 0));
        }
        if (games.length) run.diffs[d] = { digest: this.digest(games), games: games.map((g) => ({ cycle: g.cycle, over: g.over, planets: g.planets, ships: g.ships, raids: g.raids.length, firstRaid: g.firstRaid, lost: g.captured.length, def: g.defended, att: g.attacks, ai: g.ai, trades: g.trades || 0, errors: g.errors })) };
      }
    } finally {
      this.T = null; this.running = false;
      G = keep.G;
      UI.render = keep.render; UI.modal = keep.modal; UI.splashShip = keep.splash; State.save = keep.save;
      Voice.say = keep.say; Voice.trigger = keep.trigger; Sfx.play = keep.sfx; Music.battle = keep.music;
      UI.modalOpen = false; UI.screen = keep.screen;
    }
    run.seconds = Math.round((Date.now() - t0) / 1000);
    run.cancelled = this.cancel;
    this.keep(run);
    return run;
  },
};
