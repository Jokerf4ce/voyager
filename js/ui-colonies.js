// Voyager — the Colonies and Buildings screens: colonies by system, one colony's buildings, the empire-wide building
// list with Auto, construction sites and system projects.

Object.assign(UI, {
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
      const y = this.yieldParts(p);
      return `<div class="crow clink" data-act="colopen" data-a="${ref}" title="Open its buildings"><div class="chead">
          ${this.planetImg(s, p, 44)}
          <div class="ctitle"><b>${U.esc(Colonies.planetName(s, p))}</b>${capital ? ' <span class="lvl">Capital</span>' : ''}<br><small class="muted">${Planets.label(p)}</small></div>
          <div class="cmeters">${this.slotMeters(p)}</div>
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
      const why = Colonies.projectBlocker(s, key);
      const here = d.power ? `starlight ×${st.solar}` : d.compute ? `Compute ×${(st.mult || {}).compute || 1}` : '';
      const head = `${this.bIcon(key, 28)}<div class="grow"><b>${d.name}</b> <small>${Colonies.projectEffectText(s, key)}</small>
        <br><small class="muted">${d.desc}</small>${here ? `<br><small class="muted">Here: ${st.name}, ${here}.</small>` : ''}</div>`;
      if (built) return `<div class="bld proj done-proj">${head}<div class="right"><span class="lvl">Online</span></div></div>`;
      if (c) return `<div class="bld proj building">${head}<div class="right"><small>${this.cycles(c.eta)} left</small>${this.buildBar(c)}<small class="muted">site draws ${this.capText(DATA.construction.cap, false)}</small></div></div>`;
      if (used >= DATA.systemSlots) return '';
      return `<div class="bld proj new">${head}<div class="right">${U.costText(Colonies.projectCost(key))}<br><small class="muted">${d.cycles} Cycles</small><br>${this.why(why, undefined, '<br>')}${!why || why === 'Not enough resources' ? this.rationTag(Colonies.projectEffect(s)) : ''}${this.btn('Build', 'project', `${s.id}:${key}`, !!why)}</div></div>`;
    };
    const rows = Object.keys(DATA.systemProjects).map(row).join('');
    return `<div class="projects"><h4>System projects <span class="muted">${used}/${DATA.systemSlots} slot${DATA.systemSlots > 1 ? 's' : ''}</span></h4>
      ${used ? rows : `<details data-key="proj-${s.id}"><summary class="small">Megastructures for the whole system (${Object.keys(DATA.systemProjects).length})</summary>${rows}</details>`}</div>`;
  },

  // The empire-wide building list: build anywhere from here, by hand or with Auto. (UI.bColony set: one colony instead.)
  screen_buildings() {
    if (this.bColony) { // one colony's buildings (clicked on the Colonies screen)
      const [sid, pi] = this.bColony.split(':').map(Number), s = G.systems[sid], p = s && s.planets[pi];
      if (p && p.colony && s.owner === 'player') return this.colonyBuildings(s, p);
      this.bColony = null;
    }
    const keys = Object.keys(DATA.buildings);
    const groups = [...new Set(keys.map((k) => Colonies.group(k)))];
    return this.constructionPanel() + `<p class="muted small">Every building in your empire. <b>Auto</b> builds where it produces the most for its cost (hover it to see where). Click a row to see where it stands or to pick the colony yourself. Costs depend on the colony's habitability and rise with level: +15 % per level up to level 5, then doubling every level (the ×-number after a price), so new colonies beat tall towers.</p>` +
      groups.map((g) => this.panel(g, keys.filter((k) => Colonies.group(k) === g).map((k) => this.buildingRow(k)).join(''))).join('');
  },

  // One building type in the empire-wide list: its levels, effect and Auto button; expanded (UI.bOpen), where it stands
  // and where it could go.
  buildingRow(k) {
    const d = DATA.buildings[k], h = Colonies.holdings(k), open = this.bOpen === k;
    return `<div class="bldrow ${open ? 'open' : ''}">
      <div class="bhead" data-act="bopen" data-a="${k}" title="${U.esc(d.desc)}">
        ${this.bIcon(k, 24)}
        <div class="grow"><b>${U.esc(d.name)}</b> ${h.levels ? `<span class="lvl">Lv ${h.levels}</span><small class="muted"> on ${h.list.length}</small>` : '<small class="muted">none</small>'}
          <div class="bsub"><small>${this.bDesc(k)}</small> <small class="muted">· ${d.layers.map((l) => DATA.layers[l]).join('/')}</small>${this.capUses(d.cap) ? ` <small>· ${this.capUses(d.cap)}</small>` : ''}</div></div>
        ${this.autoBuildBtn(k)}
        <span class="muted bcaret">${open ? '▾' : '▸'}</span>
      </div>
      ${open ? this.buildingDetail(k) : ''}
    </div>`;
  },

  // Auto: build or upgrade where it produces the most for its cost (Colonies.best); needs the Economy AI.
  autoBuildBtn(k) {
    const best = Colonies.best(k);
    if (!Research.econAI()) return `<button class="btn small bauto" disabled title="Locked: research the Economy AI (Research) to build automatically.">Auto <small>needs Economy AI</small></button>`;
    if (!best) return `<button class="btn small bauto" disabled title="No colony has room">Auto <small>no room</small></button>`;
    return `<button class="btn gold small bauto" data-act="bauto" data-a="${k}" ${best.why ? 'disabled' : ''} title="${best.lvl ? 'Upgrade' : 'Build'} at ${U.esc(Colonies.planetName(best.s, best.p))}${best.layer === 'orbit' ? ' (orbit)' : ''}${best.why ? ': ' + U.esc(best.why) : ''}">Auto <small>${U.costText(best.cost)}</small></button>`
      + `<button class="btn small bauto5" data-act="bauto5" data-a="${k}" ${best.why ? 'disabled' : ''} title="Auto ${DATA.autoBatch} times in a row: each at the best spot left, until the resources or the free spots run out (each one usually costs a bit more than the last)">×${DATA.autoBatch}</button>`;
  },

  // An expanded building type: the colonies that have it (open, demolish) and every place it could be built.
  buildingDetail(k) {
    const d = DATA.buildings[k], h = Colonies.holdings(k), best = Colonies.best(k), spots = Colonies.placements(k);
    const where = (x) => `${U.esc(Colonies.planetName(x.s, x.p))} <span class="muted">${DATA.layers[x.layer].toLowerCase()}</span>`;
    // every line: where (left) · cost or level (middle) · buttons of one size (right)
    const line = (cls, left, mid, btns) => `<div class="bline ${cls}"><div class="bl-where">${left}</div><div class="bl-mid">${mid}</div><div class="bl-btns">${btns}</div></div>`;
    const busy = (x) => Colonies.constructing(x.p, x.layer, k);
    const have = h.list.map((x) => line('', where(x), `<b class="lvl">Lv ${x.lvl}</b>${busy(x) ? ' <small class="res-power">⚒ upgrading</small>' : ''}`,
      this.btn('Open', 'gocolony', x.ref, false, 'small bb') + (busy(x) ? '<span class="bb bb-gap"></span>' : this.demolishBtn(`${x.ref}:${x.layer}:${k}`, 'bb')))).join('');
    const output = d.gathers || Object.values(d.cap || {}).some((v) => v < 0);
    const could = spots.map((x) => line(x === best ? 'best' : '',
      `${where(x)} <small class="muted">${x.lvl ? `Lv ${x.lvl} → ${x.lvl + 1}` : 'new slot'}${output ? ` · output ×${U.fmt1(x.value)}` : ''}</small>${x === best ? ' <small class="res-power">★ Auto pick</small>' : ''}`,
      `${U.costText(x.cost)}${this.levelTag(x.lvl + 1)}${x.why && x.why !== 'Not enough resources' ? ` ${this.why(x.why)}` : ''}`,
      this.btn(x.lvl ? 'Upgrade' : 'Build', 'bplace', `${x.ref}:${x.layer}:${k}`, !!x.why, 'small bb bb-wide'))).join('');
    return `<div class="bdetail">
      <h4>On ${h.list.length} ${h.list.length === 1 ? 'colony' : 'colonies'}</h4>
      ${have || '<p class="muted small">None yet.</p>'}
      <h4>Build at</h4>
      ${could || `<p class="muted small">No colony has a free ${d.layers.join(' or ')} slot${d.gathers ? ' on a planet with this resource' : ''}. Settle more planets.</p>`}
    </div>`;
  },

  // One colony's buildings, on the Buildings screen (opened by clicking a colony): a header with the planet, its slots
  // and facts, then one panel per layer with rows like the empire-wide list (icon · name and effect · cost · buttons).
  colonyBuildings(s, p) {
    const ref = Colonies.ref(s, p), all = Colonies.playerPlanets(), at = all.findIndex((x) => x.s === s && x.p === p);
    const step = (d) => { const x = all[(at + d + all.length) % all.length]; return Colonies.ref(x.s, x.p); };
    const capital = s.id === G.homeId && p.idx === (G.homePlanet || 0);
    const y = this.yieldParts(p);
    const head = `<div class="cvhead">${this.planetImg(s, p, 64)}
        <div class="ctitle"><b>${U.esc(Colonies.planetName(s, p))}</b>${capital ? ' <span class="lvl">Capital</span>' : ''}<br><small class="muted">${Planets.label(p)} · ${U.esc(s.name)} system</small></div>
        <div class="cmeters">${this.slotMeters(p)}</div></div>
      <div class="cinfo cfacts">
        <span class="ck">Habitability</span><span>${this.habText(p, true)}</span>
        <span class="ck">Produces</span><span class="cyield">${y.out}</span>
        ${y.eats ? `<span class="ck">Refining uses</span><span class="cyield">${y.eats}</span>` : ''}
        <span class="ck">Resources</span><span>${this.planetMods(p)} <small class="muted">· ${Planets.factors(p)}</small></span>
        <span class="ck">Building costs</span><span>${p.slots.surface ? `×${Colonies.habMult(p, 'surface')} on the surface, ` : 'no surface, '}×${Colonies.habMult(p, 'orbit')} in orbit${p.slots.surface && Colonies.habMult(p, 'surface') > Colonies.habMult(p, 'orbit') ? ` <small class="muted">(orbit-only buildings; the rest ×${Colonies.habMult(p, 'surface')} in orbit too)</small>` : ''}</span>
        <span class="ck">Capacity here</span><span>${Object.entries(Economy.planetCaps(p)).map(([k, v]) => `<span class="res-${k}">${DATA.capacities[k].icon} ${U.fmt1(v.use)}/${U.fmt1(v.give)}</span>`).join(' · ')} <small class="muted">used / provided</small></span>
      </div>`;
    const nav = `<div class="btnrow cvnav">${this.btn('◂ Colonies', 'colback', ref, false, 'small')}${this.btn('All buildings', 'screen', 'buildings', false, 'small')}
      ${all.length > 1 ? `<span class="cvstep">${this.btn('◂ Previous', 'colopen', step(-1), false, 'small')}<small class="muted">${at + 1} / ${all.length}</small>${this.btn('Next ▸', 'colopen', step(1), false, 'small')}</span>` : ''}</div>`;
    return nav + this.panel('Colony', head) + this.constructionPanel(ref) + `<div class="cvlayers">${this.colonyLayer(s, p, 'surface')}${this.colonyLayer(s, p, 'orbit')}</div>`;
  },

  // One layer (surface or orbit) of a colony: what stands there, then (while slots are free) what could be built.
  colonyLayer(s, p, L) {
    const ref = Colonies.ref(s, p), used = Colonies.slotsUsed(p, L), max = Colonies.slots(p, L);
    const title = `${DATA.layers[L]} <span class="${max && used >= max ? 'bad' : 'muted'}">${max ? `${used}/${max} slots` : 'none'}</span>`;
    if (!max) return this.panel(title, `<p class="muted small">${p.comp === 'gas' ? 'Nothing stands on a gas giant. Build in orbit.' : 'Extremely hazardous. Nothing can be built on the surface. Build in orbit.'}</p>`);
    const keys = Object.keys(DATA.buildings).filter((k) => DATA.buildings[k].layers.includes(L));
    const here = (k) => p.colony[L][k] > 0 || Colonies.constructing(p, L, k);
    const built = keys.filter(here), avail = keys.filter((k) => !here(k));
    const row = (k) => this.colonyBuildingRow(s, p, L, k);
    return this.panel(title, (built.length ? built.map(row).join('') : '<p class="muted small">Nothing built here yet.</p>')
      + (used < max ? `<details class="cvnew" data-key="${ref}:${L}" ${built.length ? '' : 'open'}><summary>Construct new (${avail.length})</summary>${avail.map(row).join('')}</details>` : ''));
  },

  // One building of a colony's layer: under construction (progress), or with its cost and Build / Upgrade / demolish.
  colonyBuildingRow(s, p, L, k) {
    const b = DATA.buildings[k], lvl = p.colony[L][k] || 0, c = Colonies.constructing(p, L, k), a = `${s.id}:${p.idx}:${L}:${k}`;
    const info = `${this.bIcon(k, 24)}<div class="grow"><b>${U.esc(b.name)}</b> ${lvl ? `<span class="lvl">Lv ${lvl}</span>` : '<small class="muted">new</small>'}
      <div class="bsub"><small title="${U.esc(b.desc)}">${this.bDesc(k)}</small>${this.capUses(b.cap) ? ` <small class="muted">· ${this.capUses(b.cap)}</small>` : ''}</div></div>`;
    if (c) return `<div class="bldrow building"><div class="bhead static">${info}
      <div class="cv-side"><small class="res-power">⚒ ${lvl ? `→ Lv ${lvl + 1}` : 'under construction'} · ${this.cycles(c.eta)} left</small>${this.buildBar(c)}</div>
      <div class="cv-btns"></div></div></div>`;
    const why = Colonies.blocker(p, L, k);
    const notes = `${this.why(why)}${!why || why === 'Not enough resources' ? this.rationTag(Colonies.buildEffect(p, L, k)).replace(/<br>$/, '') : ''}`;
    return `<div class="bldrow ${lvl ? '' : 'new'}"><div class="bhead static">${info}
      <div class="cv-side"><span class="cb-cost">${U.costText(Colonies.buildCost(p, L, k))}${this.levelTag(lvl + 1)}</span>${notes ? `<br>${notes}` : ''}</div>
      <div class="cv-btns">${this.btn(lvl ? 'Upgrade' : 'Build', 'build', a, !!why, 'small' + (lvl ? '' : ' gold'))}${lvl ? this.demolishBtn(a) : '<span></span>'}</div></div></div>`;
  },

  // Every construction site: buildings on colonies ({ s, p, c }) and system projects ({ s, c }); only = "sysId:planetIdx"
  // for one colony's sites (no projects then).
  constructionSites(only) {
    const sites = [], proj = [];
    for (const { s, p } of Colonies.playerPlanets()) if (!only || Colonies.ref(s, p) === only) for (const c of p.colony.build || []) sites.push({ s, p, c });
    if (!only) for (const s of Colonies.playerSystems()) for (const c of s.projectBuild || []) proj.push({ s, c });
    return { sites, proj };
  },

  // The line under a list of sites: what a site draws, or (none at all) how building works.
  constructionNote(any) {
    return any ? `<p class="muted small">Each site draws ${this.capText(DATA.construction.cap, false)} until it is done.</p>`
      : `<p class="muted small">Nothing under construction. Every build or upgrade takes ${DATA.construction.cycles} Cycles, and each site draws ${this.capText(DATA.construction.cap, false)} meanwhile.</p>`;
  },

  // Every construction site in the empire, soonest first (the Overview).
  constructionList() {
    const { sites, proj } = this.constructionSites();
    const projHtml = proj.map(({ s, c }) => `<div class="kv"><span>${this.bIcon(c.key, 20)} ${U.esc(DATA.systemProjects[c.key].name)} <small class="muted">${U.esc(s.name)} · system project</small></span><span>${this.cycles(c.eta)}</span></div>`).join('');
    if (!sites.length && proj.length) return projHtml + this.constructionNote(true);
    if (!sites.length) return this.constructionNote(false);
    return projHtml + sites.sort((a, b) => a.c.eta - b.c.eta).map(({ s, p, c }) => `<div class="kv"><span>${this.bIcon(c.key, 20)} ${U.esc(DATA.buildings[c.key].name)} <small class="muted">${U.esc(Colonies.planetName(s, p))} · ${DATA.layers[c.layer].toLowerCase()}</small></span><b class="res-power">⚒ ${c.eta}</b></div>`).join('')
      + this.constructionNote(true);
  },

  // "In construction" on the Buildings screen: every site (or one colony's), soonest first, with its progress.
  // only: "sysId:planetIdx" to show one colony's sites.
  constructionPanel(only) {
    const { sites, proj } = this.constructionSites(only);
    const line = (c, icon, title, sub, btn) => ({ eta: c.eta, html: `<div class="cline"><span class="cl-what">${this.bIcon(icon, 24)}<span>${title}<br>
          ${sub}</span></span>
          <span class="cl-bar">${this.buildBar(c, 'span')}<small>${this.cycles(c.eta)} left</small></span>
          <span class="cl-btn">${btn}</span></div>` });
    const rows = [
      ...sites.map(({ s, p, c }) => { const lvl = p.colony[c.layer][c.key] || 0;
        return line(c, c.key, `<b>${U.esc(DATA.buildings[c.key].name)}</b> <span class="res-power">${lvl ? `Lv ${lvl} → ${lvl + 1}` : 'new'}</span>`,
          `<small class="muted">${U.esc(Colonies.planetName(s, p))} · ${DATA.layers[c.layer].toLowerCase()}</small>`, only ? '' : this.btn('Open', 'colopen', Colonies.ref(s, p), false, 'small')); }),
      ...proj.map(({ s, c }) => line(c, c.key, `<b>${U.esc(DATA.systemProjects[c.key].name)}</b> <span class="res-power">system project</span>`,
        `<small class="muted">${U.esc(s.name)}</small>`, this.btn('Open', 'gocolony', s.id, false, 'small'))),
    ];
    if (only && !rows.length) return '';
    const body = rows.length ? rows.sort((a, b) => a.eta - b.eta).map((r) => r.html).join('') + this.constructionNote(true) : this.constructionNote(false);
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
});

// after a render: scroll to the system picked from the jump buttons (UI.colSys)
Object.assign(UI.afterRender, {
  colonies() {
    if (this.colSys == null) return;
    const el = document.getElementById('csys-' + this.colSys);
    if (el) el.scrollIntoView({ block: 'start' });
    this.colSys = null;
  },
});
