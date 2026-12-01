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
  upkeep (Large hulls first when Rare Minerals pile up); fills fleets from the hangar.
- **Trades** at open trading posts: up to three lots per Cycle, swapping a pile-up (over 600 Metals, 250 Rare,
  400 Organics, 300 Electronics, 400 Chemicals) for the scarcest resource of the same group.
- Once raids are possible it keeps its strongest fleet at home and sends the others after weak targets.

It is a decent player, not a good one: it fights on auto, under-builds its fleet, doesn't swap rested ships into
fleets, doesn't buy ships or officers at trading posts and ignores achievements, so it loses more raid defences than a human would. Compare results between difficulties or versions with the same bot rather than reading them as
absolute.

## Output

After the per-difficulty summary, an **economy** block per difficulty: for each material the net change per Cycle
at Cycles 50 / 100 / 200, its share of all output, how often its stock was low (Metals under 60, Organics under 30,
the rest under 15–20), how many wanted buildings it held back per game, and the stock at the end. The bot spends
Metals as soon as it has them, so Metals always hold back the most builds; watch the low-stock share and the end
stocks instead.

One line per game (Cycle reached, result, colonies, ships, raids, colonies lost, defences and attacks won-lost, trades, final
stores, xeno systems), then a summary per difficulty. With `--json`, each game also has `snaps` (colonies, fleet power, Metal
income and upkeep at Cycles 25, 50, 100, 150, 200), `raids` (Cycle and size), `captured` and `defLog` (your
fleet's power against each raid's).
