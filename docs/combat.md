# Voyager — Combat Mechanics

How ships, fleets and battles work, as of v0.80.5. All numbers come from `js/data.js`; the battle rules are in `js/battle.js`. This document follows `docs/concept.md`, the source of truth (§7–§10); when they disagree, the concept wins.

---

## 1. Ships

Every ship is a **card**. It has a size, a type, a rarity, stats and 1–3 weapons. There are no fixed stats: each ship rolls its own (see 1.4), so no two ships are alike, not even two Normal ones.

### 1.1 Sizes: rock, paper, scissors

| Size | Beats | Loses to | Base weapon damage | Accuracy | Fleet slots | Build cost |
|---|---|---|---|---|---|---|
| **S** Small | Large | Medium | 12 | ×1.2 | 1 | 30 Metals, 6 Electronics |
| **M** Medium | Small | Large | 12 | ×1 | 2 | 70 Metals, 20 Electronics, 10 Chemicals |
| **L** Large | Medium | Small | 14 | ×1 | 3 | 160 Metals, 40 Rare Minerals, 50 Electronics, 30 Chemicals |

**Small ships, balanced for fleet space** (v0.98–v0.100): a fleet has 10 slots and at most 7 ships, so a fleet of only Small ships fields 7 slots against 10. To make up for it, Small ships hit ×1.2 as often (§4.4), carry 12 base weapon damage (was 10) and have a quarter more shields and hull than before v0.100. Measured with the Combat Lab (Strong ships, full fleets): 7 Small beat 3 Large + 1 Small 90 %, 3 Large + 1 Small beat 5 Medium 100 %, 5 Medium beat 7 Small 96 %; mixed fleets (4 Small + 2 Large, 4 Small + 3 Medium, 3 Small + 2 Medium + 1 Large) beat one another about evenly. (The base weapon damage in this table was out of date before v0.100: it read 5 / 10 / 18.)

Hull prices are fixed: since v0.47 shipyard levels no longer make ships cheaper (they only add hangar space). All three sizes can be built from the start (since v0.45; before, Medium and Large needed the *Medium Hulls* and *Capital Hulls* research).

**Hangar space** (v0.45): ships in no fleet wait in the hangar. Each Orbital Shipyard holds **10** ships, plus **2** for every level above 1, and all your shipyards add up (`DATA.hangar`). When the hangar is full, a new ship can only be built if a fleet at home has room for it, and no ship can be moved out of a fleet into the hangar.

**Big guns can't track small ships:** when a Large ship fires at a Small one, its hit chance is ×0.6 (−40 %, `DATA.largeVsSmallHit`), on top of the size damage rule below.

When one ship attacks another:

- If the attacker's size **beats** the target's, it does **×1.5** damage (★ in the UI).
- If the target's size beats the attacker's, the attacker does **×0.7** damage (▽ in the UI).
- Otherwise (same size) damage is ×1.

### 1.2 Types (average stats of a Normal ship)

| Type | Size | Shield | Hull | Speed | Evasion | Slots | Base upkeep (×3, see 1.4) |
|---|---|---|---|---|---|---|---|
| Scout | S | 10 | 13 | 9 | 30 % | 1 | 0.2 |
| Fighter | S | 13 | 18 | 8 | 25 % | 1 | 0.3 |
| Heavy Fighter | S | 18 | 25 | 6 | 18 % | 2 | 0.5 |
| Corvette | M | 25 | 30 | 6 | 12 % | 2 | 0.8 |
| Frigate | M | 35 | 40 | 5 | 8 % | 2 | 1.0 |
| Gunboat | M | 25 | 45 | 4 | 6 % | 3 | 1.2 |
| Destroyer | L | 60 | 70 | 4 | 4 % | 3 | 2.0 |
| Battleship | L | 80 | 110 | 2 | 2 % | 3 | 2.6 |
| Carrier | L | 70 | 90 | 3 | 3 % | 2 | 2.2 |

- **Shield** and **hull** are the two life-point pools; shield is used up first.
- **Speed** decides the turn order.
- **Evasion** (maneuverability) is the chance an incoming shot misses.
- **Slots** is how many weapons the ship carries.
- **Upkeep** is paid every Cycle (see 6.3).

These are the **averages** (means) that a Normal ship's rolls are centred on; a single ship usually lands within ±15 % of them (see 1.4). Weapon slots are fixed per type.

Types have no special abilities yet.

### 1.3 Rarity

Every build rolls a rarity:

| Rarity | Chance | Shifts the average by | Extra weapon slot |
|---|---|---|---|
| Normal | 76.9 % | ×1.0 | — |
| Strong | 20 % | ×1.2 | — |
| Epic | 2 % | ×1.45 | +1 |
| Legendary | 1 % | ×1.75 | +1 |
| Omega | 0.1 % | ×2.2 | +1 |

The extra slot can't take a ship past 3 slots.

### 1.4 How a ship's stats are rolled

Every stat is drawn from a **normal distribution** (a bell curve):

- **The mean** is the type's average (1.2) shifted up by rarity (`m` = the rarity multiplier) and scaled by the
  hull's **build quality** `b` (v0.117): one roll per ship, normal around 1 with a 16 % spread, kept within 0.55–1.5
  (`DATA.shipQuality`). It moves every stat of the ship together, so a hull is good or bad as a whole.
