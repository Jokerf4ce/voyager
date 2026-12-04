// Voyager — turn-based card battles. Two sides face each other, each a fleet of up to DATA.fleetSlots of space and DATA.fleetMax ships (seven lanes at most).
// Every round each ship acts once, fastest first: it fires one ready weapon.
// Ships stand in lanes (their position in the fleet). Targeting is automatic: the ship opposite, else the
// nearest one by DATA.targetOrder (right, left, two right, two left …). Shots across lanes hit far less often.
// Shields soak damage first, then hull. Physical weapons hit hull hard, energy weapons strip shields.
// Sizes beat each other: Small > Large > Medium > Small.
//
// G.battle (saved, so a battle survives a reload):
//   { kind: 'attack' | 'defend', sys, fleetId, threat, phase: 'setup' | 'fight' | 'over',
//     units: [unit], order: [unit index], turn, round, log: [text], result, auto }
// G.battleQueue: battles waiting their turn.

const Battle = {
  maxRounds: 25,

  queue(setup) {
    G.battleQueue.push(setup);
    if (!G.battle) this.next();
  },

  // chained: this battle was queued behind one that just ended (the Assistant already warned about it)
  next(chained = false) {
    const s = G.battleQueue.shift();
    if (!s) return;
    G.battle = Object.assign({ phase: s.kind === 'defend' ? 'setup' : 'fight', units: [], order: [], turn: 0, round: 0, log: [], result: null, auto: false }, s);
    if (G.battle.phase === 'fight') this.begin();
    if (typeof Music !== 'undefined') Music.battle(0.8);
    // a warning from the Assistant, in red; battles queued behind this one don't repeat it
    if (typeof Voice !== 'undefined' && !chained) Voice.trigger('combat', true);
  },

  // ---------- setting up ----------
  unitFrom(ship, side, ref) {
    const m = side === 'player' ? State.mods() : { hp: 1, atk: 1 };
    return {
      side, ref, name: ship.name, type: ship.type, variant: ship.variant || 0, size: ship.size, rarity: ship.rarity,
      shieldMax: Math.round(ship.shield * m.hp), shield: Math.round(ship.shield * m.hp),
      hullMax: Math.round(ship.hull * m.hp), hull: Math.max(1, Math.round((ship.hullNow == null ? ship.hull : ship.hullNow) * m.hp)),
      speed: ship.speed, maneuver: ship.maneuver, dmgMult: m.atk,
      weapons: ship.weapons.filter(Boolean).map((w) => Object.assign({}, w, { cdLeft: 0, usesLeft: (DATA.weaponModels[w.model] || {}).uses ?? null })),
      effects: [], // buffs and debuffs (DATA.battleEffects, Battle.addEffect)
      dead: false, boss: ship.boss || 0, // v0.128: the Arbiter's form (1–3)
    };
  },

  // ---------- officers (DATA.officers) ----------
  // An officer's passives, applied to one of its fleet's ships at the start of a battle.
  officerPassives(u, key) {
    const o = DATA.officers[key];
    if (!o) return u;
    for (const p of o.passives) {
      if (p.stat === 'hull') { u.hullMax = Math.round(u.hullMax * (1 + p.value)); u.hull = Math.round(u.hull * (1 + p.value)); }
      else if (p.stat === 'evade') u.maneuver = Math.min(75, u.maneuver + p.value);
      else if (p.stat === 'acc') u.accMult = (u.accMult || 1) * (1 + p.value);
      else if (p.stat === 'dmgL' && u.size === 'L') u.dmgMult *= 1 + p.value;
      else if (p.stat === 'speedS' && u.size === 'S') u.speed += p.value;
      else if (p.stat === 'energy') u.energyMult = (u.energyMult || 1) * (1 + p.value);
      else if (p.stat === 'physical') u.physMult = (u.physMult || 1) * (1 + p.value);
      else if (p.stat === 'shield') { u.shieldMax = Math.round(u.shieldMax * (1 + p.value)); u.shield = Math.round(u.shield * (1 + p.value)); }
      else if (p.stat === 'dmgS' && u.size === 'S') u.dmgMult *= 1 + p.value;
      else if (p.stat === 'dmgM' && u.size === 'M') u.dmgMult *= 1 + p.value;
      else if (p.stat === 'speed') u.speed += p.value;
    }
    return u;
  },
  // What each ability does, and when Auto (and Resolve instantly) uses it.
  abilities: {
    holdline: {
      use(b) {
        for (const u of Battle.alive('player')) { u.shield = Math.min(u.shieldMax, Math.round((u.shield + u.shieldMax * 0.3) * 10) / 10); Battle.fx(b.units.indexOf(u), 'restore'); }
        return 'every ship\'s shields surge back';
      },
      wise(b) { const ps = Battle.alive('player'); const now = ps.reduce((a, u) => a + u.shield, 0), max = ps.reduce((a, u) => a + u.shieldMax, 0); return max > 0 && now < max * 0.5; },
    },
    smoke: {
      use(b) { for (const u of Battle.alive('enemy')) Battle.addEffect(u, 'blinded', 'round', 'Smoke and Mirrors'); return 'enemy gunners lose their mark until the round ends'; },
      wise(b) { return Battle.sidePower('enemy') > Battle.sidePower('player') * 0.6 && b.turn < b.order.length / 2; },
    },
    ruin: {
      use(b) {
        const t = Battle.targetFor(Battle.current());
        if (!t) return 'there is nothing to curse';
        const was = Math.round(t.shield); t.shield = 0;
        Battle.fx(b.units.indexOf(t), 'hit', { sh: was, hu: 0 });
        return `${t.name}'s shields collapse (−${was})`;
      },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && t.shield >= Math.max(12, t.shieldMax * 0.5); },
    },
    // ---- v0.85: ten more (one per new officer type, Officers.types) ----
    broadside: {
      use(b) { const a = Battle.current(); for (const w of a.weapons) w.cdLeft = 0; a.broadside = true; Battle.fx(b.units.indexOf(a), 'restore'); return `${a.name} runs out every gun`; },
      wise(b) { const a = Battle.current(), t = Battle.targetFor(a); return !!t && b.round >= 2 && a.weapons.some((w) => w.cdLeft > 0 && w.dmg >= Math.max(...a.weapons.filter((x) => x.cdLeft === 0).map((x) => x.dmg), 0)); },
    },
    repairs: {
      use(b) {
        for (const u of Battle.alive('player')) { u.hull = Math.min(u.hullMax, Math.round((u.hull + u.hullMax * 0.2) * 10) / 10); Battle.fx(b.units.indexOf(u), 'restore'); }
        return 'damage crews patch every hull';
      },
      wise(b) { const ps = Battle.alive('player'); return ps.reduce((a, u) => a + u.hull, 0) < ps.reduce((a, u) => a + u.hullMax, 0) * 0.65; },
    },
    strike: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'strike', 'round', 'Coordinated Strike'); return 'every gun fires on the same count until the round ends'; },
      wise(b) { return Battle.alive('player').length >= 2 && b.turn <= b.order.length / 3; },
    },
    evasive: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'evasive', 'battle', 'Evasive Pattern'); return 'the fleet breaks into evasive patterns'; },
      wise(b) { return b.round === 1; },
    },
    jam: {
      use(b) { for (const u of Battle.alive('enemy')) if (!u.boss) for (const w of u.weapons) w.cdLeft = Math.max(w.cdLeft, 0) + 2; return 'enemy fire control goes dark; their next shots are lost'; }, // the Arbiter is immune (v1.0.8)
      wise(b) { return b.order.slice(b.turn + 1).filter((i) => b.units[i].side === 'enemy' && !b.units[i].dead).length >= 2; },
    },
    mark: {
      use(b) { const t = Battle.targetFor(Battle.current()); if (!t) return 'there is no prey'; if (Battle.immune(t, 'marked')) { Battle.addEffect(t, 'marked'); return `${t.name} is immune; the mark slides off`; } Battle.addEffect(t, 'marked', 'battle', 'Mark the Prey'); return `${t.name} is marked for the kill`; },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && !t.boss && !Battle.hasEffect(t, 'marked') && t.hull >= Math.max(...Battle.alive('enemy').map((x) => x.hull)) * 0.9; },
    },
    brace: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'braced', 'round', 'Brace for Impact'); return 'all hands brace; incoming fire is halved until the round ends'; },
      wise(b) { return Battle.sidePower('enemy') > Battle.sidePower('player') * 0.7 && b.order.slice(b.turn + 1).filter((i) => b.units[i].side === 'enemy' && !b.units[i].dead).length >= 2; },
    },
    fervor: {
      use(b) {
        for (const u of Battle.alive('player')) { Battle.addEffect(u, 'fervor', 'battle', 'Sermon of Fire'); if (u.maint) { u.dmgMult /= DATA.maintenance.dmg; u.maint = 0; } }
        return 'the crews take up the hymn; fatigue burns away';
      },
      wise(b) { return b.round === 1 || Battle.alive('player').some((u) => u.maint); },
    },
    boarding: {
      use(b) {
        const t = Battle.targetFor(Battle.current());
        if (!t) return 'there is nothing to board';
        const d = Math.min(t.hull, Math.round(t.hullMax * 0.25 * 10) / 10);
        t.hull = Math.max(0, Math.round((t.hull - d) * 10) / 10);
        Battle.fx(b.units.indexOf(t), 'hit', { sh: 0, hu: Math.round(d) });
        if (t.hull <= 0) {
          t.dead = true;
          Battle.bossCheck();
          if (!Battle.alive('enemy').length) { Battle.say(`Marines take ${t.name}; it is destroyed!`, 'player'); Battle.finish('win'); return `${t.name} is taken`; }
          return `marines gut ${t.name}; it is destroyed`;
        }
        return `marines storm ${t.name} (−${Math.round(d)} hull)`;
      },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && (t.hull <= t.hullMax * 0.25 + 1 || (t.size === 'L' && t.hull >= t.hullMax * 0.6)); },
    },
    snare: {
      use(b) { const t = Battle.targetFor(Battle.current()); if (!t) return 'there is nothing to snare'; if (Battle.immune(t, 'snared')) { Battle.addEffect(t, 'snared'); return `${t.name} is immune; the snare finds no grip`; } Battle.addEffect(t, 'snared', 'battle', 'Gravity Snare'); return `${t.name} is caught in a gravity snare`; },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && !t.boss && !Battle.hasEffect(t, 'snared') && Battle.evasion(t) >= 20; },
    },
    // ---- v0.121: twenty-five more (one per new officer type, Officers.types) ----
    rally: {
      use(b) {
        for (const u of Battle.alive('player')) { u.shield = Math.min(u.shieldMax, Math.round((u.shield + u.shieldMax * 0.15) * 10) / 10); u.hull = Math.min(u.hullMax, Math.round((u.hull + u.hullMax * 0.1) * 10) / 10); Battle.fx(b.units.indexOf(u), 'restore'); }
        return 'the fleet rallies: shields and hulls are shored up';
      },
      wise(b) { const ps = Battle.alive('player'); const now = ps.reduce((a, u) => a + u.shield + u.hull, 0), max = ps.reduce((a, u) => a + u.shieldMax + u.hullMax, 0); return now < max * 0.7; },
    },
    aegis: {
      use(b) { const a = Battle.current(); a.shield = a.shieldMax; Battle.addEffect(a, 'braced', 'round', 'Aegis'); Battle.fx(b.units.indexOf(a), 'restore'); return `${a.name}'s shields blaze back to full, and it takes half damage until the round ends`; },
      wise(b) { const a = Battle.current(); return a.shieldMax > 0 && a.shield < a.shieldMax * 0.4 && Battle.incoming(a) > 0; },
    },
    decoy: {
      use(b) {
        const mine = Battle.alive('player').filter((x) => !Battle.hasEffect(x, 'intercept')).sort((p, q) => Battle.incoming(q) - Battle.incoming(p)).slice(0, 2);
        for (const x of mine) { Battle.addEffect(x, 'intercept', 'battle', 'Decoy Flares'); Battle.fx(b.units.indexOf(x), 'skip', { label: '⛊ DECOY' }); }
        return mine.length ? `decoys bloom around ${mine.map((x) => x.name).join(' and ')}` : 'every ship is covered already';
      },
      wise(b) { return Battle.alive('player').filter((x) => !Battle.hasEffect(x, 'intercept') && Battle.incoming(x) > 0).length >= 2; },
    },
    crossfire: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'crossfire', 'round', 'Crossfire'); return 'firing solutions cover every lane until the round ends'; },
      wise(b) { return Battle.alive('player').filter((u) => { const t = Battle.targetFor(u); return t && t.lane !== u.lane; }).length >= 2; },
    },
    sabotage: {
      use(b) { const t = Battle.targetFor(Battle.current()); if (!t) return 'there is nothing to sabotage'; if (t.boss) { Battle.fx(b.units.indexOf(t), 'skip', { label: '☠ IMMUNE' }); return `${t.name} has nothing a saboteur can touch`; } for (const w of t.weapons) w.cdLeft = Math.max(w.cdLeft, 0) + 4; Battle.fx(b.units.indexOf(t), 'skip', { label: '⚙ SABOTAGED' }); return `saboteurs wreck ${t.name}'s weapon feeds`; },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && !t.boss && Battle.threat(t) >= Math.max(...Battle.alive('enemy').map((x) => Battle.threat(x))) * 0.9 && Battle.threat(t) > 0; },
    },
    execute: {
      use(b) {
        const t = Battle.targetFor(Battle.current());
        if (!t) return 'there is no one to execute';
        if (t.hull <= t.hullMax * 0.35 && !t.boss) return Battle.wound(t, t.hull, `${t.name} is executed`); // never the Arbiter (v1.0.8)
        return Battle.wound(t, Math.round(t.hullMax * 0.15 * 10) / 10, `${t.name} survives the execution order, barely`);
      },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && !t.boss && t.hull <= t.hullMax * 0.35 && t.hull > 3; },
    },
    purge: {
      use(b) {
        let n = 0;
        for (const u of Battle.alive('player')) { const k = (u.effects || []).length; u.effects = (u.effects || []).filter((e) => (DATA.battleEffects[e.key] || {}).kind !== 'debuff'); n += k - u.effects.length; }
        for (const u of Battle.alive('enemy')) { const k = (u.effects || []).length; u.effects = (u.effects || []).filter((e) => (DATA.battleEffects[e.key] || {}).kind !== 'buff'); n += k - u.effects.length; Battle.addEffect(u, 'judged', 'battle', 'Purge'); }
        return `the Inquisition passes judgement${n ? ` and burns away ${n} effect${n > 1 ? 's' : ''}` : ''}: every enemy takes +15 % damage`;
      },
      wise(b) { return b.round === 1 || Battle.alive('player').some((u) => (u.effects || []).some((e) => (DATA.battleEffects[e.key] || {}).kind === 'debuff' && Battle.live(e))); },
    },
    breach: {
      use(b) { let sum = 0; for (const u of Battle.alive('enemy')) { const d = Math.round(u.shield * 0.4 * 10) / 10; u.shield = Math.round((u.shield - d) * 10) / 10; sum += d; if (d >= 0.5) Battle.fx(b.units.indexOf(u), 'hit', { sh: Math.round(d), hu: 0 }); } return `breaching charges strip ${Math.round(sum)} shields across the enemy line`; },
      wise(b) { const es = Battle.alive('enemy'); return es.reduce((a, u) => a + u.shield, 0) >= Math.max(30, es.reduce((a, u) => a + u.shieldMax, 0) * 0.5); },
    },
    slipstream: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'slipstream', 'battle', 'Slipstream'); return 'the fleet rides the slipstream: +4 speed for the battle'; },
      wise(b) { return b.round <= 2; },
    },
    laststand: {
      use(b) {
        const low = Battle.alive('player').filter((u) => u.hull <= u.hullMax * 0.4);
        for (const u of low) { Battle.addEffect(u, 'laststand', 'battle', 'Last Stand'); Battle.fx(b.units.indexOf(u), 'skip', { label: '✠ LAST STAND' }); }
        return low.length ? `${low.length} crippled ship${low.length > 1 ? 's swear' : ' swears'} to die fighting` : 'no ship is desperate enough';
      },
      wise(b) { return Battle.alive('player').filter((u) => u.hull <= u.hullMax * 0.4).length >= Math.min(2, Battle.alive('player').length); },
    },
    flak: {
      use(b) {
        const hot = Battle.alive('player').filter((x) => !Battle.hasEffect(x, 'intercept') && Battle.incoming(x) > 0).sort((p, q) => Battle.incoming(q) - Battle.incoming(p)).slice(0, 3);
        for (const u of hot) { Battle.addEffect(u, 'intercept', 'battle', 'Flak Screen'); Battle.fx(b.units.indexOf(u), 'skip', { label: '⛊ FLAK' }); }
        return hot.length ? `a wall of flak goes up over ${hot.map((x) => x.name).join(', ')}` : 'no ship is under fire';
      },
      wise(b) { return Battle.alive('player').filter((x) => !Battle.hasEffect(x, 'intercept') && Battle.incoming(x) > 0).length >= 2; },
    },
    terror: {
      use(b) { for (const u of Battle.alive('enemy')) Battle.addEffect(u, 'terrified', 'round', 'Terror Broadcast'); return 'a scream floods every enemy channel: their fire falters until the round ends'; },
      wise(b) { return Battle.sidePower('enemy') > Battle.sidePower('player') * 0.6 && b.order.slice(b.turn + 1).filter((i) => b.units[i].side === 'enemy' && !b.units[i].dead).length >= 2; },
    },
    minefield: {
      use(b) { for (const u of Battle.alive('enemy')) (Battle.wound(u, Math.round(u.hullMax * 0.08 * 10) / 10)); return 'mines detonate under every enemy hull'; },
      wise(b) { return Battle.alive('enemy').length >= 3; },
    },
    arc: {
      use(b) {
        const t = Battle.targetFor(Battle.current());
        if (!t) return 'the lightning finds nothing';
        const near = Battle.alive('enemy').filter((x) => x !== t && Math.abs(x.lane - t.lane) === 1);
        for (const x of near) Battle.wound(x, Math.round(x.hullMax * 0.08 * 10) / 10);
        return Battle.wound(t, Math.round(t.hullMax * 0.15 * 10) / 10, `lightning arcs through ${t.name}${near.length ? ' and its neighbours' : ''}`);
      },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && Battle.alive('enemy').filter((x) => Math.abs(x.lane - t.lane) <= 1).length >= 2; },
    },
    drones: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'drones', 'battle', 'Repair Drones'); return 'repair drones swarm the fleet: every ship mends 5 % hull each turn'; },
      wise(b) { return b.round <= 2 && Battle.alive('player').some((u) => u.hull < u.hullMax); },
    },
    vanish: {
      use(b) { const a = Battle.current(); Battle.addEffect(a, 'veiled', 'battle', 'Vanish'); Battle.fx(b.units.indexOf(a), 'skip', { label: '◌ VANISHED' }); return `${a.name} slips into the dark: it is hard to hit for the rest of the battle`; },
      wise(b) { const a = Battle.current(); return Battle.incoming(a) > 0 && Battle.unitPower(a) >= Math.max(...Battle.alive('player').map((x) => Battle.unitPower(x))) * 0.8; },
    },
    lock: {
      use(b) { const a = Battle.current(); Battle.addEffect(a, 'locked', 'round', 'Precision Lock'); return `${a.name}'s guns lock on: its shots cannot miss this round`; },
      wise(b) { const a = Battle.current(), t = Battle.targetFor(a); return !!t && a.weapons.some((w) => w.kind !== 'special' && Battle.ready(w) && Battle.hitChance(w, t, a) < 0.55); },
    },
    ammo: {
      use(b) { for (const u of Battle.alive('player')) for (const w of u.weapons) w.cdLeft = 0; return 'fresh shells and cells reach every gun: all weapons are ready'; },
      wise(b) { return Battle.alive('player').reduce((n, u) => n + u.weapons.filter((w) => w.cdLeft > 0).length, 0) >= 3; },
    },
    foresight: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'foresight', 'round', 'Foresight'); return 'the Seer calls every shot before it is fired: +30 evasion until the round ends'; },
      wise(b) { return Battle.sidePower('enemy') > Battle.sidePower('player') * 0.6 && b.turn < b.order.length / 2; },
    },
    ram: {
      use(b) {
        const a = Battle.current(), t = Battle.targetFor(a);
        if (!t) return 'there is nothing to ram';
        const self = Math.min(a.hull - 1, Math.round(a.hullMax * 0.1 * 10) / 10);
        a.hull = Math.max(1, Math.round((a.hull - self) * 10) / 10);
        Battle.fx(b.units.indexOf(a), 'hit', { sh: 0, hu: Math.round(self) });
        return Battle.wound(t, Math.round(a.hullMax * 0.3 * 10) / 10, `${a.name} rams ${t.name} at full burn`);
      },
      wise(b) { const a = Battle.current(), t = Battle.targetFor(a); return !!t && a.hull >= a.hullMax * 0.6 && a.hullMax * 0.3 >= t.hull * 0.5; },
    },
    stasis: {
      use(b) { const t = Battle.targetFor(Battle.current()); if (!t) return 'the field closes on nothing'; if (Battle.immune(t, 'stasis')) { Battle.addEffect(t, 'stasis'); return `${t.name} is immune; the stasis field shatters`; } Battle.addEffect(t, 'stasis', 1, 'Stasis Field'); Battle.fx(b.units.indexOf(t), 'skip', { label: '❄ STASIS' }); return `${t.name} freezes in a stasis field and loses its next turn`; },
      wise(b) { const t = Battle.targetFor(Battle.current()); return !!t && !t.boss && !Battle.hasEffect(t, 'stasis') && Battle.threat(t) >= Math.max(...Battle.alive('enemy').map((x) => Battle.threat(x))) * 0.8 && b.order.slice(b.turn + 1).includes(b.units.indexOf(t)); },
    },
    triage: {
      use(b) {
        const w = Battle.alive('player').reduce((p, u) => (!p || u.hull / u.hullMax < p.hull / p.hullMax ? u : p), null);
        if (!w) return 'no one needs the surgeon';
        const was = w.hull; w.hull = Math.min(w.hullMax, Math.round((w.hull + w.hullMax * 0.5) * 10) / 10); Battle.fx(b.units.indexOf(w), 'restore');
        return `surgeons rebuild ${w.name} (+${Math.round(w.hull - was)} hull)`;
      },
      wise(b) { return Battle.alive('player').some((u) => u.hull <= u.hullMax * 0.4); },
    },
    bloodoath: {
      use(b) { for (const u of Battle.alive('player')) Battle.addEffect(u, 'bloodoath', 'battle', 'Blood Oath'); return 'the fleet swears a blood oath: +25 % damage, +15 % damage taken'; },
      wise(b) { return b.round === 1 && Battle.sidePower('player') >= Battle.sidePower('enemy') * 0.8; },
    },
    shieldshare: {
      use(b) {
        const ps = Battle.alive('player').filter((u) => u.shieldMax > 0), sum = ps.reduce((a, u) => a + u.shield, 0), max = ps.reduce((a, u) => a + u.shieldMax, 0);
        if (!max) return 'there are no shields to share';
        for (const u of ps) { u.shield = Math.round(u.shieldMax * Math.min(1, (sum * 1.1) / max) * 10) / 10; Battle.fx(b.units.indexOf(u), 'restore'); }
        return 'shield power is pooled and shared out evenly (+10 %)';
      },
      wise(b) { const ps = Battle.alive('player').filter((u) => u.shieldMax > 0); return ps.some((u) => u.shield < u.shieldMax * 0.25) && ps.some((u) => u.shield > u.shieldMax * 0.6); },
    },
    gamble: {
      use(b) {
        if (Math.random() < 0.6) { for (const u of Battle.alive('enemy')) Battle.wound(u, Math.round(u.hullMax * 0.18 * 10) / 10); return 'the dice come up sixes: every enemy hull is torn open'; }
        for (const u of Battle.alive('player')) { const d = Math.min(u.hull - 1, Math.round(u.hullMax * 0.1 * 10) / 10); u.hull = Math.max(1, Math.round((u.hull - d) * 10) / 10); Battle.fx(b.units.indexOf(u), 'hit', { sh: 0, hu: Math.round(d) }); }
        return 'the dice come up ones: a reactor surge scorches the fleet';
      },
      wise(b) { return b.round === 1; },
    },
  },
  // Hull damage from an officer ability, shields or not (v0.121): kills the ship at 0 and ends the battle when the
  // last enemy falls. Returns the text (or `text` if given).
  wound(t, d, text) {
    const b = G.battle;
    d = Math.min(t.hull, Math.max(0, d));
    t.hull = Math.max(0, Math.round((t.hull - d) * 10) / 10);
    this.fx(b.units.indexOf(t), 'hit', { sh: 0, hu: Math.round(d) });
    let out = text || `${t.name} loses ${Math.round(d)} hull`;
    if (t.hull <= 0 && !t.dead) {
      t.dead = true; out += ` (${t.name} is destroyed)`;
      if (typeof Sfx !== 'undefined') Sfx.play('explode', { delay: 0.12, rate: 0.9 + Math.random() * 0.2 });
      if (t.side === 'enemy') this.bossCheck();
      if (t.side === 'enemy' && !this.alive('enemy').length && b.phase === 'fight') { this.say(`${t.name} is destroyed!`, 'player'); this.finish('win'); }
    }
    return out;
  },
  canUseOfficer() { const b = G.battle; return !!b && b.phase === 'fight' && !!b.officer && !b.officer.used && !!this.current() && this.current().side === 'player'; },
  // Use the officer's ability: once per battle, on your turn, without using the ship's turn.
  useOfficer() {
    const b = G.battle;
    if (!this.canUseOfficer()) return false;
    const o = DATA.officers[b.officer.key], ab = this.abilities[o.ability.key];
    b.officer.used = true;
    const what = ab.use(b);
    this.say(`${o.rank} ${o.name}: ${o.ability.name}! ${what.charAt(0).toUpperCase() + what.slice(1)}.`, 'player');
    this.beat('officer');
    if (typeof Sfx !== 'undefined') Sfx.play('officer');
    return true;
  },

  // The defending side chooses a fleet (or none) before a raid battle starts.
  defendWith(fleetId) {
    const b = G.battle;
    if (!b || b.phase !== 'setup') return;
    const f = fleetId ? Ships.fleet(+fleetId) : null;
    if (f && (f.mission || !f.ships.length)) return;
    b.fleetId = f ? f.id : null;
    if (f) { f.mission = { kind: 'defend', target: b.sys, phase: 'battle', eta: 0, total: 0 }; }
    b.phase = 'fight';
    this.begin();
  },

  begin() {
    const b = G.battle, s = G.systems[b.sys];
    const units = [];
    const f = b.fleetId != null ? Ships.fleet(b.fleetId) : null;
    const M = DATA.maintenance;
    if (f) for (const ship of Ships.fleetShips(f)) {
      const u = this.officerPassives(this.unitFrom(ship, 'player', ship.id), f.officer);
      if (Ships.inMaint(ship)) { u.maint = ship.maint; u.dmgMult *= M.dmg; u.shield = Math.round(u.shield * M.shields * 10) / 10; } // fatigued: in maintenance
      u.hull0 = u.hull;
      units.push(u);
    }
    b.officer = f && f.officer && DATA.officers[f.officer] ? { key: f.officer, used: false } : null;
    if (b.kind === 'attack') {
      const g = Missions.guard(s);
      if (g) Ships.fitFleet(g.ships).forEach((ship, i) => units.push(this.unitFrom(ship, 'enemy', i)));
      const def = s.owner && s.owner !== 'player' ? Ships.defenseCard(s) : null;
      if (def) units.push(this.unitFrom(def, 'enemy', 'defense'));
    } else {
      const def = Ships.defenseCard(s);
      if (def) units.push(this.unitFrom(def, 'player', 'defense'));
      b.threat.ships = Ships.fitFleet(b.threat.ships); // one fleet's space (older raids could be bigger)
      b.threat.ships.forEach((ship, i) => units.push(this.unitFrom(ship, 'enemy', i)));
    }
    b.units = units;
    this.lanes();
    b.round = 0;
    this.say(b.kind === 'attack' ? `Battle at ${s.name}: ${f ? f.name : 'your fleet'} engages ${(Missions.guard(s) || { name: DATA.factions[s.owner].name }).name}.`
      : `${b.threat.name} reaches ${s.name}!`);
    if (!this.alive('player').length) return this.finish('lose');
    if (!this.alive('enemy').length) return this.finish('win');
    this.newRound();
  },

  // ---------- lanes and targets ----------
  // Lane = position on its side, in fleet order (the Planetary Defenses take the next free lane).
  lanes() {
    for (const side of ['player', 'enemy']) G.battle.units.filter((u) => u.side === side).forEach((u, i) => { if (u.lane == null) u.lane = i; });
    this.pack();
  },
  laneCount() { return Math.max(5, ...G.battle.units.map((u) => u.lane + 1)); }, // at least five lanes, more for swarms of Small ships

  // The ship this unit shoots at: the one opposite, else by DATA.targetOrder.
  targetFor(u) {
    this.lanes();
    const foes = this.alive(u.side === 'player' ? 'enemy' : 'player');
    for (const off of DATA.targetOrder) {
      const t = foes.find((f) => f.lane === u.lane + off);
      if (t) return t;
    }
    return foes[0] || null;
  },

  // ---------- weapons ready, and buffs / debuffs (DATA.battleEffects) ----------
  // A weapon can fire: recharged, and not out of uses this battle (special weapons, DATA.weaponModels[].uses).
  ready(w) { return w.cdLeft === 0 && (w.usesLeft == null || w.usesLeft > 0); },
  // Put an effect on a ship. dur: a number = that many of its own turns; 'round' = until the round ends; 'battle' =
  // the rest of the battle. A second dose refreshes it (the longer duration wins).
  // The Arbiter (v1.0.8, a boss) is immune to every status effect that would weaken it (debuffs).
  immune(u, key) { return !!(u && u.boss && (DATA.battleEffects[key] || {}).kind === 'debuff'); },
  addEffect(u, key, dur, from) {
    if (this.immune(u, key)) { if (G.battle) this.fx(G.battle.units.indexOf(u), 'skip', { label: '☠ IMMUNE' }); return false; }
    u.effects = u.effects || [];
    const e = u.effects.find((x) => x.key === key), b = G.battle;
    const fresh = typeof dur === 'number' ? { turns: dur } : dur === 'round' ? { until: b ? b.round : 0 } : { battle: true };
    if (!e) { u.effects.push(Object.assign({ key, from: from || null }, fresh)); return; }
    if (fresh.battle) e.battle = true;
    if (fresh.turns) e.turns = Math.max(e.turns || 0, fresh.turns);
    if (fresh.until != null) e.until = Math.max(e.until ?? -1, fresh.until);
  },
  // Still running: turns left, this round, or for the battle.
  live(e) { const b = G.battle; return !!e && (e.battle || e.turns > 0 || (e.until != null && b && e.until >= b.round)); },
  hasEffect(u, key) { return !!(u.effects || []).find((e) => e.key === key && this.live(e)); },
  // The product of a multiplying modifier (dmgOut, dmgIn, hit) over a ship's running effects.
  effectMult(u, field) { return (u.effects || []).filter((e) => this.live(e)).reduce((m, e) => m * ((DATA.battleEffects[e.key] || {})[field] ?? 1), 1); },
  // The sum of an adding modifier (evade, speed).
  effectSum(u, field) { return (u.effects || []).filter((e) => this.live(e)).reduce((m, e) => m + ((DATA.battleEffects[e.key] || {})[field] || 0), 0); },
  // A ship's evasion and speed with its effects.
  evasion(u) { return Math.max(0, Math.min(75, u.maneuver + this.effectSum(u, 'evade'))); },
  speedOf(u) { return Math.max(1, u.speed + this.effectSum(u, 'speed')); },
  // At the start of a ship's turn: turn-counted effects count down one; returns the effect that makes it skip, if any.
  tickEffects(u) {
    if (!u.effects || !u.effects.length) return null;
    const skip = u.effects.find((e) => e.turns > 0 && (DATA.battleEffects[e.key] || {}).skip) || null;
    for (const e of u.effects) if (e.turns != null) e.turns--;
    u.effects = u.effects.filter((e) => this.live(e));
    return skip;
  },
  // At a new round: effects that lasted "until the round ends" are over.
  endRoundEffects() { for (const u of G.battle.units) if (u.effects && u.effects.length) u.effects = u.effects.filter((e) => this.live(e)); },

  // ---------- turn flow ----------
  alive(side) { return G.battle.units.filter((u) => u.side === side && !u.dead); },
  current() { const b = G.battle; return b && b.phase === 'fight' ? b.units[b.order[b.turn]] : null; },
  // Is the game waiting for the player to pick an action?
  waiting() { const u = this.current(); return !!u && u.side === 'player' && !G.battle.auto; },

  newRound() {
    const b = G.battle;
    b.round++;
    if (b.round > this.maxRounds) return this.finish(b.kind === 'attack' ? 'draw' : 'win');
    // fastest first; ties broken at random
    this.endRoundEffects();
    b.order = b.units.map((u, i) => ({ i, k: this.speedOf(u) + Math.random() * 0.5 })).filter((x) => !b.units[x.i].dead).sort((a, c) => c.k - a.k).map((x) => x.i);
    b.turn = 0;
    this.say(`— Round ${b.round} —`);
    this.startTurn();
  },

  startTurn() {
    const b = G.battle;
    while (b.turn < b.order.length && b.units[b.order[b.turn]].dead) b.turn++;
    if (b.turn >= b.order.length) return this.newRound();
    const u = b.units[b.order[b.turn]];
    for (const w of u.weapons) w.cdLeft = Math.max(0, w.cdLeft - 1);
    if (u.restoreCd > 0) u.restoreCd--;
    const skip = this.tickEffects(u);
    const regen = this.effectSum(u, 'regen'); // Repair Drones (v0.121)
    if (regen && u.hull < u.hullMax) { u.hull = Math.min(u.hullMax, Math.round((u.hull + u.hullMax * regen) * 10) / 10); this.fx(b.units.indexOf(u), 'restore'); }
    if (skip) { const d = DATA.battleEffects[skip.key]; this.say(`${u.name} is ${d.name.toLowerCase()} and loses its turn${skip.turns > 0 ? ` (${skip.turns} more)` : ''}.`, u.side === 'player' ? 'enemy' : 'player'); this.fx(b.units.indexOf(u), 'skip', { label: `${d.icon} ${d.name.toUpperCase()}` }); return this.endTurn(); }
    if (!u.weapons.some((w) => this.ready(w))) { this.say(`${u.name} recharges its weapons.`); return this.endTurn(); }
  },

  // v0.128: the Arbiter does not stay down until its last form (Void.rise). Returns true if it rose.
  bossCheck() {
    const b = G.battle;
    if (!b || b.lab || typeof Void === 'undefined') return false;
    let rose = false;
    for (const u of b.units) if (u.side === 'enemy' && u.dead && u.boss && u.boss < 3) rose = Void.rise(b, u) || rose;
    return rose;
  },
  endTurn() {
    const b = G.battle;
    this.bossCheck();
    if (!this.alive('enemy').length) return this.finish('win');
    if (!this.alive('player').length) return this.finish('lose');
    b.turn++;
    this.startTurn();
  },

  // Advance one step for a computer-controlled ship (enemy, or yours on Auto). Returns false if waiting for the player.
  step() {
    const b = G.battle;
    if (!b || b.phase !== 'fight') return false;
    const u = this.current();
    if (!u) return false;
    if (u.side === 'player' && !b.auto) return false;
    if (u.side === 'player' && this.canUseOfficer() && this.abilities[DATA.officers[b.officer.key].ability.key].wise(b)) { this.useOfficer(); if (b.phase !== 'fight') return true; }
    const sw = this.swapWorth(u);
    if (sw >= 0) { this.swap(u, sw); return true; }
    if (this.restoreWorth(u)) { this.restore(u); return true; }
    const pick = this.choose(u);
    if (pick) this.fire(u, pick.w, pick.t); else { this.say(`${u.name} holds.`); this.beat('hold', u); this.endTurn(); }
    return true;
  },

  // ---------- swapping formation ----------
  // The ship (or wreck) in a lane on a side, or null if the lane is empty.
  inLane(side, lane) { return G.battle.units.find((x) => x.side === side && x.lane === lane) || null; },
  // Moving works like reordering a list: the ship is taken out of its lane and put into the new one, and
  // every ship (or wreck) in between slides one lane towards the gap it left. Wrecks keep their place in the
  // row, and a ship can only move within the row (lanes 0 to the number of ships on its side − 1), so the row
  // never gets holes. Planetary Defenses move like any ship.
  pushed(u, lane) {
    const a = u.lane, lo = Math.min(a, lane), hi = Math.max(a, lane), dir = lane > a ? -1 : 1;
    return G.battle.units.filter((x) => x !== u && x.side === u.side && x.lane >= lo && x.lane <= hi).map((x) => [x, x.lane + dir]);
  },
  rowSize(side) { return G.battle.units.filter((x) => x.side === side).length; },
  canSwapTo(u, lane) {
    return !u.dead && lane !== u.lane && lane >= 0 && lane < this.rowSize(u.side);
  },
  // Close any holes in a row (older saves, or rows that started with gaps), keeping the order.
  pack() {
    for (const side of ['player', 'enemy']) G.battle.units.filter((u) => u.side === side).sort((a, c) => a.lane - c.lane).forEach((u, i) => { u.lane = i; });
  },
  // Apply a move (returns a function that undoes it, for the computer's what-if checks).
  shift(u, lane) {
    const moves = this.pushed(u, lane), old = [[u, u.lane], ...moves.map(([x]) => [x, x.lane])];
    for (const [x, l] of moves) x.lane = l;
    u.lane = lane;
    return () => { for (const [x, l] of old) x.lane = l; };
  },
  // Instead of firing, move to any lane on its side, pushing the ships in between aside. Uses the turn.
  swap(u, lane) {
    if (!this.canSwapTo(u, lane)) return false;
    const moved = this.pushed(u, lane).filter(([x]) => !x.dead).length;
    // what the board animates (v0.109): every ship that changes lane slides from its old lane (dl = old − new)
    const b = G.battle, before = new Map(b.units.filter((x) => x.side === u.side).map((x) => [x, x.lane]));
    this.shift(u, lane);
    b.moves = { t: Date.now(), list: [...before].filter(([x, l]) => x.lane !== l).map(([x, l]) => [b.units.indexOf(x), l - x.lane]) };
    this.beat('swap', u);
    this.fx(b.units.indexOf(u), 'move', { label: `⇄ LANE ${lane + 1}` });
    u.swapped = G.battle.round;
    this.say(`${u.name} moves to lane ${lane + 1}${moved ? `; ${moved === 1 ? 'one ship makes' : moved + ' ships make'} room` : ''}.`, u.side);
    this.endTurn();
    return true;
  },
  // The player's swap to a lane (0-based).
  swapTurn(lane) {
    const u = this.current();
    if (!u || u.side !== 'player') return false;
    return this.swap(u, lane);
  },
  // Best expected shot a ship could take right now (ready weapons only).
  bestShot(u) {
    const t = this.targetFor(u);
    if (!t) return 0;
    return Math.max(0, ...u.weapons.filter((w) => this.ready(w)).map((w) => this.expected(u, w, t)));
  },
  // Computer side: is a swap clearly better than shooting? Tries every lane, comparing this ship and the
  // ship it would trade places with, before and after. Returns the lane, or -1.
  swapWorth(u) {
    if (u.swapped != null && u.swapped >= G.battle.round - 1) return -1; // no shuffling back and forth
    if (!u.weapons.some((w) => this.ready(w))) return -1;
    const now = this.bestShot(u);
    let best = -1, bestGain = 0;
    for (let lane = 0; lane < this.laneCount(); lane++) {
      if (!this.canSwapTo(u, lane)) continue;
      // compare this ship and every ship it would push, before and after the move
      const mates = this.pushed(u, lane).map(([x]) => x).filter((x) => !x.dead);
      const before = now + mates.reduce((a, x) => a + this.bestShot(x), 0);
      const undo = this.shift(u, lane);
      const after = this.bestShot(u) + mates.reduce((a, x) => a + this.bestShot(x), 0);
      undo();
      // moving costs this turn's shot, so the new formation must pay for it soon
      const gain = after - before - now * 0.6;
      if (gain > bestGain && after > before * 1.4) { bestGain = gain; best = lane; }
    }
    return best;
  },

  // Fleet power of a side right now (living ships, current shields and hull): like Ships.power.
  unitPower(u) {
    if (u.dead) return 0;
    const dmg = u.weapons.reduce((a, w) => a + (w.kind === 'special' ? (this.ready(w) || w.usesLeft == null ? Ships.weaponValue(w) : 0) : w.dmg * u.dmgMult / (1 + w.cd * 0.6)), 0);
    return (u.shield + u.hull) * 0.25 + dmg * 2 + u.speed;
  },
  sidePower(side) { return Math.round(G.battle.units.filter((u) => u.side === side).reduce((a, u) => a + this.unitPower(u), 0)); },

  // The player's action: which weapon to fire. The target is automatic.
  // tIdx: a unit index, for a special weapon you aim: one of your own ships (the Interceptor Missile) or any enemy (the Virus SLCM, v0.119).
  act(wIdx, tIdx) {
    const u = this.current();
    if (!u || u.side !== 'player') return false;
    const w = u.weapons[wIdx], t = tIdx != null && G.battle.units[tIdx] ? G.battle.units[tIdx] : this.targetFor(u);
    if (!w || !this.ready(w) || !t) return false;
    G.battle.aimed = tIdx != null ? t : null; // a target the player picked (Virus SLCM, v0.119); special() reads it once
    this.fire(u, w, t);
    return true;
  },

  // Floating labels over a card (MISS, RESTORED) that stay up for a while: DATA.battleFxMs.
  // A hit also records the damage: sh (shields) and hu (hull), shown as numbers and two small animations.
  fx(unit, kind, data) {
    const b = G.battle, now = Date.now();
    b.fx = (b.fx || []).filter((f) => now - f.t < DATA.battleFxMs && f.unit !== unit);
    b.fx.push(Object.assign({ unit, kind, t: now }, data));
    if (typeof Sfx !== 'undefined') {
      const rate = 0.94 + Math.random() * 0.12;
      if (kind === 'miss') Sfx.play('miss', { rate });
      else if (kind === 'restore') Sfx.play('restore');
      else if (kind === 'hit') Sfx.play(data && data.hu > 0 ? 'hull' : 'shield', { rate });
    }
  },

  // The pause after an action (DATA.battlePace[kind]) before the next computer-controlled ship acts, and what the
  // board shows meanwhile: the acting ship (from) and its weapon (v0.109). Only the screen's ticker waits for it.
  beat(kind, a, w) {
    const b = G.battle;
    b.beat = { kind, t: Date.now(), ms: DATA.battlePace[kind] || 1000, from: a ? b.units.indexOf(a) : -1, w: w ? w.name : '', side: a ? a.side : '' };
  },

  // ---------- restore ----------
  // Instead of firing: hold position and patch up (DATA.restore of the ship's max shields and hull).
  restoreGain(u) {
    return { shield: Math.min(u.shieldMax - u.shield, Math.round(u.shieldMax * DATA.restore.shield)),
             hull: Math.min(u.hullMax - u.hull, Math.round(u.hullMax * DATA.restore.hull)) };
  },
  canRestore(u) { if ((u.restoreCd || 0) > 0) return false; const g = this.restoreGain(u); return g.shield > 0 || g.hull > 0; },
  restore(u) {
    if (!u || !this.canRestore(u)) return false;
    const g = this.restoreGain(u);
    u.shield += g.shield; u.hull += g.hull;
    const parts = [g.shield && `${g.shield} shield`, g.hull && `${g.hull} hull`].filter(Boolean).join(' and ');
    this.say(`${u.name} holds position and restores ${parts}.`, u.side);
    u.restoreCd = DATA.restore.cd + 1; // counts down at the start of each of its turns: unavailable for the next cd turns
    G.battle.lastHit = { to: G.battle.units.indexOf(u), t: Date.now(), restore: true };
    this.fx(G.battle.units.indexOf(u), 'restore');
    this.beat('restore', u);
    this.endTurn();
    return true;
  },
  // The player's Restore.
  restoreTurn() {
    const u = this.current();
    if (!u || u.side !== 'player') return false;
    return this.restore(u);
  },
  // Computer side: worth restoring instead of shooting? Only a hurt ship, and only when its shot is weak.
  restoreWorth(u) {
    if (u.hull > u.hullMax * 0.5 || !this.canRestore(u)) return false;
    const g = this.restoreGain(u);
    return (g.shield * 0.6 + g.hull) * 0.6 > this.bestShot(u);
  },

  // Play the rest of the battle instantly (both sides on Auto).
  resolve() {
    const b = G.battle;
    if (!b || b.phase !== 'fight') return;
    b.auto = true;
    let guard = 0;
    Sfx.quiet = true; // skipping to the end: no shot-by-shot sounds, only the result
    try { while (G.battle === b && b.phase === 'fight' && guard++ < 2000) this.step(); } finally { Sfx.quiet = false; }
    if (b.phase === 'over' && b.result) Sfx.play(b.result === 'win' ? 'victory' : 'defeat');
  },

  retreat() {
    const b = G.battle;
    if (!b || b.phase !== 'fight') return;
    this.say('Your ships break off and run.');
    this.finish(b.kind === 'attack' ? 'retreat' : 'lose');
  },

  // ---------- damage ----------
  sizeMult(a, t) {
    if (DATA.sizes[a.size].beatsAll && a.size !== t.size) return DATA.sizeAdvantage; // v1.0.7: the Arbiter (size X)
    if (DATA.sizes[t.size].beatsAll) return 1;
    if (DATA.sizes[a.size].beats === t.size) return DATA.sizeAdvantage;
    if (DATA.sizes[t.size].beats === a.size) return DATA.sizeDisadvantage;
    return 1;
  },
  // a = attacker (for the lane and tracking penalties); without it, the chance as if shooting straight ahead
  hitChance(w, t, a) {
    const lane = a && a.lane !== t.lane && !this.effectSum(a, 'flank') ? DATA.offLaneHit : 1; // Crossfire (v0.121) lifts it
    const track = a && a.size === 'L' && t.size === 'S' ? DATA.largeVsSmallHit : 1; // big guns can't track small ships
    const aug = a && a.side === 'player' ? State.mods().acc * (a.accMult || 1) : 1; // Targeting Augurs, officer passives
    const size = (a && DATA.sizes[a.size] && DATA.sizes[a.size].accuracy) || 1; // Small ships are more accurate (DATA.sizes accuracy)
    const fx = (a ? this.effectMult(a, 'hit') : 1) * this.effectMult(t, 'hitIn'); // buffs / debuffs (DATA.battleEffects; hitIn: Vanish)
    if (a && this.effectSum(a, 'sure')) return 1; // Precision Lock (v0.121)
    return Math.max(0.05, Math.min(1, (w.acc / 100) * (1 - this.evasion(t) / 100) * lane * track * aug * size * fx));
  },

  // Damage a weapon would do right now: { shield, hull } taken off the target (before randomness).
  preview(a, w, t, roll = 1) {
    if (w.kind === 'special') return { shield: 0, hull: 0 }; // special weapons do no damage (Battle.special)
    const dt = DATA.damageTypes[w.kind];
    const b = G.battle, round = b && b.round;
    const officer = a.broadside ? 1.5 : 1; // Full Broadside; the other abilities work through effects (DATA.battleEffects)
    const base = w.dmg * a.dmgMult * (w.kind === 'energy' ? a.energyMult || 1 : w.kind === 'physical' ? a.physMult || 1 : 1) * this.sizeMult(a, t) * roll * officer * this.effectMult(a, 'dmgOut') * this.effectMult(t, 'dmgIn');
    let toShield = 0, toHull = 0;
    if (t.shield > 0) {
      const eff = base * dt.shield;
      if (eff <= t.shield) toShield = eff;
      else { toShield = t.shield; toHull = base * (1 - t.shield / eff) * dt.hull; }
    } else toHull = base * dt.hull;
    return { shield: toShield, hull: Math.min(t.hull, toHull) };
  },

  fire(a, w, t) {
    const b = G.battle;
    this.beat(w.kind === 'special' ? 'special' : 'fire', a, w);
    if (w.kind === 'special') return this.special(a, w, t);
    w.cdLeft = w.cd + 1;
    const broadside = a.broadside; a.broadside = false; // Full Broadside lasts one shot, hit or miss
    const across = a.lane !== t.lane ? ' (across lanes)' : '';
    if (Math.random() > this.hitChance(w, t, a)) {
      this.say(`${a.name} fires ${w.name} at ${t.name}${across}: missed.`, a.side);
      b.lastHit = { from: b.units.indexOf(a), to: b.units.indexOf(t), t: Date.now(), miss: true };
      this.fx(b.units.indexOf(t), 'miss');
      return this.endTurn();
    }
    a.broadside = broadside;
    // a ship covered by an Interceptor Missile (DATA.battleEffects.intercept, v0.105): the hit is shot down, the cover used up
    const cover = (t.effects || []).find((e) => (DATA.battleEffects[e.key] || {}).block && this.live(e));
    if (cover) {
      t.effects = t.effects.filter((e) => e !== cover);
      a.broadside = false;
      this.say(`${a.name} fires ${w.name} at ${t.name}${across}: an interceptor shoots it down.`, a.side);
      b.lastHit = { from: b.units.indexOf(a), to: b.units.indexOf(t), t: Date.now(), miss: true };
      this.fx(b.units.indexOf(t), 'skip', { label: '⛊ INTERCEPTED' });
      return this.endTurn();
    }
    const d = this.preview(a, w, t, U.rand(0.9, 1.1));
    a.broadside = false;
    t.shield = Math.max(0, Math.round((t.shield - d.shield) * 10) / 10);
    t.hull = Math.max(0, Math.round((t.hull - d.hull) * 10) / 10);
    const sm = this.sizeMult(a, t);
    const parts = [];
    if (d.shield >= 0.5) parts.push(`${Math.round(d.shield)} shield`);
    if (d.hull >= 0.5) parts.push(`${Math.round(d.hull)} hull`);
    let line = `${a.name} hits ${t.name}${across} with ${w.name}: ${parts.join(' + ') || 'no damage'}${sm > 1 ? ' (size advantage!)' : sm < 1 ? ' (size disadvantage)' : ''}.`;
    if (t.hull <= 0) { t.dead = true; line += ` ${t.name} is destroyed!`; if (typeof Sfx !== 'undefined') Sfx.play('explode', { delay: 0.12, rate: 0.9 + Math.random() * 0.2 }); }
    this.say(line, a.side);
    b.lastHit = { from: b.units.indexOf(a), to: b.units.indexOf(t), t: Date.now() };
    this.fx(b.units.indexOf(t), 'hit', { sh: Math.round(d.shield), hu: Math.round(d.hull) });
    this.endTurn();
  },

  // Enemy (and Auto) choice: the target is fixed by lane; pick the weapon with the best expected damage.
  choose(u) {
    const t = this.targetFor(u);
    if (!t) return null;
    let best = null;
    for (const w of u.weapons) {
      if (!this.ready(w)) continue;
      const v = this.expected(u, w, t) * U.rand(0.9, 1.1);
      if (w.kind === 'special' && v <= 0) continue; // a special weapon only when it is worth it
      if (!best || v > best.v) best = { w, t, v };
    }
    return best;
  },
  // ---------- special weapons (DATA.weaponModels[].effect) ----------
  // Fire a special weapon: no damage, an effect. Uses its cooldown and one of its uses this battle.
  special(a, w, t) {
    const b = G.battle, m = DATA.weaponModels[w.model] || {}, ai = b.units.indexOf(a), ti = b.units.indexOf(t);
    w.cdLeft = w.cd + 1;
    const aimed = b.aimed; b.aimed = null;
    w.fired = (w.fired || 0) + 1; // on the battle copy only (Combat Lab statistics)
    if (w.usesLeft != null) w.usesLeft--;
    b.lastHit = { from: ai, to: ti, t: Date.now() };
    if (m.effect === 'overdrive' && t.boss) {
      // v1.0.8: the Arbiter is immune: the overload breaks against it, and the ship that tried it survives, spent
      this.fx(ti, 'skip', { label: '☠ IMMUNE' });
      this.say(`${a.name} overloads its slipspace generator at ${t.name}, but the rift folds around it and the overload dies in the dark. The Arbiter is untouched.`, a.side);
    } else if (m.effect === 'overdrive') {
      // both ships are gone: the target first, then the ship that overloaded its drive
      for (const x of [t, a]) { x.shield = 0; x.hull = 0; x.dead = true; this.fx(b.units.indexOf(x), 'skip', { label: '✦ OVERDRIVE' }); }
      if (typeof Sfx !== 'undefined') Sfx.play('explode', { delay: 0.12, rate: 0.7 });
      this.say(`${a.name} overloads its slipspace generator: ${a.name} and ${t.name} are torn out of space!`, a.side);
    } else if (m.effect === 'emp') {
      for (const x of b.units) if (!x.dead && x.shield > 0) { x.shield = 0; this.fx(b.units.indexOf(x), 'skip', { label: '⚡ SHIELDS DOWN' }); }
      this.say(`${a.name} fires an EMP Shock: every shield in the battle collapses.`, a.side);
    } else if (m.effect === 'virus') {
      // guided (v0.104): the missile flies to any lane with no across-lanes penalty. You pick its target (v0.119, the
      // aimed enemy, if alive and not hacked yet); the computer, or an aim that no longer holds, takes the most
      // dangerous enemy not already hacked (Battle.guidedTarget).
      t = aimed && aimed.side !== a.side && !aimed.dead && !this.hasEffect(aimed, 'hacked') ? aimed : this.guidedTarget(a) || t;
      const across = a.lane !== t.lane ? ' (guided)' : '';
      b.lastHit.to = b.units.indexOf(t);
      if (t.boss) { this.fx(b.units.indexOf(t), 'skip', { label: '☠ IMMUNE' }); this.say(`${a.name}'s ${w.name} reaches ${t.name}${across}, and finds nothing there to hack. The Arbiter is immune.`, a.side); return this.endTurn(); }
      this.addEffect(t, 'hacked', 2, a.name); // special weapons never miss (v0.105)
      this.say(`${a.name}'s ${w.name} hits ${t.name}${across}: its systems are hacked for 2 turns (+25 % damage taken).`, a.side);
      this.fx(b.units.indexOf(t), 'skip', { label: '☣ HACKED' });
    } else if (m.effect === 'summon') {
      // v1.0.7: the Arbiter calls two minions, if none of them is left (Void.summon)
      if (typeof Void !== 'undefined') Void.summon(b, a);
    } else if (m.effect === 'interceptor') {
      // v0.105: covers one ship of its own side (the one passed in, else the one under the heaviest fire)
      const own = t && t.side === a.side && !t.dead ? t : this.protectTarget(a);
      if (own) {
        this.addEffect(own, 'intercept', 'battle', a.name);
        b.lastHit = { from: ai, to: b.units.indexOf(own), t: Date.now() };
        this.say(`${a.name} launches ${w.name}: it stands guard over ${own === a ? 'itself' : own.name}, ready to take down the next shot.`, a.side);
        this.fx(b.units.indexOf(own), 'skip', { label: '⛊ COVERED' });
      }
    }
    return this.endTurn();
  },
  // How dangerous a ship is: its best expected shot with a gun at the ship it would target.
  threat(x) {
    const t = this.targetFor(x);
    return t ? Math.max(0, ...x.weapons.filter((w) => w.kind !== 'special').map((w) => this.expected(x, w, t))) : 0;
  },
  // Incoming fire on a ship: the best shot among the enemies whose lane target it is (what an Interceptor would stop).
  incoming(x) {
    const foes = this.alive(x.side === 'player' ? 'enemy' : 'player');
    return Math.max(0, ...foes.filter((f) => this.targetFor(f) === x).map((f) => this.threat(f)));
  },
  // The Interceptor Missile's ship for the computer (v0.105): its own ship under the heaviest fire, not covered yet.
  protectTarget(u) {
    const mine = this.alive(u.side).filter((x) => !this.hasEffect(x, 'intercept'));
    return mine.reduce((best, x) => (!best || this.incoming(x) > this.incoming(best) ? x : best), null);
  },
  // The Virus SLCM's target (v0.104): the most dangerous enemy that isn't hacked already, or null.
  guidedTarget(u) {
    const foes = this.alive(u.side === 'player' ? 'enemy' : 'player').filter((x) => !x.boss && !this.hasEffect(x, 'hacked')); // never the immune Arbiter
    return foes.reduce((best, x) => (!best || this.threat(x) > this.threat(best) ? x : best), null);
  },
  // The computer's worth of a special weapon now, on the scale of expected damage (0 = not worth firing).
  specialWorth(u, w, t) {
    const m = DATA.weaponModels[w.model] || {}, foe = u.side === 'player' ? 'enemy' : 'player';
    const life = (x) => x.shield * 0.6 + x.hull;
    if (m.effect === 'overdrive') { // trade up: only for a target clearly worth more than this ship (never the immune Arbiter)
      if (t && t.boss) return 0;
      const gain = this.unitPower(t) - this.unitPower(u) * 1.3;
      return gain > 0 ? (life(t) + gain) * 1.5 : 0;
    }
    if (m.effect === 'emp') { // when the enemy holds more shields than this side (and enough to matter)
      const theirs = this.alive(foe).reduce((a, x) => a + x.shield, 0), ours = this.alive(u.side).reduce((a, x) => a + x.shield, 0);
      return theirs > ours * 1.05 && theirs > 20 ? (theirs - ours) * 1.2 + 10 : 0;
    }
    if (m.effect === 'virus') { // two of the target's turns lost (the guided target, not the one in the lane)
      const g = this.guidedTarget(u);
      if (!g) return 0;
      return this.threat(g) * 1.6 + (g.shield * 0.6 + g.hull) * 0.1; // its lost turns, and the extra damage it takes (never misses)
    }
    if (m.effect === 'summon') { // v1.0.7: only when none of its minions is left, and then it is worth a lot
      return this.alive(u.side).some((x) => x !== u && !x.boss) ? 0 : 200;
    }
    if (m.effect === 'interceptor') { // the next hit on its most threatened ship, if that ship isn't covered yet
      const p = this.protectTarget(u);
      return p ? this.incoming(p) * 0.9 : 0;
    }
    return 0;
  },

  // Expected value of a shot (hull counts more, kills count most).
  expected(u, w, t) {
    if (w.kind === 'special') return this.specialWorth(u, w, t);
    const d = this.preview(u, w, t);
    let v = (d.shield * 0.6 + d.hull) * this.hitChance(w, t, u);
    if (d.hull >= t.hull) v *= 2.5;
    return v;
  },

  say(text, side) {
    const b = G.battle;
    b.log.push({ t: text, s: side || '' });
    if (b.log.length > 80) b.log.shift();
  },

  // ---------- the end ----------
  finish(result) {
    const b = G.battle, s = G.systems[b.sys];
    b.phase = 'over';
    b.result = result;
    if (typeof Sfx !== 'undefined') Sfx.play(result === 'win' ? 'victory' : 'defeat', { delay: 0.5 }); // after the last shot lands
    const m = State.mods();
    const myLost = [], theirLost = [], buried = [], blueprints = {};
    // every surviving ship goes into maintenance, longer the more of its hull it lost (DATA.maintenance)
    const mine = b.units.filter((x) => x.side === 'player' && x.ref !== 'defense');
    const fl = b.fleetId != null ? Ships.fleet(b.fleetId) : null;
    const maintNote = [];
    for (const u of mine.filter((x) => !x.dead)) {
      const ship = G.ships[u.ref];
      if (!ship) continue;
      ship.maint = Math.max(ship.maint || 0, Ships.maintCycles(u.hullMax ? Math.max(0, (u.hull0 ?? u.hullMax) - u.hull) / u.hullMax : 0));
      maintNote.push(`${ship.name} ${ship.maint}`);
    }
    b.maint = maintNote.length ? `In maintenance (Cycles): ${maintNote.join(', ')}.` : '';
    // your ships: losses are permanent, damage carries over
    for (const u of mine) {
      const ship = G.ships[u.ref];
      if (!ship) continue;
      if (u.dead) {
        myLost.push(ship.name); if (Ships.bury(ship, `the battle at ${s.name}`)) buried.push(ship.name); delete G.ships[u.ref];
        const bp = Ships.blueprintRoll(ship, DATA.blueprints.ownChance); // v0.112: a lost ship may leave a blueprint
        if (bp) blueprints[bp] = (blueprints[bp] || 0) + 1;
      } else ship.hullNow = Math.max(1, Math.round(u.hull / m.hp));
    }
    // v0.112: every enemy ship destroyed may leave a blueprint of its rarity (paid out now, win or lose)
    for (const u of b.units.filter((x) => x.side === 'enemy' && x.dead && x.ref !== 'defense')) {
      const bp = Ships.blueprintRoll(u, DATA.blueprints.enemyChance);
      if (bp) blueprints[bp] = (blueprints[bp] || 0) + 1;
    }
    // their ships
    const enemyShips = b.kind === 'attack' ? (s.guard ? s.guard.ships : []) : b.threat.ships;
    const deadIdx = new Set();
    for (const u of b.units.filter((x) => x.side === 'enemy' && x.ref !== 'defense')) {
      const ship = enemyShips[u.ref];
      if (!ship) continue;
      if (u.dead) { theirLost.push(ship.name); deadIdx.add(u.ref); } else ship.hullNow = Math.max(1, Math.round(u.hull));
    }
    const survivors = enemyShips.filter((x, i) => !deadIdx.has(i));
    if (b.kind === 'attack' && s.guard) s.guard.ships = survivors;
    if (b.kind === 'defend') b.threat.ships = survivors;

    // the enemy's name, read before a capture changes the system's owner (it read "The Last Covenant" after a capture)
    const enemyName = b.kind === 'attack' ? (s.guard && s.guard.name) || (DATA.factions[s.owner] || {}).name || 'Pirates' : b.threat.name;
    const won = result === 'win';
    let outcome = '', gains = { res: {}, weapons: [], blueprints };
    if (won) {
      Voice.trigger('win', true);
      G.stats.battlesWon++;
      // for the achievements (js/achievements.js)
      if (b.kind === 'defend') G.stats.raidsRepelled = (G.stats.raidsRepelled || 0) + 1;
      if (b.kind === 'attack' && s.guard && s.guard.owner === 'pirate') {
        G.stats.piratesBeaten = (G.stats.piratesBeaten || 0) + 1;
        if (s.guard.name === 'Pirate Warlord') G.stats.warlordsBeaten = (G.stats.warlordsBeaten || 0) + 1;
      }
      if (b.kind === 'attack' && s.owner && s.owner !== 'player') (G.stats.captured = G.stats.captured || {})[s.owner] = ((G.stats.captured || {})[s.owner] || 0) + 1;
      if (b.units.filter((x) => x.side === 'enemy' && x.ref !== 'defense').length >= 5 && !b.units.some((x) => x.side === 'player' && x.ref !== 'defense' && x.dead)) G.stats.flawless = (G.stats.flawless || 0) + 1;
      // wrecks may leave usable weapons behind (monster claws are no use to anyone)
      const drops = [];
      b.units.filter((x) => x.side === 'enemy' && x.dead && x.ref !== 'defense' && !DATA.shipTypes[x.type].monster).forEach((x) => {
        if (Math.random() < 0.3 && x.weapons.length) { const w = Object.assign({}, U.pick(x.weapons)); delete w.cdLeft; delete w.usesLeft; w.id = 'w' + (G.nextWeaponId++); drops.push(Ships.armoryAdd(w) ? w.name : `${w.name} (auto-scrapped)`); }
      });
      const killed = b.units.filter((x) => x.side === 'enemy' && x.dead && x.ref !== 'defense');
      const shards = Math.round((DATA.battleShards.base + DATA.battleShards.perKill * killed.length) * 100) / 100;
      G.res.crypto = Math.round((G.res.crypto + shards) * 100) / 100;
      // salvage: half the hull cost of every enemy ship destroyed (DATA.battleSalvage), at this game's prices
      const salvage = {};
      for (const x of killed) {
        if (!DATA.sizes[x.size]) continue;
        for (const [k, v] of Object.entries(Ships.buildCost(x.size))) salvage[k] = (salvage[k] || 0) + v * DATA.battleSalvage;
      }
      for (const k in salvage) { salvage[k] = Math.floor(salvage[k]); if (salvage[k] > 0) G.res[k] += salvage[k]; else delete salvage[k]; }
      gains = { res: Object.assign({}, salvage, shards > 0 ? { crypto: shards } : {}), weapons: drops, blueprints };
      outcome = `Victory. +${shards} Crypto Shards${Object.keys(salvage).length ? `, salvage ${Object.entries(salvage).map(([k, v]) => `${v} ${DATA.resources[k].name}`).join(', ')}` : ''}.${drops.length ? ` Salvaged ${drops.join(', ')}.` : ''}`;
      if (b.kind === 'attack') {
        if (s.owner && s.owner !== 'player') {
          const old = Colonies.capture(s.id, 'player');
          s.guard = null;
          G.stats.coloniesTaken++;
          Explore.reveal(s.id);
          outcome += ` ${s.name} falls to the Covenant. Survivors of ${DATA.factions[old].name} are put to work.`;
          // v0.127: an empire's headquarters: the spoils, and the empire is broken
          if (G.ai[old] && G.ai[old].homeId === s.id && !G.ai[old].hqFallen) {
            const f = AI.hqFall(old, s);
            outcome += f.text;
            for (const [k, v] of Object.entries(f.res)) gains.res[k] = (gains.res[k] || 0) + v;
            for (const [r, n] of Object.entries(f.bp)) blueprints[r] = (blueprints[r] || 0) + n;
            gains.weapons = [...(gains.weapons || []), ...f.weapons];
          }
        } else {
          s.guard = null;
          outcome += ` ${s.name} is clear.`;
        }
        if (typeof Void !== 'undefined') outcome += Void.afterBattle(b, s, true); // v0.128: the Arbiter slain
      } else outcome += ` ${s.name} holds.`;
    } else {
      G.stats.battlesLost++;
      if (b.kind === 'defend') {
        const att = b.threat.owner;
        Colonies.capture(s.id, att);
        s.guard = { owner: att, name: DATA.factions[att].short + ' Garrison', ships: Ships.fitFleet(survivors) };
        outcome = `Defeat. ☠ ${s.name} has fallen to ${DATA.factions[att].name}. Its people will not be seen again.`;
      } else outcome = result === 'retreat' ? 'Your ships withdraw.' : result === 'draw' ? 'Neither side breaks. Your ships withdraw.' : 'Defeat. Your ships are gone, and so are their crews.';
      if (b.kind === 'attack' && typeof Void !== 'undefined') outcome += Void.afterBattle(b, s, false); // v0.128: the Arbiter keeps its form
    }
    if (Object.keys(blueprints).length) outcome += ` Blueprints recovered: ${Ships.bpText(blueprints)}.`;
    this.say(outcome);
    const rep = { c: G.cycle, sys: s.name, enemy: enemyName, myLost, theirLost, outcome, won, lost: !won, gains: gains.res, blueprints };
    const relief = Ships.all().length ? null : Ships.checkRelief(); // pity: the first time every ship is gone (DATA.pity)
    b.report = { result, sys: s.name, enemy: enemyName, myLost, theirLost, gains, maint: maintNote, buried, relief: relief ? Ships.fleetShips(relief).map((x) => `${DATA.shipRarities[x.rarity].name} ${DATA.shipTypes[x.type].name}`) : null };
    if (buried.length) Log.add(`☩ ${buried.join(', ')} ${buried.length > 1 ? 'are' : 'is'} laid in the Graveyard. On Learning, a fallen ship can be revived in the Hangar for what it first cost.`);
    if (typeof UI !== 'undefined' && !(typeof Bot !== 'undefined' && Bot.running) && !(typeof Tutorial !== 'undefined' && Tutorial.realG)) UI.battleReport(b.report); // before any achievement popover
    G.reports.unshift(rep);
    if (G.reports.length > 30) G.reports.length = 30;
    if (b.maint) this.say(b.maint);
    Log.add(`⚔ Battle at ${s.name}. Lost: ${myLost.join(', ') || 'none'}. Destroyed: ${theirLost.join(', ') || 'none'}. ${outcome}${b.maint ? ' ' + b.maint : ''}`, won ? 'good' : 'bad');
    Achievements.check();

    // the fleet heads home (or is gone)
    Ships.cleanup();
    const f = b.fleetId != null ? Ships.fleet(b.fleetId) : null;
    if (f) { if (b.kind === 'attack') Missions.sendHome(f.id); else f.mission = null; }
    this.checkFactions();
    if (typeof Music !== 'undefined') Music.battle(won ? 0.5 : 1);
  },

  // Leave the result screen; start the next queued battle, if any.
  close() {
    if (!G.battle || G.battle.phase !== 'over') return;
    G.battle = null;
    this.next(true);
  },

  checkFactions() {
    for (const id of AI.ids) {
      const ai = G.ai[id];
      if (!ai.alive || G.systems.some((s) => s.owner === id)) continue;
      ai.alive = false;
      G.threats = G.threats.filter((t) => t.owner !== id);
      Log.add(`${DATA.factions[id].name} is extinguished. Its last ships drift dark and silent.`, 'good');
    }
    if (!G.systems.some((s) => s.owner === 'player')) G.over = 'lose';
    // v0.128: no victory by conquest any more. Both headquarters taken wakes the Void (js/void.js); only the Arbiter's
    // death wins (G.arbiterSlain).
    else if (G.arbiterSlain) G.over = 'win';
    else if (typeof Void !== 'undefined') Void.check();
  },
};
