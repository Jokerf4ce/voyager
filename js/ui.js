// Voyager — menus and screens. Everything is re-rendered from G; buttons use data-act.

const UI = {
  screen: 'map',
  selSys: null,
  selPlanet: null,
  hover: null,       // star-map hover card: { id, x, y }
  yard: null,
  bOpen: null,        // building type expanded on the Buildings screen
  colSys: null,       // system to scroll to on the Colonies screen
  colOpen: {},        // (unused since v0.86.1: a colony opens on the Buildings screen)
  bColony: null,      // the colony shown on the Buildings screen ("sysId:planetIdx"), or null for the empire-wide list
  modalOpen: false,

  screens: [
    ['overview', '☩', 'Overview'],
    ['battle', '⚔', 'Battle'],
    ['map', '✦', 'Star Map'],
    ['system', '◉', 'Solar System'],
    ['buildings', '▦', 'Buildings'],
    ['colonies', '⌂', 'Colonies'],
    ['research', '☍', 'Research'],
    ['trade', '⚖', 'Trade'],
    ['fleets', '➤', 'Hangar'],
    ['stats', '∿', 'Statistics'],
    ['achievements', '✠', 'Achievements'],
    ['log', '☰', 'Chronicle'],
    ['settings', '⚙', 'Settings'],
    ['botlab', '⚗', 'Bot Lab', 'tester'], // tester mode only
    ['combatlab', '⚔', 'Combat Lab', 'tester'], // tester mode only (js/combatlab.js)
  ],

  $(id) { return document.getElementById(id); },

  render() {
    if (!G) return;
    if (this.hintEl && !this.hintEl.isConnected) this.hideHint(); // its element is about to be (or was) replaced
    if (this.screen === 'map' && StarMap.dragging) { this.renderPending = true; return; } // don't rebuild the map mid-drag
    this.renderTop();
    this.renderNav();
    const fn = this['screen_' + this.screen];
    // Keep expanded sections expanded across re-renders.
    const open = new Set([...this.$('main').querySelectorAll('details[data-key]')].filter((d) => d.open).map((d) => d.dataset.key));
    const scroll = this.$('main').scrollTop;
    this.$('main').innerHTML = fn ? fn.call(this) : '';
    for (const d of this.$('main').querySelectorAll('details[data-key]')) if (open.has(d.dataset.key)) d.open = true;
    if (this.screen === this.lastScreen) this.$('main').scrollTop = scroll;
    if (this.screen === 'colonies' && this.colSys != null) {
      const el = document.getElementById('csys-' + this.colSys);
      if (el) el.scrollIntoView({ block: 'start' });
      this.colSys = null;
    }
    this.lastScreen = this.screen;
    if (this.screen === 'battle') { this.fitBattle(); this.sizeOfficerCard(); this.drawBattleArrow(); }
    if (this.screen === 'map') {
      const cv = this.$('mapcanvas');
      StarMap.draw(cv); StarMap.attach(cv); // drag to pan, wheel/pinch to zoom, click to select, hover card on mouse
      if (this.hover) this.showHover(); // keep the hover card through re-renders (e.g. Auto)
    }
    if (this.screen === 'system') {
      const sc = this.$('syscanvas');
      if (sc) {
        SystemMap.draw(sc);
        sc.onclick = (ev) => { const p = SystemMap.hit(sc, ev); this.selPlanet = p ? p.idx : null; this.render(); };
      }
    }
    Tutorial.refresh();
    // phones: the ship panel is a sheet over the bottom of the screen (v0.103); a newly picked ship starts at its top
    if (this.scrollToShip) { this.scrollToShip = false; const side = document.querySelector('.fleetscreen .side.has-ship'); if (side) side.scrollTop = 0; }
  },

  renderTop() {
    const net = Economy.net();
    const r = (k, val, perCycle) => `<div class="res res-${k}" data-tip="res:${k}" tabindex="0">
      <span class="ico">${DATA.resources[k].icon}</span><b>${U.amount(k, val)}</b>
      ${perCycle != null ? `<small class="${perCycle < 0 ? 'neg' : ''}">${perCycle >= 0 ? '+' : ''}${U.rate(k, perCycle)}</small>` : ''}</div>`;
    const c = net.caps;
    const cap = (k) => `<div class="res cap res-${k} ${c[k].used > c[k].cap ? 'over' : ''}" data-tip="cap:${k}" tabindex="0">
        <span class="ico">${DATA.capacities[k].icon}</span><b>${U.fmt(c[k].used)}/${U.fmt(c[k].cap)}</b></div>`;
    this.$('top-res').innerHTML = ['metal', 'rare', 'organics', 'electronics', 'chemicals', 'crypto'].map((k) => r(k, G.res[k], net[k])).join('') +
      '<span class="res-sep"></span>' + Object.keys(DATA.capacities).map(cap).join('') + '<span class="res-sep"></span>' + r('research', G.res.research, net.research) +
      (c.eff < 1 ? `<div class="res over" data-tip="ration" tabindex="0"><small class="neg">RATIONING ${Math.round(c.eff * 100)}%</small></div>` : '');
    const fighting = !!(G.battle && G.battle.phase !== 'over');
    const touring = typeof Tutorial !== 'undefined' && Tutorial.active;
    this.$('btn-end').disabled = fighting || !!G.over || touring;
    this.$('btn-end').title = G.over ? 'The game is over' : touring ? 'Finish or skip the tutorial first' : fighting ? 'Finish the battle first' : 'Space / Enter';
    if (this.tipKey) { const el = this.$('top-res').querySelector(`[data-tip="${this.tipKey}"]`); if (el) this.showTip(el); else this.hideTip(); }
    this.$('cycle').textContent = (State.slot === 'tester' ? 'TESTER · ' : '') + 'CYCLE ' + G.cycle;
    this.$('cycle').classList.toggle('tester', State.slot === 'tester');
    const playing = !!Music.timer;
    this.$('btn-music').classList.toggle('on', playing);
    this.$('btn-music').classList.toggle('off', !playing);
    this.$('btn-music').title = playing ? `Now playing: ${Music.find(Music.trackId).name} (click to mute)` : Music.enabled ? 'Music starts after your first click' : 'Music off (click to play)';
  },

  // ---------- top-bar hover cards ----------
  // The card for a resource, a capacity or the rationing warning (data-tip on the element).
  tipHtml(key) {
    const net = Economy.net(), c = net.caps;
    const [kind, k] = key.split(':');
    if (kind === 'res') {
      const d = DATA.resources[k], per = net[k];
      const kindName = { gathered: 'Gathered resource', refined: 'Refined good', points: 'Points', currency: 'Currency' }[d.kind] || '';
      return `<div class="tip-head res-${k}"><span class="tip-ico">${d.icon}</span><div><b>${d.name}</b><small>${kindName}</small></div></div>
        <p>${d.desc}</p>
        <div class="tip-row"><span>In store</span><b>${U.amount(k, G.res[k])}</b></div>
        <div class="tip-row"><span>Per Cycle</span><b class="${per < 0 ? 'neg' : 'pos'}">${per >= 0 ? '+' : ''}${U.rate(k, per)}</b></div>`;
    }
    if (kind === 'cap') {
      const d = DATA.capacities[k], x = c[k], over = x.used > x.cap;
      const pct = x.cap ? Math.min(100, x.used / x.cap * 100) : 100;
      return `<div class="tip-head res-${k}"><span class="tip-ico">${d.icon}</span><div><b>${d.name}</b><small>Capacity · not stored</small></div></div>
        <p>${d.desc}</p>
        <div class="tip-row"><span>Used / available</span><b class="${over ? 'neg' : ''}">${U.fmt(x.used)} / ${U.fmt(x.cap)}</b></div>
        <div class="tip-bar ${over ? 'over' : ''}" style="color:${d.color}"><i style="width:${pct}%"></i></div>
        ${x.ships ? `<div class="tip-row small"><span>Buildings ${U.fmt(x.buildings)} · ships ${U.fmt(x.ships)}</span></div>` : ''}
        ${over ? '<p class="neg small">Over capacity: all production is rationed.</p>' : ''}`;
    }
    return `<div class="tip-head"><span class="tip-ico neg">⚠</span><div><b class="neg">Rationing ${Math.round(c.eff * 100)}%</b><small>Over capacity</small></div></div>
      <p>A capacity is overdrawn, so every colony produces only ${Math.round(c.eff * 100)}% of its output. Build Power Plants, Habitats or Datacenters, or demolish something.</p>`;
  },
  // The producers / consumers lists under a hover card.
  tipLists(key) {
    const { plus, minus } = Economy.breakdown(key), k = key.split(':')[1];
    const isCap = key.startsWith('cap:'), num = (v) => isCap ? U.fmt1(v) : U.rate(k, v);
    const list = (rows, sign, title, empty) => `<div class="tip-list"><h5>${title}</h5>${rows.length
      ? rows.slice(0, 6).map(([n, v]) => `<div class="tip-row"><span>${U.esc(n)}</span><b class="${sign > 0 ? 'pos' : 'neg'}">${sign > 0 ? '+' : '−'}${num(v)}</b></div>`).join('')
        + (rows.length > 6 ? `<div class="tip-row more"><span>and ${rows.length - 6} more</span></div>` : '')
      : `<div class="tip-row more"><span>${empty}</span></div>`}</div>`;
    return list(plus, 1, isCap ? 'Provided by' : 'Produced by', 'nothing yet')
      + list(minus, -1, isCap ? 'Used by' : 'Consumed by', isCap ? 'nothing' : 'nothing per Cycle (spent on building)');
  },
  showTip(el) {
    const tip = this.$('tip');
    if (!tip || !el || !G) return;
    this.tipKey = el.dataset.tip;
    tip.innerHTML = this.tipHtml(this.tipKey) + (this.tipKey === 'ration' ? '' : this.tipLists(this.tipKey));
    tip.classList.add('show');
    this.placeAtCursor(tip, el);
  },
  // Hover cards sit below and to the right of the cursor (flipped left / up at the screen's edges). Without a
  // known cursor (keyboard focus, touch) they go under the element.
  mouse: null,
  placeAtCursor(card, el) {
    if (!card || !el) return;
    const w = card.offsetWidth, h = card.offsetHeight, W = window.innerWidth, H = window.innerHeight, gap = 14;
    let x, y;
    if (this.mouse && el && el.matches(':hover')) { x = this.mouse.x + gap; y = this.mouse.y + gap + 4; if (x + w > W - 6) x = this.mouse.x - w - gap; if (y + h > H - 6) y = this.mouse.y - h - gap; }
    else { const r = el.getBoundingClientRect(); x = r.left + r.width / 2 - w / 2; y = r.bottom + 8; if (y + h > H - 6) y = r.top - h - 8; }
    card.style.left = Math.max(6, Math.min(W - w - 6, x)) + 'px';
    card.style.top = Math.max(6, Math.min(H - h - 6, y)) + 'px';
  },
  hideTip() { this.tipKey = null; const tip = this.$('tip'); if (tip) tip.classList.remove('show'); },

  // ---------- hover cards (v0.92) ----------
  // Every hover text in the game is shown as a hover card in the style of the resource cards (#hint, styled like
  // #tip). For new code: put ${UI.hint('text', 'Optional heading')} into an element's tag. Plain title="…"
  // attributes are picked up as well: on the first hover the title moves to data-hint (so the browser's own
  // tooltip never shows) and the card appears. Text with " · " between three or more parts is shown as a list; a
  // short first sentence ("Name: …" or "Short. More text") becomes the heading.
  hint(text, head) { return `data-hint="${U.esc(text)}"${head ? ` data-hint-head="${U.esc(head)}"` : ''}`; },
  hintHtml(text, head) {
    let body = String(text || '').trim();
    if (!head) {
      const m = /^([^.:·]{2,40})(?::\s+|\.\s+)(.+)$/s.exec(body);
      if (m) { head = m[1]; body = m[2]; }
    }
    const parts = body.split(' · ').map((s) => s.trim()).filter(Boolean);
    const main = parts.length >= 3 ? `<ul class="hint-list">${parts.map((s) => `<li>${U.esc(s)}</li>`).join('')}</ul>`
      : body.split('\n').map((s) => `<p>${U.esc(s)}</p>`).join('');
    return (head ? `<div class="hint-head">${U.esc(head)}</div>` : '') + main;
  },
  showHint(el) {
    const card = this.$('hint');
    if (!card || !el) return;
    if (el.hasAttribute('title')) { el.dataset.hint = el.getAttribute('title'); el.removeAttribute('title'); }
    const text = el.dataset.hint;
    if (!text) return;
    this.hintEl = el;
    card.innerHTML = this.hintHtml(text, el.dataset.hintHead);
    card.classList.add('show');
    this.placeAtCursor(card, el);
  },
  hideHint() { this.hintEl = null; const card = this.$('hint'); if (card) card.classList.remove('show'); },

  renderNav() {
    const alert = { battle: G.battle ? 'alert' : '', fleets: '', gameover: 'alert' };
    const avail = this.screens.filter((x) => x[3] !== 'tester' || State.slot === 'tester');
    const screens = G.over === 'lose' ? [['gameover', '☠', 'Fallen'], ...avail] : avail;
    this.$('nav').innerHTML = screens.map(([id, ico, label]) =>
      `<button class="nav-btn ${this.screen === id ? 'active' : ''} ${alert[id] || ''}" data-act="screen" data-a="${id}"><span>${ico}</span><em>${label}${id === 'battle' && G.battle ? ' !' : ''}</em></button>`).join('');
  },

  panel(title, body, cls = '') { return `<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`; },
  btn(label, act, a = '', disabled = false, cls = '', title = '') {
    return `<button class="btn ${cls}" data-act="${act}" data-a="${a}" ${disabled ? 'disabled' : ''}${title ? ` title="${U.esc(title)}"` : ''}>${label}</button>`;
  },
  // A colony's output and its refineries' inputs, as separate html (the Colonies screen shows them on two lines).
  yieldParts(p) {
    const y = Economy.planetYield(p, Economy.caps().eff);
    const out = ['metal', 'rare', 'organics', 'electronics', 'chemicals', 'research', 'crypto'].filter((k) => y[k] > 0.001)
      .map((k) => `<span class="res-${k}">${DATA.resources[k].icon}${U.rate(k, y[k])}</span>`).join(' ');
    const eats = Object.entries(y.inputs).filter(([, v]) => v > 0).map(([k, v]) => `<span class="res-${k}">${DATA.resources[k].icon}${U.fmt1(v)}</span>`).join(' ');
    return { out: out || '<span class="muted">no output</span>', eats };
  },
  yieldText(p) {
    const y = Economy.planetYield(p, Economy.caps().eff);
    const parts = ['metal', 'rare', 'organics', 'electronics', 'chemicals', 'research', 'crypto'].filter((k) => y[k] > 0.001)
      .map((k) => `<span class="res-${k}">${DATA.resources[k].icon}${U.rate(k, y[k])}</span>`);
    const eats = Object.entries(y.inputs).filter(([, v]) => v > 0).map(([k, v]) => `${U.fmt1(v)}${DATA.resources[k].icon}`).join(' ');
    return (parts.join(' ') || '<span class="muted">no output</span>') + (eats ? ` <small class="muted">(refining eats ${eats})</small>` : '');
  },
  // Gathering ratings, e.g. "⬡●●○ ◇●○○ ❦●●●"
  ratingText(p) {
    return ['metal', 'rare', 'organics'].map((k) => {
      const r = Math.min(5, Economy.rating(p, k));
      return `<span class="res-${k}" title="${DATA.resources[k].name} rating ${r}">${DATA.resources[k].icon}${'●'.repeat(r)}${'○'.repeat(Math.max(0, 3 - r))}</span>`;
    }).join(' ');
  },
  // A building's effect in icons, built from its data: "+2 ⬡ × planet rating", "2 ⬡ + 0.5 ◇ → 2 ⍯", "+6 ⏻".
  // Buildings without a numeric effect keep their text, with resource names swapped for icons.
  bDesc(k) {
    const d = DATA.buildings[k];
    const ico = (r) => { const x = DATA.resources[r] || DATA.capacities[r]; return `<span class="res-${r}" title="${x.name}">${x.icon}</span>`; };
    const num = (v) => U.fmt1 ? U.fmt1(v) : v;
    if (d.gathers) return [d.gathers, d.also].filter(Boolean).map((r) => `+${num(DATA.gather[r].perLevel)} ${ico(r)}`).join(' / ') + ' <span class="muted">× planet rating</span>';
    if (d.refines) return Object.entries(d.refines.in).map(([r, v]) => `${num(v)} ${ico(r)}`).join(' + ') + ` → ${num(d.refines.amount)} ${ico(d.refines.out)}`;
    const gives = Object.entries(d.cap || {}).filter(([, v]) => v < 0);
    if (gives.length) return gives.map(([r, v]) => `+${-v} ${ico(r)}`).join(' ') + (d.solar ? ' <span class="muted">× starlight</span>' : '');
    let t = U.esc(d.desc);
    for (const [r, x] of [...Object.entries(DATA.resources), ...Object.entries(DATA.capacities)]) t = t.split(x.name).join(ico(r));
    return t;
  },
  // What a building draws per level (its "gives" are already in bDesc).
  capUses(cap) {
    const uses = Object.entries(cap || {}).filter(([, v]) => v > 0).map(([k, v]) => `<span class="res-${k}" title="${DATA.capacities[k].name}">${v}${DATA.capacities[k].icon}</span>`).join(' ');
    return uses ? `<span class="muted">uses</span> ${uses}` : '';
  },
  capText(cap, verb = true) {
    const part = (sign) => Object.entries(cap || {}).filter(([, v]) => v * sign > 0)
      .map(([k, v]) => `<span class="res-${k}" title="${DATA.capacities[k].name}">${Math.abs(v)}${DATA.capacities[k].icon}</span>`).join(' ');
    const gives = part(-1), uses = part(1);
    if (!verb) return [gives, uses].filter(Boolean).join(' ');
    return [gives && `<span class="muted">gives</span> ${gives}`, uses && `<span class="muted">uses</span> ${uses}`].filter(Boolean).join(' · ');
  },
  planetImg(s, p, size = 48) {
    // Sprites are drawn at their size class (dwarfs are small) on a fixed 32px frame.
    const px = DATA.planetSizes[p.size].sprite, scale = size / 32;
    return `<span class="planet-frame" style="width:${size}px;height:${size}px"><img class="px" src="${Sprites.planet(p, s.id + '-' + p.idx)}" width="${Math.round(px * scale)}" height="${Math.round(px * scale)}"></span>`;
  },
  habText(p, compact) {
    const h = DATA.habitability[p.hab];
    const pips = '●'.repeat(p.hab) + '○'.repeat(5 - p.hab);
    const pct = (m) => '×' + m;
    return `<span class="hab" style="color:${h.color}" title="Habitability ${p.hab}/5. Building costs ${pct(Colonies.habMult(p, 'surface'))} on the surface, ${pct(Colonies.habMult(p, 'orbit'))} in orbit.">${pips} ${h.name}</span>
      ${compact ? '' : `<span class="muted">· costs ${p.slots.surface ? pct(Colonies.habMult(p, 'surface')) + ' surface' : 'no surface'}, ${pct(Colonies.habMult(p, 'orbit'))} orbit</span>`}`;
  },
  bIcon(key, size = 24) {
    return `<img class="px bicon" src="${Sprites.building(key)}" width="${size}" height="${size}" alt="">`;
  },
  starImg(s, size = 64) {
    return `<span class="planet-frame star-frame" style="width:${size}px;height:${size}px"><img class="px" src="${Sprites.star(s.star, s.id)}" width="${size}" height="${size}" alt="${U.esc(DATA.starClasses[s.star].name)}"></span>`;
  },
  planetMods(p) {
    const icon = (k) => (DATA.capacities[k] || DATA.resources[k]).icon;
    return [this.ratingText(p), ...Object.entries(Planets.mult(p)).map(([k, v]) => `<span class="res-${k}">${icon(k)}×${v}</span>`)].join(' ');
  },

  // ---------- screens ----------
  screen_overview() {
    const net = Economy.net(), inc = Economy.income(), c = net.caps;
    const cols = Colonies.playerPlanets();
    const power = Ships.groupPower(Ships.all());
    const factionRow = (id) => {
      const f = DATA.factions[id], ai = G.ai[id];
      const known = G.systems.some((s) => s.owner === id && s.explored);
      const n = G.systems.filter((s) => s.owner === id).length;
      return `<div class="row"><span class="dot" style="background:${f.color}"></span><b style="color:${f.color}">${known ? f.name : 'Unknown signal'}</b>
        <span class="muted">${!ai.alive ? 'EXTINCT' : known ? `${n} known worlds` : 'not yet found'}</span></div>`;
    };
    const threats = G.threats.map((t) => `<div class="report bad"><b>⚠ ${U.esc(t.name)}</b> → ${U.esc(G.systems[t.target].name)} in ${t.eta} Cycle${t.eta > 1 ? 's' : ''}<br><small>${t.ships.length} ships · power ${Ships.groupPower(t.ships)}</small></div>`).join('');
    const away = G.fleets.filter((f) => f.mission).map((f) => `<div class="small"><b>${U.esc(f.name)}</b> <span class="muted">${U.esc(Missions.label(f.mission))}</span></div>`).join('');
    return `<div class="grid2">
      ${this.panel('The Last Covenant', `
        ${G.commander ? `<div class="cmdcard">${Commander.portrait(160)}<div class="cmd-info"><small class="cmd-k">Commander</small><b class="cmd-n">${U.esc(G.commander.name)}</b>
            <small class="muted">${State.diff().name} · Cycle ${G.cycle}</small>${this.btn('✎ Edit', 'cmdedit', '', false, 'small')}</div></div>`
          : `<div class="cmdcard none"><p class="small muted">The Covenant has no face yet.</p>${this.btn('Create your commander', 'cmdedit', '', false, 'small gold')}</div>`}
        <p class="flavor">The homeworld burned. The Covenant fled into the Shroud carrying ten thousand frozen souls, and now it has to find somewhere to survive.</p>
        <div class="stats">
          <div><small>Systems held</small><b>${Colonies.playerSystems().length}</b></div>
          <div><small>Planets settled</small><b>${cols.length}</b></div>
          <div><small>Fleets</small><b>${G.fleets.length}</b></div>
          <div><small>Ships</small><b>${Ships.all().length}</b></div>
          <div><small>Fleet power</small><b>${U.fmt(power)}</b></div>
          <div><small>Expeditions</small><b>${G.surveys.length + G.expeditions.length}</b></div>
          <div><small>Systems charted</small><b>${G.stats.explored}</b></div>
          <div><small>Battles won</small><b>${G.stats.battlesWon}</b></div>
          <div><small>Worlds taken</small><b>${G.stats.coloniesTaken}</b></div>
        </div>`)}
      ${this.panel('Per Cycle', `
        ${['metal', 'rare', 'organics'].map((k) => `<div class="kv"><span>${DATA.resources[k].name} <small class="muted">(gathered ${U.fmt1(inc[k])}${inc.inputs[k] ? `, refining uses ${U.fmt1(inc.inputs[k])}` : ''})</small></span><b class="res-${k}">${net[k] >= 0 ? '+' : ''}${U.fmt1(net[k])}</b></div>`).join('')}
        <div class="kv"><span>Electronics <small class="muted">(refined)</small></span><b class="res-electronics">+${U.fmt1(net.electronics)}</b></div>
        <div class="kv"><span>Chemicals <small class="muted">(refined)</small></span><b class="res-chemicals">+${U.fmt1(net.chemicals)}</b></div>
        <div class="kv"><span>Research <small class="muted">(Research Labs)</small></span><b class="res-research">+${U.fmt1(net.research)}</b></div>
        <div class="kv"><span>Crypto Shards <small class="muted">(Finance Districts)</small></span><b class="res-crypto">+${U.rate('crypto', net.crypto)}</b></div>
        ${net.upkeep ? `<div class="kv"><span>Fleet upkeep <small class="muted">(included above)</small></span><b class="neg">−${U.fmt1(net.upkeep)} ${DATA.resources.metal.icon} −${U.fmt1(net.upkeep * DATA.upkeep.chemShare)} ${DATA.resources.chemicals.icon}</b></div>` : ''}
        <h4>Capacities</h4>
        ${Object.entries(DATA.capacities).map(([k, d]) => `<div class="kv"><span class="res-${k}">${d.icon} ${d.name}</span><b>${U.fmt1(c[k].used)} / ${U.fmt1(c[k].cap)}</b></div>
          <div class="small muted">buildings ${U.fmt1(c[k].buildings)}</div>
          <div class="bar cap-${k} ${c[k].used > c[k].cap ? 'over' : ''}"><i style="width:${Math.min(100, c[k].used / Math.max(1, c[k].cap) * 100)}%"></i></div>`).join('')}
        ${c.eff < 1 ? `<p class="bad small">Over capacity. Rationing has cut all production to ${Math.round(c.eff * 100)}%.</p>` : `<p class="muted small">You cannot build past a capacity.</p>`}`)}
      ${this.panel('Construction', this.constructionList())}
      ${this.panel('Buildings', this.buildingSummary())}
      ${this.panel('Xenos', ['chorus', 'remnant'].map(factionRow).join('') + `<p class="muted small">Destroy every alien world to win. Lose all your colonies and the Covenant ends.</p>`)}
      ${this.panel('Threats & Missions', (threats || (G.raidsOpen ? '<p class="muted small">No raids detected.</p>' : (AI.raids().graceColonies ? `<p class="muted small">The xenos have not noticed you yet. Raids begin once you have founded ${AI.raids().graceColonies} colonies besides your capital (${Math.min(AI.foundedColonies(), AI.raids().graceColonies)}/${AI.raids().graceColonies}).</p>` : `<p class="muted small bad">No grace period on ${State.diff().name}: raids can come from Cycle ${AI.raids().fromCycle || 1}.</p>`))) + (away || '<p class="muted small">All fleets are home.</p>'), 'threats')}
      ${this.panel('Battle Reports', this.reportList(5))}
    </div>`;
  },

  // The end: every colony is lost. Shows what the Covenant achieved and offers a new start.
  screen_gameover() {
    const st = G.stats, n = (v) => `<b>${U.fmt(v)}</b>`;
    const best = G.reports.filter((r) => r.won).length;
    return `<div class="gameover">
      <div class="go-skull">☠</div>
      <h1>The Covenant Ends</h1>
      <p class="flavor">The last colony falls. The frozen souls in the Ark-holds will never wake.<br>Something in the dark sings over the ruins.</p>
      <div class="stats go-stats">
        <div><small>Difficulty</small><b>${State.diff().name}${State.diff().level != null ? ` <small title="How far Adaptive has hardened toward Commander">${Math.round(State.diff().level * 100)} %</small>` : ''}</b></div>
        <div><small>Cycles endured</small>${n(G.cycle)}</div>
        <div><small>Systems charted</small>${n(st.explored)}</div>
        <div><small>Worlds taken</small>${n(st.coloniesTaken)}</div>
        <div><small>Battles won</small>${n(st.battlesWon)}</div>
        <div><small>Battles lost</small>${n(st.battlesLost)}</div>
        <div><small>Ships still flying</small>${n(Ships.all().length)}</div>
      </div>
      <p>The void is wide, and there are other galaxies. Wake a new Ark and try again.</p>
      <div class="btnrow go-btns">${this.btn('☩ Begin anew', 'newgame-confirm', '', false, 'gold big')}${this.btn('Look at the ruins', 'screen', 'map')}</div>
      <p class="small muted">Starting anew replaces this save. The tutorial opens again; you can skip it.</p>
    </div>`;
  },

  // Open the selected system on the Solar System screen.
  openSystem() {
    this.selPlanet = null;
    this.screen = 'system';
    this.render();
  },

  // Phone-width layout (matches the 820 px breakpoint in style.css).
  narrow() { return window.matchMedia('(max-width: 820px)').matches; },

  // The star map fills the screen; the selected system's panel (missions, planets) sits beside it.
  screen_map() {
    const s = this.selSys != null ? G.systems[this.selSys] : null;
    const hint = this.narrow()
      ? 'Drag to pan, pinch to zoom, tap a system to select it. Double-tap opens its solar system.'
      : 'Drag to pan, scroll or pinch to zoom. Hover a system for a summary, click to select it, double-click to open its solar system. The galaxy grows as you explore.';
    const open = s && s.explored ? `<div class="btnrow side-top">${this.btn('◉ Open solar system', 'opensys', '', false, 'gold')}</div>` : '';
    return `<div class="mapscreen fitscreen">
      <div class="mapcol">
        <div class="mapbox"><canvas id="mapcanvas"></canvas>
          <div class="mapctl">
            <button class="btn" data-act="mapzoom" data-a="1.4" title="Zoom in">+</button>
            <button class="btn" data-act="mapzoom" data-a="0.714" title="Zoom out">−</button>
            <button class="btn" data-act="maphome" title="Centre on the home system">⌂</button>
            ${s ? `<button class="btn" data-act="mapcenter" title="Centre on ${U.esc(s.name)}">◎</button>` : ''}
          </div>
          <div id="maphover" class="maphover"></div></div>
        <div class="maphint">${hint}</div>
      </div>
      <aside class="side">${open}${this.systemPanel()}</aside>
    </div>`;
  },

  // The selected system up close: star and planets, with the same panel beside it.
  screen_system() {
    let s = this.selSys != null ? G.systems[this.selSys] : null;
    if (!s) { this.selSys = G.homeId; s = G.systems[G.homeId]; }
    const back = this.btn('✦ Star Map', 'mapsys', s.id);
    if (!s.explored) {
      return `<div class="sysscreen fitscreen"><div class="mapcol"><h3 class="sysmap-title">? ${U.esc(s.name)} ${back}</h3>
          <p class="flavor">Uncharted. Send a survey probe to see its star and planets.</p></div>
        <aside class="side">${this.systemPanel()}</aside></div>`;
    }
    return `<div class="sysscreen fitscreen">
      <div class="mapcol">
        <div class="sysmap-title"><h3>◉ ${U.esc(s.name)}</h3>${back}</div>
        <div class="sysbox"><canvas id="syscanvas" width="${SystemMap.W}" height="${SystemMap.H}"></canvas></div>
        <div class="maphint">Click a planet to inspect it. Hot worlds orbit close to the star, frozen ones far out.</div>
      </div>
      <aside class="side">${this.systemPanel()}</aside>
    </div>`;
  },

  // Hover card over the star map.
  mapHover(cv, ev) {
    const s = StarMap.hit(cv, ev);
    const box = cv.parentElement.getBoundingClientRect();
    this.hover = s ? { id: s.id, x: ev.clientX - box.left, y: ev.clientY - box.top } : null;
    cv.style.cursor = s ? 'pointer' : 'crosshair';
    this.showHover();
  },
  showHover() {
    const el = this.$('maphover');
    if (!el) return;
    if (!this.hover) { el.classList.remove('show'); return; }
    const s = G.systems[this.hover.id];
    if (el.dataset.sys !== String(s.id) || !el.classList.contains('show')) { el.innerHTML = this.hoverCard(s); el.dataset.sys = s.id; }
    el.classList.add('show');
    const W = el.parentElement.clientWidth, H = el.parentElement.clientHeight;
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = this.hover.x + 18, y = this.hover.y + 18;
    if (x + w > W) x = this.hover.x - w - 18;
    if (y + h > H) y = Math.max(0, H - h);
    el.style.left = Math.max(0, x) + 'px';
    el.style.top = y + 'px';
  },
  // A system's Planetary Defenses (v0.110): levels and what they field, for the system panel and the map hover card.
  defenseNote(s, compact = false) {
    const d = s.owner && Ships.defenseStats(s);
    if (!d) return '';
    const stats = `${d.shield} shields · ${d.hull} hull${d.battery ? ` · ▲ Battery ≈${d.battery}` : ''}${d.lance ? ` · ◆ Lance ≈${d.lance}` : ''}`;
    if (compact) return `<div class="small" style="color:${s.owner === 'player' ? '#d8c690' : '#e08a70'}">⛨ Defenses: ▲ Bastion ${d.bastion} · ◆ Platform ${d.platform}</div><div class="small muted">${stats}</div>`;
    return `<div class="tnote" title="Planetary Defenses fight as one Medium card (speed 3) in every battle in this system: Bastions give it hull and a physical Bastion Battery, Defense Platforms shields and an energy Orbital Lance; every level makes both stronger.${s.owner === 'player' ? ' The capital always counts one level of each, and Martyr Walls research makes them stronger.' : ' Alien defenses grow stronger as the Cycles pass.'}">⛨ <b>Planetary Defenses</b>: ▲ Bastion ${d.bastion} · ◆ Platform ${d.platform}<br><small class="muted">${stats}</small></div>`;
  },
  hoverCard(s) {
    const g = Missions.guard(s), th = G.threats.filter((t) => t.target === s.id), mine = G.fleets.filter((f) => f.mission && f.mission.target === s.id);
    const fleetLine = (g && s.explored ? `<div class="small" style="color:${this.factionColor(g.owner)}">${U.esc(g.name)}: ${g.ships.length} ship${g.ships.length > 1 ? 's' : ''} · power ${Ships.groupPower(g.ships)}</div>` : '')
      + th.map((t) => `<div class="small bad">⚠ ${U.esc(t.name)} arrives in ${t.eta}</div>`).join('')
      + mine.map((f) => `<div class="small res-power">➤ ${U.esc(f.name)} · ${U.esc(Missions.label(f.mission))}</div>`).join('');
    if (!s.explored) return `<h4>? ${U.esc(s.name)}</h4><p class="muted small">Uncharted. Send a survey probe.</p>${fleetLine}`;
    const st = DATA.starClasses[s.star], owner = s.owner ? DATA.factions[s.owner] : null;
    return `<div class="sys-head">${this.starImg(s, 36)}<div><h4>${U.esc(s.name)}</h4><small style="color:${st.color}">${st.name}</small></div></div>
      <div class="small" style="color:${owner ? owner.color : '#8a8070'}">${owner ? owner.name : 'Unclaimed'}</div>
      ${s.planets.map((p) => `<div class="hp-row">${this.planetImg(s, p, 20)}<span>${U.esc(Colonies.planetName(s, p))}</span>${p.colony ? '<span class="lvl">⌂</span>' : ''}<span class="hab-pips" style="color:${DATA.habitability[p.hab].color}">${'●'.repeat(p.hab)}${'○'.repeat(5 - p.hab)}</span></div>`).join('')}
      ${this.defenseNote(s, true)}${fleetLine}`;
  },

  systemPanel() {
    const s = this.selSys != null ? G.systems[this.selSys] : null;
    if (!s) return this.panel('No system selected', '<p class="muted">Select a star on the map.</p>');
    if (!s.explored) {
      return this.panel('Uncharted', `<p class="flavor">The augurs see only static. Send a survey probe.</p>` + this.missionPanel(s));
    }
    const owner = s.owner ? DATA.factions[s.owner] : null;
    const hostile = !!Missions.guard(s);
    const st = DATA.starClasses[s.star];
    let body = `<div class="sys-head">${this.starImg(s, 64)}<div><h3>${U.esc(s.name)}</h3><b style="color:${st.color}">${st.name}</b></div></div>
      <div class="small muted">${st.desc} Starlight ×${st.solar} Power${st.habMod ? ', habitability ' + st.habMod : ''}${st.mult ? ', ' + Object.entries(st.mult).map(([k, v]) => (DATA.capacities[k] || DATA.resources[k]).name + ' ×' + v).join(', ') : ''}.</div>
      <div style="color:${owner ? owner.color : '#8a8070'}">${owner ? owner.name : 'Unclaimed'}</div>
      ${this.missionPanel(s)}
      ${this.defenseNote(s)}
      ${Trade.at(s.id) ? `<div class="tnote">⚖ <b>${U.esc(Trade.title(Trade.at(s.id)))}</b> ${this.btn('Trade', 'gotrade', Trade.at(s.id).id, false, 'small gold')}</div>` : ''}
      <h4>Planets</h4>`;
    body += s.planets.map((p) => {
      let act = '';
      if (!p.colony && !hostile) {
        if (s.owner === 'player') { const sc = Colonies.settleCost(p, s.id); act = this.btn(`Settle ${U.costText(sc)}`, 'settle', s.id + ':' + p.idx, !Colonies.canAfford(sc), 'small'); }
        else if (!s.owner) {
          const exp = G.expeditions.find((m) => m.target === s.id && m.planet === p.idx);
          const why = Missions.colonizeBlocker(s.id, p.idx);
          act = exp ? `<span class="small good">➤ Colonists arrive in ${exp.eta}</span>`
            : this.btn(`Send colonists <small>${U.costText(Missions.colonizeCost(p, s.id))}</small>`, 'colonize', `${s.id}:${p.idx}`, !!why, 'small gold') + (why && why !== 'Not enough resources' && why !== 'Colonists are on their way' ? ` <small class="muted">${why}</small>` : '');
        }
      }
      return `<div class="planet-row ${p.colony ? 'settled' : ''} ${this.selPlanet === p.idx ? 'sel' : ''}" data-act="selplanet" data-a="${p.idx}">${this.planetImg(s, p, 40)}
        <div><b>${U.esc(Colonies.planetName(s, p))}</b> <span class="muted small">${Planets.label(p)}</span>${Trade.at(s.id) && Trade.at(s.id).planet === p.idx ? ` <span class="tmark" title="${U.esc(Trade.title(Trade.at(s.id)))}">⚖ ${U.esc(DATA.trade.kinds[Trade.at(s.id).kind].name)}</span>` : ''}
        <div class="small">${this.habText(p, true)}</div>
        <div class="small muted">${this.planetMods(p)} · surface ${p.slots.surface} · orbit ${p.slots.orbit}</div>
        ${p.colony ? `<div class="small" style="color:${owner.color}">${s.owner === 'player' ? this.yieldText(p) : 'Colony'}</div>` : ''}
        ${act ? `<div class="btnrow">${act}</div>` : ''}</div></div>`;
    }).join('');
    if (s.owner === 'player') {
      const yard = s.planets.find((p) => p.colony && p.colony.orbit.shipyard > 0);
      body += `<div class="btnrow">${this.btn('Manage colonies', 'gocolony', s.id)}${yard ? this.btn('Hangar', 'goyard') : ''}</div>`;
    }
    return this.panel('System', body);
  },

  mapClick(cv, ev) {
    const s = StarMap.hit(cv, ev);
    // The canvas is redrawn on every click, so double-clicks are detected by hand.
    const now = Date.now(), dbl = s && this.lastClick && this.lastClick.id === s.id && now - this.lastClick.t < 450;
    this.lastClick = s ? { id: s.id, t: now } : null;
    if (!s) return;
    Sfx.play('blip', { rate: 0.96 + Math.random() * 0.08 });
    this.selSys = s.id;
    if (dbl) { this.openSystem(); return; }
    this.render();
  },

  screen_colonies() {
    const systems = Colonies.playerSystems().slice().sort((a, b) => (b.id === G.homeId) - (a.id === G.homeId)); // home first
    if (!systems.length) return this.panel('No colonies', '<p>The Covenant has no worlds left.</p>');
    const total = systems.reduce((n, x) => n + x.planets.filter((p) => p.colony).length, 0);
    const jump = systems.length > 1 ? `<div class="btnrow">${systems.map((x) => this.btn(`${U.esc(x.name)} <small>${x.planets.filter((p) => p.colony).length}/${x.planets.length}</small>`, 'colsys', x.id, false, 'small')).join('')}</div>` : '';
    return `<p class="muted small">${total} ${total === 1 ? 'colony' : 'colonies'} in ${systems.length} ${systems.length === 1 ? 'system' : 'systems'}. Click a colony to open its buildings.</p>` + jump +
      systems.map((x) => this.colonySystem(x)).join('');
  },

  // One system on the Colonies screen: a header line, then a compact row per planet (click to expand).
  colonySystem(s) {
    const colRow = (p) => {
      const ref = Colonies.ref(s, p);
      const capital = s.id === G.homeId && p.idx === (G.homePlanet || 0);
      const chips = ['surface', 'orbit'].flatMap((L) => Object.entries(p.colony[L]).filter(([, v]) => v > 0)
        .map(([k, v]) => `<span class="bchip" title="${U.esc(DATA.buildings[k].name)} Lv ${v} (${DATA.layers[L].toLowerCase()})">${this.bIcon(k, 20)}<b>${v}</b></span>`)).join('');
      // slot meters: used / total per layer, as a short bar
      const meter = (L) => { const max = Colonies.slots(p, L), used = Colonies.slotsUsed(p, L);
        return max ? `<div class="cmeter" title="${DATA.layers[L]}: ${used} of ${max} slots used"><span>${DATA.layers[L]}</span><b class="${used >= max ? 'full' : ''}">${used}/${max}</b><i><u style="width:${used / max * 100}%"></u></i></div>`
          : `<div class="cmeter none"><span>${DATA.layers[L]}</span><b class="muted">—</b></div>`; };
      const y = this.yieldParts(p);
      return `<div class="crow clink" data-act="colopen" data-a="${ref}" title="Open its buildings"><div class="chead">
          ${this.planetImg(s, p, 44)}
          <div class="ctitle"><b>${U.esc(Colonies.planetName(s, p))}</b>${capital ? ' <span class="lvl">Capital</span>' : ''}<br><small class="muted">${Planets.label(p)}</small></div>
          <div class="cmeters">${meter('surface')}${meter('orbit')}</div>
          <span class="cgo">Buildings ▸</span></div>
        <div class="cinfo">
          <span class="ck">Habitability</span><span>${this.habText(p, true)}</span>
          <span class="ck">Produces</span><span class="cyield">${y.out}</span>
          ${y.eats ? `<span class="ck">Refining uses</span><span class="cyield">${y.eats}</span>` : ''}
          <span class="ck">Buildings</span><span class="chips">${chips || '<small class="muted">none yet</small>'}</span>
        </div></div>`;
    };
    const free = s.planets.filter((p) => !p.colony);
    const freeRow = (p) => `<div class="crow unsettled"><div class="chead">${this.planetImg(s, p, 44)}
        <div class="ctitle"><b>${U.esc(Colonies.planetName(s, p))}</b><br><small class="muted">${Planets.label(p)} · surface ${p.slots.surface} · orbit ${p.slots.orbit} slots</small></div>
        <div class="csettle">${this.btn(`Settle <small>${U.costText(Colonies.settleCost(p, s.id))}</small>`, 'settle', s.id + ':' + p.idx, !Colonies.canAfford(Colonies.settleCost(p, s.id)), 'small')}</div></div>
        <div class="cinfo"><span class="ck">Habitability</span><span>${this.habText(p, true)}</span><span class="ck">Resources</span><span>${this.planetMods(p)}</span></div></div>`;
    const st = DATA.starClasses[s.star];
    return `<div class="panel csys" id="csys-${s.id}"><div class="star-line">${this.starImg(s, 32)}<h3>${U.esc(s.name)}</h3>
        <span class="small" style="color:${st.color}">${st.name}</span> <span class="muted small">· starlight ×${st.solar} Power</span></div>
      ${this.projectSection(s)}
      ${s.planets.filter((p) => p.colony).map(colRow).join('')}
      ${free.length ? `<details data-key="free-${s.id}"><summary class="small">Unsettled planets here (${free.length})</summary>${free.map(freeRow).join('')}</details>` : ''}</div>`;
  },

  // System projects of one system (DATA.systemProjects): built for the whole system, one slot per system.
  projectSection(s) {
    const used = Colonies.projectSlotsUsed(s), st = DATA.starClasses[s.star];
    const row = (key) => {
      const d = DATA.systemProjects[key], built = (s.projects || {})[key], c = (s.projectBuild || []).find((x) => x.key === key);
      const pw = Colonies.projectPower(s, key), why = Colonies.projectBlocker(s, key);
      const head = `${this.bIcon(key, 28)}<div class="grow"><b>${d.name}</b> <span class="res-power">${DATA.capacities.power.icon} +${U.fmt1(pw)} Power</span>
        <br><small class="muted">${d.desc}</small><br><small class="muted">Here: ${st.name}, starlight ×${st.solar}.</small></div>`;
      if (built) return `<div class="bld proj done-proj">${head}<div class="right"><span class="lvl">Online</span></div></div>`;
      if (c) return `<div class="bld proj building">${head}<div class="right"><small>${c.eta} Cycle${c.eta > 1 ? 's' : ''} left</small><div class="bar build-bar"><i style="width:${(c.total - c.eta) / c.total * 100}%"></i></div><small class="muted">site draws ${this.capText(DATA.construction.cap, false)}</small></div></div>`;
      if (used >= DATA.systemSlots) return '';
      return `<div class="bld proj new">${head}<div class="right">${U.costText(Colonies.projectCost(key))}<br><small class="muted">${d.cycles} Cycles</small><br>${why && why !== 'Not enough resources' ? `<small class="bad">${why}</small><br>` : ''}${!why || why === 'Not enough resources' ? this.rationTag(Colonies.projectEffect(s)) : ''}${this.btn('Build', 'project', `${s.id}:${key}`, !!why)}</div></div>`;
    };
    const rows = Object.keys(DATA.systemProjects).map(row).join('');
    return `<div class="projects"><h4>System projects <span class="muted">${used}/${DATA.systemSlots} slot${DATA.systemSlots > 1 ? 's' : ''}</span></h4>
      ${used ? rows : `<details data-key="proj-${s.id}"><summary class="small">Megastructures for the whole system (${Object.keys(DATA.systemProjects).length})</summary>${rows}</details>`}</div>`;
  },

  // Warning under a Build button when it would push a capacity over its cap (fx from Colonies.buildEffect).
  rationTag(fx) {
    if (!fx) return '';
    const pc = (e) => Math.round(e * 100) + ' %';
    const worst = Math.min(fx.during, fx.after);
    const txt = fx.after < fx.now - 1e-9 ? `⚠ rations production to ${pc(fx.after)}${fx.during < fx.after - 1e-9 ? ` (${pc(fx.during)} while building)` : ''}` : `⚠ rations to ${pc(fx.during)} while building`;
    return `<small class="ration" title="Production now ${pc(fx.now)}. Over a capacity cap, all production is rationed until you add capacity.">${txt}</small><br>`;
  },

  // One colony's buildings, on the Buildings screen (opened by clicking a colony): a header with the planet, its slots
  // and facts, then one panel per layer with rows like the empire-wide list (icon · name and effect · cost · buttons).
  colonyBuildings(s, p) {
    const ref = Colonies.ref(s, p), all = Colonies.playerPlanets(), at = all.findIndex((x) => x.s === s && x.p === p);
    const step = (d) => { const x = all[(at + d + all.length) % all.length]; return Colonies.ref(x.s, x.p); };
    const capital = s.id === G.homeId && p.idx === (G.homePlanet || 0);
    const y = this.yieldParts(p);
    const meter = (L) => { const max = Colonies.slots(p, L), used = Colonies.slotsUsed(p, L);
      return max ? `<div class="cmeter" title="${DATA.layers[L]}: ${used} of ${max} slots used"><span>${DATA.layers[L]}</span><b class="${used >= max ? 'full' : ''}">${used}/${max}</b><i><u style="width:${used / max * 100}%"></u></i></div>`
        : `<div class="cmeter none"><span>${DATA.layers[L]}</span><b class="muted">—</b></div>`; };
    const head = `<div class="cvhead">${this.planetImg(s, p, 64)}
        <div class="ctitle"><b>${U.esc(Colonies.planetName(s, p))}</b>${capital ? ' <span class="lvl">Capital</span>' : ''}<br><small class="muted">${Planets.label(p)} · ${U.esc(s.name)} system</small></div>
        <div class="cmeters">${meter('surface')}${meter('orbit')}</div></div>
      <div class="cinfo cfacts">
        <span class="ck">Habitability</span><span>${this.habText(p, true)}</span>
        <span class="ck">Produces</span><span class="cyield">${y.out}</span>
        ${y.eats ? `<span class="ck">Refining uses</span><span class="cyield">${y.eats}</span>` : ''}
        <span class="ck">Resources</span><span>${this.planetMods(p)} <small class="muted">· ${Planets.factors(p)}</small></span>
        <span class="ck">Building costs</span><span>${p.slots.surface ? `×${Colonies.habMult(p, 'surface')} on the surface, ` : 'no surface, '}×${Colonies.habMult(p, 'orbit')} in orbit</span>
        <span class="ck">Capacity here</span><span>${Object.entries(Economy.planetCaps(p)).map(([k, v]) => `<span class="res-${k}">${DATA.capacities[k].icon} ${U.fmt1(v.use)}/${U.fmt1(v.give)}</span>`).join(' · ')} <small class="muted">used / provided</small></span>
      </div>`;
    const nav = `<div class="btnrow cvnav">${this.btn('◂ Colonies', 'colback', ref, false, 'small')}${this.btn('All buildings', 'screen', 'buildings', false, 'small')}
      ${all.length > 1 ? `<span class="cvstep">${this.btn('◂ Previous', 'colopen', step(-1), false, 'small')}<small class="muted">${at + 1} / ${all.length}</small>${this.btn('Next ▸', 'colopen', step(1), false, 'small')}</span>` : ''}</div>`;
    const layer = (L) => {
      const used = Colonies.slotsUsed(p, L), max = Colonies.slots(p, L);
      const title = `${DATA.layers[L]} <span class="${max && used >= max ? 'bad' : 'muted'}">${max ? `${used}/${max} slots` : 'none'}</span>`;
      if (!max) return this.panel(title, `<p class="muted small">${p.comp === 'gas' ? 'Nothing stands on a gas giant. Build in orbit.' : 'Extremely hazardous. Nothing can be built on the surface. Build in orbit.'}</p>`);
      const keys = Object.keys(DATA.buildings).filter((k) => DATA.buildings[k].layers.includes(L));
      const site = (k) => Colonies.constructing(p, L, k);
      const built = keys.filter((k) => p.colony[L][k] > 0 || site(k)), avail = keys.filter((k) => !(p.colony[L][k] > 0) && !site(k));
      const row = (k) => {
        const b = DATA.buildings[k], lvl = p.colony[L][k] || 0, c = site(k);
        const cost = Colonies.buildCost(p, L, k), why = Colonies.blocker(p, L, k);
        const info = `${this.bIcon(k, 24)}<div class="grow"><b>${U.esc(b.name)}</b> ${lvl ? `<span class="lvl">Lv ${lvl}</span>` : '<small class="muted">new</small>'}
          <div class="bsub"><small title="${U.esc(b.desc)}">${this.bDesc(k)}</small>${this.capUses(b.cap) ? ` <small class="muted">· ${this.capUses(b.cap)}</small>` : ''}</div></div>`;
        if (c) return `<div class="bldrow building"><div class="bhead static">${info}
          <div class="cv-side"><small class="res-power">⚒ ${lvl ? `→ Lv ${lvl + 1}` : 'under construction'} · ${c.eta} Cycle${c.eta > 1 ? 's' : ''} left</small><div class="bar build-bar"><i style="width:${(c.total - c.eta) / c.total * 100}%"></i></div></div>
          <div class="cv-btns"></div></div></div>`;
        const notes = `${why && why !== 'Not enough resources' ? `<small class="bad">${why}</small>` : ''}${!why || why === 'Not enough resources' ? this.rationTag(Colonies.buildEffect(p, L, k)).replace(/<br>$/, '') : ''}`;
        return `<div class="bldrow ${lvl ? '' : 'new'}"><div class="bhead static">${info}
          <div class="cv-side"><span class="cb-cost">${U.costText(cost)}${this.levelTag(lvl + 1)}</span>${notes ? `<br>${notes}` : ''}</div>
          <div class="cv-btns">${this.btn(lvl ? 'Upgrade' : 'Build', 'build', `${s.id}:${p.idx}:${L}:${k}`, !!why, 'small' + (lvl ? '' : ' gold'))}${lvl ? this.demolishBtn(`${s.id}:${p.idx}:${L}:${k}`) : '<span></span>'}</div></div></div>`;
      };
      return this.panel(title, (built.length ? built.map(row).join('') : '<p class="muted small">Nothing built here yet.</p>')
        + (used < max ? `<details class="cvnew" data-key="${ref}:${L}" ${built.length ? '' : 'open'}><summary>Construct new (${avail.length})</summary>${avail.map(row).join('')}</details>` : ''));
    };
    return nav + this.panel('Colony', head) + this.constructionPanel(ref) + `<div class="cvlayers">${layer('surface')}${layer('orbit')}</div>`;
  },

  // Small button that asks before tearing a building down (a = "sysId:planetIdx:layer:key").
  demolishBtn(a) {
    return `<button class="btn small danger demolish" data-act="demolish" data-a="${a}" title="Demolish: get back ${Math.round(DATA.demolishRefund * 100)} % of everything invested">✕</button>`;
  },

  // Every construction site in the empire, soonest first.
  constructionList() {
    const sites = [];
    for (const { s, p } of Colonies.playerPlanets()) for (const c of p.colony.build || []) sites.push({ s, p, c });
    const proj = [];
    for (const s of Colonies.playerSystems()) for (const c of s.projectBuild || []) proj.push({ s, c });
    const projHtml = proj.map(({ s, c }) => `<div class="kv"><span>${this.bIcon(c.key, 20)} ${U.esc(DATA.systemProjects[c.key].name)} <small class="muted">${U.esc(s.name)} · system project</small></span><span>${c.eta} Cycle${c.eta > 1 ? 's' : ''}</span></div>`).join('');
    if (!sites.length && proj.length) return projHtml + `<p class="muted small">Each site draws ${this.capText(DATA.construction.cap, false)} until it is done.</p>`;
    if (!sites.length) return `<p class="muted small">Nothing under construction. Every build or upgrade takes ${DATA.construction.cycles} Cycles, and each site draws ${this.capText(DATA.construction.cap, false)} meanwhile.</p>`;
    return projHtml + sites.sort((a, b) => a.c.eta - b.c.eta).map(({ s, p, c }) => `<div class="kv"><span>${this.bIcon(c.key, 20)} ${U.esc(DATA.buildings[c.key].name)} <small class="muted">${U.esc(Colonies.planetName(s, p))} · ${DATA.layers[c.layer].toLowerCase()}</small></span><b class="res-power">⚒ ${c.eta}</b></div>`).join('')
      + `<p class="muted small">Each site draws ${this.capText(DATA.construction.cap, false)} until it is done.</p>`;
  },

  // "In construction" on the Buildings screen: every site (or one colony's), soonest first, with its progress.
  // only: "sysId:planetIdx" to show one colony's sites.
  constructionPanel(only) {
    const rows = [];
    for (const { s, p } of Colonies.playerPlanets()) {
      const ref = Colonies.ref(s, p);
      if (only && ref !== only) continue;
      for (const c of p.colony.build || []) {
        const lvl = p.colony[c.layer][c.key] || 0;
        rows.push({ eta: c.eta, html: `<div class="cline"><span class="cl-what">${this.bIcon(c.key, 24)}<span><b>${U.esc(DATA.buildings[c.key].name)}</b> <span class="res-power">${lvl ? `Lv ${lvl} → ${lvl + 1}` : 'new'}</span><br>
          <small class="muted">${U.esc(Colonies.planetName(s, p))} · ${DATA.layers[c.layer].toLowerCase()}</small></span></span>
          <span class="cl-bar"><span class="bar build-bar"><i style="width:${(c.total - c.eta) / c.total * 100}%"></i></span><small>${c.eta} Cycle${c.eta > 1 ? 's' : ''} left</small></span>
          <span class="cl-btn">${only ? '' : this.btn('Open', 'colopen', ref, false, 'small')}</span></div>` });
      }
    }
    if (!only) for (const s of Colonies.playerSystems()) for (const c of s.projectBuild || []) {
      rows.push({ eta: c.eta, html: `<div class="cline"><span class="cl-what">${this.bIcon(c.key, 24)}<span><b>${U.esc(DATA.systemProjects[c.key].name)}</b> <span class="res-power">system project</span><br><small class="muted">${U.esc(s.name)}</small></span></span>
        <span class="cl-bar"><span class="bar build-bar"><i style="width:${(c.total - c.eta) / c.total * 100}%"></i></span><small>${c.eta} Cycle${c.eta > 1 ? 's' : ''} left</small></span>
        <span class="cl-btn">${this.btn('Open', 'gocolony', s.id, false, 'small')}</span></div>` });
    }
    if (only && !rows.length) return '';
    const body = rows.length ? rows.sort((a, b) => a.eta - b.eta).map((r) => r.html).join('') + `<p class="muted small">Each site draws ${this.capText(DATA.construction.cap, false)} until it is done.</p>`
      : `<p class="muted small">Nothing under construction. Every build or upgrade takes ${DATA.construction.cycles} Cycles, and each site draws ${this.capText(DATA.construction.cap, false)} meanwhile.</p>`;
    return this.panel(`⚒ In construction <span class="muted">${rows.length}</span>`, body, 'cpanel');
  },

  // Overview: every building type you own, with its total level; click to see where they are.
  buildingSummary() {
    const rows = Object.keys(DATA.buildings).map((k) => ({ k, h: Colonies.holdings(k) })).filter((x) => x.h.levels);
    if (!rows.length) return '<p class="muted">No buildings yet.</p>';
    return `<div class="bsum">${rows.map(({ k, h }) => `<button class="bsum-item" data-act="bshow" data-a="${k}">${this.bIcon(k, 24)}
      <span class="bsum-txt"><b>${U.esc(DATA.buildings[k].name)}</b><span>Lv ${h.levels} · ${h.list.length} ${h.list.length === 1 ? 'colony' : 'colonies'}</span></span></button>`).join('')}</div>
      <p class="muted small">Click a building to see which colonies it is on.</p>`;
  },

  // The empire-wide building list: build anywhere from here, by hand or with Auto.
  screen_buildings() {
    if (this.bColony) { // one colony's buildings (clicked on the Colonies screen)
      const [sid, pi] = this.bColony.split(':').map(Number), s = G.systems[sid], p = s && s.planets[pi];
      if (p && p.colony && s.owner === 'player') return this.colonyBuildings(s, p);
      this.bColony = null;
    }
    const keys = Object.keys(DATA.buildings);
    const groups = [...new Set(keys.map((k) => Colonies.group(k)))];
    const where = (x) => `${U.esc(Colonies.planetName(x.s, x.p))} <span class="muted">${DATA.layers[x.layer].toLowerCase()}</span>`;
    const row = (k) => {
      const d = DATA.buildings[k], h = Colonies.holdings(k), open = this.bOpen === k;
      const best = Colonies.best(k);
      const autoBtn = !Research.econAI()
        ? `<button class="btn small bauto" disabled title="Locked: research the Economy AI (Research) to build automatically.">Auto <small>needs Economy AI</small></button>`
        : best
        ? `<button class="btn gold small bauto" data-act="bauto" data-a="${k}" ${best.why ? 'disabled' : ''} title="${best.lvl ? 'Upgrade' : 'Build'} at ${U.esc(Colonies.planetName(best.s, best.p))}${best.layer === 'orbit' ? ' (orbit)' : ''}${best.why ? ': ' + U.esc(best.why) : ''}">Auto <small>${U.costText(best.cost)}</small></button>`
        : `<button class="btn small bauto" disabled title="No colony has room">Auto <small>no room</small></button>`;
      let detail = '';
      if (open) {
        const spots = Colonies.placements(k);
        // every line: where (left) · cost or level (middle) · buttons of one size (right)
        const line = (cls, left, mid, btns) => `<div class="bline ${cls}"><div class="bl-where">${left}</div><div class="bl-mid">${mid}</div><div class="bl-btns">${btns}</div></div>`;
        detail = `<div class="bdetail">
          <h4>On ${h.list.length} ${h.list.length === 1 ? 'colony' : 'colonies'}</h4>
          ${h.list.length ? h.list.map((x) => line('', where(x), `<b class="lvl">Lv ${x.lvl}</b>${Colonies.constructing(x.p, x.layer, k) ? ' <small class="res-power">⚒ upgrading</small>' : ''}`,
            this.btn('Open', 'gocolony', x.ref, false, 'small bb') + (Colonies.constructing(x.p, x.layer, k) ? '<span class="bb bb-gap"></span>' : this.demolishBtn(`${x.ref}:${x.layer}:${k}`).replace('btn small danger demolish', 'btn small danger demolish bb')))).join('')
            : '<p class="muted small">None yet.</p>'}
          <h4>Build at</h4>
          ${spots.length ? spots.map((x) => line(x === best ? 'best' : '',
              `${where(x)} <small class="muted">${x.lvl ? `Lv ${x.lvl} → ${x.lvl + 1}` : 'new slot'}${d.gathers || Object.values(d.cap || {}).some((v) => v < 0) ? ` · output ×${U.fmt1(x.value)}` : ''}</small>${x === best ? ' <small class="res-power">★ Auto pick</small>' : ''}`,
              `${U.costText(x.cost)}${this.levelTag(x.lvl + 1)}${x.why && x.why !== 'Not enough resources' ? ` <small class="bad">${x.why}</small>` : ''}`,
              this.btn(x.lvl ? 'Upgrade' : 'Build', 'bplace', `${x.ref}:${x.layer}:${k}`, !!x.why, 'small bb bb-wide'))).join('')
            : `<p class="muted small">No colony has a free ${d.layers.join(' or ')} slot${d.gathers ? ' on a planet with this resource' : ''}. Settle more planets.</p>`}
        </div>`;
      }
      return `<div class="bldrow ${open ? 'open' : ''}">
        <div class="bhead" data-act="bopen" data-a="${k}" title="${U.esc(d.desc)}">
          ${this.bIcon(k, 24)}
          <div class="grow"><b>${U.esc(d.name)}</b> ${h.levels ? `<span class="lvl">Lv ${h.levels}</span><small class="muted"> on ${h.list.length}</small>` : '<small class="muted">none</small>'}
            <div class="bsub"><small>${this.bDesc(k)}</small> <small class="muted">· ${d.layers.map((l) => DATA.layers[l]).join('/')}</small>${this.capUses(d.cap) ? ` <small>· ${this.capUses(d.cap)}</small>` : ''}</div></div>
          ${autoBtn}
          <span class="muted bcaret">${open ? '▾' : '▸'}</span>
        </div>
        ${detail}
      </div>`;
    };
    return this.constructionPanel() + `<p class="muted small">Every building in your empire. <b>Auto</b> builds where it produces the most for its cost (hover it to see where). Click a row to see where it stands or to pick the colony yourself. Costs depend on the colony's habitability and rise with level: +15 % per level up to level 5, then doubling every level (the ×-number after a price), so new colonies beat tall towers.</p>` +
      groups.map((g) => this.panel(g, keys.filter((k) => Colonies.group(k) === g).map(row).join(''))).join('');
  },

  screen_research() {
    const cur = G.researching;
    // levels: pips up to the cap; an endless project (no cap, v0.103) shows its level as a number
    const pips = (id) => (Research.endless(id) ? '<span class="lvl endless">∞</span>' : `<span class="pips">${Array.from({ length: Research.max(id) }, (_, i) => `<i class="${i < Research.level(id) ? 'on' : ''}"></i>`).join('')}</span>`);
    const of = (id, n) => (Research.endless(id) ? `level ${n}` : `${n}/${Research.max(id)}`);
    const curHtml = cur ? `<div class="kv"><span><b>${DATA.techs[cur].name}</b> ${of(cur, Research.level(cur) + 1)} <small class="muted">${DATA.techs[cur].desc}</small></span><span>${U.fmt(G.researchProgress)} / ${U.fmt(Research.cost(cur))}</span></div>
      <div class="bar"><i style="width:${Math.min(100, G.researchProgress / Research.cost(cur) * 100)}%"></i></div>
      <p class="small muted">${Research.endless(cur) ? 'It has no last level: it keeps going, each level costing more, until you pick another project.' : `When a level is done, the next level follows on its own until it reaches ${Research.max(cur)}.`}</p>` : '<p class="muted">Nothing selected. Research is piling up.</p>';
    const row = (id) => {
      const t = DATA.techs[id], lvl = Research.level(id), max = Research.maxed(id), lock = Research.locked(id);
      return `<div class="tech ${cur === id ? 'cur' : ''} ${max ? 'done' : ''} ${lock ? 'locked' : ''}">
        <div><b>${t.name}</b> ${pips(id)} <span class="lvl">${of(id, lvl)}</span>${Research.endless(id) ? ' <small class="lvl">late game · no level cap</small>' : ''}<br>
          <small class="muted">${Research.max(id) === 1 ? `${t.desc}.${lvl ? ' <b class="good">Unlocked.</b>' : ''}` : `${t.desc} per level${lvl ? ` · now <b class="good">${Research.total(id)}</b>` : ''}`}</small>${lock ? `<br><small class="bad">🔒 ${lock}</small>` : ''}</div>
        <div class="right">${max ? '<span class="lvl">Complete</span>' : `<span class="res-research">${DATA.resources.research.icon}${U.fmt(Research.cost(id))}</span><br>${this.btn(cur === id ? 'Researching' : lock ? 'Locked' : 'Research', 'research', id, cur === id || !!lock)}`}</div></div>`;
    };
    const group = (g) => Object.keys(DATA.techs).filter((id) => DATA.techs[id].group === g).map(row).join('');
    return this.panel('Current Project', curHtml)
      + this.panel('Archives of the Covenant · Systems', `<p class="muted small">One-time unlocks. The Economy AI builds for you (<b>Auto</b> on the Buildings screen) and runs on ${DATA.econAI.base} Compute, +1 for every ${DATA.econAI.perColonies} colonies you hold${Research.econAI() ? ` (now ${Research.econAICompute()})` : ''}.</p>${group('systems')}`)
      + this.panel('Archives of the Covenant · Economy', `<p class="muted small">Research is made by Research Labs. Each project gives a small bonus and can be researched up to ${DATA.techMax} times; every level costs more than the last.</p>${group('economy')}`)
      + this.panel('Archives of the Covenant · War', group('military'));
  },

  // Statistics: the metrics on (resources from DATA.resources, empire metrics from DATA.statsEmpire).
  statsKeys() {
    const ok = (k) => DATA.resources[k] || DATA.statsEmpire[k];
    const sel = (UI.statsSel || (UI.statsMetric ? [UI.statsMetric] : ['metal'])).filter(ok);
    return sel.length ? sel : ['metal'];
  },
  statsMeta(k) {
    const r = DATA.resources[k], e = DATA.statsEmpire[k];
    return r ? { name: r.name, icon: r.icon, color: r.color, fmt: (v) => U.amount(k, v), res: true }
      : { name: e.name, icon: e.icon, color: e.color, fmt: (v) => U.fmt1(v), res: false, desc: e.desc };
  },

  screen_stats() {
    const sel = this.statsKeys();
    const view = UI.statsView === 'res' ? 'res' : 'net';
    const scale = sel.length > 1 && UI.statsScale === 'own' ? 'own' : 'shared';
    const range = UI.statsRange ?? 25;
    const all = G.history || [];
    const pts = range ? all.slice(-range) : all;
    const chip = (k) => { const m = this.statsMeta(k), on = sel.includes(k);
      return `<button class="btn small statchip${on ? ' on' : ''}" data-act="statsmetric" data-a="${k}" style="--c:${m.color}"${m.desc ? ` title="${U.esc(m.desc)}"` : ''}><i class="sw"></i>${m.icon} ${m.name}</button>`; };
    const seg = (act, list, cur) => list.map(([v, l, t]) => `<button class="btn small${cur === v ? ' on' : ''}" data-act="${act}" data-a="${v}"${t ? ` title="${U.esc(t)}"` : ''}>${l}</button>`).join('');
    const presets = DATA.statsPresets.map(([l], i) => this.btn(l, 'statspreset', String(i), false, 'small')).join('');
    const series = sel.map((k) => {
      const m = this.statsMeta(k);
      const vals = pts.map((p) => (m.res ? (p[view] || {})[k] : (p.emp || {})[k]) ?? null);
      return { k, ...m, vals };
    });
    let body;
    if (pts.length < 2) {
      body = `<p class="muted">No history yet. Every Cycle you end is recorded here, so the chart appears after the second Cycle.</p>`;
    } else {
      const rows = series.map((sr) => {
        const v = sr.vals.filter((x) => x != null);
        if (!v.length) return `<tr><td><i class="sw" style="--c:${sr.color}"></i>${sr.icon} ${sr.name}</td><td colspan="5" class="muted">not recorded in this range</td></tr>`;
        const last = v[v.length - 1], d = last - v[0], avg = v.reduce((a, b) => a + b, 0) / v.length;
        return `<tr><td><i class="sw" style="--c:${sr.color}"></i>${sr.icon} ${sr.name}</td><td><b>${sr.fmt(last)}</b></td><td>${sr.fmt(avg)}</td><td>${sr.fmt(Math.max(...v))}</td><td>${sr.fmt(Math.min(...v))}</td><td class="${d >= 0 ? 'good' : 'bad'}">${d > 0 ? '+' : ''}${sr.fmt(d)}</td></tr>`;
      }).join('');
      body = this.statsChart(pts, series, scale)
        + `<table class="stattable small"><tr><th>Metric</th><th>Latest</th><th>Average</th><th>Highest</th><th>Lowest</th><th>Change</th></tr>${rows}</table>`;
    }
    const what = scale === 'own' ? 'Each line is drawn on its own scale (its lowest to highest value in the range), so you can compare shapes; hover for the real numbers.' : 'All lines share one axis.';
    return this.panel('Statistics', `
      <p class="small muted">The empire, Cycle by Cycle. Pick up to ${DATA.config.statsMax} metrics to compare. ${what} Up to ${DATA.config.historyMax} Cycles are kept.</p>
      <div class="btnrow sortrow"><small class="muted">Compare</small>${presets}</div>
      <div class="btnrow sortrow"><small class="muted">Resources</small>${Object.keys(DATA.resources).map(chip).join('')}</div>
      <div class="btnrow sortrow"><small class="muted">Empire</small>${Object.keys(DATA.statsEmpire).map(chip).join('')}</div>
      <div class="btnrow sortrow"><small class="muted">Resources as</small>${seg('statsview', [['net', 'Per Cycle', 'Net change per Cycle, after upkeep'], ['res', 'Stockpile', 'What you hold']], view)}
        <small class="muted">Scale</small>${sel.length > 1 ? seg('statsscale', [['shared', 'Shared', 'One axis for every line'], ['own', 'Each own', 'Each line fills the chart, to compare shapes']], scale) : '<small class="muted">one metric</small>'}
        <small class="muted">Range</small>${seg('statsrange', [[25, 'Last 25'], [100, 'Last 100'], [0, 'All']], range)}</div>
      ${body}`);
  },

  // An inline SVG line chart of several series over the given Cycles (no libraries). scale 'own' draws each
  // series from its own lowest to highest value; hover a column for every value at that Cycle.
  statsChart(pts, series, scale) {
    const W = 640, H = 260, L = 58, R = 16, T = 14, B = 30, n = pts.length;
    const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
    const span = (vals, zero) => { const v = vals.filter((a) => a != null); let lo = Math.min(...v, ...(zero ? [0] : [])), hi = Math.max(...v, ...(zero ? [0] : []));
      if (!v.length) { lo = 0; hi = 1; } if (hi === lo) { hi += 1; lo -= zero ? 0 : 1; } const pad = (hi - lo) * 0.06; return [lo - (lo < 0 || !zero ? pad : 0), hi + pad]; };
    const shared = span(series.flatMap((s) => s.vals), true);
    const yOf = (lo, hi) => (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let grid = '';
    const [glo, ghi] = scale === 'own' ? [0, 100] : shared, gy = yOf(glo, ghi);
    for (let t = 0; t <= 4; t++) {
      const v = glo + ((ghi - glo) * t) / 4;
      const lab = scale === 'own' ? `${Math.round(v)} %` : (series.length === 1 ? series[0].fmt(v) : U.fmt1(Math.round(v * 10) / 10));
      grid += `<line x1="${L}" x2="${W - R}" y1="${gy(v).toFixed(1)}" y2="${gy(v).toFixed(1)}" class="sgrid"/><text x="${L - 6}" y="${(gy(v) + 4).toFixed(1)}" text-anchor="end" class="saxis">${U.esc(lab)}</text>`;
    }
    if (scale !== 'own' && glo < 0 && ghi > 0) grid += `<line x1="${L}" x2="${W - R}" y1="${gy(0).toFixed(1)}" y2="${gy(0).toFixed(1)}" class="szero"/>`;
    let lines = '';
    for (const s of series) {
      const [lo, hi] = scale === 'own' ? span(s.vals, false) : shared, y = yOf(lo, hi);
      let d = '', pen = false;
      s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `; pen = true; });
      if (series.length === 1 && d) {
        const base = y(Math.max(lo, Math.min(hi, 0))), idx = s.vals.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
        lines += `<path d="${d}L${x(idx[idx.length - 1]).toFixed(1)} ${base.toFixed(1)} L${x(idx[0]).toFixed(1)} ${base.toFixed(1)} Z" fill="${s.color}" fill-opacity="0.14"/>`;
      }
      lines += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`;
      if (n <= 60) lines += s.vals.map((v, i) => (v == null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="2.4" fill="${s.color}"/>`)).join('');
    }
    // one invisible column per Cycle, with every value at that Cycle as its tooltip
    const cw = n > 1 ? (W - L - R) / (n - 1) : W - L - R;
    const cols = pts.map((p, i) => `<rect class="scol" x="${(x(i) - cw / 2).toFixed(1)}" y="${T}" width="${cw.toFixed(1)}" height="${H - T - B}"><title>Cycle ${p.c}\n${series.map((s) => `${s.name}: ${s.vals[i] == null ? '—' : s.fmt(s.vals[i])}`).join('\n')}</title></rect>`).join('');
    return `<div class="statchart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${U.esc(series.map((s) => s.name).join(', '))} per Cycle">
      ${grid}${lines}
      <text x="${L}" y="${H - 8}" class="saxis">C${pts[0].c}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="saxis">C${pts[n - 1].c}</text>
      ${cols}</svg></div>`;
  },

  screen_log() {
    return this.panel('Chronicle', G.log.map((l) => `<div class="log ${l.cls}"><i>C${l.c}</i> ${U.esc(l.t)}</div>`).join(''));
  },

  // Settings: a grid of tiles of one size. The track list and the fleet colours open as full-width drawers right
  // under their tile's row (UI.setOpen, toggled by 'setopen').
  // Trade: every trading post found, with its services (js/trade.js). UI.tradeSel puts one post first.
  screen_trade() {
    const T = DATA.trade, posts = [...(G.trade || [])];
    const cry = (v) => `<b class="res-crypto">${DATA.resources.crypto.icon} ${U.amount('crypto', v)}</b>`;
    if (!posts.length) {
      return this.panel('Trade', `<p class="muted">No trading posts known yet. Chart new systems with survey probes: about one in ${Math.round(1 / T.chance)} hides a <b>Black Market</b>, an <b>Exchange Hub</b>, an <b>Independent Station</b> or an <b>Arms Dealer</b>.</p>
        <p class="small muted">Each offers two services: ship contracts, weapons and officers for Crypto Shards (mined by Finance Districts), or a material exchange that swaps materials and buys them for shards, always at a loss. You can trade with any post whose system the xenos don't hold.</p>`);
    }
    if (this.tradeSel != null) posts.sort((a, b) => (b.id === this.tradeSel) - (a.id === this.tradeSel));
    const out = posts.map((post) => {
      const s = G.systems[post.sys], K = T.kinds[post.kind], open = Trade.open(post);
      const where = `${U.esc(s.name)} · ${U.esc(Colonies.planetName(s, s.planets[post.planet]))}`;
      const head = `<div class="tpost-head"><div><h3>${U.esc(Trade.title(post))}</h3><small class="muted">${where} · ${U.esc(K.desc)}</small></div>
        <div class="right"><small class="${open ? 'muted' : 'bad'}">${open ? `new stock in ${Math.max(1, post.next - G.cycle)} Cycle${post.next - G.cycle > 1 ? 's' : ''}` : `Closed: ${U.esc(DATA.factions[s.owner].name)} hold the system`}</small><br>${this.btn('Star Map', 'mapsys', s.id, false, 'small')}</div></div>`;
      const sec = [];
      if (post.services.includes('ships')) {
        const S = DATA.sizes;
        const tiles = post.ships.map((o, i) => {
          const why = Trade.buyShipBlocker(post, i), rar = DATA.shipRarities[o.rarity];
          return `<div class="toffer ${o.stock ? '' : 'soldout'}" style="--rc:${rar.color}"><div class="toffer-top"><span class="sc-size">${o.size}</span><b style="color:${rar.color}">${rar.name}</b></div>
            <div>${S[o.size].name} hull</div><small class="muted">type rolled when built · ${o.stock ? `${o.stock} in stock` : 'sold out'}</small>
            <div class="tprice">${cry(o.price)} ${this.btn('Buy', 'tradeship', `${post.id}:${i}`, !!why, 'small gold')}</div>${why && why !== 'Not enough Crypto Shards' && why !== 'Sold out' ? `<small class="bad">${why}</small>` : ''}</div>`;
        }).join('');
        sec.push(`<h4>${T.services.ships.icon} Ship contracts</h4><div class="toffers">${tiles}</div>`);
      }
      if (post.services.includes('exchange')) {
        const R = DATA.resources;
        const row = (r, i, list) => `<div class="trate${r.stock ? '' : ' soldout'}"><span><b class="res-${r.from}">${R[r.from].icon} ${r.give} ${R[r.from].name}</b> → <b class="res-${r.to}">${R[r.to].icon} ${U.amount(r.to, r.get)}${r.to === 'crypto' ? '' : ' ' + R[r.to].name}</b> <small class="bad">−${r.loss} %</small></span>
          <span class="btnrow"><small class="${r.stock ? 'muted' : 'bad'}">${r.stock ? `${r.stock} left` : 'sold out'}</small>${[...new Set([1, Math.max(1, r.stock)])].map((n) => this.btn(`×${n}`, 'tradex', `${post.id}:${i}:${n}:${list}`, !!Trade.exchangeBlocker(post, i, n, list), 'small')).join('')}</span></div>`;
        const group = (title, filter) => { const rows = post.rates.map((r, i) => [r, i]).filter(([r]) => filter(r.from)).map(([r, i]) => row(r, i, 'rates')).join(''); return rows ? `<h5>${title}</h5>${rows}` : ''; };
        sec.push(`<h4>${T.services.exchange.icon} Material exchange</h4>
          ${group('Gathered ↔ gathered', (k) => T.gathered.includes(k))}${group('Crafted ↔ crafted', (k) => T.crafted.includes(k))}
          <h5>Sell for Crypto Shards</h5>${(post.sell || []).map((r, i) => row(r, i, 'sell')).join('')}
          <p class="small muted">Every deal takes a cut: the loss against a fair swap. Each offer can be taken ${T.exchangeStock} times; rates and stock renew with the post.</p>`);
      }
      if (post.services.includes('weapons')) {
        const tiles = (post.weapons || []).map((o, i) => {
          const why = Trade.buyWeaponBlocker(post, i), w = o.w, rar = DATA.shipRarities[w.rarity], m = DATA.weaponModels[w.model] || {};
          return `<div class="toffer ${o.sold ? 'soldout' : ''}" style="--rc:${rar.color}"><div class="toffer-top"><span class="sc-size">${w.size}</span><b style="color:${rar.color}">${rar.name}</b></div>
            <div class="wlist" title="${U.esc(m.desc || '')}">${this.weaponChip(w)}</div><small class="muted"${m.desc ? ` title="${U.esc(m.desc)}"` : ''}>${w.kind === 'special' ? '✦ special · ' : ''}${DATA.sizes[w.size].name} hulls · ${o.sold ? 'sold' : '1 in stock'}</small>
            <div class="tprice">${cry(o.price)} ${this.btn('Buy', 'tradeweapon', `${post.id}:${i}`, !!why, 'small gold')}</div>${why && why !== 'Not enough Crypto Shards' && why !== 'Sold' ? `<small class="bad">${why}</small>` : ''}</div>`;
        }).join('');
        sec.push(`<h4>${T.services.weapons.icon} Weapons</h4><div class="toffers">${tiles || '<p class="small muted">Sold out until the next stock.</p>'}</div><p class="small muted">Bought weapons go to the armory; fit them in a ship's details in the Hangar (same hull size; a ship carries at most one ✦ special, never in its first slot).</p>`);
      }
      if (post.services.includes('officers')) {
        const o = post.officer;
        const why = o && Trade.officerBlocker(post);
        sec.push(`<h4>${T.services.officers.icon} Officers</h4>${o ? `<div class="ocards">${this.officerCard(null, { def: o.def, flavor: true, foot: `<div class="btnrow">${cry(o.price)} ${this.btn('Hire', 'tradeofficer', post.id, !!why, 'small gold')}${why && why !== 'Not enough Crypto Shards' ? `<small class="bad">${why}</small>` : ''}</div>` })}</div>` : '<p class="small muted">Nobody for hire until the next stock.</p>'}`);
      }
      return `<div class="tpost ${open ? '' : 'closed'} ${post.id === this.tradeSel ? 'sel' : ''}">${head}${sec.join('')}</div>`;
    }).join('');
    return this.panel(`Trade (${posts.length} post${posts.length > 1 ? 's' : ''})`, `<p class="small muted">You hold ${cry(G.res.crypto)} (a Finance District mines ${DATA.resources.crypto.icon} 0.05 per Cycle). Ship contracts, weapons and officers cost Crypto Shards; the exchange swaps materials and buys them for shards, always at a loss. New stock every ${T.restock} Cycles.</p>${out}`);
  },

  // Achievements (js/achievements.js): every one, unlocked or with its progress.
  screen_achievements() {
    const u = Achievements.load(), all = Object.entries(Achievements.list), done = all.filter(([id]) => u[id]).length;
    const why = State.slot === 'tester' ? 'Tester mode never earns achievements.'
      : !State.achievementsAllowed() ? `This game is on <b>${State.diff().name}</b>: achievements are earned on <b>Commander</b> only.`
      : G.over ? 'This voyage is over.' : 'This game earns achievements. Each pays its Crypto Shards into the game where you earn it.';
    const tiles = all.map(([id, a]) => {
      const got = u[id];
      let prog = '';
      if (!got && a[5]) { try { const [h, n] = a[5](G); const pc = Math.max(0, Math.min(100, (h / n) * 100)); prog = `<div class="ach-bar"><i style="width:${pc}%"></i></div><small class="muted">${U.fmt1(Math.min(h, n))} / ${U.fmt1(n)}</small>`; } catch (e) { /* no progress */ } }
      return `<div class="ach ${got ? 'got' : ''}"><span class="ach-i">${a[1]}</span><div class="ach-b"><b>${U.esc(a[0])}</b><small>${U.esc(a[2])}</small>
        ${got ? `<small class="good">✓ Cycle ${got.cycle} · ${got.date}</small>` : prog}${a[3] ? `<small class="res-crypto">${DATA.resources.crypto.icon} ${a[3]}</small>` : ''}</div></div>`;
    }).join('');
    return this.panel(`Achievements (${done} / ${all.length})`, `<p class="small ${Achievements.active() ? 'muted' : 'bad'}">${why} Unlocks are kept in this browser across games.</p><div class="achgrid">${tiles}</div>`);
  },

  // Bot Lab (tester mode): run whole games with the playtest bot (js/botlab.js) to check balance.
  screen_botlab() {
    if (State.slot !== 'tester') return this.panel('Bot Lab', '<p class="muted">The Bot Lab is part of tester mode (Settings → Open tester mode).</p>');
    const o = this.botOpts || (this.botOpts = { diffs: ['learning', 'commander'], games: 5, cycles: 200 });
    const seg = (act, list, cur) => list.map(([v, l]) => `<button class="btn small${cur === v ? ' on' : ''}" data-act="${act}" data-a="${v}">${l}</button>`).join('');
    const diffs = ['learning', 'adaptive', 'commander'].map((d) => `<button class="btn small${o.diffs.includes(d) ? ' on' : ''}" data-act="botdiff" data-a="${d}">${DATA.difficulty[d].name}</button>`).join('');
    const est = Math.max(1, Math.round(o.diffs.length * o.games * o.cycles * 0.03));
    const hist = Bot.history();
    // A run, in plain words: one card per difficulty (verdict, colonies over time, raids, fleet), the change since the
    // previous run of the same difficulty, and the games one by one on request.
    const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((p, x) => p + x, 0) / v.length : null; };
    const range = (a) => { const v = a.filter((x) => x != null); return v.length > 1 && Math.min(...v) !== Math.max(...v) ? `${Math.min(...v)}–${Math.max(...v)}` : ''; };
    const pct = (w, all) => (all ? Math.round(w / all * 100) : null);
    const delta = (now, before, unit = '', good = 1) => {
      if (now == null || before == null) return '';
      const d = Math.round((now - before) * 10) / 10;
      if (Math.abs(d) < 0.5) return '<small class="muted"> (same as last run)</small>';
      return ` <small class="${d * good > 0 ? 'good' : 'bad'}">(${d > 0 ? '▲ +' : '▼ '}${d}${unit} vs last run)</small>`;
    };
    const diffCard = (d, x, prev, cycles) => {
      const g = x.digest, p = prev && prev.digest;
      const surv = g.survived / g.n, defP = pct(g.defWin, g.defAll), pDefP = p ? pct(p.defWin, p.defAll) : null;
      const verdict = surv < 1 ? ['bad', `Lost ${g.n - g.survived} of ${g.n} games`] : defP != null && defP < 40 ? ['warn', 'Survives, but loses most raid defences'] : ['good', `Survived all ${g.n} game${g.n > 1 ? 's' : ''}`];
      const mile = (c) => { const a = g['c' + c] || []; const m = avg(a); return m == null ? '<td class="muted">not reached</td>'
        : `<td><b>${Math.round(m)}</b>${range(a) ? ` <small class="muted">(${range(a)})</small>` : ''}${delta(m, p && avg(p['c' + c] || []), '', 1)}</td>`; };
      const fr = avg(g.firstRaid || []);
      const row = (label, value, hint) => `<tr><th>${label}${hint ? `<br><small class="muted">${hint}</small>` : ''}</th>${value}</tr>`;
      const bar = (v, cls) => (v == null ? '' : `<span class="blbar ${cls}"><i style="width:${v}%"></i></span>`);
      const games = (x.games || []).map((m, i) => `<tr><td>Game ${i + 1}</td><td class="${m.over === 'lose' ? 'bad' : 'good'}">${m.over === 'lose' ? `☠ fell at Cycle ${m.cycle}` : m.over === 'win' ? `✠ won at Cycle ${m.cycle}` : `alive at Cycle ${m.cycle}`}</td>
        <td>${m.planets}</td><td>${m.ships}</td><td>${m.raids}${m.firstRaid ? ` <small class="muted">(first C${m.firstRaid})</small>` : ''}</td>
        <td>${m.def ? `${m.def.win} won, ${m.def.lose} lost` : ''}</td><td>${m.lost}</td><td>${m.att ? `${m.att.win} won, ${m.att.lose} lost` : ''}</td><td>${(m.ai || []).join(' / ')}</td>${m.errors && m.errors.length ? `<td class="bad" title="${U.esc(m.errors.join(' | '))}">⚠ error</td>` : ''}</tr>`).join('');
      return `<div class="blcard">
        <div class="blhead"><b class="diff-name d-${d}">${DATA.difficulty[d].name}</b><span class="blverdict ${verdict[0]}">${verdict[1]}</span>${g.won ? `<small class="good">✠ ${g.won} won outright</small>` : ''}</div>
        ${g.lostAt.length ? `<p class="small bad">Fell at Cycle ${g.lostAt.join(', ')}.</p>` : ''}
        <table class="bltable small">
          ${[50, 100, 200, 300].filter((c) => c <= (cycles || 200)).map((c, k) => row(`Colonies at Cycle ${c}`, mile(c), k ? '' : 'average, range in brackets')).join('')}
          ${row('First raid', fr == null ? '<td class="muted">no raids</td>' : `<td>Cycle <b>${Math.round(fr)}</b>${range(g.firstRaid || []) ? ` <small class="muted">(${range(g.firstRaid)})</small>` : ''}</td>`, 'when the xenos first attacked')}
          ${row('Raid defences won', g.defAll ? `<td><b>${g.defWin} of ${g.defAll}</b> (${defP} %) ${bar(defP, defP >= 60 ? 'good' : defP >= 40 ? 'warn' : 'bad')}${delta(defP, pDefP, ' %', 1)}</td>` : '<td class="muted">no raids fought</td>', 'all games together')}
          ${row('Colonies lost to raids', `<td><b>${g.lostColonies}</b> <small class="muted">(${(g.lostColonies / g.n).toFixed(1)} per game)</small>${delta(g.lostColonies / g.n, p && p.lostColonies / p.n, '', -1)}</td>`)}
          ${row('Attacks won', g.attAll ? `<td><b>${g.attWin} of ${g.attAll}</b></td>` : '<td class="muted">none launched</td>', 'pirate dens and xeno worlds')}
          ${row('Ships at the end', `<td><b>${g.ships}</b> <small class="muted">per game</small></td>`)}
          ${g.xenos != null ? row('Xeno systems at the end', `<td><b>${g.xenos}</b> <small class="muted">per game, both empires</small></td>`, 'fewer is better for you') : ''}
          ${g.trades != null ? row('Trades', `<td><b>${g.trades}</b> <small class="muted">lots per game</small></td>`) : ''}
          ${g.late ? row('Late game', `<td>Ship Fabrication level <b>${g.late.advfab}</b> · officers <b>${g.late.officers}</b> (${g.late.hired} hired) · ships with a special weapon <b>${g.late.specials}</b> (${g.late.fitted} fitted from the armory)</td>`, 'per game, at the end') : ''}
          ${g.errors.length ? row('Script errors', `<td class="bad">⚠ ${g.errors.length}: ${U.esc(g.errors[0])}</td>`) : ''}
        </table>
        ${g.econ ? `<details class="blgames bleco" open><summary class="small">Economy</summary><div class="tablewrap"><table class="stattable small">
          <tr><th>Material</th><th ${this.hint('Net change per Cycle (income minus refinery inputs and upkeep), average over the games', 'Net per Cycle')}>Net C50</th><th>C100</th><th>C200</th>
          <th ${this.hint('Share of everything gathered or made over the run', 'Share of output')}>Share</th><th ${this.hint('Share of Cycles its stock was low (Metals under 60, Organics under 30, the rest under 15–20)', 'Low stock')}>Low</th>
          <th ${this.hint('How often per game it was the material a wanted building lacked', 'Blocked builds')}>Blocked</th><th>Stock at end</th></tr>
          ${Bot.econRes.map((r) => { const e = g.econ[r], p = prev && prev.digest.econ && prev.digest.econ[r];
            const f = (v) => (v == null ? '<span class="muted">–</span>' : `${v > 0 ? '+' : ''}${v}`);
            return `<tr><td class="res-${r}">${DATA.resources[r].icon} ${DATA.resources[r].name}</td><td>${f(e.net50)}</td><td>${f(e.net100)}</td><td>${f(e.net200)}</td><td>${e.share} %</td>
              <td class="${e.low >= 40 ? 'bad' : e.low >= 15 ? 'warn' : ''}">${e.low} %${p ? delta(e.low, p.low, ' %', -1) : ''}</td><td class="${e.short >= 20 ? 'bad' : ''}">${e.short}</td><td>${e.end == null ? '–' : U.fmt(e.end)}</td></tr>`; }).join('')}
        </table></div><p class="small muted">A healthy economy has no material that is low most of the time or blocks most builds.</p></details>` : ''}
        ${g.combat ? (() => { const c = g.combat, pc = p && p.combat;
          const band = (b) => (b.n ? `<b>${b.won} of ${b.n}</b> (${pct(b.won, b.n)} %) ${bar(pct(b.won, b.n), pct(b.won, b.n) >= 60 ? 'good' : pct(b.won, b.n) >= 40 ? 'warn' : 'bad')}` : '<span class="muted">none</span>');
          const mix = (a) => (a ? `${a[0]} S · ${a[1]} M · ${a[2]} L` : '–');
          return `<details class="blgames blcombat" open><summary class="small">Combat (raid defences)</summary><table class="bltable small">
            ${row('Raid power vs your fleet', c.ratio == null ? '<td class="muted">–</td>' : `<td><b>${c.ratio} %</b>${delta(c.ratio, pc && pc.ratio, ' %', -1)}</td>`, 'the raid\'s power as a share of the defending fleet\'s, average')}
            ${row('Won when the raid was weaker', `<td>${band(c.weaker)}</td>`, 'raid under 85 % of your fleet')}
            ${row('… about even', `<td>${band(c.even)}</td>`, '85–115 %')}
            ${row('… stronger', `<td>${band(c.stronger)}</td>`, 'over 115 %')}
            ${c.nofleet && c.nofleet.n ? row('No fleet at home', `<td>${band(c.nofleet)}</td>`, 'only the Planetary Defenses fought') : ''}
            ${row('Rounds per battle', `<td><b>${c.rounds}</b></td>`, 'average')}
            ${row('Hull sizes in battle', `<td>yours ${mix(c.mine)}<br>raids ${mix(c.raid)}</td>`, 'ships per side, average')}
            ${row('Your ships at the end', `<td>${mix(c.sizes)}</td>`, 'per game; the bot builds towards 3 S, 2 M, 1 L per fleet')}
          </table><p class="small muted">Pairs with the Combat Lab: if defences are lost against weaker raids, the fight itself is off; if only against stronger ones, the raid size is.</p></details>`; })() : ''}
        ${games ? `<details class="blgames"><summary class="small">Each game</summary><div class="tablewrap"><table class="stattable small"><tr><th>Game</th><th>Result</th><th>Colonies</th><th>Ships</th><th>Raids</th><th>Defences</th><th>Colonies lost</th><th>Attacks</th><th>Xeno systems</th></tr>${games}</table></div></details>` : ''}
      </div>`;
    };
    const runCard = (run, i) => {
      const prevOf = (d) => hist.slice(i + 1).find((r) => r.diffs[d]);
      return `<div class="botrun ${i === 0 ? 'latest' : ''}"><div class="botrun-h">${i === 0 ? '<span class="lvl">Latest</span> ' : ''}<b>v${run.version}</b> <small class="muted">${run.at} · ${run.games} game${run.games > 1 ? 's' : ''} per difficulty, up to ${run.cycles} Cycles each · took ${run.seconds} s${run.cancelled ? ' · cancelled' : ''}</small></div>
        <div class="blcards">${Object.entries(run.diffs).map(([d, x]) => { const pr = prevOf(d); return diffCard(d, x, pr && pr.diffs[d], run.cycles); }).join('')}</div></div>`;
    };
    return this.panel('Bot Lab', `
      <p class="small muted">Runs whole games with the playtest bot, in this tab and in memory: your tester game is saved first and comes back untouched afterwards. The bot expands steadily, balances its economy, builds a fleet once raids are near, defends with its most rested fleet and fights on auto. It plays worse than a person, so compare runs with each other (before and after a change) rather than reading them as absolute. The same bot runs headless with <code>tools/playtest/playtest.py</code>.</p>
      <div class="btnrow sortrow"><small class="muted">Difficulties</small>${diffs}</div>
      <div class="btnrow sortrow"><small class="muted">Games each</small>${seg('botgames', [[1, '1'], [3, '3'], [5, '5'], [10, '10']], o.games)}</div>
      <div class="btnrow sortrow"><small class="muted">Cycles</small>${seg('botcycles', [[50, '50'], [100, '100'], [200, '200'], [300, '300']], o.cycles)}</div>
      <div class="btnrow">${this.btn(`▶ Run ${o.diffs.length * o.games} game${o.diffs.length * o.games > 1 ? 's' : ''}`, 'botrun', '', !o.diffs.length, 'gold')}<small class="muted">about ${est < 60 ? est + ' s' : Math.round(est / 60) + ' min'}; the tab is busy meanwhile</small></div>
      <h4>Runs ${hist.length ? `<small class="muted">(newest first, kept in this browser)</small> ${this.btn('Clear', 'botclear', '', false, 'small')}` : ''}</h4>
      ${hist.length ? `<p class="small muted">How to read it: each difficulty gets a card. The colour says how it went (green fine, amber shaky, red games lost). Colony counts are averages with the range across games in brackets. ▲▼ compare with the previous run of the same difficulty, so run once before a change and once after. <b>Each game</b> opens the games one by one.</p>` : ''}
      ${hist.length ? hist.map((r, i) => runCard(r, i)).join('') : '<p class="small muted">No runs yet.</p>'}`);
  },

  screen_settings() {
    const open = this.setOpen || (this.setOpen = {});
    const tile = (icon, title, body, cls = '') => `<section class="stile ${cls}"><h4>${icon} ${title}</h4><div class="stile-body">${body}</div></section>`;
    const toggle = (key, label) => `<button class="btn small stoggle ${open[key] ? 'on' : ''}" data-act="setopen" data-a="${key}" aria-expanded="${!!open[key]}">${label} ${open[key] ? '▴' : '▾'}</button>`;
    const onoff = (on, act) => this.btn(on ? 'On' : 'Off', act, '', false, 'small ' + (on ? 'on' : ''));
    const slider = (v, input, label) => `<input type="range" min="0" max="100" value="${Math.round(v * 100)}" data-input="${input}" aria-label="${label}" class="slider">`;
    const playing = Music.timer && Music.tracks.find((t) => t.id === Music.trackId);
    const colors = [['hull', 'Hull'], ['metal', 'Metal'], ['accent', 'Trim'], ['glass', 'Glass'], ['glow', 'Engines'], ['halo', 'Engine glow']];

    const music = tile('♪', 'Music', `
      <div class="srow">${onoff(Music.enabled, 'music')}${slider(Music.volume, 'volume', 'Music volume')}</div>
      <div class="srow">${[['order', 'In order'], ['shuffle', 'Shuffle'], ['repeat', 'Repeat one']].map(([m, l]) => this.btn(l, 'musicmode', m, false, 'small' + (Music.mode === m ? ' on' : ''))).join('')}</div>
      <div class="srow"><small class="muted snow">${playing ? `♪ ${U.esc(playing.name)}` : 'Nothing playing'}</small>${this.btn('Next ▸▸', 'musicskip', '', !Music.timer, 'small')}${toggle('tracks', `Tracks (${Music.tracks.length})`)}</div>
      <div class="srow"><span ${this.hint('While you fight, a battle track plays; afterwards the music goes back to the track it interrupted.', 'Battle music')}>${this.btn(`⚔ Battle music: ${Music.combatMusic ? 'On' : 'Off'}`, 'musiccombat', '', false, 'small' + (Music.combatMusic ? ' on' : ''))}</span><span ${this.hint('Plays all sound at 24 kHz with a lighter reverb and thinner choir and battle notes: about half the processing. Auto turns it on for phones and tablets. Try it if the sound crackles.', 'Light audio')}>${this.btn(`Light audio: ${{ auto: `Auto (${Music.lite ? 'on' : 'off'})`, light: 'On', full: 'Off' }[Music.perf]}`, 'musicperf', '', false, 'small' + (Music.lite ? ' on' : ''))}</span></div>`);
    const tracks = open.tracks ? `<div class="sdrawer"><div class="tracks">${Music.tracks.map((t) => {
      const now = Music.timer && Music.trackId === t.id;
      return `<div class="track ${now ? 'now' : ''}"><div><b>${now ? '♪ ' : ''}${U.esc(t.name)}</b>${t.combat ? ' <small class="lvl">⚔ battle</small>' : ''}<br><small class="muted">${U.esc(t.mood || '')}</small></div>
        ${this.btn(now ? 'Playing' : '▶ Play', 'musicplay', t.id, now, 'small ' + (now ? 'on' : ''))}</div>`;
    }).join('')}</div></div>` : '';

    const voice = tile('☊', 'Assistant', `
      <div class="srow">${onoff(Voice.enabled, 'voice')}${slider(Voice.volume, 'voicevol', 'Voice volume')}</div>
      <div class="srow">${this.btn('Subtitles: ' + (Voice.subtitles ? 'On' : 'Off'), 'subtitles', '', false, 'small ' + (Voice.subtitles ? 'on' : ''))}${this.btn('Test', 'voicetest', '', false, 'small')}</div>
      <small class="muted">The ship's AI calls out raids, battles and new colonies.</small>`);
    const sfx = tile('♫', 'Sound effects', `
      <div class="srow">${onoff(Sfx.enabled, 'sfx')}${slider(Sfx.volume, 'sfxvol', 'Sound effects volume')}</div>
      <small class="muted">Clicks, the End Cycle lever, weapons and hits.</small>`);
    const fleet = tile('✦', 'Fleet colours', `
      <div id="color-preview" class="color-preview">${this.colorPreview()}</div>
      <div class="srow">${toggle('colors', 'Edit colours')}${this.btn('Reset', 'resetcolors', '', false, 'small')}</div>`);
    const colorDrawer = open.colors ? `<div class="sdrawer"><div class="colors">${colors.map(([m, l]) =>
      `<label class="colorpick"><input type="color" value="${DATA.shipPalettes.player[m]}" data-input="shipcolor" data-mat="${m}"><span>${l}</span></label>`).join('')}</div></div>` : '';
    const diff = tile('⚖', 'Difficulty', `<div class="srow"><b class="diff-name d-${G.difficulty || 'learning'}">${State.diff().name}</b></div>
      <small class="muted">${State.diff().level != null ? `Hardened ${Math.round(State.diff().level * 100)} % toward Commander (${AI.foundedColonies()} of ${DATA.difficulty.adaptive.adapt.colonies} colonies). ` : ''}${State.achievementsAllowed() ? 'Achievements can be earned.' : 'No achievements.'} Set when the game starts; it can't be changed.</small>`);
    const save = tile('⛁', 'Save', `
      <div class="srow">${this.btn('Save now', 'save', '', false, 'small')}${this.btn('Export', 'export', '', false, 'small')}${this.btn('Import', 'import', '', false, 'small')}</div>
      <textarea id="savebox" placeholder="Export puts the save here. Paste a save, then Import.">${U.esc(this.saveText || '')}</textarea>`);
    const tut = tile('☰', 'Tutorial', `<div class="srow">${this.btn('Replay tutorial', 'tutorial', '', false, 'small')}</div>
      <small class="muted">The guided tour of every screen, with a practice battle.</small>`);
    const tester = tile('⚗', 'Tester mode', `<div class="srow">${State.slot === 'tester' ? this.btn('Back to the real game', 'slot', 'main', false, 'small gold') : this.btn('Open tester mode', 'slot', 'tester', false, 'small')}</div>
      <small class="muted">Its own save: Cycle 50, extra colonies, ships of every rarity, plenty of resources. Your real game is not touched. Also <code>#tester</code> in the address.</small>`);
    const danger = tile('☠', State.slot === 'tester' ? 'New tester game' : 'New galaxy', `<div class="srow">${this.btn(State.slot === 'tester' ? 'Regenerate the tester game' : 'Abandon and start anew', 'newgame', '', false, 'small danger')}</div>
      <small class="muted">${State.slot === 'tester' ? 'Rolls a fresh tester game.' : 'This voyage is lost for good.'} Voyager v${VERSION.number} (${VERSION.date}) · saves stay in this browser.</small>`, 'sdanger');
    // drawers follow the tile whose row they open under (grid-auto-flow: dense keeps the rows full)
    return this.panel('Settings', `<div class="sgrid">${music}${tracks}${voice}${sfx}${fleet}${colorDrawer}${diff}${save}${tut}${tester}${danger}</div>`);
  },

  // "×1.45" after a cost; red once a level is past the soft cap (expanding wide is cheaper).
  levelTag(level) {
    const m = Colonies.levelMult(level);
    if (level <= 1) return '';
    const steep = level > DATA.levelCost.softCap;
    return ` <small class="${steep ? 'bad' : 'muted'}" title="Level ${level} costs ×${+m.toFixed(2)} the base price${steep ? `. Past level ${DATA.levelCost.softCap} every level doubles: a new colony is cheaper.` : ''}">×${+m.toFixed(2)}</small>`;
  },

  colorPreview() {
    return ['fighter', 'frigate', 'battleship'].map((t) => `<img class="px" src="${Sprites.shipImg(t, 'player')}" alt="">`).join('');
  },

  // ---------- difficulty ----------
  // Shown when a new real game starts. It can't be dismissed: a difficulty has to be picked.
  difficultyPicker() {
    this.pickingDifficulty = true;
    const card = ([id, d]) => `<button class="diffcard d-${id}" ${d.locked ? 'disabled' : `data-act="difficulty" data-a="${id}"`}>
        <h3>${d.name}</h3><em>${U.esc(d.tag)}</em>
        <p>${State.diffText(id, d.desc)}</p>
        <ul>${d.points.map((x) => `<li>${State.diffText(id, x)}</li>`).join('')}</ul>
        ${d.locked ? '<span class="diff-lock">Locked</span>' : ''}</button>`;
    this.modal(`<h2>Choose your difficulty</h2>
      <p class="flavor small">This can't be changed once the voyage has begun.</p>
      <div class="diffcards">${Object.entries(DATA.difficulty).map(card).join('')}</div>`);
    this.$('modal').querySelector('.modal-box').classList.add('wide');
  },

  // ---------- modal ----------
  modal(html) {
    this.modalOpen = true;
    this.$('modal').innerHTML = `<div class="modal-box">${html}</div>`;
    this.$('modal').classList.add('show');
  },
  closeModal() {
    this.modalOpen = false;
    this.$('modal').classList.remove('show');
    this.$('modal').innerHTML = '';
    Game.afterModal();
  },

  showEvent() {
    const pe = G.pendingEvents[0];
    if (!pe) return false;
    const ev = DATA.events[pe.ev];
    this.modal(`<h2>${ev.title}</h2><div class="muted small">${U.esc(G.systems[pe.sys].name)}</div>
      <img class="px event-img" src="${Sprites.star(G.systems[pe.sys].star, pe.sys)}" width="128" height="128">
      <p class="flavor">${ev.text}</p><div class="btnrow col">${ev.choices.map((c, i) => this.btn(c.label, 'eventchoice', i)).join('')}</div>`);
    return true;
  },
};
