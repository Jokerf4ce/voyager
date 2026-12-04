#!/usr/bin/env python3
"""Voyager playtest bot: a scripted player plays whole games in a real (headless) browser and reports what happened.

It drives the actual game code (js/*.js) through Playwright, so every rule, cost and AI decision is the real one.
The bot is js/botlab.js; tester mode's Bot Lab screen runs the same bot inside the game.
The bot plays sensibly but simply: it expands steadily, keeps its economy balanced, builds a fleet once raids are
near, keeps its strongest fleet at home and attacks weak targets. Every battle is fought on auto. A skilled human
should do better, so read the results as tendencies, and compare difficulties with the same bot.

Setup (once):   pip install playwright && python -m playwright install chromium
Run:            python3 tools/playtest/playtest.py                      # 5 games each on Learning and Commander, 200 Cycles
                python3 tools/playtest/playtest.py -g 3 -c 120 commander
                python3 tools/playtest/playtest.py --json results.json  # also save every game's details
                python3 tools/playtest/playtest.py --endgame -g 3 commander  # play to the end: HQs, the Void, the Arbiter (500 Cycles)
Options:        --chrome PATH  use an installed Chrome/Chromium instead of Playwright's own
                --port N       port for the local web server (default 8765)

Per game it prints: the Cycle reached, win/lose, colonies, ships, raids (count and first Cycle), colonies lost to
raids, defences and attacks won/lost, and xeno systems. A summary per difficulty follows.

--endgame: the bot also plays for the win. It charts its way to the alien headquarters, gathers its best ships into
one strike fleet and storms them; once both have fallen and the Void comes, it probes toward the Arbiter and attacks
it again and again (each form it reaches stays reached). The game runs until the Arbiter is dead or the Covenant has
fallen, or the Cycle cap (-c, 500 by default in this mode). Each game then also reports when each HQ fell, when the
Void came, when the Arbiter was found, every assault (power on both sides, the form reached) and the Cycle it died.
"""
import argparse, json, os, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # the repo: index.html lives here

# The bot itself lives in js/botlab.js (the same bot the in-game Bot Lab runs in tester mode).
SETUP = 'Bot.hooks(); Bot.reset({ endgame: %s });'
STEP = 'Bot.step()'
SUMMARY = 'JSON.stringify(Bot.summary())'


def play(browser, url, difficulty, cycles, endgame=False):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800})
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(url)
    pg.wait_for_timeout(600)
    pg.evaluate(f"Game.startWith('{difficulty}')")
    pg.evaluate('Tutorial.finish()')
    pg.evaluate('Voice.enabled = false; Music.enabled = false; Sfx.enabled = false')
    pg.evaluate(SETUP % ('true' if endgame else 'false'))
    for _ in range(cycles * 2):  # a step that ends in a battle or a pop-up may not end the Cycle: count Cycles, not steps
        pg.evaluate(STEP)
        if pg.evaluate('!!G.over || G.cycle > %d' % cycles):
            break
    r = json.loads(pg.evaluate(SUMMARY))
    r['errors'] = errors[:3]
    ctx.close()
    return r


def endline(e):
    """One line on how far a game got toward the Arbiter."""
    fell = ', '.join(f"{k} C{v}" for k, v in sorted(e.get('hqFell', {}).items(), key=lambda x: x[1])) or 'none'
    tries = lambda xs: ' '.join(f"C{x['c']}:{'W' if x['won'] else 'L'}{x['mine']}v{x['enemy']}" + (f"/f{x['phase']}" if x.get('phase') else '') for x in xs) or '-'
    return (f"HQs fallen {fell} | Void C{e.get('voidStart')} | Arbiter found C{e.get('arbiterFound')} | form reached {e.get('phase')} | "
            f"slain {'C' + str(e['slain']) if e.get('slain') else 'no'} | best fleet {e.get('best')} (guns refitted {e.get('armed', 0)}) | HQ assaults {tries(e.get('hq', []))} | Arbiter assaults {tries(e.get('boss', []))}")


