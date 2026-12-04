// Voyager — ship and officer pieces shared by the Hangar, the battle screen and the map: ship cards with their stat
// bars, weapon chips, empty fleet slots, officer portraits, cards, picker and fleet slot. The screens are in
// js/ui-hangar.js and js/ui-battle.js.

Object.assign(UI, {
  factionColor(owner) { return (DATA.factions[owner] || DATA.factions.player).color; },

  // ---------- pieces ----------
  weaponChip(w, extra = '') {
    if (!w) return '<span class="wchip empty">empty slot</span>';
    const dt = DATA.damageTypes[w.kind], rar = DATA.shipRarities[w.rarity] || DATA.shipRarities.normal;
    const sp = w.kind === 'special' ? DATA.weaponModels[w.model] || {} : null;
    if (sp) return `<span class="wchip special" style="--wc:${dt.color};--rc:${rar.color}" title="${U.esc(rar.name)} ${U.esc(w.name)} · Special: ${U.esc(sp.desc || '')}${sp.acc < 100 ? ` Accuracy ${w.acc}%.` : ''}${sp.uses ? ` ${sp.uses} use${sp.uses > 1 ? 's' : ''} per battle.` : ''}${w.cd ? ` Recharges ${w.cd} turns after firing.` : ''}${sp.from && sp.from !== 'normal' ? ` Only on ${DATA.shipRarities[sp.from].name} or better.` : ''}">
      <i>${dt.icon}</i><em>${U.esc(w.name)}</em><b>${sp.uses ? `×${w.usesLeft != null ? w.usesLeft : sp.uses}` : '✦'}</b>${w.cd ? `<small>⟳${w.cd}</small>` : ''}${extra}</span>`;
    return `<span class="wchip" style="--wc:${dt.color};--rc:${rar.color}" title="${U.esc(rar.name)} ${U.esc(w.name)} · ${dt.name}: ×${dt.shield} vs shields, ×${dt.hull} vs hull · accuracy ${w.acc}%${w.cd ? ` · recharges ${w.cd} turn${w.cd > 1 ? 's' : ''} after firing` : ''}${(DATA.weaponModels[w.model] || {}).from && DATA.weaponModels[w.model].from !== 'normal' ? ` · only on ${DATA.shipRarities[DATA.weaponModels[w.model].from].name} or better` : ''}">
      <i>${dt.icon}</i><em>${U.esc(w.name)}</em><b>${Math.round(w.dmg)}</b>${w.cd ? `<small>⟳${w.cd}</small>` : ''}${extra}</span>`;
  },

  // v1.0.12: a ship's weapons as a hover card (the battle board shows them there instead of under each ship)
  weaponList(weapons) {
    const rows = (weapons || []).filter(Boolean).map((w) => {
      const dt = DATA.damageTypes[w.kind], m = DATA.weaponModels[w.model] || {};
      const note = w.kind === 'special' ? `${m.desc || ''}${m.uses ? ` ${m.uses} use${m.uses > 1 ? 's' : ''} per battle.` : ''}`
        : `${dt.name}: ×${dt.shield} vs shields, ×${dt.hull} vs hull · accuracy ${w.acc}%`;
      return `<div class="hw-row">${this.weaponChip(w)}<small>${U.esc(note)}${w.cd ? ` · recharges ${w.cd} turn${w.cd > 1 ? 's' : ''}` : ''}</small></div>`;
    });
    return rows.length ? `<div class="hint-weps">${rows.join('')}</div>` : '<p class="muted">No weapons.</p>';
  },

  bar(cls, now, max) {
    const pct = max > 0 ? Math.max(0, Math.min(100, now / max * 100)) : 0;
    return `<div class="sbar ${cls}" title="${cls === 'sh' ? 'Shield' : 'Hull'} ${Math.round(now)}/${Math.round(max)}"><i style="width:${pct}%"></i><span>${Math.round(now)}</span></div>`;
  },

  // A ship card. d: a ship or a battle unit. opts: { act, a, cls, owner, extra, small, attrs (extra HTML attributes) }
  shipCard(d, opts = {}) {
    const t = DATA.shipTypes[d.type], rar = DATA.shipRarities[d.rarity] || DATA.shipRarities.normal;
    const owner = opts.owner || d.owner || 'player';
    const shield = d.shieldMax != null ? d.shield : d.shield, shieldMax = d.shieldMax != null ? d.shieldMax : d.shield;
    const hull = d.hullMax != null ? d.hull : d.hullNow, hullMax = d.hullMax != null ? d.hullMax : d.hull;
    const act = (opts.act ? `data-act="${opts.act}" data-a="${opts.a}"` : '') + (opts.attrs ? ' ' + opts.attrs : '')
      + (opts.wepHover ? ` data-hint="weapons" data-hint-head="${U.esc(d.name)}" data-hint-html="${U.esc(this.weaponList(d.weapons))}"` : '');
    return `<div class="scard r-${d.rarity} ${opts.cls || ''} ${opts.small ? 'small' : ''}" style="--rc:${rar.color};${opts.style || ''}" ${act}>
      <div class="sc-top"><span class="sc-size" title="${DATA.sizes[d.size].name}: ${DATA.sizes[d.size].beatsAll ? 'strong against every size' : `beats ${DATA.sizes[DATA.sizes[d.size].beats].name}`}">${d.size}</span><span class="sc-rar">${rar.name}</span></div>
      <div class="sc-img"><img class="px" src="${Sprites.shipImg(d.type, owner, d.variant || 0)}" alt="${U.esc(t.name)}"></div>
      <b class="sc-name" title="${U.esc(d.name)}">${U.esc(d.name)}</b><small class="sc-type">${t.name}</small>
      ${this.bar('sh', shield, shieldMax)}${this.bar('hu', hull, hullMax)}
      <div class="sc-stats"><span title="Speed (turn order)">»${d.effects ? Battle.speedOf(d) : d.speed}</span><span title="Maneuverability (evasion chance)">◌${d.effects ? Battle.evasion(d) : d.maneuver}%</span>${d.upkeep != null && !opts.small && !t.monster && !t.structure ? `<span title="Upkeep per Cycle">⚙${d.upkeep}</span>` : ''}${d.quality != null && !opts.small && !t.structure ? `<span class="q ${d.quality >= 110 ? 'hi' : d.quality <= 90 ? 'lo' : ''}" title="Stat roll compared with the average ${U.esc(t.name)} of this rarity (100 = average)">Q${d.quality}</span>` : ''}</div>
      ${opts.small || opts.wepHover ? '' : `<div class="sc-weps">${d.weapons.map((w) => this.weaponChip(w)).join('')}</div>`}
      ${opts.extra || ''}${d.maint > 0 && !d.dead ? `<div class="maint-stamp" title="In maintenance for ${d.maint} more Cycle${d.maint > 1 ? 's' : ''}. It can fight, fatigued: −${Math.round((1 - DATA.maintenance.dmg) * 100)} % damage, shields start at ${Math.round(DATA.maintenance.shields * 100)} %.">⚙ MAINTENANCE${opts.small ? '' : ` · ${d.maint}`}</div>` : ''}
      ${!d.dead ? (d.effects || []).filter((e) => Battle.live(e) && DATA.battleEffects[e.key]).map((e, k) => { const x = DATA.battleEffects[e.key];
        const left = e.turns > 0 ? `${e.turns} more turn${e.turns > 1 ? 's' : ''}` : e.until != null ? 'until the round ends' : 'for the rest of the battle';
        return `<div class="fx-stamp ${x.kind}" style="--k:${k}" ${this.hint(`${x.desc}${e.from ? ` (${e.from})` : ''} Lasts ${left}.`, `${x.icon} ${x.name}`)}>${x.icon} ${x.name.toUpperCase()}${opts.small ? '' : e.turns > 0 ? ` · ${e.turns}` : e.until != null ? ' · round' : ''}</div>`; }).join('') : ''}
    </div>`;
  },

  emptySlot(act, a, label = '＋') {
    return `<div class="scard empty" ${act ? `data-act="${act}" data-a="${a}"` : ''}><span>${label}</span></div>`;
  },

  // ---------- officers ----------
  // The source is 32×32: whole multiples (32, 64) keep the pixels crisp.
  // A portrait is Faces.W × Faces.H (80×72); size is its width. Below 1:1 it is scaled smoothly, not pixelated.
  portrait(key, size = Faces.W) {
    const h = Math.round(size * Faces.H / Faces.W);
    return `<img class="${size < Faces.W ? 'portrait smooth' : 'px portrait'}" src="${Sprites.portrait(key)}" width="${size}" height="${h}" alt="">`;
  },

  // An officer card: portrait, name, passives and the ability. opts.foot: extra html at the bottom.
  officerCard(key, opts = {}) {
    const o = opts.def || DATA.officers[key];
    const pic = opts.def ? `<img class="px portrait" src="${Faces.render(o.face)}" width="${Faces.W}" height="${Faces.H}" alt="">` : this.portrait(key, 80);
    return `<div class="ocard ${opts.cls || ''}${o.legend ? ' legend' : ''}">
      ${o.legend ? '<span class="olegend">✦ Legend</span>' : ''}
      <div class="ohead">${pic}<div><small class="muted">${U.esc(o.rank)}</small><br><b>${U.esc(o.name)}</b><br><i>${U.esc(o.title)}</i>${Officers.typeOf(o) ? `<br><span class="otype">${U.esc(Officers.typeOf(o))}</span>` : ''}</div></div>
      <ul class="opass">${o.passives.map((p) => `<li>${U.esc(p.text)}</li>`).join('')}</ul>
      <div class="oabil"><b>★ ${U.esc(o.ability.name)}</b> <small class="muted">once per battle · free action</small><br><small>${U.esc(o.ability.text)}</small></div>
      ${opts.flavor ? `<p class="flavor small">${U.esc(o.flavor)}</p>` : ''}${opts.foot || ''}</div>`;
  },

  officerModal(key) {
    if (!DATA.officers[key]) return;
    const f = Ships.officerFleet(key);
    this.modal(`${this.officerCard(key, { flavor: true })}<p class="small muted">${f ? `Leads ${U.esc(f.name)}.` : 'Not leading a fleet.'}</p><div class="btnrow">${this.btn('Close', 'close', '', false, 'gold')}</div>`);
  },

  // Pick an officer for a fleet: every officer you command, taken from another fleet if needed.
  officerPicker(fleetId) {
    const f = Ships.fleet(fleetId);
    if (!f) return;
    const cards = Ships.officers().map((k) => {
      const from = Ships.officerFleet(k), here = from === f, busy = from && from.mission;
      return this.officerCard(k, { cls: here ? 'sel' : '', foot: `<div class="btnrow">${here ? '<span class="lvl">Leading this fleet</span>'
        : this.btn(from ? `Take from ${U.esc(from.name)}` : 'Assign', 'officerset', `${k}|${f.id}`, !!busy, 'gold')}${busy ? '<small class="bad">its fleet is away</small>' : ''}</div>` });
    }).join('');
    this.modal(`<h2>Officer for ${U.esc(f.name)}</h2><p class="small muted">An officer's passives apply to the fleet's ships in battle; the ability can be used once per battle on your turn, without using the ship's turn.</p>
      <div class="ocards">${cards}</div><div class="btnrow">${this.btn('Close', 'close', '', false)}</div>`);
    this.$('modal').querySelector('.modal-box').classList.add('wide');
  },

  // The officer slot at the end of a fleet's row on the Hangar screen, as tall as the ship cards.
  officerSlot(f) {
    const o = f.officer && DATA.officers[f.officer];
    if (!o) {
      if (f.mission || !Ships.officers().length) return this.emptySlot(null, null, '');
      return `<div class="scard empty oempty" data-act="officerpick" data-a="${f.id}"><span>＋ Officer</span></div>`;
    }
    const tip = `${Officers.typeOf(o) ? Officers.typeOf(o) + ' · ' : ''}${o.passives.map((p) => p.text).join(' · ')} · ★ ${o.ability.name}: ${o.ability.text}`;
    return `<div class="scard ocslot" data-act="${f.mission ? 'officerinfo' : 'officerpick'}" data-a="${f.mission ? f.officer : f.id}" title="${U.esc(tip)}">
      ${f.mission ? '' : `<button class="icon-btn small oremove" data-act="officeroff" data-a="${f.id}" title="Relieve of command">✕</button>`}
      ${this.portrait(f.officer, 80)}
      <small class="muted">${U.esc(o.rank)}</small><b>${U.esc(o.name)}</b>
      <span class="oab">★ ${U.esc(o.ability.name)}</span>
      <ul class="opass-mini">${o.passives.map((p) => `<li>${U.esc(p.text)}</li>`).join('')}</ul></div>`;
  },
});