- **The standard deviation** (the spread) is a share of that mean.
- **The cap:** rolls are limited to ±3 standard deviations.

| Stat | Mean | Spread (standard deviation) | Limits |
|---|---|---|---|
| Shield | average × m × b | 15 % of the mean | at least 0 |
| Hull | average × m × b | 15 % of the mean | at least 1 |
| Speed | average × (1 + (m − 1) × 0.5) × b | 15 % of the mean | at least 1 |
| Evasion | average × (1 + (m − 1) × 0.5) × b | 20 % of the mean | 0 – 60 % |

What a 15 % spread means in practice:
- About two ships in three land within ±15 % of the mean.
- About 19 in 20 land within ±30 %.
- None land beyond ±45 %.

**Example:** Normal Frigates average 35 shield and 40 hull. Out of 2,000 test rolls, shields ran from 19 to 51 and hulls from 22 to 58. 1,743 of them had a stat line no other one shared.

Rarities overlap. A lucky Normal can out-roll an unlucky Strong, but on average each rarity is clearly better than the one below.

**Quality (Q):**
- Each card shows **Q**, the ship's rolls compared with the average of its type and rarity.
- It is the mean of (rolled stat ÷ expected mean) over shield, hull, speed and evasion.
- 100 is average, above 110 is shown green, below 90 red.
- Spread (v0.117, with build quality): about two ships in three land within Q 82–118, one in ten below Q 72 or above
  Q 132, the extremes near Q 50 and Q 155. Roughly 30 % of ships show green and 30 % red. Before v0.117 the separate
  stat rolls averaged out and almost every ship landed within Q 92–108.

**Upkeep** (v0.53) grows steeply with rarity and roll: `type upkeep × 3 × m^1.5 × (Q / 100)² × r`, where `m` is the rarity multiplier and `r` a personal random factor of each ship (about ±12 %, never beyond ±30 %). Averages: a Normal Fighter about 0.9 Metals per Cycle, a Legendary one 2.1, an Omega 2.9; a Normal Battleship about 7.8, an Omega one about 25. Among Normal Fighters a Q 75 roll costs about 0.5, a Q 125 one about 1.4. `DATA.upkeep`.

**Weapons:** one per slot, rolled at the ship's rarity (see 2.2).

---

## 2. Weapons

### 2.1 Damage types

| Type | vs Shield | vs Hull | Icon |
|---|---|---|---|
| **Physical** | ×0.8 | ×1 | ▲ |
| **Energy** | ×1 | ×0.8 | ◆ |
| **Special · Void** (v0.128.1, Void ships only) | ×1.2 | ×1.2 | ✦ |

Energy weapons strip shields; physical weapons break hulls. A mixed loadout handles both. (This table read ×0.5 / ×1.5
until v0.128.1; the game has used ×0.8 / ×1, `DATA.damageTypes`, and the table now matches it.)
The Void's weapons are special weapons that do damage, strong against shields and hull alike: **Void Slash** (×1.2
damage factor, recharge 0, 92 %), **Reality Rupture** (×2.0, recharge 1, 88 %), **Slipspace Tear** (×2.9, recharge 2,
84 %); the Arbiter adds **Judgement** (×2.3, recharge 1, 95 %). Never forged, salvaged or traded.

### 2.2 Models

| Model | Type | Damage factor | Recharge (cd) | Accuracy | Roll weight |
|---|---|---|---|---|---|
| Autocannon | Physical | 1.0 | 0 | 95 % | 4 (every rarity) |
| Heavy Autocannon | Physical | 1.6 | 1 | 85 % | 3 (every rarity) |
| Torpedo | Physical | 2.4 | 2 | 80 % | 2 (Strong+) |
| Missle Rack | Physical | 3.4 | 3 | 70 % | 1 (Epic+) |
| MAC Battery | Physical | 5.0 | 8 | 95 % | 0.5 (Legendary+) |
| Pulse Laser | Energy | 1.0 | 0 | 100 % | 4 (every rarity) |
| Heavy Pulse Laser | Energy | 1.6 | 1 | 90 % | 3 (every rarity) |
| Plasma Cannon | Energy | 2.4 | 2 | 80 % | 2 (Strong+) |
| Phase Gun | Energy | 3.4 | 3 | 75 % | 1 (Epic+) |
| Glassing Lance | Energy | 5.0 | 8 | 95 % | 0.5 (Legendary+) |

Each model rolls only on its rarity group or better (`from`, v0.82.1): a Normal ship only gets the four light models; an Epic one can get anything but the MAC Battery and Glassing Lance.

Only Planetary Defenses carry these (the old monster weapons, Rending Claws and Acid Spit, remain in the data for very old saves):

| Model | Type | Damage factor | Recharge | Accuracy | Carried by |
|---|---|---|---|---|---|
| Bastion Battery | Physical | 1.4 | 0 | 90 % | Planetary Defenses |
| Orbital Lance | Energy | 1.4 | 0 | 95 % | Planetary Defenses |

How a weapon's damage is set when it is rolled:

