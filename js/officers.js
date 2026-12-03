// Voyager — officers rolled for each new game: name, rank, title, type, story, portrait (js/faces.js), two passives
// (the type's signature one and a random one) and the type's ability.
// The rolled officers live in G.officerDefs; DATA.officers reads them (see js/data.js). Saves from before v0.73 keep
// the three hand-made officers (DATA.officerPresets).

const Officers = {
  first: ['Vashti', 'Oren', 'Iszra', 'Malachai', 'Severa', 'Dravin', 'Ilse', 'Corvin', 'Thessaly', 'Bastian', 'Nerys', 'Kasimir', 'Odile',
    'Varro', 'Seraphine', 'Aldric', 'Yara', 'Lucan', 'Mireth', 'Tobias', 'Halvard', 'Ysolde', 'Caius', 'Petra', 'Ezra', 'Rhosyn', 'Gideon', 'Anouk'],
  last: ['Kroll', 'Sable', 'Voss', 'Harrow', 'Kade', 'Mournt', 'Thale', 'Grieve', 'Ashcombe', 'Vael', 'Corran', 'Steelwright', 'Duskmere', 'Ravik',
    'Halloran', 'Orsk', 'Brannoch', 'Quill', 'Venn', 'Calder', 'Marrow', 'Strand', 'Ironside', 'Lethe', 'Morrow', 'Blackwood'],
  ranks: ['Admiral', 'Vice Admiral', 'Commodore', 'Commander', 'Captain', 'Fleet Augur', 'Wing Commander', 'Lord Captain', 'Fleet Marshal'],
  titleA: ['The Iron', 'The Grey', 'The Last', 'The Hollow', 'The Burning', 'The Silent', 'The Red', 'The Pale', 'The Black', 'The Broken', 'The Patient', 'The Drowned'],
  titleB: ['Matron', 'Wolf', 'Saint', 'Lantern', 'Widow', 'Hound', 'Oracle', 'Butcher', 'Shepherd', 'Choir', 'Knife', 'Anchor', 'Crown'],
  pasts: [
    'Forty years at the helm and not one ship surrendered.',
    'Officially died at Tharsis. Unofficially, nobody who saw it there lived to file the report.',
    'Gave both eyes to the warp-choirs and got something better back.',
    'Rose from the reactor decks after the mutiny on the Penitent Star.',
    'Held the Caldera gate for nine days with three frigates and a prayer.',
    'Born on a prison hulk; earned a commission by sinking the hulk\'s captors.',
    'The only survivor of the Ninth Expedition, and does not speak of it.',
    'Was a smuggler until the Covenant made a better offer.',
    'Trained by the old admiralty, and outlived every one of them.',
    'Wears the ashes of a lost fleet in a locket and visits the memorial every Cycle.',
  ],
  quirks: [
    'Does not raise their voice; does not need to.',
    'Counts every shell fired and every one that missed.',
    'Prays before every jump and never says to whom.',
    'Keeps a deck of cards and plays one hand before each battle.',
    'Sleeps on the bridge, if at all.',
    'Has never lost a duel, at cards or at range.',
    'The crews call it luck. It calls it arithmetic.',
    'Hums old hymns over the open channel during the worst of it.',
  ],
  // passives: [stat, low, high, text]; values rolled between low and high (Battle.officerPassives applies them)
  passives: [
    ['hull', 0.08, 0.14, (v) => `+${Math.round(v * 100)} % hull for every ship`],
    ['dmgL', 0.10, 0.16, (v) => `+${Math.round(v * 100)} % damage for Large ships`],
    ['evade', 4, 8, (v) => `+${v} evasion for every ship`],
    ['speedS', 1, 3, (v) => `+${v} speed for Small ships`],
    ['acc', 0.04, 0.07, (v) => `+${Math.round(v * 100)} % hit chance`],
    ['energy', 0.10, 0.15, (v) => `+${Math.round(v * 100)} % damage with energy weapons`],
    ['physical', 0.10, 0.15, (v) => `+${Math.round(v * 100)} % damage with physical weapons`],
    ['shield', 0.10, 0.18, (v) => `+${Math.round(v * 100)} % shields for every ship`],
    ['dmgS', 0.12, 0.18, (v) => `+${Math.round(v * 100)} % damage for Small ships`],
    ['dmgM', 0.10, 0.16, (v) => `+${Math.round(v * 100)} % damage for Medium ships`],
    ['speed', 1, 2, (v) => `+${v} speed for every ship`],
  ],
  // Officer types (v0.85; 25 more in v0.121): each has one ability and a signature passive; the second passive is random.
  types: {
    holdline:  { name: 'Line Admiral',     passive: 'speed' },
    smoke:     { name: 'Trickster',        passive: 'evade' },
    ruin:      { name: 'Augur',            passive: 'energy' },
    broadside: { name: 'Gunnery Master',   passive: 'physical' },
    repairs:   { name: 'Chief Engineer',   passive: 'hull' },
    strike:    { name: 'Strike Leader',    passive: 'dmgM' },
    evasive:   { name: 'Ace Pilot',        passive: 'speedS' },
    jam:       { name: 'Spymaster',        passive: 'acc' },
    mark:      { name: 'Huntmaster',       passive: 'dmgL' },
    brace:     { name: 'Iron Warden',      passive: 'shield' },
    fervor:    { name: 'War Chaplain',     passive: 'dmgS' },
    boarding:  { name: 'Marine Commander', passive: 'hull' },
    snare:     { name: 'Void Warden',      passive: 'acc' },
    // v0.121: twenty-five more
    rally:       { name: 'Field Marshal',     passive: 'hull' },
    aegis:       { name: 'Aegis Keeper',      passive: 'shield' },
    decoy:       { name: 'Illusionist',       passive: 'evade' },
    crossfire:   { name: 'Tactician',         passive: 'acc' },
    sabotage:    { name: 'Saboteur',          passive: 'physical' },
    execute:     { name: 'Executioner',       passive: 'dmgS' },
    purge:       { name: 'Inquisitor',        passive: 'energy' },
    breach:      { name: 'Siege Master',      passive: 'dmgL' },
    slipstream:  { name: 'Navigator',         passive: 'speed' },
    laststand:   { name: 'Iron Martyr',       passive: 'hull' },
    flak:        { name: 'Flak Commander',    passive: 'shield' },
    terror:      { name: 'Dread Lord',        passive: 'dmgM' },
    minefield:   { name: 'Minelayer',         passive: 'physical' },
    arc:         { name: 'Storm Caller',      passive: 'energy' },
    drones:      { name: 'Drone Mother',      passive: 'shield' },
    vanish:      { name: 'Shadow Captain',    passive: 'speedS' },
    lock:        { name: 'Sharpshooter',      passive: 'acc' },
    ammo:        { name: 'Quartermaster',     passive: 'dmgM' },
    foresight:   { name: 'Warp Seer',         passive: 'evade' },
    ram:         { name: 'Wrecker',           passive: 'dmgL' },
    stasis:      { name: 'Frost Admiral',     passive: 'speed' },
    triage:      { name: 'Fleet Surgeon',     passive: 'hull' },
    bloodoath:   { name: 'Warlord',           passive: 'dmgS' },
    shieldshare: { name: 'Shield Architect',  passive: 'shield' },
    gamble:      { name: 'Gambler',           passive: 'speedS' },
  },
  // Legends (v0.89): ten hand-made officers with their own story and portrait. A trading post that recruits
  // sometimes offers one (DATA.trade.legendChance, at DATA.trade.legendPrice); each can join a game once.
  //   type: an Officers.types key (sets the ability), passives: [stat, value] (top of the rolled ranges)
  legends: {
    thorne: { name: 'Maren Thorne', rank: 'Admiral', title: 'The Unbroken Wall', type: 'brace', passives: [['shield', 0.18], ['hull', 0.14]],
      flavor: 'Held the Ninefold Gate for forty days while the Chorus sang at her hull. Nine ships went in. Nine came out, every one of them scorched black. She has never once ordered a retreat.',
      face: { head: 'square', eyes: 'narrow', brows: 'heavy', nose: 'broad', mouth: 'grim', hair: 'crop', beard: 'none', headgear: 'helmet', outfit: 'armor', marks: ['scar', 'wrinkles'], bg: 'banner',
        colors: { skin: '#c89a78', hair: '#c0b8b0', iris: '#7a9ab0', cloth: '#3a3c44', cloth2: '#a8a8b0', trim: '#b0b0b8', metal: '#4a4c54', bg: '#2a1a14', glow: '#f0c060' } } },
    okonkwo: { name: 'Kaz Okonkwo-Vell', rank: 'Commodore', title: 'The Thunder Choir', type: 'broadside', passives: [['physical', 0.15], ['acc', 0.07]],
      flavor: 'Tunes his batteries by ear and conducts a broadside like a hymn. Deaf in one ear, and swears it improved his aim.',
      face: { head: 'oval', eyes: 'wide', brows: 'raised', nose: 'broad', mouth: 'smirk', hair: 'short', beard: 'full', headgear: 'cap', outfit: 'uniform', marks: ['earring'], bg: 'plain',
        colors: { skin: '#6e4630', hair: '#1c1410', iris: '#c08040', cloth: '#3a2a20', cloth2: '#d0b080', trim: '#d0a040', metal: '#4a3a2a', bg: '#3a1c10', glow: '#ffb050' } } },
    ilvane: { name: 'Sister Ilvane', rank: 'Fleet Augur', title: 'The Red Hymnal', type: 'fervor', passives: [['dmgS', 0.18], ['speed', 2]],
      flavor: 'Preaches from the gunnery deck with a censer in one hand and a firing key in the other. Her crews do not fear death; they find it rude to keep it waiting.',
      face: { head: 'long', eyes: 'closed', brows: 'none', nose: 'straight', mouth: 'neutral', hair: 'bald', beard: 'none', headgear: 'hood', outfit: 'robe', marks: ['tattoo', 'thirdeye'], bg: 'halo',
        colors: { skin: '#d8c0a8', iris: '#ff5040', cloth: '#5a1418', cloth2: '#d8c8a0', trim: '#c07040', metal: '#3a2020', bg: '#24080a', glow: '#ff6040' } } },
    merrow: { name: 'Dax Merrow', rank: 'Wing Commander', title: 'The Laughing Comet', type: 'evasive', passives: [['speedS', 3], ['evade', 8]],
      flavor: 'Flew a lifeboat through the Shardveil on a bet and came back with the pot and three new scars. Grins when the alarms go off.',
      face: { head: 'oval', eyes: 'normal', brows: 'raised', nose: 'straight', mouth: 'smirk', hair: 'mohawk', beard: 'stubble', headgear: 'visor', outfit: 'coat', marks: ['scar', 'freckles'], bg: 'stars',
        colors: { skin: '#ecc8a8', hair: '#c04020', iris: '#40c0f0', cloth: '#26303a', cloth2: '#a06030', trim: '#c07040', metal: '#3a4450', bg: '#0c1420', glow: '#40d0ff' } } },
    arden: { name: 'Nyx Arden', rank: 'Lord Captain', title: 'The Cartographer of Lies', type: 'jam', passives: [['acc', 0.07], ['evade', 7]],
      flavor: 'Keeps three star charts: the true one, the one she sells, and the one she lets the enemy steal. Nobody has seen her sleep, or blink.',
      face: { head: 'gaunt', eyes: 'cyber', brows: 'flat', nose: 'hooked', mouth: 'neutral', hair: 'slick', beard: 'none', headgear: 'none', outfit: 'coat', marks: ['monocle'], bg: 'stars',
        colors: { skin: '#b0a090', hair: '#2a3040', iris: '#a0ff80', cloth: '#1a1e24', cloth2: '#5a6a74', trim: '#8a8a94', metal: '#2a3038', bg: '#081014', glow: '#80ff90' } } },
    rusk: { name: 'Halcyon Rusk', rank: 'Captain', title: 'The Patient Wrench', type: 'repairs', passives: [['hull', 0.14], ['shield', 0.15]],
      flavor: 'Rebuilt the Penitent Star from three wrecks and a stubborn prayer. Talks to reactors the way other people talk to children.',
      face: { head: 'square', eyes: 'narrow', brows: 'heavy', nose: 'broad', mouth: 'neutral', hair: 'short', beard: 'moustache', headgear: 'cap', outfit: 'uniform', marks: ['cyberjaw', 'wrinkles'], bg: 'plain',
        colors: { skin: '#e0b090', hair: '#e8e0d0', iris: '#6a9a70', cloth: '#4a3a24', cloth2: '#c8a060', trim: '#c08040', metal: '#5a5048', bg: '#201a10', glow: '#f0d070' } } },
    vask: { name: 'Ottoline Vask', rank: 'Vice Admiral', title: 'The Hound of Tessaly', type: 'mark', passives: [['dmgL', 0.16], ['acc', 0.06]],
      flavor: 'Has chased the same Remnant dreadnought across eleven systems. When she finally catches it, she intends to say something polite.',
      face: { head: 'long', eyes: 'narrow', brows: 'stern', nose: 'hooked', mouth: 'frown', hair: 'braids', beard: 'none', headgear: 'none', outfit: 'admiral', marks: ['eyepatch'], bg: 'banner',
        colors: { skin: '#f0d0b4', hair: '#3a2a20', iris: '#c0a040', cloth: '#2a2030', cloth2: '#b0a0c0', trim: '#d0a040', metal: '#3a3040', bg: '#1a1024', glow: '#e0c060' } } },
    baal: { name: 'Grigor Baal', rank: 'Commander', title: 'The Anchor', type: 'boarding', passives: [['hull', 0.14], ['dmgM', 0.15]],
      flavor: 'Has boarded forty-one ships and left with every one of them. Carries the anchor chain of the first around his shoulders; it has not been cleaned.',
      face: { head: 'square', eyes: 'normal', brows: 'heavy', nose: 'broad', mouth: 'snarl', hair: 'bald', beard: 'full', headgear: 'none', outfit: 'armor', marks: ['scar', 'tattoo'], bg: 'plain',
        colors: { skin: '#a87858', hair: '#602020', iris: '#c06040', cloth: '#3a2a20', cloth2: '#8a7060', trim: '#a04040', metal: '#4a4040', bg: '#200c08', glow: '#ff7040' } } },
    veyra: { name: 'Veyra of the Deep', rank: 'Fleet Marshal', title: 'The Drowned Star', type: 'snare', passives: [['acc', 0.07], ['energy', 0.15]],
      flavor: 'Came back from a collapsed warp lane with her ship, her crew and nine minutes nobody can account for. Gravity bends a little when she is angry.',
      face: { head: 'gaunt', eyes: 'wide', brows: 'none', nose: 'none', mouth: 'neutral', hair: 'long', beard: 'none', headgear: 'circlet', outfit: 'robe', marks: ['visor', 'tattoo'], bg: 'halo',
        colors: { skin: '#9890b0', hair: '#e8e0d0', iris: '#70e0ff', cloth: '#14243a', cloth2: '#6aa0c0', trim: '#b0b0b8', metal: '#243040', bg: '#060c18', glow: '#70e0ff' } } },
    rook: { name: 'Tamsin Rook', rank: 'Admiral', title: 'The Old Clock', type: 'strike', passives: [['dmgM', 0.16], ['speed', 2]],
      flavor: 'Times every salvo to the tick of a brass pocket watch older than the Ark. Seventy-nine years old, and the watch has never once been late.',
      face: { head: 'oval', eyes: 'narrow', brows: 'stern', nose: 'straight', mouth: 'grim', hair: 'bun', beard: 'none', headgear: 'none', outfit: 'admiral', marks: ['wrinkles', 'monocle'], bg: 'banner',
        colors: { skin: '#e0b090', hair: '#e8e0d0', iris: '#8090a0', cloth: '#1e2a3a', cloth2: '#c8c0b0', trim: '#d0a040', metal: '#3a4050', bg: '#3a2a10', glow: '#f0d070' } } },
  },
  // A legend as an officer definition (the same shape as a rolled officer).
  legendDef(key) {
    const L = this.legends[key], t = this.types[L.type];
    return {
      name: L.name, rank: L.rank, title: L.title, type: t.name, legend: key, flavor: L.flavor, face: JSON.parse(JSON.stringify(L.face)),
      passives: L.passives.map(([stat, value]) => ({ stat, value, text: this.passives.find((p) => p[0] === stat)[3](value) })),
      ability: { key: L.type, ...this.abilities[L.type] },
    };
  },
  // Legends not yet in this game (hired, or on offer at a post).
  legendsLeft() {
    const taken = new Set([...Object.values((typeof G !== 'undefined' && G && G.officerDefs) || {}), ...((G && G.trade) || []).map((p) => p.officer && p.officer.def)].filter(Boolean).map((d) => d.legend).filter(Boolean));
    return Object.keys(this.legends).filter((k) => !taken.has(k));
  },

  // An officer's type name (from its ability; officers from before v0.85 have no type field).
  typeOf(o) { return (o && (o.type || (this.types[o.ability && o.ability.key] || {}).name)) || ''; },
  // one ability each (Battle.abilities)
  abilities: {
    holdline: { name: 'Hold the Line', text: 'Every ship of yours regains 30 % of its max shields.' },
    smoke: { name: 'Smoke and Mirrors', text: 'Until the end of the round, enemy shots have half their hit chance.' },
    ruin: { name: 'Prophecy of Ruin', text: 'The ship your active ship targets loses all its shields.' },
    broadside: { name: 'Full Broadside', text: 'Your active ship\'s weapons recharge at once, and its next shot does +50 % damage.' },
    repairs: { name: 'Emergency Repairs', text: 'Every ship of yours regains 20 % of its max hull.' },
    strike: { name: 'Coordinated Strike', text: 'Until the end of the round, your ships do +40 % damage.' },
    evasive: { name: 'Evasive Pattern', text: 'For the rest of the battle, your ships get +12 evasion.' },
    jam: { name: 'Jam Fire Control', text: 'Every enemy ship loses its next shot while its weapons reset.' },
    mark: { name: 'Mark the Prey', text: 'The ship your active ship targets takes +35 % damage for the rest of the battle.' },
    brace: { name: 'Brace for Impact', text: 'Until the end of the round, your ships take half damage.' },
    fervor: { name: 'Sermon of Fire', text: 'For the rest of the battle, your ships do +15 % damage; ships in maintenance shake off their fatigue.' },
    boarding: { name: 'Boarding Party', text: 'Marines storm the ship your active ship targets: it loses 25 % of its max hull, shields or not.' },
    snare: { name: 'Gravity Snare', text: 'The ship your active ship targets loses all its evasion and 3 speed for the rest of the battle.' },
    // v0.121
    rally: { name: 'Rally the Fleet', text: 'Every ship of yours regains 15 % of its max shields and 10 % of its max hull.' },
    aegis: { name: 'Aegis', text: 'Your active ship\'s shields refill completely, and it takes half damage until the round ends.' },
    decoy: { name: 'Decoy Flares', text: 'Your two ships under the heaviest fire are covered: the next hit on each is shot down.' },
    crossfire: { name: 'Crossfire', text: 'Until the end of the round, your ships fire across lanes without the hit-chance penalty.' },
    sabotage: { name: 'Sabotage', text: 'The ship your active ship targets gets 4 turns of recharge on every weapon.' },
    execute: { name: 'Execution Order', text: 'The ship your active ship targets is destroyed if it has 35 % hull or less; otherwise it loses 15 % of its max hull.' },
    purge: { name: 'Purge', text: 'Every debuff on your ships and every buff on enemy ships ends, and every enemy ship takes +15 % damage for the rest of the battle.' },
    breach: { name: 'Breaching Charges', text: 'Every enemy ship loses 40 % of its current shields.' },
    slipstream: { name: 'Slipstream', text: 'For the rest of the battle, your ships get +4 speed (turn order).' },
    laststand: { name: 'Last Stand', text: 'Your ships at 40 % hull or less do +60 % damage and take 40 % less for the rest of the battle.' },
    flak: { name: 'Flak Screen', text: 'Your three ships under the heaviest fire are covered: the next hit on each is shot down.' },
    terror: { name: 'Terror Broadcast', text: 'Until the end of the round, enemy ships do 40 % less damage.' },
    minefield: { name: 'Minefield', text: 'Every enemy ship loses 8 % of its max hull, shields or not.' },
    arc: { name: 'Lightning Arc', text: 'The ship your active ship targets loses 15 % of its max hull, its lane neighbours 8 %, shields or not.' },
    drones: { name: 'Repair Drones', text: 'For the rest of the battle, every ship of yours mends 5 % of its max hull at the start of each of its turns.' },
    vanish: { name: 'Vanish', text: 'For the rest of the battle, shots at your active ship have 40 % of their hit chance.' },
    lock: { name: 'Precision Lock', text: 'Until the end of the round, your active ship\'s shots always hit.' },
    ammo: { name: 'Ammunition Run', text: 'Every weapon of every ship of yours is ready at once.' },
    foresight: { name: 'Foresight', text: 'Until the end of the round, your ships get +30 evasion (max 75).' },
    ram: { name: 'Ramming Speed', text: 'Your active ship rams its target: 30 % of its own max hull as damage to the target\'s hull, 10 % to its own (never fatal).' },
    stasis: { name: 'Stasis Field', text: 'The ship your active ship targets loses its next turn.' },
    triage: { name: 'Triage', text: 'Your most damaged ship regains 50 % of its max hull.' },
    bloodoath: { name: 'Blood Oath', text: 'For the rest of the battle, your ships do +25 % damage and take +15 % damage.' },
    shieldshare: { name: 'Shield Transfer', text: 'All your shields are pooled, raised by 10 %, and shared out evenly by max shields.' },
    gamble: { name: 'Double or Nothing', text: '60 %: every enemy ship loses 18 % of its max hull. 40 %: every ship of yours loses 10 % of its max hull (never fatal).' },
  },
  palette: {
    skin: ['#f0d0b4', '#ecc8a8', '#e0b090', '#d0a080', '#c89a78', '#b08870', '#a87858', '#8a5a3c', '#6e4630', '#5e3c28', '#d8c0a8', '#b0a090', '#a0b0a0', '#9890b0'],
    hair: ['#1c1410', '#3a2a20', '#6a4024', '#a06030', '#c08040', '#d0b080', '#c0b8b0', '#e8e0d0', '#602020', '#2a3040', '#405030'],
    trim: ['#d0a040', '#c8a040', '#b0b0b8', '#c07040', '#a04040'],
  },

  // A random portrait spec for Faces.render (the Face Workshop's random face, a bit more restrained).
  face() {
    // every part can appear; eye-catching ones (Faces.rare) are re-rolled most of the time, so they stay special
    const P = Faces.parts, r = (s) => { let k = U.pick(Object.keys(P[s])); if (Faces.rare.includes(k) && Math.random() < 0.75) k = U.pick(Object.keys(P[s])); return k; };
    // colours as #rrggbb (Faces works on hex; an hsl() string broke its shading and the colour pickers)
    const hsl = (h, s, l) => { h = ((h % 360) + 360) % 360; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
      const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
      return Faces.toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]); };
    const h = Math.random() * 360;
    return {
      head: r('head'), eyes: r('eyes'), brows: r('brows'), nose: r('nose'), mouth: r('mouth'), hair: r('hair'),
      beard: Math.random() < 0.6 ? 'none' : r('beard'), headgear: Math.random() < 0.55 ? 'none' : r('headgear'), outfit: r('outfit'),
      marks: U.shuffle(Object.keys(P.marks).filter((m) => Math.random() < (Faces.rare.includes(m) ? 0.02 : 0.06))).slice(0, 3), bg: r('bg'),
      colors: { skin: U.pick(this.palette.skin), hair: U.pick(this.palette.hair), iris: hsl(Math.random() * 360, 0.45, 0.5), cloth: hsl(h, 0.3, 0.2),
        cloth2: hsl(h, 0.15, 0.6), trim: U.pick(this.palette.trim), metal: hsl(h, 0.08, 0.35), glow: hsl(Math.random() * 360, 0.85, 0.62), bg: hsl(Math.random() * 360, 0.35, 0.1) },
    };
  },

  // n officers with different names and one ability each (the first leads the Home Guard). A new game rolls one (State.newGame).
  generate(n = 3) {
    const out = {}, abil = U.shuffle(Object.keys(this.types));
    // no two officers of a game share a first name, surname, rank, title word or story
    const [first, last, ranks, tA, tB, pasts, quirks] = [this.first, this.last, this.ranks, this.titleA, this.titleB, this.pasts, this.quirks].map((a) => U.shuffle([...a]));
    for (let i = 0; i < n; i++) {
      const name = `${first[i % first.length]} ${last[i % last.length]}`;
      const roll = (lo, hi) => (Number.isInteger(lo) && Number.isInteger(hi) ? lo + Math.floor(Math.random() * (hi - lo + 1)) : Math.round((lo + Math.random() * (hi - lo)) * 100) / 100);
      const ak = abil[i % abil.length], sig = this.passives.find((p) => p[0] === this.types[ak].passive);
      const passives = [sig, U.shuffle(this.passives.filter((p) => p !== sig))[0]].map(([stat, lo, hi, text]) => { const value = roll(lo, hi); return { stat, value, text: text(value) }; });
      out['o' + (i + 1)] = {
        name, rank: ranks[i % ranks.length], title: `${tA[i % tA.length]} ${tB[i % tB.length]}`, type: this.types[ak].name,
        flavor: `${pasts[i % pasts.length]} ${quirks[i % quirks.length]}`,
        passives, ability: { key: ak, ...this.abilities[ak] }, face: this.face(),
      };
    }
    return out;
  },
};
