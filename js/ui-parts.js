// Voyager — game-specific display pieces shared by several screens: planet and star pictures, building icons and
// effects, colony yields and ratings, capacity and cost tags.

Object.assign(UI, {
  // A planet's sprite in a square frame of `size` px.
  planetImg(s, p, size = 48) {
    // Sprites are drawn at their size class (dwarfs are small) on a fixed 32px frame.
    const px = DATA.planetSizes[p.size].sprite, scale = size / 32;
    return `<span class="planet-frame" style="width:${size}px;height:${size}px"><img class="px" src="${Sprites.planet(p, s.id + '-' + p.idx)}" width="${Math.round(px * scale)}" height="${Math.round(px * scale)}"></span>`;
  },

  // A system's star in a square frame.
  starImg(s, size = 64) {
    return `<span class="planet-frame star-frame" style="width:${size}px;height:${size}px"><img class="px" src="${Sprites.star(s.star, s.id)}" width="${size}" height="${size}" alt="${U.esc(DATA.starClasses[s.star].name)}"></span>`;
  },

  // A building's (or system project's) icon.
  bIcon(key, size = 24) {
    return `<img class="px bicon" src="${Sprites.building(key)}" width="${size}" height="${size}" alt="">`;
  },

  // Habitability as five pips, e.g. "●●●○○".
  habPips(hab) { return '●'.repeat(hab) + '○'.repeat(5 - hab); },

  // Habitability with its name and what it does to building costs (compact: without the costs).
  habText(p, compact) {
    const h = DATA.habitability[p.hab];
    const pips = this.habPips(p.hab);
    const pct = (m) => '×' + m;
    return `<span class="hab" style="color:${h.color}" title="Habitability ${p.hab}/5. Building costs ${pct(Colonies.habMult(p, 'surface'))} on the surface, ${pct(Colonies.habMult(p, 'orbit'))} in orbit (buildings that can also stand on the surface cost as much in orbit as there).">${pips} ${h.name}</span>
      ${compact ? '' : `<span class="muted">· costs ${p.slots.surface ? pct(Colonies.habMult(p, 'surface')) + ' surface' : 'no surface'}, ${pct(Colonies.habMult(p, 'orbit'))} orbit</span>`}`;
  },

  // Gathering ratings, e.g. "⬡●●○ ◇●○○ ❦●●●"
  ratingText(p) {
    return ['metal', 'rare', 'organics'].map((k) => {
      const r = Math.min(5, Economy.rating(p, k));
      return `<span class="res-${k}" title="${DATA.resources[k].name} rating ${r}">${DATA.resources[k].icon}${'●'.repeat(r)}${'○'.repeat(Math.max(0, 3 - r))}</span>`;
    }).join(' ');
  },

  // Gathering ratings plus the planet's multipliers, e.g. "⬡●●○ ◇●○○ ❦●●● ⏻×1.3".
  planetMods(p) {
    const icon = (k) => (DATA.capacities[k] || DATA.resources[k]).icon;
    return [this.ratingText(p), ...Object.entries(Planets.mult(p)).map(([k, v]) => `<span class="res-${k}">${icon(k)}×${v}</span>`)].join(' ');
  },

  // A colony's output per Cycle as resource icons with amounts (Economy.planetYield).
  yieldIcons(y) {
    return ['metal', 'rare', 'organics', 'electronics', 'chemicals', 'research', 'crypto'].filter((k) => y[k] > 0.001)
      .map((k) => `<span class="res-${k}">${DATA.resources[k].icon}${U.rate(k, y[k])}</span>`);
  },

  // A colony's output and its refineries' inputs, as separate html (the Colonies screen shows them on two lines).
  yieldParts(p) {
    const y = Economy.planetYield(p, Economy.caps().eff);
    const out = this.yieldIcons(y).join(' ');
    const eats = Object.entries(y.inputs).filter(([, v]) => v > 0).map(([k, v]) => `<span class="res-${k}">${DATA.resources[k].icon}${U.fmt1(v)}</span>`).join(' ');
    return { out: out || '<span class="muted">no output</span>', eats };
  },

  // The same on one line, the inputs in brackets (the system panel).
  yieldText(p) {
    const y = Economy.planetYield(p, Economy.caps().eff);
    const eats = Object.entries(y.inputs).filter(([, v]) => v > 0).map(([k, v]) => `${U.fmt1(v)}${DATA.resources[k].icon}`).join(' ');
    return (this.yieldIcons(y).join(' ') || '<span class="muted">no output</span>') + (eats ? ` <small class="muted">(refining eats ${eats})</small>` : '');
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

  // What a building gives and uses of the capacities (verb: with "gives" / "uses").
  capText(cap, verb = true) {
    const part = (sign) => Object.entries(cap || {}).filter(([, v]) => v * sign > 0)
      .map(([k, v]) => `<span class="res-${k}" title="${DATA.capacities[k].name}">${Math.abs(v)}${DATA.capacities[k].icon}</span>`).join(' ');
    const gives = part(-1), uses = part(1);
    if (!verb) return [gives, uses].filter(Boolean).join(' ');
    return [gives && `<span class="muted">gives</span> ${gives}`, uses && `<span class="muted">uses</span> ${uses}`].filter(Boolean).join(' · ');
  },

  // "×1.45" after a cost; red once a level is past the soft cap (expanding wide is cheaper).
  levelTag(level) {
    const m = Colonies.levelMult(level);
    if (level <= 1) return '';
    const steep = level > DATA.levelCost.softCap;
    return ` <small class="${steep ? 'bad' : 'muted'}" title="Level ${level} costs ×${+m.toFixed(2)} the base price${steep ? `. Past level ${DATA.levelCost.softCap} every level doubles: a new colony is cheaper.` : ''}">×${+m.toFixed(2)}</small>`;
  },

  // Warning under a Build button when it would push a capacity over its cap (fx from Colonies.buildEffect).
  rationTag(fx) {
    if (!fx) return '';
    const pc = (e) => Math.round(e * 100) + ' %';
    const worst = Math.min(fx.during, fx.after);
    const txt = fx.after < fx.now - 1e-9 ? `⚠ rations production to ${pc(fx.after)}${fx.during < fx.after - 1e-9 ? ` (${pc(fx.during)} while building)` : ''}` : `⚠ rations to ${pc(fx.during)} while building`;
    return `<small class="ration" title="Production now ${pc(fx.now)}. Over a capacity cap, all production is rationed until you add capacity: a quarter at once, then far more the further over.">${txt}</small><br>`;
  },

  // Small button that asks before tearing a building down (a = "sysId:planetIdx:layer:key").
  demolishBtn(a, cls = '') {
    return `<button class="btn small danger demolish${cls ? ' ' + cls : ''}" data-act="demolish" data-a="${a}" title="Demolish: get back ${Math.round(DATA.demolishRefund * 100)} % of everything invested">✕</button>`;
  },

  // A colony's slot meters, surface and orbit: used / total as a short bar (a dash where it has no slots).
  slotMeters(p) { return ['surface', 'orbit'].map((L) => this.slotMeter(p, L)).join(''); },

  // One layer's meter.
  slotMeter(p, L) {
    const max = Colonies.slots(p, L), used = Colonies.slotsUsed(p, L);
    return max ? `<div class="cmeter" title="${DATA.layers[L]}: ${used} of ${max} slots used"><span>${DATA.layers[L]}</span><b class="${used >= max ? 'full' : ''}">${used}/${max}</b><i><u style="width:${used / max * 100}%"></u></i></div>`
      : `<div class="cmeter none"><span>${DATA.layers[L]}</span><b class="muted">—</b></div>`;
  },
});
