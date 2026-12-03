// Voyager — achievements (v0.79). Earned only on Commander (DATA.difficulty.*.achievements) and never in tester
// mode. Unlocks are kept per browser across games (localStorage), so a new galaxy doesn't take them away; each
// pays a small Crypto Shard reward into the game where it was earned. Checked after every Cycle, battle and deal.

const Achievements = {
  key: 'voyager-achievements',
  // id: [name, icon, text, reward (Crypto Shards), test(G) → true when earned, progress(G) → [have, need] (optional)]
  list: {
    foothold: ['First Foothold', '⌂', 'Found a colony besides your capital.', 0.25, () => AI.foundedColonies() >= 1],
    spread: ['Spreading Rot', '⌂', 'Hold 10 colonies.', 0.5, () => Colonies.playerPlanets().length >= 10, () => [Colonies.playerPlanets().length, 10]],
    dominion: ['Dominion', '⌂', 'Hold 25 colonies.', 1, () => Colonies.playerPlanets().length >= 25, () => [Colonies.playerPlanets().length, 25]],
    ashempire: ['Empire of Ash', '♛', 'Hold 50 colonies.', 2, () => Colonies.playerPlanets().length >= 50, () => [Colonies.playerPlanets().length, 50]],

    chart10: ['Cartographer', '✦', 'Chart 10 systems.', 0.25, (g) => g.stats.explored >= 10, (g) => [g.stats.explored, 10]],
    chart50: ['Into the Dark', '✦', 'Chart 50 systems.', 1, (g) => g.stats.explored >= 50, (g) => [g.stats.explored, 50]],
    edge: ['Edge of the Shroud', '✧', 'Chart a system one and a half times as far out as the alien empires.', 1, (g) => g.systems.some((s) => s.explored && Galaxy.danger(s.x, s.y) >= 1.5)],

    blooded: ['Blooded', '⚔', 'Win a battle.', 0.25, (g) => g.stats.battlesWon >= 1],
    veteran: ['Veteran Fleet', '⚔', 'Win 25 battles.', 1, (g) => g.stats.battlesWon >= 25, (g) => [g.stats.battlesWon, 25]],
    raidbreak: ['Raid Breaker', '⛨', 'Repel 10 raids.', 1, (g) => (g.stats.raidsRepelled || 0) >= 10, (g) => [g.stats.raidsRepelled || 0, 10]],
    pirates: ['Den Cleaner', '☠', 'Destroy a pirate band.', 0.25, (g) => (g.stats.piratesBeaten || 0) >= 1],
    warlord: ['Warlord\'s End', '☠', 'Destroy a Pirate Warlord\'s fleet.', 1.5, (g) => (g.stats.warlordsBeaten || 0) >= 1],
    chorus: ['Silence the Choir', '♪', 'Take a system from the Chorus.', 1, (g) => ((g.stats.captured || {}).chorus || 0) >= 1],
    remnant: ['Rust to Rust', '⚙', 'Take a system from the Iron Remnant.', 1, (g) => ((g.stats.captured || {}).remnant || 0) >= 1],
    flawless: ['Not One Lost', '✠', 'Beat five enemy ships in one battle without losing a ship.', 1, (g) => (g.stats.flawless || 0) >= 1],

    // (the starting fleet's Epic doesn't count)
    epic: ['Epic Hull', '◆', 'Build or buy an Epic ship.', 0.25, () => Ships.all().some((s) => !s.starter && ['epic', 'legendary', 'omega', 'void'].includes(s.rarity))],
    legend: ['Legend of the Void', '◆', 'Own a Legendary ship.', 1, () => Ships.all().some((s) => !s.starter && ['legendary', 'omega', 'void'].includes(s.rarity))],
    omega: ['Omega', 'Ω', 'Own an Omega ship.', 3, () => Ships.all().some((s) => !s.starter && s.rarity === 'omega')],
    armada: ['Armada', '➤', 'Own 20 ships.', 1, () => Ships.all().length >= 20, () => [Ships.all().length, 20]],

    industry: ['Industrialist', '⬡', 'Make 100 Metals per Cycle after upkeep.', 0.5, () => Economy.net().metal >= 100, () => [Math.floor(Economy.net().metal), 100]],
    hoard: ['Hoarder', '⬡', 'Hold 10,000 Metals.', 0.5, (g) => g.res.metal >= 10000, (g) => [Math.floor(g.res.metal), 10000]],
    baron: ['Shard Baron', '♃', 'Hold 10 Crypto Shards.', 0, (g) => g.res.crypto >= 10, (g) => [Math.floor(g.res.crypto), 10]],
    voidcome: ['The Void Answers', '☠', 'Break both alien empires and wake the Void.', 2, (g) => !!g.voidPhase],
    unmaker: ['Unmaker', '✦', 'Slay the Arbiter in its last form.', 10, (g) => !!g.arbiterSlain],
    dyson: ['Cage the Sun', '☀', 'Complete a Dyson Sphere.', 2, (g) => g.systems.some((s) => (s.projects || {}).dyson)],
    archivist: ['Archivist', '☍', 'Research 20 levels in the Archives.', 1, (g) => Object.values(g.techs || {}).reduce((a, b) => a + b, 0) >= 20, (g) => [Object.values(g.techs || {}).reduce((a, b) => a + b, 0), 20]],

    deal: ['First Deal', '⚖', 'Trade at a trading post.', 0.25, (g) => (g.stats.deals || 0) >= 1],
    contract: ['Black Marketeer', '⚖', 'Buy a ship contract.', 0.25, (g) => (g.stats.shipsBought || 0) >= 1],
    gunrunner: ['Gunrunner', '⚙', 'Buy a weapon at a trading post.', 0.25, (g) => (g.stats.weaponsBought || 0) >= 1],
    hired: ['Hired Gun', '★', 'Hire an officer.', 0.25, (g) => (g.stats.officersHired || 0) >= 1],

    endure: ['Endure', '☩', 'Reach Cycle 100.', 0.5, (g) => g.cycle >= 100, (g) => [g.cycle, 100]],
    longwatch: ['The Long Watch', '☩', 'Reach Cycle 300.', 2, (g) => g.cycle >= 300, (g) => [g.cycle, 300]],
  },

  // Unlocks in this browser: { id: { cycle, date } }
  load() { try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { return {}; } },
  store(u) { try { localStorage.setItem(this.key, JSON.stringify(u)); } catch (e) { /* ignore */ } },
  has(id) { return !!this.load()[id]; },
  // Can this game earn achievements?
  active() { return State.slot !== 'tester' && State.achievementsAllowed() && !G.over; },

  check() {
    if (typeof G === 'undefined' || !G || !this.active()) return [];
    const u = this.load(), got = [];
    for (const [id, a] of Object.entries(this.list)) {
      if (u[id]) continue;
      let ok = false;
      try { ok = a[4](G); } catch (e) { ok = false; }
      if (!ok) continue;
      u[id] = { cycle: G.cycle, date: new Date().toISOString().slice(0, 10) };
      got.push(id);
      if (a[3]) G.res.crypto = Math.round((G.res.crypto + a[3]) * 100) / 100;
      Log.add(`✠ Achievement: ${a[0]}. ${a[2]}${a[3] ? ` +${a[3]} Crypto Shards.` : ''}`, 'good');
    }
    if (got.length) { this.store(u); this.pending.push(...got); if (typeof Sfx !== 'undefined') Sfx.play('rare'); this.showNext(); }
    return got;
  },

  // Unlocks waiting to be shown, one popover each (Game.afterModal shows the next when a modal closes).
  pending: [],
  showNext() {
    if (typeof UI === 'undefined' || UI.modalOpen || !this.pending.length) return false;
    const id = this.pending.shift(), a = this.list[id];
    const n = Object.keys(this.load()).filter((id) => this.list[id]).length, all = Object.keys(this.list).length;
    UI.modal(`<div class="achpop"><div class="achpop-i">${a[1]}</div><small class="achpop-k">✠ Achievement unlocked</small>
      <h2>${U.esc(a[0])}</h2><p>${U.esc(a[2])}</p>
      ${a[3] ? `<p class="res-crypto">${DATA.resources.crypto.icon} +${a[3]} Crypto Shards</p>` : ''}
      <small class="muted">${n} of ${all} unlocked${this.pending.length ? ` · ${this.pending.length} more` : ''}</small>
      <div class="btnrow">${UI.btn(this.pending.length ? 'Next ▸' : 'Onward', 'close', '', false, 'gold')}${UI.btn('All achievements', 'goach')}</div></div>`);
    return true;
  },
};
