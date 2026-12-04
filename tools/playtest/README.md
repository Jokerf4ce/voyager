# Playtest bot

`playtest.py` plays whole games of Voyager in a headless browser and reports what happened. The bot itself is
`js/botlab.js`; the same bot runs inside the game as the **Bot Lab** in tester mode (no Python needed there). It runs the real game
code (it serves the repo locally and drives `index.html` with Playwright), so every rule, price and AI decision is
the real one. Use it to compare difficulties or check a balance change before and after.

## Setup

```
pip install playwright
python -m playwright install chromium
```

## Run

```
python3 tools/playtest/playtest.py                         # 5 games each on Learning and Commander, up to 200 Cycles
python3 tools/playtest/playtest.py -g 3 -c 120 commander   # 3 games of Commander, 120 Cycles
python3 tools/playtest/playtest.py adaptive                # 5 games of Adaptive
python3 tools/playtest/playtest.py --json results.json     # also save every game's details (timeline, raids, defences)
python3 tools/playtest/playtest.py --chrome /usr/bin/google-chrome   # use an installed Chrome
python3 tools/playtest/playtest.py --endgame -g 2 commander  # play to the end (Arbiter slain or Covenant fallen), up to 500 Cycles
python3 tools/playtest/playtest.py --endgame -c 800 learning # the same with a higher Cycle cap
```

A run of 10 games × 200 Cycles takes about two minutes.

## What the bot does each Cycle

- Closes pop-ups and the new-ship splash; fights every battle on auto, defending with the fleet that has the fewest
  ships in maintenance, then the strongest.
- Scraps the starting scout (it only costs upkeep).
- Sends one survey probe at a time, sends colonists to the nearest free charted system, and settles more planets in
  its systems when Metal is plentiful. While expanding it keeps the next expedition's
  Metals (plus a 20 Metal float), Electronics and Chemicals in store; otherwise a float of 40 Metals, so the
  refineries never stall.
- Builds up to two buildings: capacity first (power, habitation, compute), then whatever income is short
  (Metal, Rare, Electronics, Organics, Chemicals), then a fixed order; Bastions once raids are near; an extra Fabrication Center when Rare Minerals pile up.
- Builds one ship per Cycle while its fleet is below a target that grows with the Cycle, if the economy carries the
  upkeep, building towards a mixed fleet of 3 Small, 2 Medium and 1 Large (10 slots; `Bot.fleetMix`, the mix that
  does best in the Combat Lab); fills fleets from the hangar within their space (10 slots, 7 ships).
- **Trades** at open trading posts: up to three lots per Cycle, swapping a pile-up (over 600 Metals, 250 Rare,
  400 Organics, 300 Electronics, 400 Chemicals) for the scarcest resource of the same group.
- Once raids are possible it keeps its strongest fleet at home and sends the others after weak targets.
- **Late game** (v0.104): between research levels it picks the cheapest available project; once raids are near,
  the path to the endless Advanced Ship Fabrication (its prerequisites, then the project) counts at half price
  (level by level, so it never runs forever); hires an officer at a
  trading post when it has 2 Crypto Shards to spare and gives every officer a fleet (strongest first); fits special
  weapons from the armory onto its strongest ship of that size, in place of its weakest gun (never the first slot).
  A **late game** line prints the Fabrication level, officers (hired), and ships carrying a special weapon.

- **Endgame** (`--endgame`, v1.0.9): the bot plays for the win. It sends probes (up to two at once) toward the
  alien headquarters, gathers the best ships of its idle fleets and hangar into one **strike fleet** (the strongest
  fleet, which keeps its officer) and storms the weaker headquarters once the strike fleet is rested (every ship at
  90 % hull or more), has at least 80 % of the Citadel Guard's power and no raid is two Cycles or less away; then it
  waits a few Cycles before the next try. From Cycle 60 it builds up to three ships a Cycle with no fleet target while
  Metal income is over 15, breaks up its weakest ships beyond 40, and weighs the path to Advanced Ship Fabrication at
  a fifth of its price (quality is what wins a fleet with fixed room). Once the Void comes, it probes toward the
  Arbiter and attacks it on the same terms (rested, at least 80 % of its power); each form reached stays reached. The game ends when the
  Arbiter dies (win) or the Covenant falls (lose), or at the Cycle cap (`-c`, 500 by default in this mode).
  Long games are slow: the bot expands without limit, so expect several minutes per game past Cycle 300.

It is a decent player, not a good one: it fights on auto, under-builds its fleet, doesn't swap rested ships into
fleets, doesn't buy ships or officers at trading posts and ignores achievements, so it loses more raid defences than a human would. Compare results between difficulties or versions with the same bot rather than reading them as
absolute.

## Output

After the per-difficulty summary, an **economy** block per difficulty: for each material the net change per Cycle
at Cycles 50 / 100 / 200, its share of all output, how often its stock was low (Metals under 60, Organics under 30,
the rest under 15–20), how many wanted buildings it held back per game, and the stock at the end. The bot spends
Metals as soon as it has them, so Metals always hold back the most builds; watch the low-stock share and the end
stocks instead.

Then a **combat** line per difficulty, from the raid defences: the raid's power as a share of the defending
fleet's (average), defences won when the raid was weaker (under 85 %), about even (85–115 %) or stronger (over 115 %,
and with no fleet at home, only the Planetary Defenses), rounds per battle, the hull sizes on both sides (ships per size, average) and the bot's ships
per size at the end. The Bot Lab shows the same as a Combat table. If defences are lost against weaker raids, the
fight itself is off (check it in the Combat Lab); if only against stronger ones, the raid size is.

One line per game (Cycle reached, result, colonies, ships, raids, colonies lost, defences and attacks won-lost, trades, final
stores, xeno systems), then a summary per difficulty. With `--json`, each game also has `snaps` (colonies, fleet power, Metal
income and upkeep at Cycles 25, 50, 100, 150, 200, 300, 400, 500), `raids` (Cycle and size), `captured` and `defLog` (your
fleet's power against each raid's).

With `--endgame`, each game gets a second line: when each headquarters fell, when the Void came, when the Arbiter
was found, the form it was driven to, the Cycle it died (or *no*), the best possible fleet's power at the end, and
every assault as `C<cycle>:<W|L><your strike fleet as it set out>v<theirs>` (`/f<form>` for the Arbiter). An **endgame** line per
difficulty sums it up: games won (and at which Cycle), lost, still going at the cap, headquarters fallen, Void and
Arbiter Cycles, and assaults won. Colonies are also reported at Cycles 300, 400 and 500. The JSON has the same under
`end`.