```
mean damage = size base damage (10 / 12 / 14, `DATA.sizes[].weaponDmg`; was 5 / 10 / 18 before v0.84.1) × damage factor × rarity multiplier
damage      = a normal-distribution roll around that mean, spread 15 %, rounded, at least 1
```

- **The model** is picked by roll weight, so heavy weapons are rarer.
- **Special weapons** (§2.4) do no damage (0) and are rolled like any other model.
- **Recharge:** after firing, a weapon with recharge *cd* sits out *cd* of its ship's turns. A cd of 0 fires every turn.
- **Size:** a weapon belongs to a size and only fits ships of that size.

### 2.4 Special weapons (v0.102)

A third weapon type, ✦ **Special** (`DATA.damageTypes.special`): no damage, an effect instead (`Battle.special`). **Special weapons never miss** (v0.105). They roll like other models, by weight and only on their rarity group or better, but a ship carries **at most one**, and **never in its first slot** (so every ship has a gun; `Ships.make`). Refitting can't put a second one on a ship (`Ships.fitBlocker`). Some have a number of **uses per battle** (`uses`; the chip shows ×1); the others recharge like guns. In fleet power each counts for `value` × the size's base weapon damage × rarity.

| Model | Effect | Recharge | Accuracy | Uses | Roll weight |
|---|---|---|---|---|---|
| Slipspace Overdrive | This ship **and** the ship it targets are destroyed. The battle screen shows its button in red, naming both ships. | – | never misses | 1 | 0.12 (Epic+) |
| EMP Shock | Every ship in the battle, **both sides**, loses all its shields (Restore can bring some back). | – | never misses | 1 | 0.3 (Strong+) |
| Virus SLCM | **Guided** (v0.104), in any lane, no across-lanes penalty. **You pick its target** (v0.119) from a row of buttons, one per enemy, each showing how hard it hits now; ★ marks the most dangerous one not yet hacked, which is what the computer (enemies, Auto) always picks. Already hacked ships can't be picked. That ship is **Hacked** (§4.9) for 2 turns: it skips them and takes +25 % damage meanwhile. | 2 | never misses (85 % before v0.105) | – | 0.35 (Strong+) |
| Interceptor Missile | Covers one ship of **your own** side (v0.105): you pick it from a row of buttons, each showing the shot it would stop; the computer picks its ship under the heaviest fire. The ship gets **⛊ Intercept** (§4.9): the next hit on it is shot down and does no damage, then the cover is used up. It stops weapon hits only (not the Overdrive, the EMP, a Virus or a boarding party). | 2 | never misses | – | 0.3 (Strong+) |

How often: about 3 % of new Strong ships and 6 % of Epic or better carry one. The computer fires a special only when it pays: the Overdrive to trade up (the target's power clearly above its own), the EMP when the enemy holds more shields than its own side, the Virus whenever an enemy is left to hack (worth that ship's two lost turns), the Interceptor on its own ship under the heaviest fire when that ship isn't covered yet. Combat Lab, *Special weapons* test (one special on one ship of a six-ship fleet, against the same fleet without it; 800–1,200 battles): Overdrive ~48 %, EMP ~49 %, Virus ~55 % (guided and recharge 2 since v0.104, never misses since v0.105; ~45 % when it hit only the ship opposite), Interceptor ~50 %, so a special is a tactical choice rather than a big upgrade.

### 2.3 Getting and swapping weapons

