// Voyager — the battle screen: choosing defenders for a raid, the board (two rows of lanes, the officer, the target
// arrow), the controls of your turn, the turn order and the log; battle reports and the rules of engagement.
// The rules are in js/battle.js (Battle).

Object.assign(UI, {
  // ---------- Battle ----------
  screen_battle() {
    const b = G.battle;
    if (!b) return this.panel('No battle', '<p class="muted">All quiet. For now.</p>') + this.panel('Battle Reports', this.reportList(10));
    const s = G.systems[b.sys];
    if (b.phase === 'setup') return this.battleSetup(b, s);
    const v = this.battleView(b, s);
    const enemyName = b.kind === 'attack' ? ((s.guard && s.guard.name) || (DATA.factions[s.owner] || {}).name || 'Enemy') : b.threat.name;
    const f = b.fleetId != null ? Ships.fleet(b.fleetId) : null;
    // the officer stands beside your lanes, outside them (UI.sizeOfficerCard matches it to a ship card); an
    // invisible twin beside the enemy lanes keeps the lanes opposite each other
    const ocol = (who) => (b.officer ? `<div class="bocol ${who}">${who === 'player' ? `<span class="bocol-lbl">Officer</span>${this.battleOfficer(b)}` : ''}</div>` : '');
    return `<div class="battlescreen fitscreen"><div class="board ${v.myTurn && v.cur.weapons.length >= 3 ? 'tight' : ''} ${v.lanes > 5 ? 'many' : ''}" id="board">
      ${this.battlePowerBar()}
      <div class="bhead2"><h3>⚔ ${U.esc(s.name)}</h3><span class="muted small">${b.kind === 'attack' ? 'Attack' : 'Defense'} · Round ${b.round}${G.battleQueue.length ? ` · ${G.battleQueue.length} more battle${G.battleQueue.length > 1 ? 's' : ''} waiting` : ''}</span>${this.battleTools(b)}</div>
      <div class="bpower enemy" style="--fc:${this.factionColor(v.enemyOwner)}"><b>${U.esc(enemyName)}</b></div>
      <div class="brow"><div class="bside enemy" style="--lanes:${v.lanes}">${this.battleSide(v, 'enemy')}</div>${ocol('enemy')}</div>
      <div class="bgap"></div>
      <div class="brow"><div class="bside player" style="--lanes:${v.lanes}">${this.battleSide(v, 'player')}</div>${ocol('player')}</div>
      <div class="bpower player" style="--fc:${this.factionColor('player')}"><b>${U.esc(f ? f.name : 'Planetary Defenses')}</b></div>
      <svg class="barrow" id="barrow"></svg>
      <div class="bcontrols">${this.battleControls(v)}</div>
      ${this.battleOrder(b, v.lanes)}
    </div>
    <aside class="side bside-col">
      <h4>Battle log</h4>
      <div class="blog">${b.log.slice(-30).reverse().map((l) => `<div class="${l.s}">${U.esc(l.t)}</div>`).join('')}</div>
      ${this.btn('⚖ Rules of engagement', 'rules', '', false, 'small rulesbtn')}
    </aside></div>`;
  },

  // A raid has arrived: its ships, and a button for each fleet at home (or the defenses alone).
  battleSetup(b, s) {
    const idle = Ships.idleFleets(), def = Ships.defenseCard(s);
    const fleetBtn = (f) => this.btn(`Defend with ${U.esc(f.name)} <small>power ${Ships.groupPower(Ships.fleetShips(f))} · ${f.ships.length} ships${f.officer && DATA.officers[f.officer] ? ` · ${U.esc(DATA.officers[f.officer].name)}` : ''}${Ships.maintCount(f) ? ` · <span class="maint">⚙ ${Ships.maintCount(f)} in maintenance: fatigued</span>` : ''}</small>`, 'bdefend', f.id, false, Ships.maintCount(f) === f.ships.length ? '' : 'gold');
    return this.panel(`⚠ ${U.esc(b.threat.name)} at ${U.esc(s.name)}`, `<p class="flavor">${DATA.factions[b.threat.owner].name} drops out of the warp above ${U.esc(s.name)}. Choose who stands between them and your people.</p>
        <div class="cardrow wrap">${b.threat.ships.map((sh) => this.shipCard(sh, { owner: b.threat.owner, small: true })).join('')}</div>
        <p class="small muted">Enemy power ${Ships.groupPower(b.threat.ships)}.${def ? ' Your Planetary Defenses fight alongside whoever you send.' : ' This system has no Bastions or Defense Platforms.'}</p>
        <div class="btnrow big">${Ships.byReadiness(idle).map(fleetBtn).join('')}
        ${this.btn(def ? 'Defenses only' : 'Leave them undefended', 'bdefend', '', false, 'danger')}</div>
        ${idle.length ? '' : '<p class="small bad">Every fleet is away.</p>'}
        ${idle.some((f) => Ships.maintCount(f)) ? `<p class="small muted">Ships in maintenance can fight, but fatigued: −${Math.round((1 - DATA.maintenance.dmg) * 100)} % damage, and shields start at ${Math.round(DATA.maintenance.shields * 100)} %.</p>` : ''}`);
  },

  // What this render of the board needs to know: whose turn, the target, the last hit, the lanes, and a planned move
  // (picked with the arrows or by dragging, then confirmed; UI.swapPick, forgotten when the turn changes).
  battleView(b, s) {
    const cur = Battle.current(), myTurn = Battle.waiting(), turnKey = `${b.round}:${b.turn}`;
    if (!this.swapPick || this.swapPick.key !== turnKey || !myTurn) this.swapPick = { key: turnKey, lane: null };
    const pick = this.swapPick.lane;
    // v0.109.1: a planned move is shown as the row will look once confirmed: every ship in its new lane, and the
    // target marker and arrow at the ship the moved ship would aim at
    const planned = new Map(pick != null && cur ? Battle.pushed(cur, pick).map(([x, l]) => [x, l - x.lane]) : []);
    const planLane = (u) => (pick == null || !cur ? u.lane : u === cur ? pick : u.lane + (planned.get(u) || 0));
    let planTgt = null;
    if (pick != null && cur) { const undo = Battle.shift(cur, pick); planTgt = Battle.targetFor(cur); undo(); }
    this.planTarget = planTgt;
    // ships that change place between two renders of a plan slide there (UI.planShown: unit → lane last shown)
    const prevShown = this.planShown && this.planShown.key === turnKey ? this.planShown.lanes : null;
    const shown = {};
    b.units.forEach((u, i) => { if (u.side === 'player') shown[i] = planLane(u); });
    const slid = prevShown ? Object.keys(shown).filter((i) => prevShown[i] != null && prevShown[i] !== shown[i]).map((i) => [+i, prevShown[i] - shown[i]]) : [];
    if (slid.length) this.planSlide = { t: Date.now(), list: slid };
    this.planShown = { key: turnKey, lanes: shown };
    return {
      b, s, cur, curIdx: cur ? b.units.indexOf(cur) : -1, myTurn, turnKey, pick, planLane, planTgt,
      tgt: cur ? Battle.targetFor(cur) : null,
      hit: b.lastHit && Date.now() - b.lastHit.t < 900 ? b.lastHit : null,
      lanes: Battle.laneCount(),
      enemyOwner: b.kind === 'attack' ? (s.guard && s.guard.owner) || s.owner : b.threat.owner,
    };
  },

  // One side as a row of lanes (lane i faces lane i on the other side). While the acting ship is dragged, your row opens
  // a card-sized drop slot between the ships, one for every lane it can move to (hidden otherwise; the dragstart
  // handler in main.js shows them). A slot before the ship in lane j (j left of it) or after it (j right of it) means
  // "move to lane j"; dropping only plans the move, to be confirmed.
  battleSide(v, name) {
    const { b, cur, myTurn, pick } = v;
    const gap = (l) => (myTurn && cur && Battle.canSwapTo(cur, l) ? `<div class="dropgap" data-droplane="${l}"><span>⇄ lane ${l + 1}</span></div>` : '');
    const cells = [];
    for (let l = 0; l < v.lanes; l++) {
      const i = b.units.findIndex((u) => u.side === name && (name === 'player' ? v.planLane(u) : u.lane) === l);
      const mine = name === 'player' && i >= 0 && cur && cur.side === 'player' && pick == null; // drop slots: from the real order
      if (mine && l < cur.lane) cells.push(gap(l));
      cells.push(i >= 0 ? this.battleUnit(v, b.units[i], i) : `<div class="lane-empty" ${name === 'player' ? `data-droplane="${l}"` : ''}></div>`);
      if (mine && l > cur.lane) cells.push(gap(l));
    }
    return cells.join('');
  },

  // One ship on the board: its card with the state classes (acting, firing, hit, target, planned move …) and what is
  // drawn over it (hit effects, weapon tag, target marker, the lane arrows of the acting ship).
  battleUnit(v, u, i) {
    const { b, cur, myTurn, pick, hit } = v;
    const isT = u === (v.planTgt || v.tgt), acting = i === v.curIdx, moving = pick != null && u.side === 'player' && v.planLane(u) !== u.lane;
    const struck = hit && hit.to === i;
    // v0.109: the ship that just fired (lunges, shows its weapon) and ships that just changed lanes (slide in)
    const beat = b.beat, beatAge = beat ? Date.now() - beat.t : 1e9;
    const firing = beat && beat.from === i && (beat.kind === 'fire' || beat.kind === 'special') && beatAge < 1600;
    const ps = this.planSlide && Date.now() - this.planSlide.t < 700 && pick != null ? this.planSlide.list.find(([k]) => k === i) : null;
    const mv = ps ? null : b.moves && Date.now() - b.moves.t < 1800 ? b.moves.list.find(([k]) => k === i) : null;
    const cls = [u.dead ? 'dead' : '', acting ? 'acting' : '', firing ? 'firing' : '', mv ? 'moved' : '', struck && !hit.miss && !hit.restore ? 'hit' : '', struck && hit.miss ? 'missed' : '', isT ? 'target' : '', moving ? 'planned' : '', acting && pick != null ? 'swap-dest' : '', ps ? 'plan-slide' : '', u.boss ? 'boss boss' + u.boss : ''].join(' ');
    let extra = this.battleFx(b, i);
    if (firing) extra += `<div class="firetag" style="animation-delay:-${beatAge}ms">${beat.kind === 'special' ? '✦' : '▸'} ${U.esc(beat.w)}</div>`;
    if (u.dead) extra += '<div class="wreck-stamp">✕ DESTROYED</div>';
    const fromLane = pick != null ? pick : cur && cur.lane;
    extra += isT ? `<div class="preview">◎ target${fromLane !== u.lane ? `<i> · across lanes ×${DATA.offLaneHit} hit</i>` : ''}</div>` : '';
    if (moving) extra += `<div class="plantag">${acting ? `⇄ to lane ${pick + 1}` : `lane ${u.lane + 1} → ${v.planLane(u) + 1}`}</div>`;
    // the acting ship gets little arrows to pick a lane to swap to
    if (acting && myTurn) {
      extra += `<div class="swapnav"><button class="btn small" data-act="bswapnav" data-a="-1" title="Pick a lane to the left">◀</button><span>swap</span><button class="btn small" data-act="bswapnav" data-a="1" title="Pick a lane to the right">▶</button></div>`;
    }
    const attrs = `data-unit="${i}"` + (u.side === 'player' ? ` data-droplane="${v.planLane(u)}"` : '') + (acting && myTurn ? ' draggable="true" data-drag="1"' : '');
    const mvAge = mv ? Date.now() - b.moves.t : 0, psAge = ps ? Date.now() - this.planSlide.t : 0;
    const style = [mv ? `--dl:${mv[1]};animation-delay:-${mvAge}ms,-${mvAge}ms` : '', ps ? `--dl:${ps[1]};animation-delay:-${psAge}ms` : ''].filter(Boolean).join(';');
    return this.shipCard(u, { owner: u.side === 'player' ? 'player' : v.enemyOwner, cls, extra, attrs, style, wepHover: true }); // weapons on hover (v1.0.12)
  },

  // The latest effect on a unit (b.fx): a shield shimmer and hull sparks with the damage numbers, or a floating label
  // (MISS, restored, a move …). They keep their place in the animation across re-renders (negative delay).
  battleFx(b, i) {
    const fx = (b.fx || []).filter((f) => f.unit === i && Date.now() - f.t < DATA.battleFxMs).pop();
    if (!fx) return '';
    const age = Date.now() - fx.t, timing = `animation-duration:${DATA.battleFxMs}ms;animation-delay:-${age}ms`;
    if (fx.kind !== 'hit') return `<div class="floater ${fx.kind}" style="${timing}">${fx.label ? U.esc(fx.label) : fx.kind === 'miss' ? 'MISS' : '+ RESTORED'}</div>`;
    let out = '';
    if (fx.sh > 0) out += `<div class="hitfx shield" style="animation-delay:-${age}ms"></div>`;
    if (fx.hu > 0) out += `<div class="hitfx hull" style="animation-delay:-${age}ms"><i></i></div>`;
    const nums = [fx.sh > 0 && `<span class="dsh">−${fx.sh}</span>`, fx.hu > 0 && `<span class="dhu">−${fx.hu}</span>`].filter(Boolean).join(' ');
    return out + `<div class="floater dmg" style="${timing}">${nums || '<span class="dsh">0</span>'}</div>`;
  },

  // Fleet power of each side as a tug-of-war bar: yours on the left (light), theirs on the right.
  battlePowerBar() {
    const pE = Battle.sidePower('enemy'), pP = Battle.sidePower('player'), share = pP + pE ? Math.round(pP / (pP + pE) * 100) : 50;
    return `<div class="pbar" title="Fleet power: yours ${pP}, theirs ${pE}"><i style="width:${share}%"></i><span class="pb-me">⚔ ${pP}</span><span class="pb-them">${pE} ⚔</span></div>`;
  },

  // Auto, Resolve instantly (both need the Combat AI) and Retreat, while the fight goes on.
  battleTools(b) {
    if (b.phase !== 'fight') return '';
    const ai = Research.canAutoBattle(), lockTip = 'Locked: research the Combat AI (Research) to let it fight for you.';
    return `<div class="btnrow">${ai ? this.btn(b.auto ? '❚❚ Auto: on' : '▶ Auto', 'battleauto', '', false, b.auto ? 'on' : '') : `<button class="btn" disabled title="${lockTip}">▶ Auto <small>needs Combat AI</small></button>`}${ai ? this.btn('Resolve instantly', 'bresolve') : `<button class="btn" disabled title="${lockTip}">Resolve instantly <small>needs Combat AI</small></button>`}${this.btn('Retreat', 'bretreat', '', false, 'danger')}</div>`;
  },

  // The turn order of this round, pinned to the bottom of the screen.
  battleOrder(b, lanes) {
    const short = (n) => U.esc(n.length > (lanes > 5 ? 10 : 14) ? n.slice(0, lanes > 5 ? 9 : 13) + '…' : n);
    return `<div class="border"><span class="ord-lbl">Turn order · Round ${b.round}</span>${b.order.map((i) => b.units[i]).map((u, k) =>
      `<span class="ord ${u.side} ${u.dead ? 'dead' : ''} ${k === b.turn && b.phase === 'fight' ? 'now' : ''} ${k < b.turn ? 'done' : ''}" title="${U.esc(u.name)} · speed ${u.speed}">${k === b.turn && b.phase === 'fight' ? '▶ ' : ''}${short(u.name)} <small>»${u.speed}</small></span>`).join('')}</div>`;
  },

  // Under the board: the result once it's over; on your turn the weapons, the Interceptor's cover choice, Restore and
  // the move buttons; otherwise who is acting.
  battleControls(v) {
    const { b, cur, tgt } = v;
    if (b.phase === 'over') {
      const res = { win: ['VICTORY', 'good'], lose: ['DEFEAT', 'bad'], retreat: ['WITHDRAWN', ''], draw: ['STALEMATE', ''] }[b.result];
      return `<div class="bresult ${res[1]}"><h2>${res[0]}</h2><p>${U.esc(b.log[b.log.length - 1].t)}</p><p class="small muted">${G.battleQueue.length ? 'The next battle begins in a moment…' : 'End the Cycle or open another screen to move on.'}</p></div>`;
    }
    if (!v.myTurn) return cur ? `<div class="bprompt muted">${cur.side === 'enemy' ? 'Enemy turn' : 'Auto'}: ${U.esc(cur.name)} → ${tgt ? U.esc(tgt.name) : '…'}</div>` : '';
    // the Interceptor Missile asks which of your ships to cover (UI.coverPick, cleared when the turn changes)
    const coverPick = this.coverPick && this.coverPick.key === v.turnKey ? this.coverPick : null;
    const notes = [cur.lane !== tgt.lane ? `across lanes ×${DATA.offLaneHit} hit${cur.size === 'S' ? `, Small ×${DATA.sizes.S.accuracy}` : ''}` : '', cur.size === 'L' && tgt.size === 'S' ? `small target ×${DATA.largeVsSmallHit} hit` : ''].filter(Boolean);
    return `<div class="bprompt">Your turn: <b>${U.esc(cur.name)}</b> targets <b>${U.esc(tgt.name)}</b>${notes.length ? ` <span class="bad">(${notes.join(', ')})</span>` : ''}.</div>
        <div class="bweps">${cur.weapons.map((x, i) => `<button class="btn wbtn ${x.kind === 'special' ? 'special' : ''} ${(DATA.weaponModels[x.model] || {}).effect === 'overdrive' ? 'overdrive' : ''} ${coverPick && coverPick.w === i ? 'on' : ''}" data-act="bfire" data-a="${i}" ${Battle.ready(x) ? '' : 'disabled'}>${this.weaponChip(x)}${this.weaponPreview(cur, x, tgt)}</button>`).join('')}</div>
        ${coverPick ? (coverPick.mode === 'virus' ? this.battleVirus(b, cur, coverPick) : this.battleCover(b, cur, coverPick)) : ''}
        <div class="btnrow swaprow">${v.pick != null ? this.battleConfirmMove(cur, v.pick) : this.battleRestoreBtn(cur)}</div>`;
  },

  // What a weapon will do now: used up, recharging, a special's effect, or the expected damage and hit chance.
  weaponPreview(cur, x, tgt) {
    if (x.usesLeft === 0) return '<small>used</small>';
    if (x.cdLeft > 0 || !tgt) return `<small>recharging ${x.cdLeft}</small>`;
    if (x.kind === 'special') { // special weapons (Battle.special): what it will do
      const e = (DATA.weaponModels[x.model] || {}).effect;
      const what = e === 'overdrive' ? `destroys ${U.esc(cur.name)} and ${U.esc(tgt.name)}` : e === 'emp' ? 'all shields in the battle → 0'
        : e === 'virus' ? (Battle.guidedTarget(cur) ? '☣ pick an enemy to hack: skips 2 turns · never misses' : 'every enemy is hacked already')
        : e === 'interceptor' ? '⛊ pick a ship to cover' : '';
      return `<small>${what}${x.usesLeft != null ? ` · ${x.usesLeft} use${x.usesLeft > 1 ? 's' : ''} left` : ''}</small>`;
    }
    const d = Battle.preview(cur, x, tgt), sm = Battle.sizeMult(cur, tgt);
    return `<small>≈${Math.round(d.shield)} sh + ${Math.round(d.hull)} hu · ${Math.round(Battle.hitChance(x, tgt, cur) * 100)}% hit${sm > 1 ? ' ★' : sm < 1 ? ' ▽' : ''}</small>`;
  },

  // The Virus SLCM's choice (v0.119): which enemy to hack, any lane, with how hard it hits now; ★ marks the one the
  // computer would pick (the most dangerous not yet hacked).
  battleVirus(b, cur, pick) {
    const best = Battle.guidedTarget(cur);
    return `<div class="bcover virus"><span>☣ Hack which ship?</span>${Battle.alive('enemy').map((x) => { const on = Battle.hasEffect(x, 'hacked'), th = Math.round(Battle.threat(x));
      return `<button class="btn small" data-act="bcover" data-a="${pick.w}|${b.units.indexOf(x)}" ${on ? 'disabled title="Already hacked"' : ''}>${x === best ? '★ ' : ''}${U.esc(x.name)} <small>${on ? '☣ hacked' : th ? `hits ≈${th}` : 'no shot now'}</small></button>`; }).join('')}${this.btn('Cancel', 'bcover', '', false, 'small')}</div>`;
  },

  // The Interceptor Missile's choice: which of your ships to cover, with the fire it would stop.
  battleCover(b, cur, coverPick) {
    return `<div class="bcover"><span>⛊ Cover which ship?</span>${Battle.alive('player').map((x) => { const inc = Math.round(Battle.incoming(x)), on = Battle.hasEffect(x, 'intercept');
          return `<button class="btn small" data-act="bcover" data-a="${coverPick.w}|${b.units.indexOf(x)}" ${on ? 'disabled title="Already covered"' : ''}>${U.esc(x.name)}${x === cur ? ' <small>(this ship)</small>' : ''} <small>${on ? '⛊ covered' : inc ? `stops ≈${inc}` : 'no fire on it now'}</small></button>`; }).join('')}${this.btn('Cancel', 'bcover', '', false, 'small')}</div>`;
  },

  // A planned move: confirm it (with how many ships make room) or cancel.
  battleConfirmMove(cur, pick) {
    const pushedN = Battle.pushed(cur, pick).filter(([x]) => !x.dead).length;
    return `${this.btn(`⇄ Confirm: move to lane ${pick + 1}${pushedN ? ` (pushes ${pushedN} aside)` : ''}`, 'bswapconfirm', '', false, 'gold')}${this.btn('Cancel', 'bswapnav', 0, false, 'small')}`;
  },

  // Restore (hold position to regain shields and hull), and how to move instead.
  battleRestoreBtn(cur) {
    const rg = Battle.restoreGain(cur);
    return `<button class="btn small brestore" data-act="brestore" ${Battle.canRestore(cur) ? '' : 'disabled'} title="Hold position: regain ${Math.round(DATA.restore.shield * 100)} % of max shields and ${Math.round(DATA.restore.hull * 100)} % of max hull. Uses this turn, then ${DATA.restore.cd} turns to recharge."><span class="wchip">⟲ Restore</span><small>${cur.restoreCd > 0 ? `recharging ${cur.restoreCd}` : rg.shield || rg.hull ? `+${Math.round(rg.shield)} sh + ${Math.round(rg.hull)} hu` : 'undamaged'}</small></button><small class="muted">or move: drag the ship, or ◀ ▶ on its card</small>`;
  },


  // While a ship is dragged over a lane: nudge the ships that would make room, opening a gap (null = reset).
  previewMove(lane) {
    const b = G.battle, cur = b && Battle.current();
    document.querySelectorAll('.bside.player .scard[data-unit]').forEach((c) => c.style.removeProperty('--shift'));
    if (lane == null || !cur || !Battle.canSwapTo(cur, lane)) return;
    for (const [x, l] of Battle.pushed(cur, lane)) {
      const c = document.querySelector(`.bside.player .scard[data-unit="${b.units.indexOf(x)}"]`);
      if (c) c.style.setProperty('--shift', `${(l - x.lane) * 26}px`);
    }
  },

  // Move the planned swap one lane left/right (skipping lanes it can't go to); 0 cancels.
  swapNav(dir) {
    const cur = Battle.current();
    if (!cur || !Battle.waiting() || !this.swapPick) return;
    if (!dir) { this.swapPick.lane = null; return; }
    const n = Battle.laneCount();
    let l = this.swapPick.lane == null ? cur.lane : this.swapPick.lane;
    for (let k = 0; k < n; k++) {
      l = (l + dir + n) % n;
      if (l === cur.lane) { this.swapPick.lane = null; return; }      // back at its own lane: no swap
      if (Battle.canSwapTo(cur, l)) { this.swapPick.lane = l; return; }
    }
  },

  // The officer's card (beside your lanes) gets the size of a ship card.
  // Shrink the battle board in steps (fit1 … fit5: smaller pictures, tighter cards, then fewer details) until it
  // fits without a scrollbar, e.g. on a 1920×1080 desktop browser. Runs after every render of the battle screen.
  fitBattle() {
    const board = this.$('board');
    if (!board) return;
    const levels = ['fit1', 'fit2', 'fit3', 'fit4', 'fit5'];
    board.classList.remove(...levels);
    for (const l of levels) {
      if (board.scrollHeight <= board.clientHeight + 1) break;
      board.classList.add(l);
    }
  },

  sizeOfficerCard() {
    const ship = document.querySelector('.bside.player .scard[data-unit]');
    const oc = document.querySelector('.bocol.player .bocard');
    if (!ship || !oc) return;
    // the lanes take the space the officer leaves them, so match widths a few times until they settle
    oc.style.height = '';
    for (let i = 0; i < 4; i++) {
      const w = ship.offsetWidth;
      document.querySelectorAll('.bocol').forEach((c) => { c.style.width = w + 'px'; });
      if (ship.offsetWidth === w) break;
    }
    oc.style.height = ship.offsetHeight + 'px';
  },

  // The target arrow: a curved arrow from the acting ship to its target, floating between the rows.
  drawBattleArrow() {
    const svg = this.$('barrow'), board = this.$('board');
    const b = G.battle;
    if (!svg || !board || !b || b.phase !== 'fight') return;
    const cur = Battle.current(), tgt = cur && (this.planTarget && Battle.waiting() ? this.planTarget : Battle.targetFor(cur));
    if (!cur || !tgt) { svg.innerHTML = ''; return; }
    const A = board.querySelector(`[data-unit="${b.units.indexOf(cur)}"]`), T = board.querySelector(`[data-unit="${b.units.indexOf(tgt)}"]`);
    if (!A || !T) { svg.innerHTML = ''; return; }
    const R = board.getBoundingClientRect();
    // v0.109.2: where a card sits in the layout, relative to the board, ignoring transforms and animations: a ship
    // that just moved is still sliding over from its old lane when this runs, and the arrow pointed there
    const lay = (el) => {
      let x = 0, y = 0, e = el;
      while (e && e !== board) { x += e.offsetLeft - (e !== el ? e.scrollLeft : 0); y += e.offsetTop - (e !== el ? e.scrollTop : 0); e = e.offsetParent; }
      if (e !== board) { const r = el.getBoundingClientRect(); return { left: r.left - R.left, top: r.top - R.top, width: r.width, height: r.height }; }
      return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight };
    };
    const a = lay(A), t = lay(T);
    svg.setAttribute('width', R.width); svg.setAttribute('height', R.height);
    svg.setAttribute('viewBox', `0 0 ${R.width} ${R.height}`);
    const up = cur.side === 'player'; // your ships fire upward
    const x1 = a.left + a.width / 2, y1 = (up ? a.top : a.top + a.height) + (up ? 6 : -6);
    const x2 = t.left + t.width / 2, y2 = (up ? t.top + t.height : t.top) + (up ? 4 : -4);
    const mx = (x1 + x2) / 2 + (x1 === x2 ? 0 : 0), my = (y1 + y2) / 2, bend = Math.max(30, Math.abs(x2 - x1) * 0.25);
    const cx = mx + (x2 >= x1 ? -1 : 1) * (x1 === x2 ? 0 : bend * 0.6), cy = my;
    const col = cur.side === 'player' ? '#f0d060' : '#ff5a4a';
    // the size multiplier, on a little tag at the middle of the curve (Small > Large > Medium > Small)
    const sm = Battle.sizeMult(cur, tgt);
    const label = sm > 1 ? `×${sm} ★` : sm < 1 ? `×${sm} ▽` : '×1';
    const tcol = sm > 1 ? '#9ae070' : sm < 1 ? '#ff7060' : '#b0a490';
    const tx = 0.25 * x1 + 0.5 * cx + 0.25 * x2, ty = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
    const tw = label.length * 8 + 12;
    const tag = `<g class="arrow-tag"><title>Size ${cur.size} vs ${tgt.size}: damage ×${sm}</title>
        <rect x="${tx - tw / 2}" y="${ty - 10}" width="${tw}" height="20" fill="#0c0b0a" stroke="${tcol}" stroke-width="1.5"/>
        <text x="${tx}" y="${ty + 5}" text-anchor="middle" fill="${tcol}" font-family="VT323, monospace" font-size="17">${label}</text></g>`;
    svg.innerHTML = `<defs><marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${col}"/></marker></defs>
      <g class="arrow-bob"><path d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="#000" stroke-width="7" stroke-linecap="round" opacity=".55"/>
      <path class="arrow-flow" d="M${x1},${y1} Q${cx},${cy} ${x2},${y2}" fill="none" stroke="${col}" stroke-width="4" stroke-linecap="round" stroke-dasharray="10 7" marker-end="url(#ah)"/>${tag}</g>`;
  },

  // The officer in battle: a card as big as the ship cards, at the end of your row (portrait, name, passives and
  // the ability button: once per battle, on your turn).
  battleOfficer(b) {
    const o = DATA.officers[b.officer.key], can = Battle.canUseOfficer() && Battle.waiting();
    return `<div class="scard ocslot bocard" title="${U.esc(o.passives.map((p) => p.text).join(' · '))}">
      <button class="obport" data-act="officerinfo" data-a="${b.officer.key}" title="Officer details">${this.portrait(b.officer.key, 80)}</button>
      <small class="muted">${U.esc(o.rank)}</small><b>${U.esc(o.name)}</b>
      <ul class="opass-mini">${o.passives.map((p) => `<li>${U.esc(p.text)}</li>`).join('')}</ul>
      <button class="btn small oability ${b.officer.used ? 'used' : can ? 'ready' : ''}" data-act="officer" ${can ? '' : 'disabled'} title="${U.esc(o.ability.text)} Once per battle, on your turn; does not use the ship's turn.">★ ${U.esc(o.ability.name)}${b.officer.used ? '<small>used</small>' : ''}</button></div>`;
  },

  // The battle report: a small popover when a battle ends, summing up what it won (salvage, shards, weapons) and lost.
  battleReport(r) {
    const head = { win: ['VICTORY', 'good'], lose: ['DEFEAT', 'bad'], retreat: ['WITHDRAWN', ''], draw: ['STALEMATE', ''] }[r.result] || ['BATTLE OVER', ''];
    const res = Object.entries(r.gains.res).filter(([, v]) => v > 0);
    const gained = res.length || r.gains.weapons.length
      ? `<div class="brep-res">${res.map(([k, v]) => `<span class="res-${k}">${DATA.resources[k].icon} +${U.amount(k, v)} <small>${DATA.resources[k].name}</small></span>`).join('')}</div>
        ${r.gains.weapons.length ? `<p class="small">⚙ Weapons to the armory: ${r.gains.weapons.map(U.esc).join(', ')}</p>` : ''}`
      : `<p class="muted small">Nothing gained. Only a win salvages the wrecks.</p>`;
    const list = (a) => (a.length ? a.map(U.esc).join(', ') : 'none');
    this.modal(`<div class="brep"><small class="brep-k">Battle report · ${U.esc(r.sys)}</small>
      <h2 class="${head[1]}">${head[0]}</h2><p class="muted small">against ${U.esc(r.enemy)}</p>
      <h4>Resources gained</h4>${gained}
      ${r.gains.blueprints && Object.keys(r.gains.blueprints).length ? `<h4>Blueprints recovered</h4><div class="brep-res">${Object.keys(DATA.shipRarities).filter((k) => r.gains.blueprints[k]).map((k) => `<span style="color:${DATA.shipRarities[k].color}">▤ +${r.gains.blueprints[k]} <small>${DATA.shipRarities[k].name}</small></span>`).join('')}</div><p class="small muted">From the wrecks (yours and theirs). Build or trade them up in the Hangar.</p>` : ''}
      <div class="brep-rows small">
        <div class="kv"><span>Enemy ships destroyed</span><b>${r.theirLost.length}</b></div><div class="muted">${list(r.theirLost)}</div>
        <div class="kv"><span>Your ships lost</span><b class="${r.myLost.length ? 'bad' : ''}">${r.myLost.length}</b></div><div class="muted">${list(r.myLost)}</div>
        ${r.relief ? `<div class="brep-relief"><b>⚑ A Relief Fleet arrives.</b> Every ship you had is gone, so ${r.relief.length} hulls take up station at home: ${list(r.relief)}. This happens once per game.</div>` : ''}
        ${r.buried && r.buried.length ? `<div class="good">☩ In the Graveyard, to be revived in the Hangar: ${list(r.buried)}</div>` : ''}
        ${r.maint.length ? `<div class="kv"><span>In maintenance</span><b>${r.maint.length}</b></div><div class="muted">${r.maint.map(U.esc).join(', ')} Cycles</div>` : ''}
      </div>
      <div class="btnrow">${this.btn('Onward', 'close', '', false, 'gold')}</div></div>`);
  },

  reportList(n = 5) {
    return G.reports.slice(0, n).map((r) => `<div class="report ${r.won ? 'good' : 'bad'}">
      <b>C${r.c} · ${U.esc(r.sys)}</b> vs ${U.esc(r.enemy)}<br><small>Lost: ${r.myLost.map(U.esc).join(', ') || 'none'} · Destroyed: ${r.theirLost.map(U.esc).join(', ') || 'none'}</small><br><small>${U.esc(r.outcome)}</small></div>`).join('') || '<p class="muted">No battles yet. That will change.</p>';
  },

  // ---------- rules of engagement (pop-up from the battle screen) ----------
  rulesModal() {
    const P = DATA.damageTypes.physical, E = DATA.damageTypes.energy, adv = DATA.sizeAdvantage, dis = DATA.sizeDisadvantage;
    // size triangle: S beats L, L beats M, M beats S
    const node = (x, y, s, name, above) => `<g class="rn"><rect x="${x - 26}" y="${y - 18}" width="52" height="36"/><text x="${x}" y="${y + 1}" class="rs">${s}</text><text x="${x}" y="${above ? y - 26 : y + 34}" class="rl">${name}</text></g>`;
    const arrow = (x1, y1, x2, y2, lx, ly) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="ra" marker-end="url(#rh)"/><text x="${lx}" y="${ly}" class="rx">×${adv}</text>`;
    const tri = `<svg class="rsvg" viewBox="0 0 240 200" role="img" aria-label="Small beats Large, Large beats Medium, Medium beats Small">
      <defs><marker id="rh" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" class="rhd"/></marker></defs>
      ${arrow(148, 60, 190, 126, 192, 86)}${arrow(170, 152, 72, 152, 121, 142)}${arrow(50, 126, 92, 60, 48, 86)}
      ${node(120, 50, 'S', 'Small', true)}${node(200, 152, 'L', 'Large')}${node(40, 152, 'M', 'Medium')}</svg>`;
    // targeting: the shooter in lane 3 and the order it picks targets in
    const lanes = 5, me = 2, w = 44, gap = 6, x0 = 10, prio = {};
    DATA.targetOrder.forEach((d, k) => { const l = me + d; if (l >= 0 && l < lanes && prio[l] == null) prio[l] = Object.keys(prio).length + 1; });
    const lx = (l) => x0 + l * (w + gap) + w / 2;
    const tgt = `<svg class="rsvg" viewBox="0 0 260 190" role="img" aria-label="Target priority: opposite lane, then right, left, two right, two left">
      ${[...Array(lanes).keys()].map((l) => `<g class="rt ${l === me ? 'first' : ''}"><rect x="${lx(l) - w / 2}" y="14" width="${w}" height="40"/><text x="${lx(l)}" y="40">${prio[l]}</text></g>`).join('')}
      ${[...Array(lanes).keys()].map((l) => `<line x1="${lx(me)}" y1="132" x2="${lx(l)}" y2="58" class="ra ${l === me ? '' : 'off'}" marker-end="url(#rh)"/>`).join('')}
      <g class="rn me"><rect x="${lx(me) - w / 2}" y="134" width="${w}" height="40"/><text x="${lx(me)}" y="160" class="rs">▲</text></g>
      <text x="${lx(me) + w / 2 + 8}" y="${158}" class="rl left">your ship</text>
      <text x="${x0}" y="${10}" class="rl left">enemy lanes</text></svg>`;
    // a weapon button, numbered
    const k = (n) => `<sup class="rkey">${n}</sup>`;
    const sample = `<div class="rsample bweps"><span class="btn wbtn"><span class="wchip" style="--wc:${P.color};--rc:${DATA.shipRarities.epic.color}">${k(1)}<i>${P.icon}</i>${k(2)}<em>Mass Driver</em>${k(3)}<b>12</b>${k(4)}<small>⟳2</small></span><small>${k(5)}≈4 sh + 13 hu · ${k(6)}62% hit ${k(7)}★</small></span></div>`;
    const card = `<div class="rsample"><span class="rcard"><b>Cinder Saint</b><span class="rbar sh"></span><span class="rbar hu"></span><small>${k(8)}»9 &nbsp;${k(9)}○23%</small></span></div>`;
    this.modal(`<div class="rules"><h2>Rules of engagement</h2>
      <div class="rgrid">
        <section><h4>Size triangle</h4>${tri}
          <p>The arrow points at the size it beats: <b>Small beats Large, Large beats Medium, Medium beats Small</b>. Firing along an arrow does <b class="good">×${adv}</b> damage (★), against it <b class="bad">×${dis}</b> (▽); the same size ×1. The tag on the target arrow shows it in battle.</p></section>
        <section><h4>Who shoots whom</h4>${tgt}
          <p>Each ship fires at the ship <b>opposite</b> (1). If that lane is empty or wrecked, it takes the next in this order: right, left, two right, two left. Shots across lanes have <b class="bad">×${DATA.offLaneHit}</b> hit chance, and Large guns track Small ships at only ×${DATA.largeVsSmallHit}. <b class="good">Small ships</b> fire from close in: ×${DATA.sizes.S.accuracy} hit chance on every shot, so they suffer less for flanking (across lanes ×${Math.round(DATA.offLaneHit * DATA.sizes.S.accuracy * 100) / 100} instead of ×${DATA.offLaneHit}). A side is one fleet: ${this.fleetRule()}, so a side stands in up to ${DATA.fleetMax} lanes.</p></section>
        <section><h4>Shields, hull and damage types</h4>
          <table class="rtab"><tr><th></th><th>vs shields</th><th>vs hull</th></tr>
            <tr><td><i style="color:${P.color}">${P.icon}</i> ${P.name}</td><td class="${P.shield < 1 ? 'bad' : 'good'}">×${P.shield}</td><td class="${P.hull < 1 ? 'bad' : 'good'}">×${P.hull}</td></tr>
            <tr><td><i style="color:${E.color}">${E.icon}</i> ${E.name}</td><td class="${E.shield < 1 ? 'bad' : 'good'}">×${E.shield}</td><td class="${E.hull < 1 ? 'bad' : 'good'}">×${E.hull}</td></tr></table>
          <p>Damage hits <b>shields</b> first; only what gets through reaches the <b>hull</b>. At 0 hull the ship is destroyed. Strip shields with energy, then finish the hull with physical weapons.</p>
          <p><b style="color:${DATA.damageTypes.special.color}">${DATA.damageTypes.special.icon} Special weapons</b> do no damage; each has an effect: ${Object.values(DATA.weaponModels).filter((m) => m.kind === 'special').map((m) => `<b>${m.name}</b>: ${m.desc}${m.uses ? ` (${m.uses} use${m.uses > 1 ? 's' : ''} per battle)` : ''}`).join(' ')} The <b class="bad">Slipspace Overdrive</b> button is red. A ship carries at most one.</p>
          <p><b>Buffs and debuffs</b> show as a banner on the card with the turns left: ${Object.values(DATA.battleEffects).map((e) => `<b>${e.icon} ${e.name}</b>: ${e.desc}`).join(' ')}</p>
          <p><b>On your turn</b>, a ship does one thing: <b>fire</b> a weapon, <b>Restore</b> (regain ${Math.round(DATA.restore.shield * 100)} % of max shields and ${Math.round(DATA.restore.hull * 100)} % of max hull; then ${DATA.restore.cd} turns to recharge), or <b>move</b> to another lane (ships in between slide over).</p></section>
        <section><h4>Reading a weapon button</h4>${sample}
          <ol class="rlist">
            <li value="1">Damage type: ${P.icon} physical or ${E.icon} energy (or ${DATA.damageTypes.special.icon} special, below). The left edge shows the weapon's rarity.</li>
            <li value="2">Weapon name.</li>
            <li value="3">Base damage per hit, before shields, hull and size.</li>
            <li value="4">Recharge: after firing it waits this many turns. A weapon still recharging shows <i>recharging 1</i>.</li>
            <li value="5">Expected damage on <b>this</b> target: to its shields (sh) and its hull (hu), with type and size included. Hits vary a little.</li>
            <li value="6">Chance to hit: accuracy (×${DATA.sizes.S.accuracy} for Small ships), reduced by the target's evasion, and by firing across lanes or Large at Small (the turn prompt names these).</li>
            <li value="7">★ size advantage (×${adv}) or ▽ disadvantage (×${dis}).</li>
          </ol>
          ${card}
          <ol class="rlist">
            <li value="8">Speed: faster ships act earlier in the round (the turn order at the bottom).</li>
            <li value="9">Evasion: the share of shots this ship dodges.</li>
          </ol>
          <p class="small muted">Blue bar: shields. Orange bar: hull. <b>Restore</b> shows what it would give back.</p>
          <p><b>Officers:</b> the officer leading your fleet (next to its name) gives its ships passive bonuses for the whole battle. Its <b>★ ability</b> can be used once per battle on your turn and doesn't use the ship's turn.</p>
          <p><b>⚙ In maintenance:</b> after a battle every surviving ship is in maintenance for ${DATA.maintenance.base} Cycles plus 1 for every ${Math.round(DATA.maintenance.per * 100)} % of its hull it lost (up to ${DATA.maintenance.max}; one less on Learning, one more on Commander, Adaptive in between, never below ${DATA.maintenance.base}). It can still fight, but fatigued: −${Math.round((1 - DATA.maintenance.dmg) * 100)} % damage, and shields start at ${Math.round(DATA.maintenance.shields * 100)} %.</p></section>
      </div>
      <div class="btnrow">${this.btn('Close', 'close', '', false, 'gold')}</div></div>`);
    this.$('modal').querySelector('.modal-box').classList.add('wide');
  },
});

// after a render: fit the board to the screen, size the officer card, draw the target arrow
Object.assign(UI.afterRender, {
  battle() { this.fitBattle(); this.sizeOfficerCard(); this.drawBattleArrow(); },
});
