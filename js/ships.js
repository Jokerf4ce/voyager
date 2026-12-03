// Voyager — ships as cards: the build gacha, weapons, the hangar, the armory and global fleets.
//
// G.ships   { id: ship }          every ship the Covenant owns
// G.fleets  [{ id, name, ships: [shipId…], mission }]   up to DATA.fleetSlots of space each (Ships.slotsOf: Small 1, Medium/Large 2); ships in no fleet sit in the hangar
// G.armory  [weapon]               spare weapons (from wrecks, the forge and weapons swapped out; scrapping destroys a ship's weapons since v0.102.3)
// Enemy ships (monster lairs, alien garrisons and raids) are the same objects, stored with their owner.

const Ships = {
  // ---------- rolling ----------
  // The odds rollRarity gives each rarity for a bias: better rarities are filled first (Omega down), each ×(1 + bias),
  // and Normal takes what is left; past 100 % the commoner of the better rarities give way (v0.103, for the display).
  rarityOdds(bias = 0) {
    const out = {};
    let acc = 0;
    for (const [k, d] of Object.entries(DATA.shipRarities).reverse()) {
      const next = acc + d.rate * (k === 'normal' ? 1 : 1 + bias);
      out[k] = Math.max(0, Math.min(1, next) - Math.min(1, acc));
      acc = next;
    }
    out.normal += Math.max(0, 1 - Math.min(1, acc)); // rounding: whatever the rates leave goes to Normal
    return out;
  },
  // A rarity's rank for comparisons: its place in DATA.shipRarities, and the hidden Void above them all.
  rarityRank(r) { return r === 'void' ? Object.keys(DATA.shipRarities).length : Object.keys(DATA.shipRarities).indexOf(r); },
  // The chance that a hull from your shipyard or a weapon from your forge comes out Void (secret, DATA.voidRarity).
  voidChance() { return DATA.voidRarity.base + DATA.voidRarity.perAdvfab * Research.level('advfab'); },

  rollRarity(bias = 0) {
    // bias > 0 shifts the odds toward better rarities (used for alien ships late in the game)
    const list = Object.entries(DATA.shipRarities).reverse(); // omega first
    const r = Math.random();
    let acc = 0;
    for (const [k, d] of list) {
      acc += d.rate * (k === 'normal' ? 1 : 1 + bias);
      if (r < acc) return k;
    }
    return 'normal';
  },

  // One stat roll: a normal distribution around the mean, its spread a share of the mean (DATA.statSpread).
  roll(mean, key) { return mean > 0 ? U.gauss(mean, mean * DATA.statSpread[key]) : 0; },

  // What a special weapon counts for in fleet power (DATA.weaponModels[].value × the size's base weapon damage).
  weaponValue(w) { const m = DATA.weaponModels[w.model] || {}; return (m.value || 0) * DATA.sizes[w.size].weaponDmg * (DATA.shipRarities[w.rarity] || { mult: 1 }).mult; },
  // A weapon for a ship of the given size. kindBias: 'physical' | 'energy' | null (with a bias, special weapons only come up in the 25 % of rolls that ignore it).
  makeWeapon(size, rarity = 'normal', kindBias = null, modelKey = null) {
    if (!modelKey) {
      // only models this rarity may carry (DATA.weaponModels[].from), then the faction's kind bias
      const ri = this.rarityRank(rarity);
      const allowed = Object.entries(DATA.weaponModels).filter(([, m]) => m.weight > 0 && this.rarityRank(m.from || 'normal') <= ri);
      let pool = allowed.filter(([, m]) => !kindBias || Math.random() < 0.25 || m.kind === kindBias);
      if (!pool.length) pool = allowed;
      const total = pool.reduce((a, [, m]) => a + m.weight, 0);
      let r = Math.random() * total;
      modelKey = pool[pool.length - 1][0];
      for (const [k, m] of pool) { r -= m.weight; if (r <= 0) { modelKey = k; break; } }
    }
    const m = DATA.weaponModels[modelKey], rar = DATA.shipRarities[rarity];
    return {
      id: 'w' + (G.nextWeaponId++), model: modelKey, name: m.name, kind: m.kind, size, rarity,
      dmg: m.kind === 'special' ? 0 : Math.max(1, Math.round(this.roll(DATA.sizes[size].weaponDmg * m.dmg * rar.mult, 'dmg'))),
      cd: m.cd, acc: m.acc,
    };
  },

  // A grim name no Covenant ship carries right now (numbered once all are taken).
  freshName() {
    const used = new Set(Object.values(G.ships || {}).map((s) => s.name));
    const free = DATA.shipNames.filter((n) => !used.has(n));
    if (free.length) return U.pick(free);
    let n = 2, base = U.pick(DATA.shipNames);
    while (used.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  },

  // A new ship card. opts: { rarity, owner, kindBias, bias }
  make(type, opts = {}) {
    const t = DATA.shipTypes[type], rarity = opts.rarity || this.rollRarity(opts.bias || 0);
    const rar = DATA.shipRarities[rarity], mult = rar.mult;
    const slots = Math.min(3, t.slots + (rar.extraSlot ? 1 : 0));
    // Every stat is rolled from a normal distribution around the type's average, shifted up by rarity, and scaled by
    // the hull's build quality (one roll for the whole ship, DATA.shipQuality).
    const q = DATA.shipQuality, build = Math.max(q.min, Math.min(q.max, U.gauss(1, q.spread)));
    const mean = {
      shield: t.shield * mult, hull: t.hull * mult,
      speed: t.speed * (1 + (mult - 1) * 0.5), maneuver: t.maneuver * (1 + (mult - 1) * 0.5),
    };
    const r = {
      shield: Math.max(0, Math.round(this.roll(mean.shield * build, 'shield'))),
      hull: Math.max(1, Math.round(this.roll(mean.hull * build, 'hull'))),
      speed: Math.max(1, Math.round(this.roll(mean.speed * build, 'speed'))),
      maneuver: Math.max(0, Math.min(60, Math.round(this.roll(mean.maneuver * build, 'maneuver')))),
    };
    // quality: how this ship compares with the average of its type and rarity (100 = average)
    const parts = Object.keys(mean).filter((k) => mean[k] > 0).map((k) => r[k] / mean[k]);
    const quality = parts.reduce((a, b) => a + b, 0) / parts.length;
    const ship = {
      id: 's' + (G.nextShipId++), type, size: t.size, rarity, owner: opts.owner || 'player',
      name: opts.name || (t.monster || t.structure ? t.name : this.freshName()),
      shield: r.shield, hull: r.hull, speed: r.speed, maneuver: r.maneuver,
      quality: Math.round(quality * 100),
      upkeep: 0, // set below (rollUpkeep)
      weapons: [],
      variant: U.randInt(0, Sprites.shipVariants(type) - 1),   // which of the type's designs it looks like
      built: G.cycle,
      upkeepRoll: Math.max(0.7, Math.min(1.3, U.gauss(1, DATA.upkeep.spread))),   // its personal share of the randomness
    };
    ship.hullNow = ship.hull;
    if (t.boss) ship.boss = t.boss; // v0.128: the Arbiter's form
    if (t.monster) for (let i = 0; i < slots; i++) ship.weapons.push(this.makeWeapon(t.size, rarity, null, t.weapons ? t.weapons[i % t.weapons.length] : i % 2 ? 'spit' : 'claws'));
    else for (let i = 0; i < slots; i++) {
      // special weapons (v0.102): at most one per ship, and never in the first slot, so every ship has a gun
      let w = this.makeWeapon(t.size, rarity, opts.kindBias), guard = 0;
      while (w.kind === 'special' && (i === 0 || ship.weapons.some((x) => x && x.kind === 'special')) && guard++ < 30) w = this.makeWeapon(t.size, rarity, opts.kindBias);
      ship.weapons.push(w);
    }
    ship.upkeep = this.rollUpkeep(ship);
    return ship;
  },

  // Planetary Defenses card for a system (Bastions and Defense Platforms), or null if it has none.
  // A system's Planetary Defenses: Bastion and Defense Platform levels over all its colonies, and the strength
  // multiplier m (yours: Martyr Walls research; aliens: 1 + Cycle / 100). The Covenant's capital keeps the guns of the
  // old Ark-fleet: it always counts one level of each.
  defenseLevels(s) {
    let bastion = 0, platform = 0;
    for (const p of s.planets) if (p.colony) { bastion += p.colony.surface.bastion || 0; platform += p.colony.orbit.platform || 0; }
    if (s.owner === 'player' && s.planets.some((p) => p.colony && p.colony.capital)) { bastion++; platform++; }
    return { bastion, platform, m: s.owner === 'player' ? State.mods().bastion : 1 + G.cycle / 100 };
  },
  // What they field (v0.110, for the system panel): shields, hull and the average damage of each gun (rolls vary ±).
  defenseStats(s) {
    const { bastion, platform, m } = this.defenseLevels(s);
    if (!bastion && !platform) return null;
    const gun = (key, lv) => (lv ? Math.round(DATA.sizes.M.weaponDmg * DATA.weaponModels[key].dmg * (0.8 + 0.25 * lv) * m) : 0);
    return { bastion, platform, shield: Math.round((10 + 18 * platform) * m), hull: Math.round((20 + 30 * bastion) * m), battery: gun('battery', bastion), lance: gun('lance', platform) };
  },
  defenseCard(s) {
    const { bastion, platform, m } = this.defenseLevels(s);
    if (!bastion && !platform) return null;
    const d = this.make('defense', { rarity: 'normal', owner: s.owner, name: 'Defenses of ' + s.name });
    d.weapons = [];
    d.shield = Math.round((10 + 18 * platform) * m);
    d.hull = d.hullNow = Math.round((20 + 30 * bastion) * m);
    if (bastion) { const w = this.makeWeapon('M', 'normal', null, 'battery'); w.dmg = Math.round(w.dmg * (0.8 + 0.25 * bastion) * m); d.weapons.push(w); }
    if (platform) { const w = this.makeWeapon('M', 'normal', null, 'lance'); w.dmg = Math.round(w.dmg * (0.8 + 0.25 * platform) * m); d.weapons.push(w); }
    return d;
  },

  // ---------- reading ----------
  get(id) { return G.ships[id]; },
  all() { return Object.values(G.ships); },
  fleetOf(id) { return G.fleets.find((f) => f.ships.includes(id)) || null; },
  hangar() { return this.all().filter((s) => !this.fleetOf(s.id)); },
  // Hangar space: DATA.hangar per Orbital Shipyard (more with each level), summed over all your shipyards.
  hangarCap() { return Colonies.yards().reduce((a, { p }) => a + DATA.hangar.base + DATA.hangar.perLevel * (p.colony.orbit.shipyard - 1), 0); },
  hangarFree() { return this.hangarCap() - this.hangar().length; },
  fleet(id) { return G.fleets.find((f) => f.id === id); },
  fleetShips(f) { return f.ships.map((id) => G.ships[id]).filter(Boolean); },
  // ---- fleet space (DATA.fleetSlots; each size takes DATA.sizes[size].slots) ----
  slotsOf(s) { const z = typeof s === 'string' ? s : s && s.size; return (DATA.sizes[z] && DATA.sizes[z].slots) || 2; },
  slotsUsed(list) { return list.reduce((a, s) => a + this.slotsOf(typeof s === 'object' ? s : DATA.sizes[s] ? s : G.ships[s]), 0); }, // ships, ship ids or size letters
  // Is there room in fleet f for a ship (or a ship of this size)? (a ship already in f always fits)
  fits(f, ship) {
    if (!f) return false;
    if (typeof ship === 'object' && f.ships.includes(ship.id)) return true;
    return f.ships.length < DATA.fleetMax && this.slotsUsed(f.ships) + this.slotsOf(ship) <= DATA.fleetSlots;
  },
  // The ships of a list that fit in one fleet, in order (a ship that doesn't fit is skipped).
  fitFleet(list) {
    const out = [];
    let used = 0;
    for (const s of list) { const k = this.slotsOf(s); if (out.length < DATA.fleetMax && used + k <= DATA.fleetSlots) { out.push(s); used += k; } }
    return out;
  },
  // The strongest fleet that could be formed from these ships (by power, then fitted into the space).
  bestFleet(list) { return this.fitFleet(list.map((s) => [s, this.power(s)]).sort((a, b) => b[1] - a[1]).map(([s]) => s)); },
  idleFleets() { return G.fleets.filter((f) => !f.mission && f.ships.length); },
  // A rough strength number for one ship / a group (shown on cards and fleets; also used by the AI).
  power(s) {
    const dmg = s.weapons.reduce((a, w) => a + (!w ? 0 : w.kind === 'special' ? this.weaponValue(w) : w.dmg / (1 + w.cd * 0.6)), 0);
    return Math.round((s.shield + s.hull) * 0.25 + dmg * 2 + s.speed);
  },
  groupPower(list) { return list.reduce((a, s) => a + this.power(s), 0); },
  // ---- officers (DATA.officers): one per fleet, stored as fleet.officer ----
  officers() { return Object.keys(DATA.officers).filter((k) => G.officers && G.officers[k]); },
  officerFleet(key) { return G.fleets.find((f) => f.officer === key) || null; },
  // Put an officer in charge of a fleet (taking it from another fleet if needed). Fleets on a mission can't change.
  assignOfficer(key, fleetId) {
    const f = this.fleet(+fleetId), from = this.officerFleet(key);
    if (!f || !G.officers[key] || f.mission || (from && from.mission)) return false;
    if (from) from.officer = null;
    f.officer = key;
    Log.add(`${DATA.officers[key].rank} ${DATA.officers[key].name} takes command of ${f.name}.`);
    return true;
  },
  unassignOfficer(fleetId) {
    const f = this.fleet(+fleetId);
    if (!f || f.mission || !f.officer) return false;
    f.officer = null;
    return true;
  },

  upkeep() { return this.all().reduce((a, s) => a + s.upkeep, 0) * Math.max(0, State.mods().upkeep); }, // research can lower it
  // Upkeep of one ship from its type, rarity, roll quality and personal random factor (DATA.upkeep).
  rollUpkeep(ship) {
    const t = DATA.shipTypes[ship.type], u = DATA.upkeep, mult = DATA.shipRarities[ship.rarity].mult;
    if (ship.upkeepRoll == null) ship.upkeepRoll = Math.max(0.7, Math.min(1.3, U.gauss(1, u.spread)));
    const v = t.upkeep * u.scale * Math.pow(mult, u.rarityExp) * Math.pow((ship.quality || 100) / 100, u.qualityExp) * ship.upkeepRoll;
    return Math.round(v * 100) / 100;
  },
  unlocked(size) { const req = DATA.sizes[size].req; return !req || Research.level(req) > 0; },

  // ---------- building (the gacha) ----------
  // A hull's price: DATA.sizes (shipyard levels don't make ships cheaper; they add hangar space).
  buildCost(size) { return State.cost(DATA.sizes[size].cost); },
  blocker(size) {
    if (!Colonies.yards().length) return 'No Orbital Shipyard';
    if (!this.unlocked(size)) return 'Requires ' + DATA.techs[DATA.sizes[size].req].name;
    if (!Colonies.canAfford(this.buildCost(size))) return 'Not enough resources';
    if (this.hangarFree() <= 0 && !this.roomyFleet(size)) return 'Hangar full';
    return null;
  },
  // A fleet at home that has ships and room for one more of this size (new ships join it instead of the hangar).
  roomyFleet(size) { return G.fleets.find((x) => !x.mission && x.ships.length && this.fits(x, size)) || null; },
  build(size) {
    if (this.blocker(size)) return null;
    Colonies.pay(this.buildCost(size));
    const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure);
    // pity (DATA.pity): Normal hulls in a row raise the odds; at the hard limit the hull is at least Strong
    const pity = G.pity || (G.pity = { normals: 0, reliefUsed: false });
    let rarity = this.rollRarity(this.buildBias());
    if (Math.random() < this.voidChance()) rarity = 'void';
    const forced = rarity === 'normal' && pity.normals + 1 >= DATA.pity.hard;
    if (forced) rarity = 'strong';
    pity.normals = rarity === 'normal' ? pity.normals + 1 : 0;
    const ship = this.make(U.pick(types), { rarity });
    if (forced) Log.add(`Pity: after ${DATA.pity.hard - 1} Normal hulls in a row, the yard's masters take this one personally. It comes out Strong.`, 'good');
    ship.paid = Object.assign({}, this.buildCost(size)); // what it cost: the price to revive it (Graveyard)
    G.ships[ship.id] = ship;
    // straight into a fleet at home that has room, otherwise the hangar
    const f = this.roomyFleet(ship.size);
    if (f) f.ships.push(ship.id);
    const rar = DATA.shipRarities[ship.rarity];
    Log.add(`${rar.name} ${DATA.shipTypes[ship.type].name} "${ship.name}" leaves the slipway${f ? ` and joins ${f.name}` : ''}.`, ship.rarity === 'normal' ? '' : ship.rarity === 'strong' ? 'good' : 'mythic');
    // Auto scrap: a new ship that matches the filter goes straight to the breakers
    const sf = this.scrapFilter();
    if (sf.auto && this.scrapMatches(ship, Object.assign({}, sf, { fleets: true }))) { this.scrapMany([ship.id]); ship.scrapped = true; }
    return ship;
  },

  // Several hulls at once (v0.120): builds up to n, stopping early when the next can't be built. Returns
  // { ships, stop } (stop: why it stopped short, or null).
  buildMany(size, n) {
    const ships = [];
    let stop = null;
    for (let i = 0; i < n; i++) {
      stop = this.blocker(size);
      if (stop) break;
      ships.push(this.build(size));
    }
    return { ships, stop: ships.length < n ? stop : null };
  },
  // How many hulls of a size you could build right now: what you can pay for and where they would go (fleets at
  // home with room, then the hangar; auto-scrapped ships make room again, so this is a floor). At most DATA.buildMax.
  maxBuild(size) {
    if (!Colonies.yards().length || !this.unlocked(size)) return 0;
    const cost = this.buildCost(size);
    let pay = Infinity;
    for (const [k, v] of Object.entries(cost)) if (v > 0) pay = Math.min(pay, Math.floor(G.res[k] / v));
    let room = Math.max(0, this.hangarFree());
    for (const f of G.fleets) {
      if (f.mission || !f.ships.length) continue;
      room += Math.max(0, Math.min(DATA.fleetMax - f.ships.length, Math.floor((DATA.fleetSlots - this.slotsUsed(f.ships)) / this.slotsOf(size))));
    }
    return Math.max(0, Math.min(DATA.buildMax, pay, room));
  },

  forge(size) {
    if (!this.unlocked(size) || !Colonies.canAfford(State.cost(DATA.forge.cost))) return null;
    Colonies.pay(State.cost(DATA.forge.cost));
    const w = this.makeWeapon(size, Math.random() < this.voidChance() ? 'void' : this.rollRarity());
    Log.add(`The forge spits out a ${DATA.shipRarities[w.rarity].name} ${w.name} (${DATA.sizes[size].name}).`, w.rarity === 'normal' ? '' : 'good');
    this.armoryAdd(w);
    return w;
  },

  // Several weapons at once (v0.125): forges up to n, stopping when the next can't be paid for.
  forgeMany(size, n) {
    const out = [];
    for (let i = 0; i < n; i++) { const w = this.forge(size); if (!w) break; out.push(w); }
    return out;
  },
  // How many weapons of a size you could forge now (at most DATA.buildMax).
  maxForge(size) {
    if (!this.unlocked(size)) return 0;
    let pay = Infinity;
    for (const [k, v] of Object.entries(State.cost(DATA.forge.cost))) if (v > 0) pay = Math.min(pay, Math.floor(G.res[k] / v));
    return Math.max(0, Math.min(DATA.buildMax, pay));
  },

  // ---------- fleets ----------
  // How many fleets you can command: one per Orbital Shipyard, at least one (DATA.fleetsPerYard). Fleets you
  // already have are never taken away; only new ones wait for room. The Relief Fleet ignores the limit.
  fleetCap() { return Math.max(1, Colonies.yards().length * DATA.fleetsPerYard); },
  fleetCount() { return G.fleets.filter((f) => f.ships.length || f.keep).length; },
  canNewFleet() { return this.fleetCount() < this.fleetCap(); },
  newFleet(name) {
    const f = { id: G.nextFleetId++, name: name || this.fleetName(), ships: [], mission: null };
    G.fleets.push(f);
    return f;
  },
  fleetName() {
    const used = new Set(G.fleets.map((f) => f.name));
    const names = ['Home Guard', 'Ash Lance', 'Pathfinder', 'Grey Vigil', 'Bone Choir', 'Penance', 'Ember Host', 'Cold Hand', 'Last Light', 'Tithe', 'Requiem'];
    return names.find((n) => !used.has(n)) || 'Battlegroup ' + G.nextFleetId;
  },
  // Move a ship into a fleet (or the hangar with fleetId null). Fleets on a mission can't change.
  assign(shipId, fleetId) {
    const ship = G.ships[shipId], from = this.fleetOf(shipId);
    if (!ship || (from && from.mission)) return false;
    const to = fleetId == null ? null : this.fleet(fleetId);
    if (to && (to.mission || !this.fits(to, ship))) return false;
    if (!to && from && this.hangarFree() <= 0) return false; // no room in the hangar
    if (from) from.ships = from.ships.filter((id) => id !== shipId);
    if (to) to.ships.push(shipId);
    this.cleanup();
    return true;
  },
  // Drag and drop: put a ship at a position in a fleet (its lane), pushing the others along; within its own
  // fleet this reorders. fleetId null = the hangar.
  place(shipId, fleetId, pos) {
    const from = this.fleetOf(shipId);
    if (fleetId == null) return from ? this.assign(shipId, null) : true; // already in the hangar
    const to = this.fleet(fleetId);
    if (!G.ships[shipId] || !to || to.mission || (from && from.mission)) return false;
    if (from !== to && !this.fits(to, G.ships[shipId])) return false;
    if (from) from.ships = from.ships.filter((id) => id !== shipId);
    to.ships.splice(Math.max(0, Math.min(pos, to.ships.length)), 0, shipId);
    this.cleanup();
    return true;
  },
  cleanup() {
    for (const f of G.fleets) f.ships = f.ships.filter((id) => G.ships[id]);
    G.fleets = G.fleets.filter((f) => f.ships.length || f.keep);
  },
  // Move a ship one place left (-1) or right (+1) in its fleet: its position is its lane in battle.
  shift(shipId, dir) {
    const f = this.fleetOf(shipId);
    if (!f || f.mission) return false;
    const i = f.ships.indexOf(shipId), j = i + dir;
    if (j < 0 || j >= f.ships.length) return false;
    [f.ships[i], f.ships[j]] = [f.ships[j], f.ships[i]];
    return true;
  },
  rename(fleetId, name) { const f = this.fleet(fleetId); if (f && name) f.name = name.slice(0, 24); },

  // ---------- weapons ----------
  // Swap a ship's weapon slot with a weapon from the armory (same size). armoryIdx -1 = just take it off.
  fit(shipId, slot, weaponId) {
    const ship = G.ships[shipId], f = this.fleetOf(shipId);
    if (!ship || (f && f.mission)) return false;
    const i = G.armory.findIndex((w) => w.id === weaponId);
    if (i < 0 || G.armory[i].size !== ship.size || this.fitBlocker(ship, slot, G.armory[i])) return false;
    const [w] = G.armory.splice(i, 1);
    if (ship.weapons[slot]) G.armory.push(ship.weapons[slot]);
    ship.weapons[slot] = w;
    return true;
  },
  // Why a weapon can't go into this slot, or null: a ship carries at most one special weapon (v0.102).
  fitBlocker(ship, slot, w) {
    if (w.kind === 'special' && ship.weapons.some((x, k) => k !== slot && x && x.kind === 'special')) return 'Only one special weapon per ship';
    return null;
  },
  slotCount(ship) {
    const t = DATA.shipTypes[ship.type];
    return Math.min(3, t.slots + (DATA.shipRarities[ship.rarity].extraSlot ? 1 : 0));
  },

  // Scrap a ship: it is broken up with its weapons (v0.102.3: they no longer go to the armory), and part of a build
  // cost comes back.
  scrap(shipId) {
    const ship = G.ships[shipId], f = this.fleetOf(shipId);
    if (!ship || (f && f.mission)) return false;
    const lost = this.weaponCount([ship]);
    const cost = this.buildCost(ship.size);
    for (const k in cost) G.res[k] += Math.floor(cost[k] * DATA.scrapRefund);
    delete G.ships[shipId];
    this.cleanup();
    const bp = this.blueprintRoll(ship, DATA.blueprints.ownChance);
    Log.add(`"${ship.name}" is broken up for parts${lost ? `, ${lost === 1 ? 'its weapon' : `its ${lost} weapons`} with it` : ''}.${bp ? ` A ${DATA.shipRarities[bp].name} blueprint is recovered.` : ''}`);
    return true;
  },

  // ---------- auto scrap ----------
  // The filter (saved in G.scrapFilter): rarity = highest rarity to scrap (Omega never), sizes, quality = only
  // rolls below this (0 = any), fleets = also ships in fleets at home, auto = scrap new matching ships on build.
  scrapFilter() {
    if (!G.scrapFilter) G.scrapFilter = { rarity: 'normal', sizes: ['S', 'M', 'L'], quality: 0, fleets: false, auto: false };
    return G.scrapFilter;
  },
  scrapMatches(ship, f = this.scrapFilter()) {
    const order = Object.keys(DATA.shipRarities), fl = this.fleetOf(ship.id);
    if (ship.rarity === 'omega' || ship.rarity === 'void' || order.indexOf(ship.rarity) > order.indexOf(f.rarity)) return false;
    if (!f.sizes.includes(ship.size)) return false;
    if (f.quality && !(ship.quality < f.quality)) return false;
    if (fl && (!f.fleets || fl.mission)) return false;
    return true;
  },
  scrapList() { return this.all().filter((s) => this.scrapMatches(s)); },
  // How many weapons scrapping these ships would destroy.
  weaponCount(ships) { return ships.reduce((a, s) => a + s.weapons.filter(Boolean).length, 0); },
  // What scrapping these ships would give back.
  scrapRefund(ships) {
    const out = {};
    for (const s of ships) for (const [k, v] of Object.entries(this.buildCost(s.size))) out[k] = (out[k] || 0) + Math.floor(v * DATA.scrapRefund);
    return out;
  },
  // Scrap many ships at once, with one line in the Chronicle.
  scrapMany(ids) {
    const ships = ids.map((id) => G.ships[id]).filter(Boolean), refund = this.scrapRefund(ships), got = {};
    let n = 0;
    for (const s of ships) {
      const f = this.fleetOf(s.id);
      if (f && f.mission) continue;
      delete G.ships[s.id]; // weapons and all (v0.102.3)
      const bp = this.blueprintRoll(s, DATA.blueprints.ownChance);
      if (bp) got[bp] = (got[bp] || 0) + 1;
      n++;
    }
    for (const k in refund) G.res[k] += refund[k];
    this.cleanup();
    if (n) Log.add(`${n} ship${n > 1 ? 's are' : ' is'} broken up for parts, weapons and all (+${Object.entries(refund).map(([k, v]) => `${v} ${DATA.resources[k].name}`).join(', ')})${Object.keys(got).length ? `; blueprints recovered: ${this.bpText(got)}` : ''}.`);
    return n;
  },

  // ---------- weapon auto scrap (v0.112) ----------
  // The filter (G.weaponScrap): rarity = highest rarity to scrap (Omega never), sizes, kinds (physical, energy,
  // special), auto = scrap new matching weapons as they come in (the forge, battle salvage; never bought ones).
  weaponScrapFilter() {
    if (!G.weaponScrap) G.weaponScrap = { rarity: 'normal', sizes: ['S', 'M', 'L'], kinds: ['physical', 'energy'], auto: false };
    return G.weaponScrap;
  },
  weaponScrapMatches(w, f = this.weaponScrapFilter()) {
    const order = Object.keys(DATA.shipRarities);
    if (w.rarity === 'omega' || w.rarity === 'void' || order.indexOf(w.rarity) > order.indexOf(f.rarity)) return false;
    return f.sizes.includes(w.size) && f.kinds.includes(w.kind);
  },
  weaponScrapList() { return G.armory.filter((w) => this.weaponScrapMatches(w)); },
  // What scrapping these weapons gives back: DATA.scrapRefund of the forge's price each.
  weaponScrapRefund(ws) {
    const out = {}, cost = State.cost(DATA.forge.cost);
    for (const k in cost) { const v = Math.floor(cost[k] * DATA.scrapRefund) * ws.length; if (v > 0) out[k] = v; }
    return out;
  },
  scrapWeapons(ids, quiet = false) {
    const ws = G.armory.filter((w) => ids.includes(w.id)), refund = this.weaponScrapRefund(ws);
    if (!ws.length) return 0;
    G.armory = G.armory.filter((w) => !ids.includes(w.id));
    for (const k in refund) G.res[k] += refund[k];
    if (!quiet) Log.add(`${ws.length} weapon${ws.length > 1 ? 's are' : ' is'} melted down (+${U.costText(refund)}).`);
    return ws.length;
  },
  // A new weapon for the armory (the forge, battle salvage): kept, or melted down at once if it matches the weapon
  // Auto scrap. Returns true if it was kept (w.scrapped marks the other case).
  armoryAdd(w) {
    G.armory.push(w);
    const f = this.weaponScrapFilter();
    if (!f.auto || !this.weaponScrapMatches(w, f)) return true;
    const refund = this.weaponScrapRefund([w]);
    this.scrapWeapons([w.id], true);
    w.scrapped = true;
    Log.add(`Auto scrap: the ${DATA.shipRarities[w.rarity].name} ${w.name} (${DATA.sizes[w.size].name}) is melted down (+${U.costText(refund)}).`);
    return false;
  },

  // ---------- blueprints (v0.112, DATA.blueprints) ----------
  bp() {
    if (!G.blueprints) G.blueprints = {};
    for (const k in DATA.shipRarities) if (G.blueprints[k] == null) G.blueprints[k] = 0;
    return G.blueprints;
  },
  bpText(got) { return Object.keys(DATA.shipRarities).filter((k) => got[k]).map((k) => `${got[k]} ${DATA.shipRarities[k].name}`).join(', '); },
  // A ship (yours lost or scrapped, or an enemy destroyed) may leave a blueprint of its rarity. Returns the rarity or null.
  blueprintRoll(ship, chance) {
    const t = ship && DATA.shipTypes[ship.type];
    if (!t || t.monster || t.structure || !DATA.shipRarities[ship.rarity] || ship.rarity === 'void' || Math.random() >= chance) return null; // never a Void blueprint
    this.bp()[ship.rarity]++;
    G.stats.blueprints = (G.stats.blueprints || 0) + 1;
    return ship.rarity;
  },
  // Build a ship of exactly this rarity from blueprints (DATA.blueprints.build of them, plus the hull's price).
  bpBuildBlocker(rarity, size) {
    if ((this.bp()[rarity] || 0) < DATA.blueprints.build) return `Needs ${DATA.blueprints.build} blueprints`;
    if (!Colonies.yards().length) return 'No Orbital Shipyard';
    if (!this.unlocked(size)) return 'Requires ' + DATA.techs[DATA.sizes[size].req].name;
    if (DATA.blueprints.payHull && !Colonies.canAfford(this.buildCost(size))) return 'Not enough resources';
    if (this.hangarFree() <= 0 && !this.roomyFleet(size)) return 'Hangar full';
    return null;
  },
  buildBlueprint(rarity, size) {
    if (this.bpBuildBlocker(rarity, size)) return null;
    if (DATA.blueprints.payHull) Colonies.pay(this.buildCost(size));
    this.bp()[rarity] -= DATA.blueprints.build;
    const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure);
    const ship = this.make(U.pick(types), { rarity });
    ship.paid = DATA.blueprints.payHull ? Object.assign({}, this.buildCost(size)) : {};
    G.ships[ship.id] = ship;
    const f = this.roomyFleet(ship.size);
    if (f) f.ships.push(ship.id);
    G.stats.shipsBuilt = (G.stats.shipsBuilt || 0) + 1;
    Log.add(`From ${DATA.blueprints.build} ${DATA.shipRarities[rarity].name} blueprints: ${DATA.shipRarities[rarity].name} ${DATA.shipTypes[ship.type].name} "${ship.name}" leaves the slipway${f ? ` and joins ${f.name}` : ''}.`, rarity === 'normal' ? '' : rarity === 'strong' ? 'good' : 'mythic');
    return ship; // never auto-scrapped: you asked for exactly this
  },
  // Trading up: how many blueprints of `from` make one of `to` (0 = not possible).
  bpRate(from, to) {
    const v = DATA.blueprints.value, order = Object.keys(DATA.shipRarities);
    if (order.indexOf(to) <= order.indexOf(from) || !v[from] || !v[to]) return 0;
    return Math.round(v[to] / v[from]);
  },
  tradeBlueprints(from, to) {
    const n = this.bpRate(from, to), bp = this.bp();
    if (!n || bp[from] < n) return false;
    bp[from] -= n; bp[to]++;
    Log.add(`${n} ${DATA.shipRarities[from].name} blueprints are worked into one ${DATA.shipRarities[to].name} blueprint.`, 'good');
    return true;
  },

  // ---- pity (DATA.pity) ----
  // The bias toward better rarities from Normal hulls in a row (Strong-or-better odds × (1 + bias)).
  pityBias() { return ((G.pity && G.pity.normals) || 0) * DATA.pity.perNormal; },
  // Everything that shifts a new hull's rarity: pity plus Advanced Ship Fabrication (Research.rarityBias).
  buildBias() { return this.pityBias() + Research.rarityBias(); },
  // The first time every ship is gone (destroyed, not scrapped), a relief fleet arrives: once per game.
  checkRelief() {
    const pity = G.pity || (G.pity = { normals: 0, reliefUsed: false });
    if (pity.reliefUsed || this.all().length || G.over) return null;
    pity.reliefUsed = true;
    const f = this.newFleet('Relief Fleet');
    const sizes = DATA.pity.relief, strong = new Set(U.shuffle(sizes.map((_, i) => i)).slice(0, DATA.pity.reliefStrong));
    sizes.forEach((z, i) => {
      const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === z && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure);
      const sh = this.make(U.pick(types), { rarity: strong.has(i) ? 'strong' : 'normal' });
      G.ships[sh.id] = sh; f.ships.push(sh.id);
    });
    G.stats.reliefCycle = G.cycle;
    Log.add(`⚑ The last of your ships is gone, but the Covenant is not alone: a Relief Fleet of ${sizes.length} hulls drops out of the dark and takes up station at home. This happens only once.`, 'good');
    return f;
  },

  // ---- the Graveyard (Learning only, DATA.graveyard) ----
  graveyardOn() { return !!State.diff().graveyard; },
  // A destroyed ship of Strong rarity or better is laid to rest, weapons and all, to be revived later.
  bury(ship, where) {
    if (!ship || !this.graveyardOn()) return false;
    if (this.rarityRank(ship.rarity) < this.rarityRank(DATA.graveyard.minRarity)) return false;
    G.graveyard = G.graveyard || [];
    G.graveyard.unshift({ ship: JSON.parse(JSON.stringify(ship)), died: G.cycle, where: where || '' });
    if (G.graveyard.length > DATA.graveyard.max) G.graveyard.length = DATA.graveyard.max;
    return true;
  },
  // The price to revive: what the ship first cost (its hull, or the Crypto Shards paid at a trading post);
  // ships from before v0.86 and the starting fleet cost a hull of their size at today's prices.
  reviveCost(g) { return g.ship.paid ? Object.assign({}, g.ship.paid) : this.buildCost(g.ship.size); },
  reviveBlocker(i) {
    const g = (G.graveyard || [])[i];
    if (!g) return 'Gone';
    if (!this.graveyardOn()) return 'Only on Learning';
    if (!Colonies.yards().length) return 'No Orbital Shipyard';
    if (!Colonies.canAfford(this.reviveCost(g))) return 'Not enough resources';
    if (this.hangarFree() <= 0 && !this.roomyFleet()) return 'Hangar full';
    return null;
  },
  revive(i) {
    if (this.reviveBlocker(i)) return null;
    const g = G.graveyard[i];
    Colonies.pay(this.reviveCost(g));
    G.graveyard.splice(i, 1);
    const ship = g.ship;
    if (G.ships[ship.id]) ship.id = 's' + (G.nextShipId++);
    ship.hullNow = ship.hull; ship.maint = 0; delete ship.starter; delete ship.scrapped;
    G.ships[ship.id] = ship;
    const f = this.roomyFleet();
    if (f) f.ships.push(ship.id);
    Log.add(`☩ ${DATA.shipRarities[ship.rarity].name} ${DATA.shipTypes[ship.type].name} "${ship.name}" is raised from the Graveyard, rebuilt around its old keel${f ? `, and joins ${f.name}` : ''}.`, 'good');
    return ship;
  },
  // Let a fallen ship rest: it leaves the Graveyard for good.
  dismissGrave(i) { if (G.graveyard && G.graveyard[i]) G.graveyard.splice(i, 1); },

  // An event or disaster takes one ship of a fleet. Returns true if a ship was lost.
  loseRandom(fleetId) {
    const f = this.fleet(fleetId);
    if (!f || !f.ships.length) return false;
    const lost = U.pick(f.ships);
    this.bury(G.ships[lost], 'lost on a mission');
    delete G.ships[lost];
    this.cleanup();
    this.checkRelief();
    return true;
  },

  // Fleets at home repair their hulls each Cycle.
  // ---- in maintenance (DATA.maintenance), per ship since v0.75.1: ship.maint = Cycles left ----
  inMaint(sh) { return !!sh && (sh.maint || 0) > 0; },
  // Ships of a fleet in maintenance (optionally: still in maintenance after `after` more Cycles).
  maintCount(f, after = 0) { return f ? this.fleetShips(f).filter((sh) => (sh.maint || 0) > after).length : 0; },
  // Cycles of maintenance for a ship that lost `lostFrac` of its hull in a battle.
  maintCycles(lostFrac) {
    const M = DATA.maintenance;
    const n = M.base + Math.floor(Math.max(0, lostFrac) / M.per + 1e-9);
    const adj = G.difficulty === 'adaptive' ? Math.round(M.diff.learning + (M.diff.commander - M.diff.learning) * State.adaptLevel()) : (M.diff[G.difficulty] || 0);
    return Math.max(M.base, Math.min(M.max, Math.min(M.max, n) + adj));
  },
  // Once per Cycle, before new battles: every ship in maintenance gets one Cycle closer to ready.
  tickMaint() { for (const sh of this.all()) if (sh.maint > 0) sh.maint--; },
  // Fleets with fewer ships in maintenance first, then the strongest.
  byReadiness(fleets) { return [...fleets].sort((a, b) => (this.maintCount(a) - this.maintCount(b)) || this.groupPower(this.fleetShips(b)) - this.groupPower(this.fleetShips(a))); },

  repair() {
    if (G.unpaid) return; // no upkeep, no repairs
    for (const s of this.all()) {
      const f = this.fleetOf(s.id);
      if (f && f.mission) continue;
      s.hullNow = Math.min(s.hull, s.hullNow + Math.ceil(s.hull * DATA.repairPerCycle * State.mods().repair));
    }
  },
};
