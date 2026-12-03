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
Options:        --chrome PATH  use an installed Chrome/Chromium instead of Playwright's own
                --port N       port for the local web server (default 8765)

Per game it prints: the Cycle reached, win/lose, colonies, ships, raids (count and first Cycle), colonies lost to
raids, defences and attacks won/lost, and xeno systems. A summary per difficulty follows.
"""
import argparse, json, os, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # the repo: index.html lives here

# The bot itself lives in js/botlab.js (the same bot the in-game Bot Lab runs in tester mode).
SETUP = 'Bot.hooks(); Bot.reset();'
STEP = 'Bot.step()'
SUMMARY = 'JSON.stringify(Bot.summary())'


def play(browser, url, difficulty, cycles):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800})
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(url)
    pg.wait_for_timeout(600)
    pg.evaluate(f"Game.startWith('{difficulty}')")
    pg.evaluate('Tutorial.finish()')
    pg.evaluate('Voice.enabled = false; Music.enabled = false; Sfx.enabled = false')
    pg.evaluate(SETUP)
    for _ in range(cycles):
        pg.evaluate(STEP)
        if pg.evaluate('!!G.over'):
            break
    r = json.loads(pg.evaluate(SUMMARY))
    r['errors'] = errors[:3]
    ctx.close()
    return r


def main():
    ap = argparse.ArgumentParser(description='Voyager playtest bot')
    ap.add_argument('difficulties', nargs='*', default=['learning', 'commander'])
    ap.add_argument('-g', '--games', type=int, default=5, help='games per difficulty (default 5)')
    ap.add_argument('-c', '--cycles', type=int, default=200, help='Cycles per game at most (default 200)')
    ap.add_argument('--json', help='save every game to this file')
    ap.add_argument('--chrome', default=os.environ.get('CHROME'), help='path to a Chrome/Chromium binary')
    ap.add_argument('--port', type=int, default=8765)
    a = ap.parse_args()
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
                    r = play(browser, url, d, a.cycles)
                    results[d].append(r)
                    print(f"{d} {i + 1}: cycle {r['cycle']} {r['over'] or 'alive'} | colonies {r['planets']} | ships {r['ships']} | "
                          f"raids {len(r['raids'])} (first C{r['firstRaid']}) | lost {len(r['captured'])} | "
                          f"defended {r['defended']['win']}-{r['defended']['lose']} | attacks {r['attacks']['win']}-{r['attacks']['lose']} | "
                          f"trades {r.get('trades', 0)} | res {r.get('res', {})} | xenos {r['ai']} | errors {len(r['errors'])}", flush=True)
            browser.close()
    finally:
        srv.kill()

    print()
    for d, games in results.items():
        lost = [g for g in games if g['over'] == 'lose']
        snap = lambda c: [g['snaps'].get(str(c), {}).get('planets') for g in games]
        print(f"{d}: {len(games) - len(lost)}/{len(games)} survived" + (f" (lost at Cycles {sorted(g['cycle'] for g in lost)})" if lost else '')
              + f" | colonies at C50 {snap(50)}, C100 {snap(100)}, C200 {snap(200)}"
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
    if a.json:
        with open(a.json, 'w') as f:
            json.dump(results, f, indent=1)


if __name__ == '__main__':
    main()