- **Scrapping a ship** refunds 30 % of its size's build cost, **destroys its weapons** (v0.102.3; before, they went to the armory) and, since v0.112, leaves a **blueprint** of its rarity 75 % of the time (so does a ship of yours destroyed in battle; enemy ships destroyed 10 %). 2 blueprints build a ship of that rarity; see concept §7.2.1. To keep a weapon, swap it out first. The scrap confirmation lists the weapons that will be lost; Auto scrap shows how many.
- **Auto scrap** (Hangar, v0.48): scraps every ship that matches a filter at once: rarity up to Normal/Strong/Epic/Legendary (Omega never), hull sizes, roll quality below 90/100/110, and the hangar only or also fleets at home. With **Auto** on, new ships that match are scrapped as they leave the slipway. The filter is saved with the game (`G.scrapFilter`).
- **Wrecks:** after a victory, each destroyed enemy ship (xenos and pirates) has a 30 % chance to leave one of its weapons.
- **Weapon Forge** (Shipyard): costs 25 Rare Minerals + 15 Electronics (`DATA.forge`; 15 Void Shards before v0.43) and rolls a random weapon of the chosen size. Its rarity is rolled like a ship's.
- **Refitting** (Hangar screen, in the ship's panel):
  - Swap any slot for an armory weapon of the same size; the old weapon goes back to the armory.
  - Ships on a mission can't be refitted.

---

## 3. Fleets, exploring and settling

- **Space:** a fleet has **10 slots** of space (`DATA.fleetSlots`) and holds at most **7 ships** (`DATA.fleetMax`); it is one side of a battle. Each ship takes its size's slots (`DATA.sizes[size].slots`): **Small 1, Medium 2, Large 3**. So a fleet is five Medium ships, three Large and a Small, seven Small, or a mix (two Large and four Small, say). A fleet of only Small ships leaves three slots empty; that is what the Small buffs pay for (§1.1). The Hangar screen shows a fleet as a row of 10 slots, each card as wide as the space it takes. Ships in no fleet wait in the **hangar**.
- **New ships:** a new build joins the first fleet at home that has room for its size; otherwise it goes to the hangar.
- **No map positions:** fleets don't move on the map and aren't stationed anywhere. They defend any system against a raid, and are sent to **attack** a charted pirate den or alien system from that system on the Star Map.

Exploring and settling need no ships; they cost a **flat fee**:

| Action | Target | Fee |
|---|---|---|
| **Survey probe** (explore) | an uncharted system next to known space | 20 Metals, 5 Electronics |
| **Colony expedition** (settle) | a planet you choose in a charted, unclaimed, unguarded system (one expedition per system at a time) | 60 Metals, 25 Electronics, 15 Chemicals |

If the target of a colony expedition has been taken or guarded by the time it arrives, the colonists turn back and half the fee is refunded.

**Travel time:**
- Everything takes one Cycle per hyperlane hop from your nearest system (at least 1), through known space only.
- An attacking fleet takes the same number of Cycles to come home after its battle.
- You can **recall** a fleet that is still on its way out.
- A fleet on a mission can't be changed.

---

## 4. Battles

### 4.1 When battles happen

- **Attack:** your fleet reaches its target and fights the system's guard:
  - **Pirate den:** the pirate band.
  - **Alien world:** the alien garrison plus the system's Planetary Defenses.
- **Defense:** an alien raid reaches one of your systems.
  - **Choosing defenders:** you pick an idle fleet to defend, or no fleet. The system's Planetary Defenses always join.
  - **The capital:** it always has defenses (see 4.8).

While a battle is waiting or being fought, **End Cycle** is greyed out (Space / Enter takes you to the battle). When it ends, the result stays on the battle screen with no button. The battle screen fits the screen height (95 % rule): the log and the rules sit in a column beside the board, and ship cards get more compact on shorter screens. Ending the Cycle or opening another screen puts it away. Several battles in one Cycle queue up: a few seconds after a result, the next one begins on its own.

### 4.2 Lanes and targets

Each side stands in a row of **lanes**, one per ship (at least five, up to seven, plus Planetary Defenses), and lane *n* faces lane *n* on the other side. Against a shorter line the outer ships shoot across lanes.

- **Your lanes:** your fleet order on the Hangar screen. The first ship takes lane 1, and so on; drag ships onto a slot, or move them with ◀ ▶ in the ship's panel. Planetary Defenses take the next free lane.
- **Enemy lanes:** their ships take lanes in the order they are listed.

**Targeting is automatic.** A ship always shoots:

1. the enemy **directly opposite**;
2. if that lane is empty or destroyed, the one **one lane to its right**;
3. then **one to its left**;
4. then **two to the right**, then **two to the left**, and further out the same way.

"Right" and "left" are as seen on screen, for both sides.

**Shooting across lanes** (at anything that isn't directly opposite) **halves the hit chance** (×0.5, `DATA.offLaneHit`).

So formation matters: put the ships that can best take on each enemy across from it. A side with fewer ships leaves enemies with no one opposite them, and those enemies shoot across lanes at half the hit chance.

### 4.3 Turn order

1. Each **round**, every surviving ship acts once, **fastest first**. Ties are broken at random.
2. At the start of a ship's turn, each of its weapons recharges one step.
3. If no weapon is ready, the ship skips its turn ("recharges its weapons").
4. Otherwise it does one of three things:
   - **Fire** one ready weapon at its target (see 4.2).
   - **Move** (v0.42; before that, ships traded places): the ship goes to **any** lane of its row, like reordering a list. Every ship or wreck between its old and new lane slides one lane towards the gap it left; ships beyond are untouched. Since v0.46 Planetary Defenses move (and get pushed) like any ship, and a row never has holes: wrecks keep their lane, and a ship can't move past the end of its row. The new lanes hold for the rest of the battle, and targets follow them (4.2).
   - **Restore** (v0.42): the ship holds position and regains **25 % of its max shields and 10 % of its max hull** (never above the max). Then it can't Restore again for its next **3 turns** (v0.80.1; it can still fire or move). `DATA.restore`.
   - Moving and restoring use the turn, so the ship doesn't fire.
5. When it fires:
   - **Your ships:** you pick the weapon (or move, or Restore). The target is marked ◎ on the board, and each weapon button shows the expected shield and hull damage, the hit chance and ★/▽ for size.
   - **Enemy ships, and yours on Auto:** the computer picks the weapon, a move or Restore (see 4.7).

The battle ends when one side has no ships left. If 25 rounds pass without that:
- An **attack** ends in a **stalemate**: your ships withdraw.
- A **defense** counts as **held**: the raid withdraws.

### 4.4 Hitting

```
hit chance = weapon accuracy × (1 − target evasion) × lane factor × tracking factor × size accuracy, at least 5 %
lane factor     = 1 if the target is directly opposite, 0.5 if not
tracking factor = 0.6 if a Large ship fires at a Small one, else 1
size accuracy   = 1.2 for Small ships, 1 for Medium and Large (DATA.sizes accuracy)
```

Small ships fire from close in (v0.99): every shot of theirs hits ×1.2 as often, which also softens flanking: across lanes they keep ×0.6 of the hit chance, not ×0.5. A swarm of seven Small ships faces empty lanes against a fleet of three or four big ships, so this keeps swarms worth fielding.

Examples:
- A Railgun (80 %) against a Scout (30 % evasion) directly opposite hits 0.8 × 0.7 = **56 %** of the time.
- The same shot one lane over hits **28 %** of the time.
- A Battleship's Railgun (80 %) against a Fighter (25 % evasion) directly opposite hits 0.8 × 0.75 × 0.6 = **36 %** of the time.
- A Fighter's Autocannon (95 %) against a Frigate (8 % evasion) one lane over hits 0.95 × 0.92 × 0.5 × 1.2 = **52 %** of the time (a Medium ship's would hit 44 %).

### 4.5 Damage

```
base = weapon damage × attacker's damage bonus × size multiplier × (0.9 – 1.1)
```

The base is then applied to the target's shield first, then its hull:

1. **Shield up:** the shield takes `base × type-vs-shield` (×0.5 physical, ×1.5 energy).
2. **Shield breaks:** if that is more than the shield has left, the shield drops to 0. The part of the base that wasn't needed to break it carries over to the hull at `× type-vs-hull`.
3. **No shield:** all damage goes to the hull at `base × type-vs-hull` (×1.5 physical, ×0.5 energy).
4. **Destroyed:** a ship is destroyed when its hull reaches 0.

**Example:** a 20-damage Railgun (physical) hits a ship with 6 shield left.
- Against the shield it counts as 20 × 0.5 = 10, so the 6 shield breaks.
- 6 of those 10 were needed, so 40 % of the base (8) carries over.
- The hull takes 8 × 1.5 = **12**.

**Officers** (concept §8): the officer leading a fleet adds its two passives to that fleet's ships at the start of a battle (hull, shields, evasion, hit chance, speed; damage for Small, Medium or Large ships or for energy or physical weapons), and its ability can be used once per battle on your turn without using the ship's turn. Thirty-eight officer types each have their own ability (concept §8.1): Hold the Line, Smoke and Mirrors, Prophecy of Ruin, Full Broadside, Emergency Repairs, Coordinated Strike, Evasive Pattern, Jam Fire Control, Mark the Prey, Brace for Impact, Sermon of Fire, Boarding Party, Gravity Snare, and since v0.121 Rally the Fleet, Aegis, Decoy Flares, Crossfire, Sabotage, Execution Order, Purge, Breaching Charges, Slipstream, Last Stand, Flak Screen, Terror Broadcast, Minefield, Lightning Arc, Repair Drones, Vanish, Precision Lock, Ammunition Run, Foresight, Ramming Speed, Stasis Field, Triage, Blood Oath, Shield Transfer, Double or Nothing. Abilities that deal hull damage directly (Execution Order, Minefield, Lightning Arc, Ramming Speed, Double or Nothing, Boarding Party) ignore shields and can destroy a ship; those that hurt your own ships never destroy them. The damage effects multiply: Full Broadside ×1.5 on one shot, Coordinated Strike ×1.4 for your shots this round, Mark the Prey ×1.35 on the marked ship, Brace for Impact ×0.5 on your ships this round. Planetary Defenses get no officer bonuses. Officers are rolled per game; see the concept.

**In maintenance** (concept §7.4): a ship that fought in the last few Cycles is fatigued: its damage is ×0.75 and its shields start at 50 %.

**Research bonuses** apply to your ships only (each up to 10 levels, see `DATA.techs`):
- *Plasma Weave*: +3 % weapon damage per level.
- *Bone-grown Hulls*: +3 % shield and hull per level.
- *Targeting Augurs*: +2 % hit chance per level (multiplies the final hit chance, capped at 100 %).
- *Field Reliquaries*: +10 % repair speed at home per level.
- *Austerity Rites*: −3 % ship upkeep per level.

### 4.6 Your controls

The ship cards on the battle board don't list their weapons (v1.0.12): hover a ship to see them in a hover card, each
with its damage, type, accuracy and recharge (or a special weapon's effect). The acting ship's weapons are the fire
buttons under the board.

| Button | What it does |
|---|---|
| A weapon | fire it at the ship's target (your turn only) |
| Drag the acting ship onto another lane | move it there instead of firing; the ships in between slide over |
| **⟲ Restore** | instead of firing, regain 25 % of max shields and 10 % of max hull (shows the amounts); then "recharging 3 / 2 / 1" for the ship's next three turns |
| **★ ability** (on the officer card) | the officer's ability, once per battle, without using the ship's turn |
| ◀ ▶ on the acting ship's card, then **Confirm** | the same, by picking the lane with the arrows (works on touch screens too) |
| **Auto** | the computer plays your side too, one step at a time; press again to take back control (needs the **Combat AI** research) |
| **Resolve instantly** | plays the rest of the battle at once on Auto (needs the **Combat AI** research) |
| **Retreat** | ends the battle now; in an attack your ships withdraw, in a defense the system falls |

**On screen:**
- The live **fleet power** of each side (living ships, current shields and hull) is shown inside the bar across the top of the board: yours on the left, theirs on the right.
- The officer stands beside your lanes as a card the size of a ship card; the actions (prompt, weapons, Restore, move) are aligned left.
- Ships in maintenance carry an amber ⚙ MAINTENANCE stamp.
- A hit shows its damage as floating numbers, shields in blue and hull in orange (e.g. −2 −5), with a cyan shield shimmer and/or an orange burst of hull sparks on the card (v0.50).
- A missed shot shows **MISS** over the target card, and a Restore shows **+ RESTORED**; both stay up for about 2 seconds (`DATA.battleFxMs`).
- Destroyed ships stay on the board as wrecks, stamped ✕ DESTROYED.
- **Pacing** (v0.109): after every action, yours included, the board pauses before the next enemy ship (or yours on Auto) acts: 1.7 s after a shot, 2.3 s after a special weapon, 2 s after a move, 1.4 s after a Restore, 1.6 s after an officer's ability, 1 s when a ship holds (`DATA.battlePace`; before, a computer ship acted every 0.65 s). A ship that fires **lunges** towards the other side with a glow (gold for yours, red for the enemy) and a tag naming its weapon (▸ gun, ✦ special). Ships that **move** slide from their old lane into the new one and glow; the moving ship shows **⇄ LANE n**. Resolve instantly and the labs don't wait.
- **Moving by drag and drop** (v0.102.4): while you drag the acting ship, your row opens a drop slot between the ships, one for every lane it can move to ("⇄ lane 3"). Since v0.109 every slot is exactly the size of a ship card and the cards keep their size; if they don't all fit, the row scrolls sideways (it scrolls by itself while you drag near its edge). Dropping it there, like picking a lane with ◀ ▶, only **plans** the move, and **⇄ Confirm** (or Cancel) below makes it. Since v0.109.1 a planned move is shown as the row will look once confirmed: every ship stands in its new lane (dashed gold, with a tag such as "lane 2 → 3", sliding there as the plan changes), and the target marker and arrow show the ship the moved ship would aim at; before, the ships making room only nudged aside. Before, a drop moved the ship at once.
- An **arrow** floats from the acting ship to its target, with the size multiplier on a tag (×1.5 ★ green, ×0.7 ▽ red, ×1 grey).
- The **turn order** for the round is pinned to the bottom of the screen.

### 4.7 How the computer plays

**Moving.** First the computer checks whether a move is clearly worth it:
- For every lane on its side, it compares the best expected shots of this ship and every ship the move would push aside, before and after.
- It moves if they would do at least 40 % more together, and the gain still beats 60 % of the shot it gives up by moving.
- A ship that moved in this round or the last one doesn't move again, so lines don't shuffle back and forth.

**Restoring.** Then, a ship below half its hull restores if what it would regain (shield × 0.6 + hull, × 0.6) beats its best expected shot, and its Restore isn't recharging.

**Picking a weapon.** Otherwise it fires. The target is fixed by the lanes (4.2). For every ready weapon, the computer scores:

```
(expected shield damage × 0.6 + expected hull damage) × hit chance
```

- The score is **×2.5** if the shot would destroy the target.
- It then gets a random ±10 %.
- The highest score fires.

In practice the computer picks the weapon type that suits the target (energy for shields, physical for hull) and prefers a weapon that would finish the target off.

Combat balance is measured with the **Combat Lab** (tester mode, `js/combatlab.js`): many auto-battles between generated fleets, using exactly these rules (concept §18).

### 4.9 Buffs and debuffs (v0.102)

Battle effects (`DATA.battleEffects`) sit on a ship and show as a banner on its card (like the maintenance stamp; violet for debuffs, green for buffs). An effect lasts a number of the ship's **own turns** (counted down at the start of each of its turns; the banner shows the turns left), **until the round ends** (banner: *round*), or **the rest of the battle** (v0.104). It can make the ship **skip** its turns, multiply the damage it **deals** (`dmgOut`) or **takes** (`dmgIn`) or its **hit chance** (`hit`), and add to its **evasion** (`evade`, kept within 0–75) or **speed** (`speed`, turn order), or **block** the next hit (`block`, used up by it). A second dose refreshes it. New effects are a line in `DATA.battleEffects` plus whatever applies them (`Battle.addEffect(ship, key, turns | 'round' | 'battle')`). Since v0.104 the officer abilities with a lasting effect use them too, so their targets show a banner.

| Effect | Kind | What it does | Lasts | From |
|---|---|---|---|---|
| ☣ Hacked | debuff | skips its turns; +25 % damage taken | 2 turns | Virus SLCM |
| ☁ Blinded | debuff | ×0.5 hit chance | the round | Smoke and Mirrors (all enemies) |
| ⚔ Coordinated | buff | +40 % damage | the round | Coordinated Strike (all your ships) |
| ⛨ Braced | buff | half damage taken | the round | Brace for Impact (all your ships) |
| ◎ Marked | debuff | +35 % damage taken | the battle | Mark the Prey (the target) |
| ↯ Evasive | buff | +12 evasion | the battle | Evasive Pattern (all your ships) |
| ✝ Fervor | buff | +15 % damage (and fatigue from maintenance lifted) | the battle | Sermon of Fire (all your ships) |
| ⌖ Snared | debuff | no evasion, −3 speed | the battle | Gravity Snare (the target) |
| ⛊ Intercept | buff | the next hit on it does no damage (`block`), then it is gone | until it stops a hit | Interceptor Missile (one of your ships); Decoy Flares, Flak Screen |
| ⨯ Crossfire | buff | no across-lanes hit penalty (`flank`) | the round | Crossfire (all your ships) |
| » Slipstream | buff | +4 speed | the battle | Slipstream (all your ships) |
| ✠ Last Stand | buff | +60 % damage, 40 % less damage taken | the battle | Last Stand (your ships at ≤ 40 % hull) |
| ☠ Terrified | debuff | −40 % damage | the round | Terror Broadcast (all enemies) |
| ✚ Drones | buff | mends 5 % of max hull at the start of each of its turns (`regen`) | the battle | Repair Drones (all your ships) |
| ◌ Vanished | buff | shots at it ×0.4 hit chance (`hitIn`) | the battle | Vanish (the active ship) |
| ⌖ Locked On | buff | its shots always hit (`sure`) | the round | Precision Lock (the active ship) |
| ☉ Foresight | buff | +30 evasion | the round | Foresight (all your ships) |
| ❄ Stasis | debuff | loses its next turn | 1 turn | Stasis Field (the target) |
| ♱ Blood Oath | buff | +25 % damage, +15 % damage taken | the battle | Blood Oath (all your ships) |
| ⚖ Judged | debuff | +15 % damage taken | the battle | Purge (all enemies) |
| ⛨ Braced | | (also) | the round | Aegis (the active ship) |

**The Arbiter** (v0.128, concept §10.3): the final boss fights in three forms within one battle. Since v1.0.7 it is size **X (Colossal)**: ×1.5 damage against every size, and no size has an advantage against it. It fights alone and uses **Slipspace Summon** (special, recharge 2) to call two Void minions whenever none of them is left. Since v1.0.8 it is **immune** to every debuff (`Battle.immune`), to Jam Fire Control and Sabotage, to the Slipspace Overdrive and to the Execution Order's kill; the Virus SLCM never seeks it. When its unit is destroyed in form 1 or 2 it rises at once in the next form in the same lane, at full strength (shields, hull, guns of the new form), and fresh Void escorts replace the wrecked enemy ships (`Battle.bossCheck` after every action, `Void.rise`). Only the third form's death counts as destroyed; then the battle ends as a victory once its escorts are gone. Its cards glow purple (pink in the last form).

### 4.8 Planetary Defenses

A system's Bastions (surface) and Defense Platforms (orbit) fight together as **one Medium card** with speed 3 and 0 % evasion.

| | Value |
|---|---|
| Shield | (10 + 18 × Platform levels) × strength |
| Hull | (20 + 30 × Bastion levels) × strength |
| Weapons | Bastion Battery (if any Bastions) and Orbital Lance (if any Platforms), damage ×(0.8 + 0.25 × levels) × strength |

- **Strength:** for you, 1 + the *Martyr Walls* research bonus (+6 % per level, up to +60 %). For aliens, 1 + Cycle / 100.
- **Your capital:** it always counts one extra Bastion level and one extra Platform level, even with none built.
- **Aliens** found about half their colonies with a level-1 Bastion.
- **Where to see them** (v0.110): on the Star Map under the system's name, **⛨ ▲n ◆m** (Bastion levels, Platform levels), and in the system panel and hover card with shields, hull and the guns' average damage. Example at strength 1: Bastion 3 + Platform 1 = 28 shields, 110 hull, Battery ≈26 (▲ physical, 90 % hit), Lance ≈18 (◆ energy, 95 % hit).

---

## 5. After a battle

**Your ships:**
- Destroyed ships are **gone for good**, except on Learning: Strong or rarer ships go to the **Graveyard** and can be revived in the Hangar for what they first cost (concept §7.5).
- Survivors keep their hull damage. Shields are full again for the next battle.
- At home, hulls repair **20 % of max hull per Cycle**, but only while upkeep is fully paid.
- Every survivor is **in maintenance** for 4 Cycles, +1 for every 25 % of its own hull it lost, up to 7 (Learning −1, Commander +1, always 4–7). It can fight meanwhile, fatigued (concept §7.4).

**A victory:**
- **Crypto Shards:** 0.02 + 0.01 per enemy ship destroyed (`DATA.battleShards`).
- **Salvage:** half the hull cost of every enemy ship destroyed (`DATA.battleSalvage` × the build cost of its size, at this game's prices; e.g. a Large wreck gives 80 Metals, 20 Rare, 25 Electronics, 15 Chemicals at standard prices), and weapons may drop (see 2.3).
- **Battle report:** a popover lists everything gained and lost.
- **Attack on an alien world:** the system is **captured**:
  - Each building there loses one level.
- **Attack on a pirate den:** the system is cleared and can be settled.
- **Defense:** the system holds.

**A defeat or retreat:**
- **Attack:** survivors fly home. The guard keeps its damage, though alien garrisons repair 10 % per Cycle.
- **Defense:** the system **falls to the raiders**, and their survivors become its new garrison.

Every battle goes into the Battle Reports on the Overview.

Once an alien faction has no systems left, it is extinguished. Destroying both factions wins the game; losing all your systems ends it.

---

## 6. The enemy

### 6.1 Pirate dens

Pirates (v0.77, replacing the Lurker monsters) guard some unclaimed systems from danger 0.3 outward (danger = distance from home ÷ the nearer alien distance):
- **Ships:** regular ships of any type with normal weapons: 2–3 plus 1.5 per point of danger, up to 5 (at most 10 slots and 7 ships). Medium hulls join from danger 0.6, Large from 1.25; rarities improve with danger (`DATA.pirates`).
- **Bands:** Pirate Raiders, Corsair Band (from danger 0.7), Reaver Fleet (1.2), Pirate Warlord (1.7). Average power runs from about 75 near home to about 450 at danger 2.
- **Pirates don't move.** They only fight if you attack them.

### 6.2 Alien empires

| Faction | Weapons lean | Aggression |
|---|---|---|
| The Chorus | Energy | 1.0 |
| Iron Remnant | Physical | 0.8 |

**Garrisons:**
- Every alien world has a garrison of ship cards: the home system fills a whole fleet (10 slots, at most 7 ships); other worlds 4 slots, or 6 after Cycle 40.
- A full home garrison sometimes replaces its weakest ship.

**Ship quality over time:**
- **Hull size:** only Small at first. From Cycle 30 about 60 % Medium, and from Cycle 60 about 30 % Large.
- **Rarity:** odds improve with the Cycle; better rarities become up to 6× as likely by Cycle 175.

**Raids:**
- **Grace period:** no raids at all until you have founded **3 colonies besides your capital**. The Overview shows your progress; when it ends, the Chronicle and the Assistant warn you.
- **When:** each faction rolls a chance × aggression per Cycle to launch a raid, has at most one raid on its way at a time, and waits a cooldown after launching one. Learning: after 3 colonies besides the capital, 2.5 %, 12 Cycles. Commander: from Cycle 25, 6 %, 8 Cycles. Adaptive: the Learning grace period, then moving toward Commander's values as you found colonies (concept §12). Tuned in `DATA.raids` and `DATA.difficulty`.
- **Targets:** outlying colonies first; the capital only when it's the only system a raid can reach.
- **Strength (v0.61):** raids follow you, not the clock. A **threat level** tracks the power of your 5 strongest ships (the best fleet you could field): when you grow it catches up by 15 % of the gap per Cycle; when you lose ships it eases back by 2 % of the gap per Cycle. Once raids are possible it also creeps up 0.2 % per Cycle, so a player who stops growing faces only slowly stronger raids. Each raid is built to threat × the difficulty's strength (Learning 0.9, Commander 1.10, Adaptive between) ±15 %, never below 55: as few ships as possible (2–5), each sized and given a rarity to fit (Normal to Legendary, escorts at most Epic; since v0.111 Omega only by a rare roll, 1 % of raids around Cycle 160, at most 1.5 %, `DATA.raidOmega`; concept §10). For the first 25 Cycles your starting ships don't count. Tuned in `DATA.raidScale`.
- Playtest (5 games each, 200 Cycles), before → after: raid defences won on Learning 4/30 → 9/28, on Commander 1/63 → 29/73; Commander survival 4/5 → 5/5.
- **Warning:** the raid targets your system nearest to that faction and arrives in at least 2 Cycles. It shows on the Star Map (red !) and on the Overview.

### 6.3 Upkeep

Every ship costs its **upkeep** in Metals each Cycle, plus **a quarter as much in Chemicals** (`DATA.upkeep.chemShare`; half until v0.65). If you can't pay:
- Your stores bottom out at 0.
- No ship repairs until upkeep is paid again.

(Upkeep was called *maintenance* before v0.74; *maintenance* now only means the post-battle state.)

---

## 7. Quick tips

- **Size:** bring Medium ships against swarms of Small ones, Small ones against capital ships, and Large ones against Medium lines. Small ships are doubly good against Large ones: they do ×1.5 damage, and Large guns hit them less often.
- **Damage type:**
  - Open with energy weapons on shielded targets, then finish with physical.
  - Pirates field mixed loadouts; read their cards before you attack.
  - The Chorus brings energy weapons, so thick hulls help; the Remnant brings physical, so shields help.
- **Weapon choice:**
  - Fast ships act first: a Scout or Fighter can finish off a wounded enemy before it fires.
  - Heavy weapons (Missle Rack, Phase Gun) hit very hard but then sit out three turns; a MAC Battery or Glassing Lance hits hardest of all and then sits out eight.
  - Restore is a once-in-a-while move: use it when a ship is about to break, not every turn.
- **Formation:**
  - Put each ship across from the enemy its size beats.
  - Fill as many lanes as the enemy has, so no enemy gets a free target; seven Small ships against four big ones leave three of them shooting across lanes.
  - A short enemy line forces your outer ships to shoot across lanes at half the hit chance, so send a fleet about as wide as theirs.
  - In battle, swap a ship away from an enemy that beats its size, or toward one it beats. A wounded ship can also step aside. It costs a shot, so swap early, when the matchups are bad.
- **Raids:** keep a fleet ready. A raid on an undefended system usually takes it.
- **Maintenance:** after a fight, swap rested ships into the fleet from the hangar; tired ships do a quarter less damage.
