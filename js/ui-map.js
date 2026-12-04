// Voyager — the Star Map and Solar System screens: the map with its hover card, the system panel beside it.
// The drawing itself is in js/map.js (StarMap) and js/sysmap.js (SystemMap).

Object.assign(UI, {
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
      <aside class="side">${open}${this.autoSurveyPanel()}${this.systemPanel()}</aside>
    </div>`;
  },

  // Auto survey (v0.123): the Exploration AI's rate and fee, over the system panel once it is researched.
  autoSurveyPanel() {
    if (!Research.exploreAI()) return '';
    const rate = G.autoSurvey || 0, left = Missions.surveyTargets().length, fee = Missions.autoSurveyFee(rate);
    const opts = [[0, 'Off'], ...DATA.exploreAI.rates.map((n) => [n, String(n), `${n} per Cycle: ${U.costText(Missions.autoSurveyFee(n)).replace(/<[^>]+>/g, '')} every Cycle`])];
    return this.panel('⌖ Auto survey', `<div class="btnrow">${this.seg('autosurvey', opts, rate)}</div>
      <small class="${G.autoSurveyBroke ? 'bad' : 'muted'}">${rate ? `${G.autoSurveyBroke ? 'Paused, not even one probe\'s share can be paid. ' : ''}Flat fee ${U.costText(fee)} per Cycle for up to ${rate} probe${rate > 1 ? 's' : ''}${G.autoSurveyShort ? ` <span class="bad">(last Cycle only ${G.autoSurveyShort} paid for)</span>` : ''} · ${left ? `${left} system${left > 1 ? 's' : ''} in sight to chart` : 'nothing in sight to chart (no fee)'}` : 'Probes per Cycle. The Exploration AI launches them at the nearest uncharted systems for a flat fee per Cycle, in place of each probe\'s cost.'}</small>`, 'autosurvey');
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

  // A click on the star map selects a system; a second click on it within 450 ms opens its solar system.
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

  // Place the hover card (UI.hover) beside the pointer, inside the map.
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

  // The hover card's content: star, owner, planets, defenses, guards, raids and your fleets headed there.
  hoverCard(s) {
    const g = Missions.guard(s), th = G.threats.filter((t) => t.target === s.id), mine = G.fleets.filter((f) => f.mission && f.mission.target === s.id);
    const fleetLine = (g && s.explored ? `<div class="small" style="color:${this.factionColor(g.owner)}">${U.esc(g.name)}: ${g.ships.length} ship${g.ships.length > 1 ? 's' : ''} · power ${Ships.groupPower(g.ships)}</div>` : '')
      + th.map((t) => `<div class="small bad">⚠ ${U.esc(t.name)} arrives in ${t.eta}</div>`).join('')
      + mine.map((f) => `<div class="small res-power">➤ ${U.esc(f.name)} · ${U.esc(Missions.label(f.mission))}</div>`).join('');
    if (!s.explored) return `<h4>? ${U.esc(s.name)}</h4>${s.arbiter ? `<div class="small" style="color:${DATA.factions.voidspawn.color}">☠ The Arbiter waits here</div>` : ''}<p class="muted small">Uncharted. ${s.arbiter ? 'Chart a way to it with survey probes; then attack it.' : 'Send a survey probe.'}</p>${fleetLine}`;
    const st = DATA.starClasses[s.star], owner = s.owner ? DATA.factions[s.owner] : null;
    return `<div class="sys-head">${this.starImg(s, 36)}<div><h4>${U.esc(s.name)}</h4><small style="color:${st.color}">${st.name}</small></div></div>
      <div class="small" style="color:${owner ? owner.color : '#8a8070'}">${owner ? owner.name : 'Unclaimed'}</div>${AI.hqOf(s) ? `<div class="small" style="color:${owner.color}">♛ Headquarters · Citadel Guard</div>` : ''}${s.arbiter && s.explored ? `<div class="small" style="color:${DATA.factions.voidspawn.color}">☠ The Arbiter</div>` : ''}
      ${s.planets.map((p) => `<div class="hp-row">${this.planetImg(s, p, 20)}<span>${U.esc(Colonies.planetName(s, p))}</span>${p.colony ? '<span class="lvl">⌂</span>' : ''}<span class="hab-pips" style="color:${DATA.habitability[p.hab].color}">${this.habPips(p.hab)}</span></div>`).join('')}
      ${this.defenseNote(s, true)}${fleetLine}`;
  },

  // A system's Planetary Defenses (v0.110): levels and what they field, for the system panel and the map hover card.
  defenseNote(s, compact = false) {
    const d = s.owner && Ships.defenseStats(s);
    if (!d) return '';
    const stats = `${d.shield} shields · ${d.hull} hull${d.battery ? ` · ▲ Battery ≈${d.battery}` : ''}${d.lance ? ` · ◆ Lance ≈${d.lance}` : ''}`;
    if (compact) return `<div class="small" style="color:${s.owner === 'player' ? '#d8c690' : '#e08a70'}">⛨ Defenses: ▲ Bastion ${d.bastion} · ◆ Platform ${d.platform}</div><div class="small muted">${stats}</div>`;
    return `<div class="tnote" title="Planetary Defenses fight as one Medium card (speed 3) in every battle in this system: Bastions give it hull and a physical Bastion Battery, Defense Platforms shields and an energy Orbital Lance; every level makes both stronger.${s.owner === 'player' ? ' The capital always counts one level of each, and Martyr Walls research makes them stronger.' : ' Alien defenses grow stronger as the Cycles pass.'}">⛨ <b>Planetary Defenses</b>: ▲ Bastion ${d.bastion} · ◆ Platform ${d.platform}<br><small class="muted">${stats}</small></div>`;
  },

  // The selected system: star, owner, missions, defenses, trading post, then its planets (settle or send colonists).
  systemPanel() {
    const s = this.selSys != null ? G.systems[this.selSys] : null;
    if (!s) return this.panel('No system selected', '<p class="muted">Select a star on the map.</p>');
    if (!s.explored) {
      return this.panel('Uncharted', `${s.arbiter ? `<div class="tnote" style="color:${DATA.factions.voidspawn.color}">☠ <b>The Arbiter waits here.</b><br><small class="muted">Chart the systems on the way with survey probes until this one is in reach, chart it, then attack it.</small></div>` : ''}<p class="flavor">The augurs see only static. Send a survey probe.</p>` + this.missionPanel(s));
    }
    const owner = s.owner ? DATA.factions[s.owner] : null;
    const st = DATA.starClasses[s.star], post = Trade.at(s.id);
    let body = `<div class="sys-head">${this.starImg(s, 64)}<div><h3>${U.esc(s.name)}</h3><b style="color:${st.color}">${st.name}</b></div></div>
      <div class="small muted">${st.desc} Starlight ×${st.solar} Power${st.habMod ? ', habitability ' + st.habMod : ''}${st.mult ? ', ' + Object.entries(st.mult).map(([k, v]) => (DATA.capacities[k] || DATA.resources[k]).name + ' ×' + v).join(', ') : ''}.</div>
      <div style="color:${owner ? owner.color : '#8a8070'}">${owner ? owner.name : 'Unclaimed'}</div>${s.arbiter ? `<div class="tnote" style="color:${DATA.factions.voidspawn.color}">☠ <b>The Arbiter</b><br><small class="muted">Three forms, fought one after another in the same battle; each scales with your best fleet. If you withdraw it keeps the form you drove it to. Killing its last form wins the game.</small></div>` : ''}${AI.hqOf(s) ? `<div class="tnote" style="color:${owner.color}">♛ <b>Headquarters of ${U.esc(owner.name)}</b><br><small class="muted">Its Citadel Guard is always about 10 % stronger than your best fleet (officers and research are your edge).</small></div>` : ''}
      ${this.missionPanel(s)}
      ${this.defenseNote(s)}
      ${post ? `<div class="tnote">⚖ <b>${U.esc(Trade.title(post))}</b> ${this.btn('Trade', 'gotrade', post.id, false, 'small gold')}</div>` : ''}
      <h4>Planets</h4>`;
    body += s.planets.map((p) => this.systemPlanetRow(s, p)).join('');
    if (s.owner === 'player') {
      const yard = s.planets.find((p) => p.colony && p.colony.orbit.shipyard > 0);
      body += `<div class="btnrow">${this.btn('Manage colonies', 'gocolony', s.id)}${yard ? this.btn('Hangar', 'goyard') : ''}</div>`;
    }
    return this.panel('System', body);
  },

  // One planet in the system panel: picture, kind, habitability, resources, slots, its colony's output and what can be
  // done (settle it in your own system, send colonists to an unclaimed one).
  systemPlanetRow(s, p) {
    const owner = s.owner ? DATA.factions[s.owner] : null, post = Trade.at(s.id), act = this.planetAction(s, p);
    return `<div class="planet-row ${p.colony ? 'settled' : ''} ${this.selPlanet === p.idx ? 'sel' : ''}" data-act="selplanet" data-a="${p.idx}">${this.planetImg(s, p, 40)}
        <div><b>${U.esc(Colonies.planetName(s, p))}</b> <span class="muted small">${Planets.label(p)}</span>${post && post.planet === p.idx ? ` <span class="tmark" title="${U.esc(Trade.title(post))}">⚖ ${U.esc(DATA.trade.kinds[post.kind].name)}</span>` : ''}
        <div class="small">${this.habText(p, true)}</div>
        <div class="small muted">${this.planetMods(p)} · surface ${p.slots.surface} · orbit ${p.slots.orbit}</div>
        ${p.colony ? `<div class="small" style="color:${owner.color}">${s.owner === 'player' ? this.yieldText(p) : 'Colony'}</div>` : ''}
        ${act ? `<div class="btnrow">${act}</div>` : ''}</div></div>`;
  },

  // What can be done with an unsettled planet from the system panel ('' if nothing).
  planetAction(s, p) {
    if (p.colony || Missions.guard(s)) return '';
    if (s.owner === 'player') { const sc = Colonies.settleCost(p, s.id); return this.btn(`Settle ${U.costText(sc)}`, 'settle', s.id + ':' + p.idx, !Colonies.canAfford(sc), 'small'); }
    if (s.owner) return '';
    const exp = G.expeditions.find((m) => m.target === s.id && m.planet === p.idx);
    if (exp) return `<span class="small good">➤ Colonists arrive in ${exp.eta}</span>`;
    const why = Missions.colonizeBlocker(s.id, p.idx);
    const note = this.why(why, ['Not enough resources', 'Colonists are on their way'], '', 'muted');
    return this.btn(`Send colonists <small>${U.costText(Missions.colonizeCost(p, s.id))}</small>`, 'colonize', `${s.id}:${p.idx}`, !!why, 'small gold') + (note ? ` ${note}` : '');
  },

  // ---------- Star map: missions for a system ----------
  missionPanel(s) {
    let out = '';
    const idle = Ships.idleFleets();
    const g = Missions.guard(s);
    if (s.explored && g) {
      out += `<h4>${U.esc(g.name)} <span class="muted small">power ${Ships.groupPower(g.ships)}</span></h4>
        <div class="cardrow wrap">${g.ships.map((sh) => this.shipCard(sh, { small: true, owner: g.owner })).join('')}</div>`;
    }
    const opts = [];
    const eta = Missions.distance(s.id);
    const etaText = eta ? ` · ${eta} Cycle${eta > 1 ? 's' : ''}` : '';
    if (!s.explored && Explore.isSeen(s.id)) {
      const why = Missions.surveyBlocker(s.id);
      opts.push(`<h4>Explore</h4><div class="btnrow">${this.btn(`Launch a survey probe <small>${U.costText(State.cost(DATA.survey.cost))}${etaText}</small>`, 'survey', s.id, !!why, 'gold')}</div>${why && why !== 'Not enough resources' ? `<small class="muted">${why}</small>` : ''}`);
    }
    if (s.explored && Missions.hostile(s)) {
      const enemyPower = g ? Ships.groupPower(g.ships) : 0;
      opts.push(`<h4>Attack</h4>` + (idle.length ? `<div class="btnrow">${idle.map((f) => {
        const p = Ships.groupPower(Ships.fleetShips(f));
        const tired = Ships.maintCount(f, Missions.distance(s.id) || 0); // ships still in maintenance when it arrives fight fatigued
        return this.btn(`${U.esc(f.name)} <small>power ${p}${enemyPower ? (p >= enemyPower ? ' ✓' : ' ⚠') : ''} · ${Missions.distance(s.id) || '?'} Cycles${tired ? ` · <span class="maint">⚙ ${tired} arrive${tired > 1 ? '' : 's'} fatigued</span>` : ''}</small>`, 'mission', `${f.id}|attack|${s.id}`, !!Missions.blocker(f.id, 'attack', s.id));
      }).join('')}</div>` : '<p class="small muted">No fleet is free.</p>'));
    }
    if (s.explored && !s.owner && !g) {
      const going = G.expeditions.find((m) => m.target === s.id);
      opts.push(`<h4>Settle</h4><p class="small">${going ? 'Colonists are on their way.' : `Choose a planet below and <b>send colonists</b> there: a colony expedition costs ${U.costText(State.cost(DATA.colonize.cost, 'colonize'))} for a Barren world, ×${DATA.colonize.hab[5]} for Natural Life Support up to ×${DATA.colonize.hab[1]} for the harshest${etaText}.`}</p>`);
    }
    const coming = G.fleets.filter((f) => f.mission && f.mission.target === s.id);
    const exps = G.expeditions.filter((m) => m.target === s.id), probes = G.surveys.filter((m) => m.target === s.id);
    const threats = G.threats.filter((t) => t.target === s.id);
    const notes = [
      ...coming.map((f) => `<div class="small res-power">➤ ${U.esc(f.name)}: ${U.esc(Missions.label(f.mission))}</div>`),
      ...probes.map((m) => `<div class="small res-research">➤ Survey probe arrives in ${m.eta}</div>`),
      ...exps.map((m) => `<div class="small good">➤ Colony expedition to ${U.esc(s.planets[m.planet] ? Colonies.planetName(s, s.planets[m.planet]) : s.name)} arrives in ${m.eta}</div>`),
      ...threats.map((t) => `<div class="small bad">⚠ ${U.esc(t.name)} (${t.ships.length} ships, power ${Ships.groupPower(t.ships)}) arrives in ${t.eta}</div>`),
    ];
    return out + opts.join('') + notes.join('');
  },
});

// after a render: draw the canvases and wire them up
Object.assign(UI.afterRender, {
  map() {
    const cv = this.$('mapcanvas');
    StarMap.draw(cv); StarMap.attach(cv); // drag to pan, wheel/pinch to zoom, click to select, hover card on mouse
    if (this.hover) this.showHover(); // keep the hover card through re-renders (e.g. Auto)
  },
  system() {
    const sc = this.$('syscanvas');
    if (!sc) return;
    SystemMap.draw(sc);
    sc.onclick = (ev) => { const p = SystemMap.hit(sc, ev); this.selPlanet = p ? p.idx : null; this.render(); };
  },
});