def main():
    ap = argparse.ArgumentParser(description='Voyager playtest bot')
    ap.add_argument('difficulties', nargs='*', default=['learning', 'commander'])
    ap.add_argument('-g', '--games', type=int, default=5, help='games per difficulty (default 5)')
    ap.add_argument('-c', '--cycles', type=int, default=None, help='Cycles per game at most (default 200; 500 with --endgame)')
    ap.add_argument('--endgame', action='store_true', help='play for the win: storm the HQs, then hunt the Arbiter, until win or loss')
    ap.add_argument('--json', help='save every game to this file')
    ap.add_argument('--chrome', default=os.environ.get('CHROME'), help='path to a Chrome/Chromium binary')
    ap.add_argument('--port', type=int, default=8765)
    a = ap.parse_args()
    if a.cycles is None:
        a.cycles = 500 if a.endgame else 200
    from playwright.sync_api import sync_playwright

    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(a.port), '--bind', '127.0.0.1'], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    url = f'http://127.0.0.1:{a.port}/index.html'
    results = {}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(**({'executable_path': a.chrome} if a.chrome else {}))
            for d in a.difficulties:
                results[d] = []
                for i in range(a.games):
                    r = play(browser, url, d, a.cycles, a.endgame)
                    results[d].append(r)
                    print(f"{d} {i + 1}: cycle {r['cycle']} {r['over'] or 'alive'} | colonies {r['planets']} | ships {r['ships']} | "
                          f"raids {len(r['raids'])} (first C{r['firstRaid']}) | lost {len(r['captured'])} | "
                          f"defended {r['defended']['win']}-{r['defended']['lose']} | attacks {r['attacks']['win']}-{r['attacks']['lose']} | "
                          f"trades {r.get('trades', 0)} | res {r.get('res', {})} | xenos {r['ai']} | errors {len(r['errors'])}", flush=True)
                    if a.endgame:
                        print('   ' + endline(r['end']), flush=True)
                    for e in r['errors']:
                        print('   error: ' + e, flush=True)
            browser.close()
    finally:
        srv.kill()

    print()
    for d, games in results.items():
        lost = [g for g in games if g['over'] == 'lose']
        snap = lambda c: [g['snaps'].get(str(c), {}).get('planets') for g in games]
        print(f"{d}: {len(games) - len(lost)}/{len(games)} survived" + (f" (lost at Cycles {sorted(g['cycle'] for g in lost)})" if lost else '')
              + f" | colonies at C50 {snap(50)}, C100 {snap(100)}, C200 {snap(200)}" + (f", C300 {snap(300)}, C400 {snap(400)}, C500 {snap(500)}" if a.cycles > 200 else '')
              + f" | first raid {[g['firstRaid'] for g in games]}"
              + f" | defences won {sum(g['defended']['win'] for g in games)}/{sum(g['defended']['win'] + g['defended']['lose'] for g in games)}")
    # the economy: per material, averaged over the games (the same numbers as the Bot Lab's Economy table)
    RES = ['metal', 'rare', 'organics', 'electronics', 'chemicals']
    for d, games in results.items():
        cyc = sum(g.get('econ', {}).get('cycles', 0) for g in games) or 1
        made_all = sum(sum(g.get('econ', {}).get('made', {}).get(r, 0) for r in RES) for g in games) or 1
        def avg(v):
            v = [x for x in v if x is not None]
            return round(sum(v) / len(v), 1) if v else None
        print(f"{d} economy (net per Cycle at C50 / C100 / C200 · share of output · low-stock Cycles · builds blocked per game · stock at end):")
        for r in RES:
            net = [avg([g['snaps'].get(str(c), {}).get('net', {}).get(r) for g in games]) for c in (50, 100, 200)]
            share = round(sum(g.get('econ', {}).get('made', {}).get(r, 0) for g in games) / made_all * 100)
            low = round(sum(g.get('econ', {}).get('low', {}).get(r, 0) for g in games) / cyc * 100)
            short = round(sum(g.get('econ', {}).get('short', {}).get(r, 0) for g in games) / len(games))
            end = avg([g.get('res', {}).get(r) for g in games])
            print(f"  {r:11s} net {net[0]} / {net[1]} / {net[2]} · share {share} % · low {low} % · blocked {short} · end {end}")
    # raid defences in detail (the same numbers as the Bot Lab's Combat table)
    for d, games in results.items():
        log = [x for g in games for x in g.get('defLog', []) if x.get('raid') is not None and x.get('won') is not None]
        if not log:
            continue
        ratio = lambda x: x['raid'] / max(1, x['mine'])
        def band(lo, hi):
            b = [x for x in log if x['mine'] > 0 and lo <= ratio(x) < hi]
            return f"{sum(1 for x in b if x['won'])}/{len(b)}"
        fleet = [x for x in log if x['mine'] > 0]
        none = [x for x in log if not x['mine'] > 0]
        mix = lambda key: ' '.join(f"{round(sum(x[key][i] for x in log if x.get(key)) / max(1, sum(1 for x in log if x.get(key))), 1)}{z}" for i, z in enumerate('SML'))
        sizes = ' '.join(f"{round(sum(g.get('sizes', {}).get(z, 0) for g in games) / len(games), 1)}{z}" for z in 'SML')
        print(f"{d} combat: raid power {round(sum(map(ratio, fleet)) / len(fleet) * 100) if fleet else '-'} % of the defending fleet | won vs weaker {band(0, 0.85)}, even {band(0.85, 1.15)}, "
              f"stronger {band(1.15, 1e9)}, no fleet at home {sum(1 for x in none if x['won'])}/{len(none)} | rounds {round(sum(x.get('rounds', 0) for x in log) / len(log), 1)} | sizes in battle: yours {mix('mineSz')}, raids {mix('raidSz')} | ships at end {sizes}")
    # late-game systems the bot uses (v0.104): averages per game at the end
    for d, games in results.items():
        late = lambda k: round(sum((g.get('late') or {}).get(k, 0) for g in games) / len(games), 1)
        print(f"{d} late game: Ship Fabrication level {late('advfab')} | officers {late('officers')} ({late('hired')} hired) | ships with a special weapon {late('specials')} ({late('fitted')} fitted) | blueprints gained {late('blueprints')}, ships built from them {late('bpBuilt')}, trade-ups {late('bpTrades')}")
    # the endgame (--endgame): how far each game got
    if a.endgame:
        for d, games in results.items():
            ends = [g['end'] for g in games]
            won = [g for g in games if g['over'] == 'win']
            cyc = lambda key: [e.get(key) for e in ends]
            print(f"{d} endgame: won {len(won)}/{len(games)}" + (f" (at Cycles {sorted(g['cycle'] for g in won)})" if won else '')
                  + f" | lost {sum(1 for g in games if g['over'] == 'lose')} | still going {sum(1 for g in games if not g['over'])}"
                  + f" | HQs fallen {[len(e.get('hqFell', {})) for e in ends]} | Void at {cyc('voidStart')} | Arbiter found {cyc('arbiterFound')} | forms reached {cyc('phase')}"
                  + f" | HQ assaults won {sum(x['won'] for e in ends for x in e.get('hq', []))}/{sum(len(e.get('hq', [])) for e in ends)}"
                  + f" | Arbiter assaults {sum(len(e.get('boss', [])) for e in ends)}")
    if a.json:
        with open(a.json, 'w') as f:
            json.dump(results, f, indent=1)


if __name__ == '__main__':
    main()
