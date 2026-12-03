// Voyager — the UI core: state, the screen registry, the render loop, the top bar, the side menu and the modal.
// Everything is re-rendered from G; buttons use data-act (Game.actions, js/main.js). The rest of the UI extends this
// object from its own files (Object.assign(UI, …)): js/ui-widgets.js (generic building blocks), js/ui-parts.js
// (game display pieces), one file per screen group (ui-map, ui-colonies, ui-empire, ui-stats, ui-trade, ui-settings,
// ui-botlab, ui-ships for the Hangar and battles), js/commander.js and js/combatlab.js.

const UI = {
  // ---- state (screen files keep their own next to the code that uses it: UI.selShip, UI.statsSel, UI.setOpen, …) ----
  screen: 'map',      // the screen shown (UI.screens; render() calls UI['screen_' + id])
  selSys: null,       // system selected on the Star Map (its panel; the Solar System screen shows it)
  selPlanet: null,    // planet selected on the Solar System screen
  hover: null,        // star-map hover card: { id, x, y }
  bOpen: null,        // building type expanded on the Buildings screen
  bColony: null,      // the colony shown on the Buildings screen ("sysId:planetIdx"), or null for the empire-wide list
  colSys: null,       // system to scroll to on the Colonies screen
  modalOpen: false,

  // The side menu, in order: [id, icon, label, 'tester' for tester mode only]. Screen `id` is drawn by UI.screen_<id>().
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

  // ---- rendering ----
  $(id) { return document.getElementById(id); },

  // Work a screen needs once its HTML is in place (canvases, measuring, scrolling), keyed by screen id. Each screen's
  // file registers its own: Object.assign(UI.afterRender, { map() { … } }).
  afterRender: {},

  // Redraw the top bar, the side menu and the current screen from G (after every action and Cycle).
  render() {
    if (!G) return;
    if (this.hintEl && !this.hintEl.isConnected) this.hideHint(); // its element is about to be (or was) replaced
    if (this.screen === 'map' && StarMap.dragging) { this.renderPending = true; return; } // don't rebuild the map mid-drag
    // nor in the middle of a click: a redraw between press and release replaces the element and the click is lost
    // (a Cycle, a battle step or a voice line ending at the wrong moment). It happens right after the click instead.
    if (this.pressing && Date.now() - this.pressing < 2000) { this.renderPending = true; return; }
    this.renderTop();
    this.renderNav();
    const main = this.$('main'), fn = this['screen_' + this.screen];
    // keep expanded sections expanded, and the scroll position on the same screen, across re-renders
    const open = new Set([...main.querySelectorAll('details[data-key]')].filter((d) => d.open).map((d) => d.dataset.key));
    const scroll = main.scrollTop;
    main.innerHTML = fn ? fn.call(this) : '';
    for (const d of main.querySelectorAll('details[data-key]')) if (open.has(d.dataset.key)) d.open = true;
    if (this.screen === this.lastScreen) main.scrollTop = scroll;
    this.lastScreen = this.screen;
    const after = this.afterRender[this.screen];
    if (after) after.call(this);
    Tutorial.refresh();
  },

  // The top bar: resources with their change per Cycle, capacities, research, the Cycle and the End Cycle / music buttons.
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

  // The side menu (UI.screens; the Bot Lab and Combat Lab in tester mode only, Fallen once the game is lost).
  renderNav() {
    const alert = { battle: G.battle ? 'alert' : '', fleets: '', gameover: 'alert' };
    const avail = this.screens.filter((x) => x[3] !== 'tester' || State.slot === 'tester');
    const screens = G.over === 'lose' ? [['gameover', '☠', 'Fallen'], ...avail] : avail;
    this.$('nav').innerHTML = screens.map(([id, ico, label]) =>
      `<button class="nav-btn ${this.screen === id ? 'active' : ''} ${alert[id] || ''}" data-act="screen" data-a="${id}"><span>${ico}</span><em>${label}${id === 'battle' && G.battle ? ' !' : ''}</em></button>`).join('');
  },

  // A press in progress (UI.pressing = when it began): render() waits for it, then catches up once the click is through.
  pressStart() { this.pressing = Date.now(); },
  pressEnd() {
    if (!this.pressing) return;
    this.pressing = 0;
    setTimeout(() => { if (this.renderPending && !this.pressing && !(this.screen === 'map' && StarMap.dragging)) { this.renderPending = false; this.render(); } }, 0); // after the click event
  },

  // ---- the modal (one at a time; Game.afterModal opens whatever waits next) ----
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

  // The next pending exploration event as a modal with its choices (false if there is none).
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
