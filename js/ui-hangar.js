// Voyager — the Hangar screen: the Shipyard (build a hull, the rarity rates, the Weapon Forge), Blueprints, fleets and
// the hangar, the Graveyard, Auto scrap for ships and weapons, a ship's details, and the splash for a new ship.
// Ship cards, weapon chips and officers are in js/ui-ships.js; the rules in js/ships.js.

Object.assign(UI, {
  selShip: null,      // ship id selected on the Hangar screen

  hangarSort: 'built', // how the hangar is sorted (see hangarSorts)

  lastShip: null,     // ship just built

  lastWeapon: null,   // weapon just forged

  // ---------- Shipyard (a panel on the Hangar screen since v0.82) ----------
  screen_shipyard() { this.screen = 'fleets'; return this.screen_fleets(); }, // old links land on the Hangar

  shipyardPanel() {
    const yards = Colonies.yards();
    if (!yards.length) return this.panel('Shipyard', '<p>No planet has an Orbital Shipyard. Build one in orbit on the Buildings or Colonies screen.</p>');
    const tile = (size) => {
      const z = DATA.sizes[size], why = Ships.blocker(size);
      const types = Object.values(DATA.shipTypes).filter((t) => t.size === size && !t.monster && !t.structure);
      return `<div class="buildtile ${Ships.unlocked(size) ? '' : 'locked'}">
        <h3>${z.name} hull <span class="sc-size">${size}</span></h3>
        <div class="small muted">Beats ${DATA.sizes[z.beats].name}, weak to ${DATA.sizes[Object.keys(DATA.sizes).find((k) => DATA.sizes[k].beats === size)].name}. Takes ${Ships.slotsOf(size)} fleet slot${Ships.slotsOf(size) > 1 ? 's' : ''}${(z.accuracy || 1) !== 1 ? `, ×${z.accuracy} hit chance` : ''}.</div>
        <div class="tile-ships">${types.map((t) => `<span title="${U.esc(t.desc)}"><img class="px" src="${Sprites.shipImg(Object.keys(DATA.shipTypes).find((k) => DATA.shipTypes[k] === t))}" alt="">${t.name}</span>`).join('')}</div>
        <div>${U.costText(Ships.buildCost(size))}</div>
        ${why && why !== 'Not enough resources' ? `<small class="bad">${why}</small>` : ''}
        <div class="btnrow">${this.btn('Lay down a hull', 'buildship', size, !!why, 'gold')}${this.batchBtns(size)}</div>
      </div>`;
    };
    // (a new ship is unveiled on the splash and shows up in its fleet or the hangar below)
    const lw = this.lastWeapon && G.armory.find((w) => w.id === this.lastWeapon);
    return this.panel('Shipyard', `<p class="small muted">Choose a size and pay; the type, rarity, stats and weapons are rolled. Every stat is drawn from a normal distribution around the type's average, so no two ships are alike; Q on a card shows how well it rolled (100 = average). Rarity shifts the average up. Rates: ${this.rarityRates()}.</p>${this.pityLine()}
        <div class="buildtiles">${['S', 'M', 'L'].map(tile).join('')}</div>
        <h4>Weapon Forge</h4><p class="small muted">${DATA.forge.desc} Forged weapons go to the armory; fit them in a ship's details.</p>
        <div class="forgegrps">${['S', 'M', 'L'].map((z) => `<div class="btnrow">${this.btn(`${DATA.sizes[z].name} weapon <small>${U.costText(State.cost(DATA.forge.cost))}</small>`, 'forge', z, !Ships.unlocked(z) || !Colonies.canAfford(State.cost(DATA.forge.cost)))}${this.forgeBatchBtns(z)}</div>`).join('')}</div>
        ${lw ? `<div class="forged">New: ${this.weaponChip(lw)} <small class="muted">(${DATA.sizes[lw.size].name})</small></div>` : this.lastWeaponScrapped ? `<div class="forged">New: ${this.weaponChip(this.lastWeaponScrapped)} <small class="bad">auto-scrapped</small></div>` : ''}`);
  },

  // Batch orders (v0.120): ×5, ×10 and Max, each only when that many can be built now.
  batchBtns(size) {
    const max = Ships.maxBuild(size), cost = Ships.buildCost(size);
    const times = (n) => U.costText(Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, v * n])));
    return DATA.buildBatches.map((n) => this.btn(`×${n}`, 'buildmany', `${size}:${n}`, max < n, 'small', `Build ${n} at once: ${times(n).replace(/<[^>]+>/g, '')}`)).join('')
      + this.btn(`Max${max > 1 ? ` ×${max}` : ''}`, 'buildmany', `${size}:${max}`, max < 2, 'small', max > 1 ? `As many as you can pay for and house now: ${max}` : 'Not enough for two');
  },

  // Batch forging (v0.125): ×5, ×10 and Max, each only when that many can be paid for now.
  forgeBatchBtns(size) {
    const max = Ships.maxForge(size), cost = State.cost(DATA.forge.cost);
    const times = (n) => U.costText(Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, v * n]))).replace(/<[^>]+>/g, '');
    return DATA.buildBatches.map((n) => this.btn(`×${n}`, 'forgemany', `${size}:${n}`, max < n, 'small', `Forge ${n} at once: ${times(n)}`)).join('')
      + this.btn(`Max${max > 1 ? ` ×${max}` : ''}`, 'forgemany', `${size}:${max}`, max < 2, 'small', max > 1 ? `As many as you can pay for now: ${max}` : 'Not enough for two');
  },

  // The shipyard's odds right now (with the pity bias of Normal hulls in a row, DATA.pity).
  // With a bias (Advanced Ship Fabrication, pity) each rate shows its base value struck out before it (v0.120.1), so
  // the boost is visible.
  rarityRates() {
    const bias = Ships.buildBias(), odds = Ships.rarityOdds(bias), base = Ships.rarityOdds(0), pct = (v) => +(v * 100).toFixed(1) + '%';
    return Object.entries(DATA.shipRarities).map(([k, r]) => `<span style="color:${r.color}">${r.name} ${bias > 0 && pct(base[k]) !== pct(odds[k]) ? `<s class="base-rate">${pct(base[k])}</s> ` : ''}${pct(odds[k])}</span>`).join(' · ');
  },

  // A line under the rates while the pity counter runs (and one for Advanced Ship Fabrication, once researched).
  pityLine() {
    const n = (G.pity && G.pity.normals) || 0, fab = Research.level('advfab');
    const fabLine = fab ? `<p class="small good">⚙ ${DATA.techs.advfab.name} ${fab}: Strong or better hulls are ×${+(1 + Research.rarityBias()).toFixed(2)} as likely (+${Math.round(DATA.techs.advfab.mods.rarity * 100)} % of their base rate per level)${n ? ', on top of the pity below' : ''}: the struck-out rates above are without it.</p>` : '';
    if (!n) return fabLine;
    return fabLine + this.pityLineText(n);
  },

  pityLineText(n) {
    return `<p class="small pity">✦ Pity: ${n} Normal hull${n > 1 ? 's' : ''} in a row, so better rarities are ×${+(1 + Ships.pityBias()).toFixed(2)} as likely (rates above). ${DATA.pity.hard - n > 1 ? `At most ${DATA.pity.hard - n - 1} more Normal${DATA.pity.hard - n - 1 > 1 ? 's' : ''} before one is guaranteed Strong.` : '<b>The next hull is at least Strong.</b>'}</p>`;
  },

  // ---------- Fleets ----------
  screen_fleets() {
    const sel = this.selShip && G.ships[this.selShip] ? G.ships[this.selShip] : null;
    if (!sel) this.selShip = null;
    const selFleet = sel ? Ships.fleetOf(sel.id) : null;
    // every ship not on a mission can be dragged: onto a fleet slot (its lane) or into the hangar
    const cardOf = (sh, busy, drop) => this.shipCard(sh, { act: 'selship', a: sh.id, cls: (sh.id === this.selShip ? 'sel' : '') + (busy ? ' busy' : ''),
      attrs: (busy ? '' : `draggable="true" data-dragship="${sh.id}"`) + (drop ? ` data-dropship="${drop}"` : '') });
    const fleets = G.fleets.map((f) => {
      const ships = Ships.fleetShips(f);
      const canDrop = sel && !f.mission && selFleet !== f && !(selFleet && selFleet.mission);
      // the fleet's space (DATA.fleetSlots) as a grid: each ship spans its slots (Small 1, Medium/Large 2), free slots are drop targets
      const slots = [], used = Ships.slotsUsed(ships), free = DATA.fleetSlots - used;
      ships.forEach((sh, i) => {
        const drop = f.mission ? '' : `${f.id}|${i}`;
        slots.push(`<div class="lanewrap fslot" style="grid-column: span ${Ships.slotsOf(sh)}"><span class="lanelbl">Lane ${i + 1}</span>${cardOf(sh, !!f.mission, drop)}</div>`);
      });
      const selFits = canDrop && Ships.fits(f, sel), capped = ships.length >= DATA.fleetMax;
      for (let k = 0; k < free; k++) {
        const drop = f.mission || capped ? '' : `${f.id}|${ships.length}`;
        const lbl = k ? '&nbsp;' : capped ? `${DATA.fleetMax} ships` : 'Free';
        // the first free cell says how much room is left (phones show only that one, as a row)
        const room = capped ? `${DATA.fleetMax} ships: full` : f.mission ? '' : `＋ ${free} slot${free > 1 ? 's' : ''} free`;
        slots.push(`<div class="lanewrap fslot free ${capped ? 'capped' : ''} ${k ? 'more' : ''}" ${drop ? `data-dropship="${drop}"` : ''}><span class="lanelbl">${lbl}</span>${selFits && k === 0 ? this.emptySlot('assign', `${sel.id}|${f.id}`, `＋ move ${U.esc(sel.name)} here`) : this.emptySlot(null, null, k === 0 ? room : f.mission || capped ? '' : '＋')}</div>`);
      }
      const meter = `<span class="fmeter" ${this.hint(`A fleet has ${this.fleetRule()}.`, 'Fleet space')}>${ships.map((sh) => `<i class="z${sh.size}" style="flex:${Ships.slotsOf(sh)}"></i>`).join('')}${free > 0 ? `<i class="free" style="flex:${free}"></i>` : ''}</span>`;
      const status = f.mission ? `<span class="res-power">${U.esc(Missions.label(f.mission))}</span> ${f.mission.phase === 'out' ? this.btn('Recall', 'recall', f.id, false, 'small') : ''}` : Ships.maintCount(f) ? `<span class="maint" title="Ships in maintenance fight fatigued: −${Math.round((1 - DATA.maintenance.dmg) * 100)} % damage, shields start at ${Math.round(DATA.maintenance.shields * 100)} %">⚙ ${Ships.maintCount(f)} of ${f.ships.length} in maintenance</span>` : '<span class="muted">at home · ready</span>';
      return `<div class="fleetrow"><div class="fleethead"><b>${U.esc(f.name)}</b> <button class="icon-btn small" data-act="renamefleet" data-a="${f.id}" title="Rename">✎</button>
          <span class="small">${status}</span><span class="small muted">power ${Ships.groupPower(ships)} · ${ships.length} ship${ships.length === 1 ? '' : 's'} · space ${used}/${DATA.fleetSlots}${capped ? ` · <span class="res-power">${DATA.fleetMax} ships: full</span>` : ''}</span>${meter}</div>
        <div class="fleetgrid" style="--slots:${DATA.fleetSlots}">${slots.join('')}<div class="lanewrap officerlane"><span class="lanelbl">Officer</span>${this.officerSlot(f)}</div></div></div>`;
    }).join('');
    const sorts = this.hangarSorts();
    const sortFn = (sorts[this.hangarSort] || sorts.built).fn;
    const hangar = Ships.hangar().sort((a, b) => sortFn(a, b) || a.built - b.built || String(a.id).localeCompare(String(b.id)));
    const cap = Ships.hangarCap(), full = hangar.length >= cap;
    const up = Ships.upkeep();
    const left = this.shipyardPanel() + this.panel('Fleets', `<p class="small muted">Drag a ship onto a fleet slot or into the hangar (or click it, then click a free slot). A ship's position is its <b>lane in battle</b>: it shoots the enemy opposite first, so put your heaviest guns where they face the biggest threats. Fleets on a mission can't be changed. A fleet has ${this.fleetRule()}, so five Medium ships fit, or three Large and a Small, or seven Small, or a mix. Fleets: <b>${Ships.fleetCount()} of ${Ships.fleetCap()}</b> (one per Orbital Shipyard${Ships.fleetCount() > Ships.fleetCap() ? '; you keep the ones you have, but no new fleet until you build more shipyards' : ''}). Send fleets out from the Star Map.</p>
        <div class="small">${Ships.all().length} ships · upkeep <b class="res-metal">${U.fmt1(up)}</b> Metals + <b class="res-chemicals">${U.fmt1(up * DATA.upkeep.chemShare)}</b> Chemicals per Cycle${G.unpaid ? ' · <span class="bad">unpaid: no repairs</span>' : ''}</div>
        ${fleets || '<p class="muted">No fleets. Build ships in the Shipyard above.</p>'}`) +
      this.panel(`Hangar <span class="${hangar.length > cap ? 'bad' : full ? 'res-power' : 'muted'}">${hangar.length} / ${cap}</span>`, `
        <p class="small muted">Ships in no fleet wait here. Each Orbital Shipyard holds ${DATA.hangar.base} ships, plus ${DATA.hangar.perLevel} for every level above 1.${cap ? '' : ' <span class="bad">You have no shipyard, so there is no room.</span>'}${full ? ' <span class="res-power">Full: new ships need a fleet with room.</span>' : ''}</p>
        <div class="btnrow sortrow"><small class="muted">Sort</small>${Object.entries(sorts).map(([k, s]) => this.btn(s.label, 'hangarsort', k, false, 'small' + (this.hangarSort === k ? ' on' : ''))).join('')}</div>
        <div class="cardrow wrap hangar-drop" data-dropship="hangar">${hangar.map((sh) => cardOf(sh)).join('')}
        ${sel && selFleet && !selFleet.mission && !full ? this.emptySlot('assign', `${sel.id}|hangar`, '＋ to hangar') : ''}</div>
        ${hangar.length ? '' : '<p class="muted small">Empty. New ships join a fleet at home with room, or wait here. Drop a ship here to take it out of its fleet.</p>'}`) +
      this.autoScrapPanel() +
      this.blueprintPanel() +
      this.graveyardPanel() +
      this.panel(`Armory (${G.armory.length})`, G.armory.length ? ['S', 'M', 'L'].map((z) => {
        const ws = G.armory.filter((w) => w.size === z);
        return ws.length ? `<div class="kv"><span>${DATA.sizes[z].name}</span><span class="wlist">${ws.map((w) => this.weaponChip(w)).join('')}</span></div>` : '';
      }).join('') : '<p class="muted small">No spare weapons. Salvage wrecks, use the Weapon Forge, or swap a weapon out of a ship. (Scrapping a ship destroys its weapons.)</p>') +
      this.weaponScrapPanel() +
      this.panel(`Officers (${Ships.officers().length})`, `<p class="small muted">Each fleet can be led by one officer (＋ Officer on the fleet). Passives apply to its ships in battle; the ★ ability is used once per battle.</p>
        <div class="ocards">${Ships.officers().map((k) => { const f = Ships.officerFleet(k); return this.officerCard(k, { foot: `<small class="${f ? 'good' : 'muted'}">${f ? `Leads ${U.esc(f.name)}` : 'Not leading a fleet'}</small>` }); }).join('')}</div>`);
    // the ship panel: beside the lists on wide screens; on phones a sheet over the bottom of the screen (✕ closes it)
    return `<div class="fleetscreen"><div>${left}</div><aside class="side ${sel ? 'has-ship' : 'no-ship'}">${sel ? `<button class="icon-btn sheet-close" data-act="selship" data-a="${sel.id}" title="Close">✕</button>${this.shipDetail(sel)}` : this.panel('Ship', '<p class="muted">Select a ship to see its stats, refit its weapons or move it.</p>')}</aside></div>`;
  },

  // The fleet-space rule in words, from DATA (fleetSlots, fleetMax, sizes' slots).
  fleetRule() {
    return `${DATA.fleetSlots} slots of space and at most ${DATA.fleetMax} ships: a Small ship takes ${Ships.slotsOf('S')}, a Medium ${Ships.slotsOf('M')}, a Large ${Ships.slotsOf('L')}`;
  },

  // The Graveyard (Learning only): fallen Strong-or-better ships, revived for what they first cost.
  graveyardPanel() {
    if (!Ships.graveyardOn()) return '';
    const gy = G.graveyard || [];
    const row = (g, i) => {
      const sh = g.ship, rar = DATA.shipRarities[sh.rarity], why = Ships.reviveBlocker(i);
      return `<div class="grave">
        <img class="px grave-img" src="${Sprites.shipImg(sh.type, 'player', sh.variant || 0)}" alt="">
        <div class="grave-name"><b>${U.esc(sh.name)}</b><br><small><span style="color:${rar.color}">${rar.name}</span> ${DATA.shipTypes[sh.type].name} · ${DATA.sizes[sh.size].name} · Q ${sh.quality}</small>
          <br><small class="muted">fell in Cycle ${g.died}${g.where ? `, ${U.esc(g.where)}` : ''} · ${sh.weapons.filter(Boolean).map((w) => U.esc(w.name)).join(', ') || 'no weapons'}</small></div>
        <div class="grave-side"><div>${U.costText(Ships.reviveCost(g))}</div>${why && why !== 'Not enough resources' ? `<small class="bad">${why}</small>` : ''}
          <div class="cb-btns">${this.btn('☩ Revive', 'revive', i, !!why, 'small gold cbb')}${this.btn('Let rest', 'gravedismiss', i, false, 'small cbb')}</div></div></div>`;
    };
    return this.panel(`☩ Graveyard (${gy.length})`, `<p class="small muted">Learning only. ${DATA.shipRarities[DATA.graveyard.minRarity].name} or rarer ships that are destroyed rest here, weapons and all. Revive one for what it first cost (its hull, or the Crypto Shards paid at a trading post); it comes back with full hull and joins a fleet with room or the hangar. The newest ${DATA.graveyard.max} are kept.</p>
      ${gy.length ? gy.map(row).join('') : '<p class="muted small">No fallen ships. May it stay that way.</p>'}`);
  },

  // Blueprints (v0.112, Ships.bp): what you hold of each rarity, building a ship of exactly that rarity, trading up.
  blueprintPanel() {
    const bp = Ships.bp(), B = DATA.blueprints, order = Object.keys(DATA.shipRarities);
    const tc = (k) => (k === 'omega' ? '#e0505e' : DATA.shipRarities[k].color); // Omega's own colour is too dark for text
    const total = order.reduce((a, k) => a + bp[k], 0);
    const rows = order.map((k) => {
      const r = DATA.shipRarities[k];
      const build = ['S', 'M', 'L'].map((z) => { const why = Ships.bpBuildBlocker(k, z); return this.btn(`${DATA.sizes[z].name}${B.payHull ? ` <small>${U.costText(Ships.buildCost(z))}</small>` : ''}`, 'bpbuild', `${k}:${z}`, !!why, 'small' + (why ? '' : ' gold'), why || `Build a ${r.name} ${DATA.sizes[z].name} hull from ${B.build} blueprints`); }).join('');
      const ups = order.filter((t) => Ships.bpRate(k, t)).map((t) => { const n = Ships.bpRate(k, t), tr = DATA.shipRarities[t]; return this.btn(`${n} → 1 <span style="color:${tc(t)}">${tr.name}</span>`, 'bptrade', `${k}:${t}`, bp[k] < n, 'small', `Trade ${n} ${r.name} blueprints for 1 ${tr.name}`); }).join('');
      return `<div class="bprow" style="--rc:${tc(k)}"><div class="bpname"><b style="color:${tc(k)}">${r.name}</b><span class="bpcount">×${bp[k]}</span></div>
        <div class="bpact"><small class="muted">Build (${B.build}):</small><span class="btnrow">${build}</span></div>
        ${ups ? `<div class="bpact"><small class="muted">Trade up:</small><span class="btnrow">${ups}</span></div>` : ''}</div>`;
    }).join('');
    return this.panel(`Blueprints (${total})`, `<p class="small muted">A ship of yours that is destroyed or scrapped leaves a blueprint of its rarity ${Math.round(B.ownChance * 100)} % of the time; every enemy ship destroyed in battle ${Math.round(B.enemyChance * 100)} %. <b>${B.build} blueprints</b> build a ship of exactly that rarity${B.payHull ? ' (you still pay for the hull)' : ''}; the type, stats and weapons are rolled. Trade up: 5 Normal = 1 Strong, 50 = 1 Epic, 100 = 1 Legendary, 1000 = 1 Omega, and between the better ones at the same rates (10 Legendary = 1 Omega).</p>
      <div class="bprows">${rows}</div>`);
  },

  // Weapon auto scrap (v0.112, Ships.weaponScrapFilter): melt down spare weapons from the armory by filter.
  weaponScrapPanel() {
    const f = Ships.weaponScrapFilter(), list = Ships.weaponScrapList(), refund = Ships.weaponScrapRefund(list);
    const opt = (key, val, label, on) => this.btn(label, 'wscrapf', `${key}:${val}`, false, 'small' + (on ? ' on' : ''));
    const rars = Object.entries(DATA.shipRarities).filter(([k]) => k !== 'omega');
    return this.panel('Auto scrap: weapons', `<p class="small muted">Melt down every spare weapon in the armory that matches: ${Math.round(DATA.scrapRefund * 100)} % of the forge's price comes back for each. Weapons fitted on ships are never touched, nor Omega weapons.</p>
      <div class="kv"><span>Rarity up to</span><span class="btnrow">${rars.map(([k, r]) => opt('rarity', k, `<span style="color:${r.color}">${r.name}</span>`, f.rarity === k)).join('')}</span></div>
      <div class="kv"><span>Size</span><span class="btnrow">${['S', 'M', 'L'].map((z) => opt('size', z, DATA.sizes[z].name, f.sizes.includes(z))).join('')}</span></div>
      <div class="kv"><span>Kind</span><span class="btnrow">${Object.entries(DATA.damageTypes).map(([k, d]) => opt('kind', k, `${d.icon} ${d.name}`, f.kinds.includes(k))).join('')}</span></div>
      <div class="kv"><span>Matching</span><b>${list.length} weapon${list.length === 1 ? '' : 's'}${list.length ? ` <small class="muted">· back: ${U.costText(refund)}</small>` : ''}</b></div>
      ${list.length ? `<div class="wlist">${list.slice(0, 12).map((w) => this.weaponChip(w)).join('')}${list.length > 12 ? ` <small class="muted">+${list.length - 12} more</small>` : ''}</div>` : ''}
      <div class="btnrow">${this.btn(`Scrap ${list.length} weapon${list.length === 1 ? '' : 's'}`, 'wautoscrap', '', !list.length, 'danger')}
        ${opt('auto', f.auto ? 0 : 1, f.auto ? '⟳ Auto: on' : '⟳ Auto: off', f.auto)}</div>
      <p class="small muted">${f.auto ? '<b>Auto is on:</b> new weapons that match (from the forge and battle salvage) are melted down as they arrive. Bought weapons are always kept.' : 'Turn on Auto to melt down matching weapons from the forge and battle salvage as they arrive.'}</p>`);
  },

  // Auto scrap: filters, a preview and the button (Ships.scrapFilter).
  autoScrapPanel() {
    const f = Ships.scrapFilter(), list = Ships.scrapList(), refund = Ships.scrapRefund(list);
    const opt = (key, val, label, on) => this.btn(label, 'scrapf', `${key}:${val}`, false, 'small' + (on ? ' on' : ''));
    const rars = Object.entries(DATA.shipRarities).filter(([k]) => k !== 'omega');
    return this.panel('Auto scrap', `<p class="small muted">Break up every ship that matches, at once: ${Math.round(DATA.scrapRefund * 100)} % of each hull's cost comes back, but <b class="bad">their weapons are destroyed with them</b>. Omega ships are never scrapped.</p>
      <div class="kv"><span>Rarity up to</span><span class="btnrow">${rars.map(([k, r]) => opt('rarity', k, `<span style="color:${r.color}">${r.name}</span>`, f.rarity === k)).join('')}</span></div>
      <div class="kv"><span>Hull</span><span class="btnrow">${['S', 'M', 'L'].map((z) => opt('size', z, DATA.sizes[z].name, f.sizes.includes(z))).join('')}</span></div>
      <div class="kv"><span>Roll quality below</span><span class="btnrow">${[[0, 'Any'], [90, 'Q 90'], [100, 'Q 100'], [110, 'Q 110']].map(([q, l]) => opt('quality', q, l, f.quality === q)).join('')}</span></div>
      <div class="kv"><span>Where</span><span class="btnrow">${opt('fleets', 0, 'Hangar only', !f.fleets)}${opt('fleets', 1, 'Hangar + fleets at home', f.fleets)}</span></div>
      <div class="kv"><span>Matching</span><b>${list.length} ship${list.length === 1 ? '' : 's'}${list.length ? ` <small class="muted">· back: ${U.costText(refund)}</small> <small class="bad">· ${Ships.weaponCount(list)} weapons lost</small>` : ''}</b></div>
      <div class="btnrow">${this.btn(`Scrap ${list.length} ship${list.length === 1 ? '' : 's'}`, 'autoscrap', '', !list.length, 'danger')}
        ${opt('auto', f.auto ? 0 : 1, f.auto ? '⟳ Auto: on' : '⟳ Auto: off', f.auto)}</div>
      <p class="small muted">${f.auto ? '<b>Auto is on:</b> new ships that match are scrapped as they leave the slipway.' : 'Turn on Auto to scrap new ships that match as soon as they are built.'}</p>`);
  },

  // Sort orders for the hangar. Ties fall back to build order.
  hangarSorts() {
    const size = { S: 0, M: 1, L: 2 }, rar = Object.keys(DATA.shipRarities);
    return {
      built:  { label: 'Newest', fn: (a, b) => b.built - a.built },
      hull:   { label: 'Hull', fn: (a, b) => size[b.size] - size[a.size] || DATA.shipTypes[a.type].name.localeCompare(DATA.shipTypes[b.type].name) },
      rarity: { label: 'Rarity', fn: (a, b) => Ships.rarityRank(b.rarity) - Ships.rarityRank(a.rarity) },
      power:  { label: 'Power', fn: (a, b) => Ships.groupPower([b]) - Ships.groupPower([a]) },
      type:   { label: 'Type', fn: (a, b) => DATA.shipTypes[a.type].name.localeCompare(DATA.shipTypes[b.type].name) },
      name:   { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name) },
    };
  },

  shipDetail(sh) {
    const f = Ships.fleetOf(sh.id), busy = f && f.mission;
    const t = DATA.shipTypes[sh.type];
    const slots = Ships.slotCount(sh);
    const spare = G.armory.filter((w) => w.size === sh.size);
    let weps = '';
    for (let i = 0; i < slots; i++) {
      const w = sh.weapons[i];
      weps += `<div class="wslot"><div>${this.weaponChip(w)}</div>
        ${!busy && spare.length ? `<details data-key="fit-${sh.id}-${i}"><summary>Swap (${spare.length} in armory)</summary>${spare.map((x) => { const why = Ships.fitBlocker(sh, i, x); return `<div class="kv">${this.weaponChip(x)}${why ? `<small class="muted">${why}</small>` : this.btn('Fit', 'fit', `${sh.id}|${i}|${x.id}`, false, 'small')}</div>`; }).join('')}</details>` : ''}</div>`;
    }
    const pos = f ? f.ships.indexOf(sh.id) : -1;
    const lane = f && !busy ? `<div class="kv"><span>Lane</span><span class="btnrow">${this.btn('◀', 'shift', `${sh.id}|-1`, pos <= 0, 'small')}<b>${pos + 1} of ${f.ships.length}</b>${this.btn('▶', 'shift', `${sh.id}|1`, pos >= f.ships.length - 1, 'small')}</span></div>` : '';
    const moves = busy ? '<p class="small muted">On a mission: no changes until it returns.</p>' : lane + `<div class="btnrow">
        ${G.fleets.filter((x) => x !== f && !x.mission && Ships.fits(x, sh)).map((x) => this.btn('→ ' + U.esc(x.name), 'assign', `${sh.id}|${x.id}`, false, 'small')).join('')}
        ${f ? this.btn('→ Hangar', 'assign', `${sh.id}|hangar`, Ships.hangarFree() <= 0, 'small') : ''}
        ${Ships.canNewFleet() ? this.btn('New fleet with it', 'newfleet', sh.id, false, 'small') : `<button class="btn small" disabled title="Fleets: ${Ships.fleetCount()} of ${Ships.fleetCap()}. You can have one fleet per Orbital Shipyard; build another shipyard for another fleet.">New fleet <small>${Ships.fleetCount()}/${Ships.fleetCap()}</small></button>`}
        <button class="btn small danger" data-act="scrap" data-a="${sh.id}" title="Break the ship up: ${Math.round(DATA.scrapRefund * 100)} % of its hull cost back, its weapons destroyed">Scrap <small>weapons lost</small></button></div>`;
    return this.panel('Ship', `${this.shipCard(sh, { cls: 'big' })}
      <p class="small">${t.desc}</p>
      <div class="kv"><span>Class</span><b>${t.name} · ${DATA.sizes[sh.size].name}</b></div>
      <div class="kv"><span>Shield / Hull</span><b>${sh.shield} / ${Math.round(sh.hullNow)}${sh.hullNow < sh.hull ? ` of ${sh.hull}` : ''}</b></div>
      <div class="kv"><span>Speed · Evasion</span><b>${sh.speed} · ${sh.maneuver}%</b></div>
      <div class="kv"><span title="Grows steeply with rarity and with the stat roll (quality), plus a personal random factor">Upkeep</span><b><span class="res-metal">${DATA.resources.metal.icon}${U.fmt1(sh.upkeep)}</span> <span class="res-chemicals">${DATA.resources.chemicals.icon}${U.fmt1(sh.upkeep * DATA.upkeep.chemShare)}</span> <small class="muted">/ Cycle</small></b></div>
      <div class="kv"><span>Roll quality</span><b>${sh.quality}% <small class="muted">of an average ${DATA.shipRarities[sh.rarity].name} ${t.name}</small></b></div>
      <div class="kv"><span>Fleet</span><b>${f ? U.esc(f.name) : 'Hangar'}</b></div>
      <h4>Weapons (${slots} slot${slots > 1 ? 's' : ''})</h4>${weps}
      ${moves}`);
  },

  // ---------- new-ship splash ----------
  // A full-screen reveal when a ship leaves the slipway: the hull is "printed" from the bottom up in a flash of its
  // rarity colour, then its name, rolls and weapons come in. Epic and better get turning light rays.
  splash: null,       // id of the ship on the splash, or null

  splashShip(ship) {
    const el = this.$('splash');
    if (!el || !ship) return;
    this.splash = ship.id;
    const t = DATA.shipTypes[ship.type], rar = DATA.shipRarities[ship.rarity] || DATA.shipRarities.normal;
    const glow = ship.rarity === 'void' ? '#b090ff' : ship.rarity === 'omega' ? '#ff4040' : ship.rarity === 'normal' ? '#d8d0c0' : rar.color;
    const fleet = !ship.scrapped && Ships.fleetOf(ship.id);
    const where = ship.scrapped ? '<span class="bad">Auto scrap: broken up for parts right away.</span>'
      : fleet ? `Joined <b>${U.esc(fleet.name)}</b>.` : 'Waiting in the hangar.';
    const why = Ships.blocker(ship.size);
    const qc = ship.quality >= 110 ? 'hi' : ship.quality <= 90 ? 'lo' : '';
    const stat = (icon, val, label) => `<span title="${label}"><i>${icon}</i>${val}</span>`;
    const rare = ['epic', 'legendary', 'omega', 'void'].includes(ship.rarity);
    el.innerHTML = `<div class="splash r-${ship.rarity} ${rare ? 'rare' : ''}" style="--rc:${rar.color};--glow:${glow}" role="dialog" aria-label="New ship">
      ${rare ? '<div class="sp-rays"></div>' : ''}<div class="sp-flash"></div>
      <div class="sp-box">
        <div class="sp-kicker">◆ New hull commissioned ◆</div>
        <div class="sp-rarity">${U.esc(rar.name.toUpperCase())}</div>
        <div class="sp-ship"><img class="px" src="${Sprites.shipImg(ship.type, 'player', ship.variant || 0)}" alt="${U.esc(t.name)}"><i class="sp-scan"></i></div>
        <div class="sp-info">
          <div class="sp-name">"${U.esc(ship.name)}"</div>
          <div class="sp-type">${U.esc(t.name)} · ${DATA.sizes[ship.size].name} hull · <span class="q ${qc}" title="Stat roll compared with the average ${U.esc(t.name)} of this rarity (100 = average)">Q${ship.quality}</span></div>
          <div class="sp-stats">${stat('◈', ship.shieldMax ?? ship.shield, 'Shield')}${stat('▦', ship.hullMax ?? ship.hull, 'Hull')}${stat('»', ship.speed, 'Speed (turn order)')}${stat('◌', ship.maneuver + '%', 'Maneuverability (evasion chance)')}${stat('⚙', ship.upkeep, 'Upkeep per Cycle (Metals, plus a quarter as much Chemicals)')}</div>
          <div class="sp-weps">${ship.weapons.map((w) => this.weaponChip(w)).join('')}</div>
          <div class="sp-where small">${where}</div>
          <div class="btnrow">${ship.scrapped ? '' : this.btn('Show in Hangar', 'splashhangar')}${this.btn(`Build another ${DATA.sizes[ship.size].name} <small>${U.costText(Ships.buildCost(ship.size))}</small>`, 'buildship', ship.size, !!why)}${this.btn('Close', 'splashclose', '', false, 'gold')}</div>
        </div>
      </div></div>`;
    el.classList.add('show');
    document.body.classList.add('splashing');
    this.splashAt = Date.now();
    if (typeof Sfx !== 'undefined') {
      Sfx.play('reveal');
      if (rare) setTimeout(() => Sfx.play('rare', { rate: ship.rarity === 'void' ? 0.6 : ship.rarity === 'omega' ? 0.84 : ship.rarity === 'legendary' ? 1.12 : 1 }), 380);
    }
  },

  // The batch splash (v0.120): every hull of a batch order at once, best first, with a tally by rarity. A card
  // opens that ship in the Hangar.
  splashShips(list, size, stop) {
    const el = this.$('splash');
    if (!el || !list.length) return;
    if (list.length === 1) return this.splashShip(list[0]);
    const rank = (s) => Ships.rarityRank(s.rarity);
    const sorted = list.slice().sort((a, b) => rank(b) - rank(a) || b.quality - a.quality);
    const best = sorted[0], rar = DATA.shipRarities[best.rarity] || DATA.shipRarities.normal;
    const glow = best.rarity === 'void' ? '#b090ff' : best.rarity === 'omega' ? '#ff4040' : best.rarity === 'normal' ? '#d8d0c0' : rar.color;
    const rare = ['epic', 'legendary', 'omega', 'void'].includes(best.rarity);
    this.splash = best.scrapped ? null : best.id;
    const tally = [...Object.keys(DATA.shipRarities), 'void'].map((k) => [k, list.filter((s) => s.rarity === k).length]).filter(([, n]) => n)
      .reverse().map(([k, n]) => `<span style="color:${DATA.shipRarities[k].color}">${n} ${DATA.shipRarities[k].name}</span>`).join(' · ');
    const scrapped = list.filter((s) => s.scrapped).length, avgQ = Math.round(list.reduce((a, s) => a + s.quality, 0) / list.length);
    const cards = sorted.map((s, i) => `<div class="sp-card ${s.scrapped ? 'scrapped' : ''}" style="animation-delay:${0.25 + Math.min(i, 30) * 0.05}s">${this.shipCard(s, s.scrapped ? {} : { act: 'splashpick', a: s.id })}${s.scrapped ? '<i class="sp-gone">scrapped</i>' : ''}</div>`).join('');
    const why = Ships.blocker(size), n = list.length;
    el.innerHTML = `<div class="splash multi r-${best.rarity} ${rare ? 'rare' : ''}" style="--rc:${rar.color};--glow:${glow}" role="dialog" aria-label="New ships">
      ${rare ? '<div class="sp-rays"></div>' : ''}<div class="sp-flash"></div>
      <div class="sp-box">
        <div class="sp-kicker">◆ ${n} hulls commissioned ◆</div>
        <div class="sp-rarity">${n} NEW SHIPS</div>
        <div class="sp-tally">${tally} <span class="muted">· average Q${avgQ}</span></div>
        <div class="sp-grid">${cards}</div>
        <div class="sp-where small">${stop ? `<span class="bad">Stopped after ${n}: ${U.esc(stop)}.</span> ` : ''}${scrapped ? `<span class="bad">${scrapped} auto-scrapped.</span> ` : ''}New ships joined fleets at home with room, the rest wait in the hangar. Click a card to open it.</div>
        <div class="btnrow">${this.btn('Show in Hangar', 'splashhangar')}${this.btn(`Build ${n} more <small>${U.costText(Object.fromEntries(Object.entries(Ships.buildCost(size)).map(([k, v]) => [k, v * n])))}</small>`, 'buildmany', `${size}:${n}`, !!why || Ships.maxBuild(size) < n)}${this.btn('Close', 'splashclose', '', false, 'gold')}</div>
      </div></div>`;
    el.classList.add('show');
    document.body.classList.add('splashing');
    this.splashAt = Date.now();
    if (typeof Sfx !== 'undefined') {
      Sfx.play('reveal');
      if (rare) setTimeout(() => Sfx.play('rare', { rate: best.rarity === 'void' ? 0.6 : best.rarity === 'omega' ? 0.84 : best.rarity === 'legendary' ? 1.12 : 1 }), 380);
    }
  },

  // The batch forge splash (v0.125): every weapon of the order, best first, with a tally by rarity.
  splashWeapons(list, size) {
    const el = this.$('splash');
    if (!el || !list.length) return;
    const rank = (w) => Ships.rarityRank(w.rarity);
    const sorted = list.slice().sort((a, b) => rank(b) - rank(a) || (b.dmg || 0) - (a.dmg || 0));
    const best = sorted[0], rar = DATA.shipRarities[best.rarity] || DATA.shipRarities.normal;
    const glow = best.rarity === 'void' ? '#b090ff' : best.rarity === 'omega' ? '#ff4040' : best.rarity === 'normal' ? '#d8d0c0' : rar.color;
    const rare = ['epic', 'legendary', 'omega', 'void'].includes(best.rarity);
    this.splash = null;
    const tally = [...Object.keys(DATA.shipRarities), 'void'].map((k) => [k, list.filter((w) => w.rarity === k).length]).filter(([, n]) => n)
      .reverse().map(([k, n]) => `<span style="color:${DATA.shipRarities[k].color}">${n} ${DATA.shipRarities[k].name}</span>`).join(' · ');
    const scrapped = list.filter((w) => w.scrapped).length, n = list.length;
    const chips = sorted.map((w, i) => `<div class="sp-wep ${w.scrapped ? 'scrapped' : ''}" style="animation-delay:${0.25 + Math.min(i, 30) * 0.04}s">${this.weaponChip(w)}${w.scrapped ? '<i class="sp-gone">scrapped</i>' : ''}</div>`).join('');
    const total = U.costText(Object.fromEntries(Object.entries(State.cost(DATA.forge.cost)).map(([k, v]) => [k, v * n])));
    el.innerHTML = `<div class="splash multi weps r-${best.rarity} ${rare ? 'rare' : ''}" style="--rc:${rar.color};--glow:${glow}" role="dialog" aria-label="New weapons">
      ${rare ? '<div class="sp-rays"></div>' : ''}<div class="sp-flash"></div>
      <div class="sp-box">
        <div class="sp-kicker">◆ ${n} ${DATA.sizes[size].name} weapons forged ◆</div>
        <div class="sp-rarity">${n} NEW WEAPONS</div>
        <div class="sp-tally">${tally}</div>
        <div class="sp-grid">${chips}</div>
        <div class="sp-where small">${n < this.forgeAsked ? `<span class="bad">Stopped after ${n}: not enough resources.</span> ` : ''}${scrapped ? `<span class="bad">${scrapped} auto-scrapped.</span> ` : ''}The rest wait in the armory; fit them in a ship's details.</div>
        <div class="btnrow">${this.btn(`Forge ${n} more <small>${total}</small>`, 'forgemany', `${size}:${n}`, Ships.maxForge(size) < n)}${this.btn('Close', 'splashclose', '', false, 'gold')}</div>
      </div></div>`;
    el.classList.add('show');
    document.body.classList.add('splashing');
    this.splashAt = Date.now();
    if (typeof Sfx !== 'undefined') {
      Sfx.play('forge');
      if (rare) setTimeout(() => Sfx.play('rare', { rate: best.rarity === 'void' ? 0.6 : best.rarity === 'omega' ? 0.84 : 1 }), 450);
    }
  },

  closeSplash() {
    const el = this.$('splash');
    this.splash = null;
    document.body.classList.remove('splashing');
    if (el) { el.classList.remove('show'); el.innerHTML = ''; }
  },
});

// after a render: on phones a newly picked ship's sheet starts at its top
Object.assign(UI.afterRender, {
  fleets() {
    if (!this.scrollToShip) return;
    this.scrollToShip = false;
    const side = document.querySelector('.fleetscreen .side.has-ship');
    if (side) side.scrollTop = 0;
  },
});
