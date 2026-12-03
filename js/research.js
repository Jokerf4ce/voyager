// Voyager — research. Research points pile up and flow into the current project each Cycle.

const Research = {
  level(id) { return G.techs[id] || 0; },

  max(id) { return DATA.techs[id].max || DATA.techMax; },
  maxed(id) { return this.level(id) >= this.max(id); },
  // Cost of the next level: cost × growth^(level).
  cost(id) { const t = DATA.techs[id]; return Math.ceil(t.cost * Math.pow(t.growth, this.level(id))); },
  // Researched forever (no level cap, v0.103): Advanced Ship Fabrication.
  endless(id) { return this.max(id) === Infinity; },
  // What still has to be researched first (DATA.techs[].req), as text, or null.
  locked(id) {
    const req = DATA.techs[id].req;
    if (!req) return null;
    const miss = Object.entries(req).filter(([k, l]) => this.level(k) < l);
    return miss.length ? 'Requires ' + miss.map(([k, l]) => `${DATA.techs[k].name} ${l}`).join(' and ') : null;
  },
  available(id) { return !this.maxed(id) && !this.locked(id); },
  // Advanced Ship Fabrication: added to the odds of Strong-or-better hulls (Ships.rollRarity bias), linear per level.
  rarityBias() { return (State.mods().rarity || 0); },
  // The Exploration AI (DATA.techs.exploreai, v0.123): Auto survey on the Star Map.
  exploreAI() { return this.level('exploreai') > 0; },
  // The Economy AI (DATA.techs.econai): Auto building needs it; it draws Compute while it runs.
  econAI() { return this.level('econai') > 0; },
  // The Combat AI (DATA.techs.combatai): Auto and Resolve instantly in battle need it; 2 Compute per fleet.
  // The tutorial's practice fight and the bot don't need it.
  combatAI() { return this.level('combatai') > 0; },
  combatAICompute() { return this.combatAI() ? DATA.combatAI.perFleet * G.fleets.filter((f) => f.ships.length).length : 0; },
  canAutoBattle() { return this.combatAI() || (typeof Tutorial !== 'undefined' && !!Tutorial.realG) || (typeof Bot !== 'undefined' && Bot.running); },
  econAICompute() { return this.econAI() ? DATA.econAI.base + Math.floor(Colonies.playerPlanets().length / DATA.econAI.perColonies) : 0; },

  select(id) {
    if (!this.available(id)) return;
    // locked techs can't be picked
    if (G.researching !== id) { G.researching = id; G.researchProgress = 0; }
  },

  // Moves stockpiled research into the project. Returns names of completed techs.
  tick() {
    const done = [];
    let guard = 0;
    while (G.researching && G.res.research > 0 && guard++ < 50) {
      const id = G.researching;
      const need = this.cost(id) - G.researchProgress;
      const put = Math.min(need, G.res.research);
      G.researchProgress += put;
      G.res.research -= put;
      if (G.researchProgress >= this.cost(id) - 1e-9) {
        G.techs[id] = this.level(id) + 1;
        G.researchProgress = 0;
        const t = DATA.techs[id];
        done.push(t.name);
        Log.add(`Research complete: ${t.name} ${G.techs[id]}${this.endless(id) ? '' : `/${this.max(id)}`}. ${t.desc} (now ${this.total(id)}).`, 'good');
        if (this.maxed(id)) G.researching = this.nextSuggestion(); // otherwise the next level follows
      }
    }
    if (done.length && typeof Voice !== 'undefined') Voice.trigger('research', true); // once, however many levels finished
    return done;
  },

  // The bonus all levels of a tech give together, as text ("+15 % Metals").
  total(id, lvl = this.level(id)) {
    const t = DATA.techs[id], first = Object.entries(t.mods || {})[0];
    if (!first) return t.desc;                                                 // unlocks (Economy AI) have no bonus
    const [k, v] = first;
    const pct = Math.round(Math.abs(v) * lvl * 100);
    return t.desc.replace(/\d+ %/, `${pct} %`).replace(/^[+−]/, v < 0 ? '−' : '+').replace(/ from the same inputs$/, '');
  },

  nextSuggestion() {
    const ids = Object.keys(DATA.techs).filter((id) => this.available(id));
    return ids.sort((a, b) => this.cost(a) - this.cost(b))[0] || null;
  },
};
