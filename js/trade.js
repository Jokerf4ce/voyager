// Voyager — trading posts (v0.76). Some newly charted systems hold one on a planet: a Black Market, an Exchange Hub or an
// Independent Station or (v0.108) an Arms Dealer. Each offers two services (v0.108; 1–3 before): its speciality and one
// other, out of ship contracts for Crypto Shards (built on purchase, limited stock), exchange (gathered↔gathered,
// crafted↔crafted, anything → Crypto Shards; always at a loss), officers for Crypto Shards and (v0.108) weapons
// for Crypto Shards (rare and special ones, to the armory). Trade is remote (no fleet needed) while the system is not held by the xenos.
// Posts live in G.trade; their stock is restocked every DATA.trade.restock Cycles.

const Trade = {
  // A newly charted system may get a post (Explore.reveal).
  maybeSpawn(s, force = false) {
    const T = DATA.trade;
    if (!G.trade) G.trade = [];
    if (s.id === G.homeId || (s.owner && s.owner !== 'player') || !s.planets.length || this.at(s.id)) return null;
    if (!force && Math.random() >= T.chance) return null;
    const kind = U.pick(Object.keys(T.kinds));
    const used = new Set(G.trade.map((t) => t.name));
    let name;
    for (let i = 0; i < 20; i++) { name = U.pick(T.names); if (!used.has(name)) break; }
    const services = this.pickServices(kind);
    const post = { id: G.nextTradeId = (G.nextTradeId || 1), sys: s.id, planet: U.pick(s.planets).idx, kind, name, services, next: 0 };
    G.nextTradeId++;
    G.trade.push(post);
    this.restock(post);
    Log.add(`⚖ ${s.name} hides a trading post: ${this.title(post)}, on ${Colonies.planetName(s, s.planets[post.planet])}. It offers ${services.map((k) => T.services[k].name.toLowerCase()).join(', ')}. Open Trade to deal with it.`, 'good');
    return post;
  },

  // Two services (DATA.trade.servicesPerPost): the kind's speciality and one other; keep = services to prefer (migration).
  pickServices(kind, keep = []) {
    const T = DATA.trade, sp = T.kinds[kind].special;
    const others = [...keep.filter((k) => k !== sp && T.services[k]), ...U.shuffle(Object.keys(T.services).filter((k) => k !== sp && !keep.includes(k)))];
    return [sp, ...others].slice(0, T.servicesPerPost);
  },

  title(post) { return `${DATA.trade.kinds[post.kind].name} – ${post.name}`; },
  at(sysId) { return (G.trade || []).find((t) => t.sys === sysId) || null; },
  // A post can be dealt with while its system is not held by the xenos.
  open(post) { const s = G.systems[post.sys]; return !s.owner || s.owner === 'player'; },

  // New stock: ships, exchange rates and an officer, per the post's services.
  restock(post) {
    const T = DATA.trade, K = T.kinds[post.kind];
    post.next = G.cycle + T.restock;
    if (post.services.includes('ships')) {
      // contracts: rarity and hull size, built on purchase; better rarities come in smaller numbers
      post.ships = Array.from({ length: U.randInt(T.shipOffers[0], T.shipOffers[1]) }, () => {
        const rarity = Ships.rollRarity(K.shipBias), size = U.pick(['S', 'S', 'M', 'M', 'L']);
        const stock = Math.max(1, U.randInt(T.shipStock[0], T.shipStock[1]) - (rarity === 'normal' ? 0 : rarity === 'strong' ? 1 : 2));
        return { rarity, size, stock, price: this.shipPrice(rarity, size, K.priceMult) };
      });
    } else post.ships = [];
    if (post.services.includes('exchange')) {
      const loss = () => K.loss[0] + Math.random() * (K.loss[1] - K.loss[0]);
      const offer = (from, to) => {
        const l = loss(), give = T.lot;
        const fair = to === 'crypto' ? give * T.value[from] / T.shardValue : give * T.value[from] / T.value[to];
        const get = to === 'crypto' ? Math.max(0.01, Math.floor(fair * (1 - l) * 100) / 100) : Math.max(1, Math.floor(fair * (1 - l)));
        return { from, to, give, get, loss: Math.round(l * 100), stock: T.exchangeStock };
      };
      const pairs = (list) => list.flatMap((a) => list.filter((b) => b !== a).map((b) => offer(a, b)));
      post.rates = [...pairs(T.gathered), ...pairs(T.crafted)];
      post.sell = [...T.gathered, ...T.crafted].map((k) => offer(k, 'crypto'));
    } else { post.rates = []; post.sell = []; }
    post.weapons = post.services.includes('weapons') ? this.weaponStock(K) : [];
    if (post.services.includes('officers')) {
      const legends = Officers.legendsLeft();
      if (legends.length && Math.random() < T.legendChance) { // a legend (Officers.legends), once per game each
        post.officer = { def: Officers.legendDef(U.pick(legends)), price: Math.round(T.legendPrice * K.priceMult * 100) / 100 };
        return;
      }
      const o = Officers.generate(1).o1;
      const names = new Set(Object.values(DATA.officers).map((x) => x.name));
      for (let i = 0; i < 10 && names.has(o.name); i++) Object.assign(o, Officers.generate(1).o1);
      post.officer = { def: o, price: Math.round((T.officerPrice[0] + Math.random() * (T.officerPrice[1] - T.officerPrice[0])) * K.priceMult * 100) / 100 };
    } else post.officer = null;
  },

  // Weapons for sale (v0.108): rolled weapons, one of each, at least Strong; many of them special (✦).
  weaponStock(K) {
    const T = DATA.trade, order = Object.keys(DATA.shipRarities);
    const specials = Object.entries(DATA.weaponModels).filter(([, m]) => m.kind === 'special' && m.weight > 0);
    return Array.from({ length: U.randInt(T.weaponOffers[0], T.weaponOffers[1]) }, () => {
      const size = U.pick(['S', 'M', 'M', 'L']);
      let rarity = Ships.rollRarity(K.weaponBias ?? T.weaponBias);
      if (rarity === 'normal') rarity = 'strong';
      let model = null;
      if (Math.random() < T.specialChance) { // a special weapon, by weight; its rarity is raised to the lowest that rolls it
        let r = Math.random() * specials.reduce((a, [, m]) => a + m.weight, 0);
        model = specials[specials.length - 1][0];
        for (const [k, m] of specials) { r -= m.weight; if (r <= 0) { model = k; break; } }
        const from = DATA.weaponModels[model].from || 'normal';
        if (order.indexOf(rarity) < order.indexOf(from)) rarity = from;
      }
      const w = Ships.makeWeapon(size, rarity, null, model);
      const price = T.weaponPrice[rarity] * T.weaponSizePrice[size] * (w.kind === 'special' ? T.specialPrice : 1) * K.priceMult * (0.9 + Math.random() * 0.2);
      return { w, price: Math.max(0.05, Math.round(price * 100) / 100), sold: false };
    });
  },

  shipPrice(rarity, size, mult = 1) {
    const T = DATA.trade;
    return Math.round(T.shipPrice[rarity] * T.sizePrice[size] * mult * (0.9 + Math.random() * 0.2) * 100) / 100;
  },
  // Posts saved before v0.76.1 (ship cards for sale, three exchange offers) get the new kind of stock.
  // v0.108: every post offers exactly two services (its speciality and one other, kept from its old ones if it can).
  migrate() {
    for (const p of G.trade || []) {
      if (!p.weapons && DATA.trade.kinds[p.kind]) {
        const old = p.services.join();
        p.services = this.pickServices(p.kind, p.services);
        if (p.services.join() !== old) { this.restock(p); continue; }
        p.weapons = [];
      }
      if (!p.sell || (p.ships || []).some((x) => x.type)) this.restock(p);
      for (const r of [...(p.rates || []), ...(p.sell || [])]) if (r.stock == null) r.stock = DATA.trade.exchangeStock; // v0.79.2: exchange stock
    }
  },

  // Once per Cycle: posts whose time has come restock.
  tick() { for (const p of G.trade || []) if (G.cycle >= p.next) this.restock(p); },

  buyShipBlocker(post, i) {
    const sh = post.ships[i];
    if (!sh || sh.stock <= 0) return 'Sold out';
    if (!this.open(post)) return 'Closed';
    if (G.res.crypto < sh.price - 1e-9) return 'Not enough Crypto Shards';
    if (Ships.hangarFree() <= 0 && !Ships.roomyFleet()) return 'Hangar full';
    return null;
  },
  buyShip(postId, i) {
    const post = (G.trade || []).find((t) => t.id === postId);
    if (!post || this.buyShipBlocker(post, i)) return null;
    const offer = post.ships[i];
    G.res.crypto = Math.round((G.res.crypto - offer.price) * 100) / 100;
    offer.stock--;
    G.stats.shipsBought = (G.stats.shipsBought || 0) + 1;
    G.stats.deals = (G.stats.deals || 0) + 1;
    const types = Object.keys(DATA.shipTypes).filter((k) => DATA.shipTypes[k].size === offer.size && !DATA.shipTypes[k].monster && !DATA.shipTypes[k].structure);
    const sh = Ships.make(U.pick(types), { rarity: offer.rarity });
    sh.paid = { crypto: offer.price }; // the price to revive it (Graveyard)
    G.ships[sh.id] = sh;
    const f = Ships.roomyFleet();
    if (f) f.ships.push(sh.id);
    Log.add(`⚖ Bought a ${DATA.shipRarities[sh.rarity].name} ${DATA.shipTypes[sh.type].name}, "${sh.name}", at ${this.title(post)}${f ? `; it joins ${f.name}` : ''}.`, sh.rarity === 'normal' ? '' : 'good');
    return sh;
  },

  offerList(post, list) { return list === 'sell' ? post.sell || [] : post.rates || []; },
  exchangeBlocker(post, i, times = 1, list = 'rates') {
    const r = this.offerList(post, list)[i];
    if (!r) return 'No offer';
    if ((r.stock ?? Infinity) < times) return r.stock > 0 ? `Only ${r.stock} left` : 'Sold out';
    if (!this.open(post)) return 'Closed';
    if ((G.res[r.from] || 0) < r.give * times) return `Not enough ${DATA.resources[r.from].name}`;
    return null;
  },
  exchange(postId, i, times = 1, list = 'rates') {
    const post = (G.trade || []).find((t) => t.id === postId);
    if (!post || this.exchangeBlocker(post, i, times, list)) return false;
    const r = this.offerList(post, list)[i];
    G.res[r.from] -= r.give * times;
    r.stock -= times;
    G.res[r.to] = Math.round((G.res[r.to] + r.get * times) * 100) / 100;
    G.stats.deals = (G.stats.deals || 0) + 1;
    Log.add(`⚖ Traded ${r.give * times} ${DATA.resources[r.from].name} for ${U.amount(r.to, r.get * times)} ${DATA.resources[r.to].name} at ${this.title(post)}.`);
    return true;
  },

  buyWeaponBlocker(post, i) {
    const o = (post.weapons || [])[i];
    if (!o || o.sold) return 'Sold';
    if (!this.open(post)) return 'Closed';
    if (G.res.crypto < o.price - 1e-9) return 'Not enough Crypto Shards';
    return null;
  },
  // A weapon goes to the armory; fit it in a ship's details (Hangar).
  buyWeapon(postId, i) {
    const post = (G.trade || []).find((t) => t.id === postId);
    if (!post || this.buyWeaponBlocker(post, i)) return null;
    const o = post.weapons[i];
    G.res.crypto = Math.round((G.res.crypto - o.price) * 100) / 100;
    o.sold = true;
    const w = Object.assign({}, o.w, { id: 'w' + (G.nextWeaponId++) });
    G.armory.push(w);
    G.stats.weaponsBought = (G.stats.weaponsBought || 0) + 1;
    G.stats.deals = (G.stats.deals || 0) + 1;
    Log.add(`⚖ Bought a ${DATA.shipRarities[w.rarity].name} ${DATA.sizes[w.size].name} ${w.name} at ${this.title(post)}. It waits in the armory: fit it in a ship's details in the Hangar.`, 'good');
    return w;
  },

  officerBlocker(post) {
    if (!post.officer) return 'Nobody for hire';
    if (!this.open(post)) return 'Closed';
    if (G.res.crypto < post.officer.price - 1e-9) return 'Not enough Crypto Shards';
    return null;
  },
  hireOfficer(postId) {
    const post = (G.trade || []).find((t) => t.id === postId);
    if (!post || this.officerBlocker(post)) return null;
    const { def, price } = post.officer;
    G.res.crypto = Math.round((G.res.crypto - price) * 100) / 100;
    if (!G.officerDefs) G.officerDefs = JSON.parse(JSON.stringify(DATA.officerPresets)); // old saves: make the roster editable
    let n = Object.keys(G.officerDefs).length + 1, key;
    do key = 'o' + n++; while (G.officerDefs[key]);
    G.officerDefs[key] = def;
    G.officers[key] = true;
    post.officer = null;
    G.stats.officersHired = (G.stats.officersHired || 0) + 1;
    G.stats.deals = (G.stats.deals || 0) + 1;
    Log.add(`⚖ ${def.rank} ${def.name}, ${def.title}, signs on at ${this.title(post)}. Assign them to a fleet in the Hangar.`, 'good');
    return key;
  },
};
