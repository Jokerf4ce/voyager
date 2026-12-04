// Voyager — the Trade screen: every trading post found, with its services (the rules are in js/trade.js).
// UI.tradeSel puts one post first (the Trade button in a system panel).

Object.assign(UI, {
  screen_trade() {
    const T = DATA.trade, posts = [...(G.trade || [])];
    if (!posts.length) {
      return this.panel('Trade', `<p class="muted">No trading posts known yet. Chart new systems with survey probes: about one in ${Math.round(1 / T.chance)} hides a <b>Black Market</b>, an <b>Exchange Hub</b>, an <b>Independent Station</b> or an <b>Arms Dealer</b>.</p>
        <p class="small muted">Each offers two services: ship contracts, weapons and officers for Crypto Shards (mined by Finance Districts), or a material exchange that swaps materials and buys them for shards, always at a loss. You can trade with any post whose system the xenos don't hold.</p>`);
    }
    if (this.tradeSel != null) posts.sort((a, b) => (b.id === this.tradeSel) - (a.id === this.tradeSel));
    // v1.0.1: a filter by trade type (UI.tradeFilter: '' = all, or a DATA.trade.services key): only posts that offer
    // it, and only that section of each
    const f = this.tradeFilter && T.services[this.tradeFilter] ? this.tradeFilter : '';
    const shown = f ? posts.filter((p) => p.services.includes(f)) : posts;
    const count = (k) => posts.filter((p) => p.services.includes(k)).length;
    const bar = `<div class="btnrow tfilter">${this.seg('tradefilter', [['', `All <small>${posts.length}</small>`], ...['ships', 'exchange', 'weapons', 'officers'].map((k) => [k, `${T.services[k].icon} ${T.services[k].name} <small>${count(k)}</small>`, T.services[k].desc])], f)}</div>`;
    return this.panel(`Trade (${posts.length} post${posts.length > 1 ? 's' : ''})`, `<p class="small muted">You hold ${this.shards(G.res.crypto)} (a Finance District mines ${DATA.resources.crypto.icon} 0.05 per Cycle). Ship contracts, weapons and officers cost Crypto Shards; the exchange swaps materials and buys them for shards, always at a loss. New stock every ${T.restock} Cycles.</p>${bar}
      ${shown.length ? shown.map((post) => this.tradePost(post, f)).join('') : `<p class="muted">No known post offers ${U.esc(T.services[f].name.toLowerCase())}. Chart more systems.</p>`}`);
  },

  // An amount of Crypto Shards, as prices are shown.
  shards(v) { return `<b class="res-crypto">${DATA.resources.crypto.icon} ${U.amount('crypto', v)}</b>`; },

  // One post: where it is and when it restocks, then a section per service it offers (in its own order).
  tradePost(post, only) {
    const s = G.systems[post.sys], K = DATA.trade.kinds[post.kind], open = Trade.open(post);
    const where = `${U.esc(s.name)} · ${U.esc(Colonies.planetName(s, s.planets[post.planet]))}`;
    const head = `<div class="tpost-head"><div><h3>${U.esc(Trade.title(post))}</h3><small class="muted">${where} · ${U.esc(K.desc)}</small></div>
      <div class="right"><small class="${open ? 'muted' : 'bad'}">${open ? `new stock in ${this.cycles(Math.max(1, post.next - G.cycle))}` : `Closed: ${U.esc(DATA.factions[s.owner].name)} hold the system`}</small><br>${this.btn('Star Map', 'mapsys', s.id, false, 'small')}</div></div>`;
    const sections = { ships: this.tradeShips, exchange: this.tradeExchange, weapons: this.tradeWeapons, officers: this.tradeOfficers };
    const order = ['ships', 'exchange', 'weapons', 'officers'].filter((k) => post.services.includes(k) && (!only || k === only));
    return `<div class="tpost ${open ? '' : 'closed'} ${post.id === this.tradeSel ? 'sel' : ''}">${head}${order.map((k) => sections[k].call(this, post)).join('')}</div>`;
  },

  // An offer tile (a ship contract or a weapon): size and rarity on top, the body, the price and Buy; why = Trade's
  // blocker, shown unless the button already says it (shown = those reasons).
  tradeTile(size, rarity, body, price, act, a, why, shown, soldout) {
    const rar = DATA.shipRarities[rarity];
    return `<div class="toffer ${soldout ? 'soldout' : ''}" style="--rc:${rar.color}"><div class="toffer-top"><span class="sc-size">${size}</span><b style="color:${rar.color}">${rar.name}</b></div>
      ${body}
      <div class="tprice">${this.shards(price)} ${this.btn('Buy', act, a, !!why, 'small gold')}</div>${this.why(why, shown)}</div>`;
  },

  tradeShips(post) {
    const tiles = post.ships.map((o, i) => this.tradeTile(o.size, o.rarity,
      `<div>${DATA.sizes[o.size].name} hull</div><small class="muted">type rolled when built · ${o.stock ? `${o.stock} in stock` : 'sold out'}</small>`,
      o.price, 'tradeship', `${post.id}:${i}`, Trade.buyShipBlocker(post, i), ['Not enough Crypto Shards', 'Sold out'], !o.stock)).join('');
    return `<h4>${DATA.trade.services.ships.icon} Ship contracts</h4><div class="toffers">${tiles}</div>`;
  },

  tradeExchange(post) {
    const T = DATA.trade, R = DATA.resources;
    const row = (r, i, list) => `<div class="trate${r.stock ? '' : ' soldout'}"><span><b class="res-${r.from}">${R[r.from].icon} ${r.give} ${R[r.from].name}</b> → <b class="res-${r.to}">${R[r.to].icon} ${U.amount(r.to, r.get)}${r.to === 'crypto' ? '' : ' ' + R[r.to].name}</b> <small class="bad">−${r.loss} %</small></span>
      <span class="btnrow"><small class="${r.stock ? 'muted' : 'bad'}">${r.stock ? `${r.stock} left` : 'sold out'}</small>${[...new Set([1, Math.max(1, r.stock)])].map((n) => this.btn(`×${n}`, 'tradex', `${post.id}:${i}:${n}:${list}`, !!Trade.exchangeBlocker(post, i, n, list), 'small')).join('')}</span></div>`;
    const group = (title, filter) => { const rows = post.rates.map((r, i) => [r, i]).filter(([r]) => filter(r.from)).map(([r, i]) => row(r, i, 'rates')).join(''); return rows ? `<h5>${title}</h5>${rows}` : ''; };
    return `<h4>${T.services.exchange.icon} Material exchange</h4>
      ${group('Gathered ↔ gathered', (k) => T.gathered.includes(k))}${group('Crafted ↔ crafted', (k) => T.crafted.includes(k))}
      <h5>Sell for Crypto Shards</h5>${(post.sell || []).map((r, i) => row(r, i, 'sell')).join('')}
      <p class="small muted">Every deal takes a cut: the loss against a fair swap. Each offer can be taken ${T.exchangeStock} times; rates and stock renew with the post.</p>`;
  },

  tradeWeapons(post) {
    const tiles = (post.weapons || []).map((o, i) => {
      const w = o.w, m = DATA.weaponModels[w.model] || {};
      return this.tradeTile(w.size, w.rarity,
        `<div class="wlist" title="${U.esc(m.desc || '')}">${this.weaponChip(w)}</div><small class="muted"${m.desc ? ` title="${U.esc(m.desc)}"` : ''}>${w.kind === 'special' ? '✦ special · ' : ''}${DATA.sizes[w.size].name} hulls · ${o.sold ? 'sold' : '1 in stock'}</small>`,
        o.price, 'tradeweapon', `${post.id}:${i}`, Trade.buyWeaponBlocker(post, i), ['Not enough Crypto Shards', 'Sold'], o.sold);
    }).join('');
    return `<h4>${DATA.trade.services.weapons.icon} Weapons</h4><div class="toffers">${tiles || '<p class="small muted">Sold out until the next stock.</p>'}</div><p class="small muted">Bought weapons go to the armory; fit them in a ship's details in the Hangar (same hull size; a ship carries at most one ✦ special, never in its first slot).</p>`;
  },

  tradeOfficers(post) {
    const o = post.officer, why = o && Trade.officerBlocker(post);
    return `<h4>${DATA.trade.services.officers.icon} Officers</h4>${o ? `<div class="ocards">${this.officerCard(null, { def: o.def, flavor: true, foot: `<div class="btnrow">${this.shards(o.price)} ${this.btn('Hire', 'tradeofficer', post.id, !!why, 'small gold')}${this.why(why, ['Not enough Crypto Shards'])}</div>` })}</div>` : '<p class="small muted">Nobody for hire until the next stock.</p>'}`;
  },
});
