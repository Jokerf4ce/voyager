#!/usr/bin/env python3
"""Voyager smoke test: opens the game in a real (headless) browser and clicks through it, to catch breakage before a push.

It checks, on a desktop, a laptop and two phone screen sizes:
  - every screen of the side menu renders (tester mode, so the Bot Lab and Combat Lab too) without a script error,
    with content, and on phones without the page getting wider than the screen
  - a battle: an attack is started and played (a weapon fired, a move planned and confirmed, Auto, Resolve instantly),
    then a defence against a raid; the board fits the screen on desktop and laptop
  - Settings: no tile cuts off its content, and the music track list opens;
  - the Hangar: fleet cards are wide enough to read; a ship is selected (on phones its panel must open as a sheet), the scrap dialog opens and closes,
    blueprints trade up and build a ship of their rarity, weapon auto scrap melts down the matching armory weapons,
    a weapon is swapped from the armory
  - five Cycles are ended, the game is saved and reloaded (the Cycle must survive)
  - the Combat Lab runs one small test, the Bot Lab one short game (desktop only)
  - the real game (not tester mode) loads to its welcome without an error

Setup (once):   pip install playwright && python -m playwright install chromium
Run:            python3 tools/smoke/smoke.py                       # all screen sizes
                python3 tools/smoke/smoke.py --only phone          # one size: desktop, laptop, phone, small
                python3 tools/smoke/smoke.py --shots /tmp/smoke    # also save a screenshot of every step
Options:        --chrome PATH  use an installed Chrome/Chromium instead of Playwright's own
                --port N       port for the local web server (default 8768)

Prints one line per check (ok / FAIL) and a summary; the exit code is 1 if anything failed, so it can gate a push.
"""
import argparse, os, subprocess, sys, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))  # the repo: index.html lives here
SIZES = {
    'desktop': dict(viewport={'width': 1920, 'height': 1080}),
    'laptop': dict(viewport={'width': 1366, 'height': 768}),
    'phone': dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    'small': dict(viewport={'width': 360, 'height': 740}, device_scale_factor=2, is_mobile=True, has_touch=True),
}


class Run:
    def __init__(self, shots):
        self.fails, self.oks, self.shots = [], 0, shots

    def check(self, size, name, ok, detail=''):
        if ok:
            self.oks += 1
            print(f'  ok    {name}')
        else:
            self.fails.append(f'{size}: {name}{" — " + detail if detail else ""}')
            print(f'  FAIL  {name}{" — " + detail if detail else ""}')

    def shot(self, page, size, name):
        if self.shots:
            os.makedirs(self.shots, exist_ok=True)
            page.screenshot(path=os.path.join(self.shots, f'{size}-{name}.png'))


def close_modals(page):
    page.evaluate("(() => { if (UI.splash) UI.closeSplash(); if (UI.modalOpen) UI.closeModal(); })()")


def errors_since(errs, n):
    return errs[n:]


def test_size(browser, base, size, run, labs):
    print(f'\n[{size}] {SIZES[size]["viewport"]["width"]}×{SIZES[size]["viewport"]["height"]}')
    ctx = browser.new_context(**SIZES[size])  # a fresh browser profile: a new tester game is generated
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    phone = SIZES[size].get('is_mobile', False)

    # --- the real game loads to its welcome
    page.goto(base + 'index.html')
    page.wait_for_timeout(1500)
    run.check(size, 'real game loads', not errs and page.evaluate('!!G'), '; '.join(errs[:2]))

    # --- tester mode
    n = len(errs)
    page.goto(base + 'index.html#tester')
    page.reload()  # only the hash changed: reload so the game starts in tester mode
    page.wait_for_function('typeof G !== "undefined" && G && G.tester', timeout=60000)
    page.wait_for_timeout(800)
    close_modals(page)
    run.check(size, 'tester game generates', not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))

    # --- every screen
    screens = page.evaluate("UI.screens.map((s) => s[0])")
    for sc in screens:
        n = len(errs)
        page.evaluate(f"(() => {{ UI.screen = '{sc}'; UI.selShip = null; UI.render(); }})()")
        page.wait_for_timeout(150)
        info = page.evaluate("({ text: (document.getElementById('main') || document.body).innerText.trim().length, sw: document.documentElement.scrollWidth, w: innerWidth })")
        bad = errors_since(errs, n)
        wide = phone and info['sw'] > info['w'] + 1
        run.check(size, f'screen {sc}', not bad and info['text'] > 20 and not wide,
                  '; '.join(bad[:2]) or (f'page {info["sw"]}px wide on a {info["w"]}px screen' if wide else 'empty'))
        run.shot(page, size, f'screen-{sc}')

    # --- settings: no tile may hide its content (v0.106.3: the Music tile hid its Tracks button), and the track list opens
    page.evaluate("(() => { UI.screen = 'settings'; UI.setOpen = {}; UI.render(); })()")
    clipped = page.evaluate("[...document.querySelectorAll('.stile')].filter((t) => t.scrollHeight > t.clientHeight + 1).map((t) => t.querySelector('h4').innerText)")
    run.check(size, 'settings: no tile cut off', not clipped, ', '.join(clipped))
    page.locator('[data-act=setopen][data-a=tracks]').click()
    page.wait_for_timeout(150)
    run.check(size, 'settings: the track list opens', page.evaluate("document.querySelectorAll('.tracks .track').length") == page.evaluate('Music.tracks.length'))
    page.evaluate("(() => { UI.setOpen = {}; UI.render(); })()")

    # --- hangar: select a ship, scrap dialog, swap a weapon
    n = len(errs)
    page.evaluate("(() => { UI.screen = 'fleets'; UI.render(); })()")
    # fleet cards must stay readable (v0.98–v0.102.1 squeezed them into slivers on phones): narrowest ship card
    narrow = page.evaluate("Math.min(...[...document.querySelectorAll('.fleetgrid .scard:not(.empty)')].map((c) => c.getBoundingClientRect().width))")
    need = 200 if phone else 80
    run.check(size, f'hangar: fleet cards readable (narrowest {round(narrow)}px)', narrow >= need, f'under {need}px')
    sid = page.evaluate("(Ships.hangar()[0] || Ships.all()[0]).id")
    page.locator(f'.scard[data-act=selship][data-a="{sid}"]').first.click()
    page.wait_for_timeout(200)
    sheet = page.evaluate("(() => { const s = document.querySelector('.fleetscreen .side.has-ship'); return s ? getComputedStyle(s).position : null; })()")
    run.check(size, 'hangar: ship panel opens' + (' as a sheet' if phone else ''), sheet == ('fixed' if phone else 'sticky') or (not phone and sheet is not None), f'panel position {sheet}')
    page.evaluate(f"Game.actions.scrap('{sid}'); UI.render()")
    page.wait_for_timeout(150)
    run.check(size, 'hangar: scrap dialog warns about weapons', page.evaluate("UI.modalOpen && /destroyed/.test(document.getElementById('modal').innerText)"))
    close_modals(page)
    swapped = page.evaluate(f"""(() => {{ const sh = G.ships['{sid}'], w = G.armory.find((x) => x.size === sh.size && !Ships.fitBlocker(sh, 0, x));
      return !!w && Ships.fit(sh.id, 0, w.id) && sh.weapons[0].id === w.id; }})()""")
    run.check(size, 'hangar: weapon swapped from the armory', swapped)
    # v0.112: blueprints (tester mode holds some) trade up and build a ship of exactly that rarity; weapon auto scrap
    bp = page.evaluate("""(() => { UI.render(); if (!document.querySelector('.bprows') || !/AUTO SCRAP: WEAPONS|Auto scrap: weapons/i.test(document.body.innerText)) return 'panels missing';
      const b = Ships.bp(), n0 = b.normal, s0 = b.strong; if (!Ships.tradeBlueprints('normal', 'strong') || b.normal !== n0 - 5 || b.strong !== s0 + 1) return 'trade up failed';
      G.res.metal += 500; G.res.electronics += 200; const sh = Ships.buildBlueprint('strong', 'S'); if (!sh || sh.rarity !== 'strong') return 'build failed: ' + Ships.bpBuildBlocker('strong', 'S');
      const before = G.armory.length, list = Ships.weaponScrapList().length; Ships.scrapWeapons(Ships.weaponScrapList().map((w) => w.id), true);
      return G.armory.length === before - list ? 'ok' : 'weapon scrap failed'; })()""")
    run.check(size, 'hangar: blueprints trade up and build; weapons scrap', bp == 'ok', bp)
    run.check(size, 'hangar: no script errors', not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))
    run.shot(page, size, 'hangar-ship')
    page.evaluate("(() => { UI.selShip = null; UI.render(); })()")

    # --- battle: attack a guarded system with the strongest idle fleet
    n = len(errs)
    started = page.evaluate("""(() => {
      const f = Ships.byReadiness(Ships.idleFleets())[0];
      const s = G.systems.find((x) => x.explored && Missions.guard(x)) || G.systems.find((x) => x.owner && x.owner !== 'player');
      if (!f || !s) return false;
      if (!Missions.guard(s)) s.guard = { owner: s.owner, name: 'Smoke Garrison', ships: AI.composeRaid(s.owner, 300) };
      G.battle = null; G.battleQueue = [];
      Battle.queue({ kind: 'attack', sys: s.id, fleetId: f.id }); G.battle.auto = false;
      UI.screen = 'battle'; UI.render(); return true; })()""")
    run.check(size, 'battle: attack starts', started)
    if started:
        page.wait_for_timeout(300)
        if not phone:
            # re-checked for up to 1.5 s (fonts and the first animation frame can still be settling), and the sizes are
            # printed when it fails, so an occasional miss shows what overflowed
            sizes = None
            for _ in range(6):
                sizes = page.evaluate("(() => { const b = document.getElementById('board'); return b ? [b.scrollHeight, b.clientHeight] : null; })()")
                if sizes and sizes[0] <= sizes[1] + 2: break
                page.wait_for_timeout(250)
            fit = bool(sizes) and sizes[0] <= sizes[1] + 2
            if not fit: print(f'    board scrollHeight/clientHeight: {sizes}')
            run.check(size, 'battle: board fits the screen', fit)
        run.shot(page, size, 'battle')
        # play until it is your turn, then fire, then plan and confirm a move on a later turn
        acted = page.evaluate("""(() => {
          let g = 0; while (G.battle.phase === 'fight' && !Battle.waiting() && g++ < 200) Battle.step();
          if (!Battle.waiting()) return 'no player turn';
          const u = Battle.current(), i = u.weapons.findIndex((w) => Battle.ready(w) && w.kind !== 'special');
          if (i < 0 || !Battle.act(i)) return 'could not fire';
          g = 0; while (G.battle.phase === 'fight' && !Battle.waiting() && g++ < 200) Battle.step();
          if (G.battle.phase === 'fight' && Battle.waiting()) {
            const c = Battle.current(), lane = [...Array(Battle.rowSize('player')).keys()].find((l) => Battle.canSwapTo(c, l));
            if (lane != null) { UI.swapPick = { key: `${G.battle.round}:${G.battle.turn}`, lane }; UI.render();
              if (!document.querySelector('[data-act=bswapconfirm]')) return 'no confirm button'; Game.actions.bswapconfirm(); }
          }
          return 'ok'; })()""")
        run.check(size, 'battle: fire and a confirmed move', acted == 'ok', acted)
        done = page.evaluate("(() => { Game.actions.battleauto(); Battle.resolve(); UI.render(); return G.battle && G.battle.phase === 'over'; })()")
        run.check(size, 'battle: Auto and Resolve instantly finish it', done)
        page.evaluate("(() => { if (UI.modalOpen) UI.closeModal(); Battle.close(); })()")
    # a defence against a raid
    defended = page.evaluate("""(() => {
      const t = AI.pickTarget('chorus') || AI.pickTarget('remnant'); if (!t) return 'no target';
      const th = { id: 'smoke', owner: 'chorus', name: 'Smoke Raid', target: t.s.id, eta: 0, total: 1, ships: AI.composeRaid('chorus', 250) };
      G.battle = null; G.battleQueue = []; Battle.queue({ kind: 'defend', sys: t.s.id, threat: th });
      UI.screen = 'battle'; UI.render();
      const f = Ships.byReadiness(Ships.idleFleets())[0]; Battle.defendWith(f ? f.id : null); Battle.resolve(); UI.render();
      const over = G.battle && G.battle.phase === 'over'; if (UI.modalOpen) UI.closeModal(); Battle.close(); return over ? 'ok' : 'not over'; })()""")
    run.check(size, 'battle: a raid defence plays out', defended == 'ok', defended)
    run.check(size, 'battle: no script errors', not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))

    # --- five Cycles, then save and reload
    n = len(errs)
    page.evaluate("(() => { for (let i = 0; i < 5; i++) { if (G.battle) { Battle.resolve(); Battle.close(); } Game.endCycle(); if (UI.modalOpen) UI.closeModal(); } State.save(); })()")
    cyc = page.evaluate('G.cycle')
    run.check(size, 'five Cycles end', not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))
    page.reload()
    page.wait_for_function('typeof G !== "undefined" && G && G.tester', timeout=60000)
    run.check(size, 'save and reload keep the game', page.evaluate('G.cycle') == cyc, f"Cycle {page.evaluate('G.cycle')} after reload, {cyc} before")

    # --- the labs (desktop only: they are slow)
    if labs:
        n = len(errs)
        r = page.evaluate("(async () => { const r = await CombatLab.run({ preset: 'sizes', battles: 10 }); localStorage.removeItem(CombatLab.histKey); return r && r.rows.length; })()")
        run.check(size, 'Combat Lab runs', bool(r) and not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))
        n = len(errs)
        r = page.evaluate("(async () => { const r = await Bot.run({ diffs: ['learning'], games: 1, cycles: 30 }, () => {}); localStorage.removeItem(Bot.histKey); return !!r; })()")
        run.check(size, 'Bot Lab runs a short game', r and not errors_since(errs, n), '; '.join(errors_since(errs, n)[:2]))
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', choices=list(SIZES))
    ap.add_argument('--chrome')
    ap.add_argument('--port', type=int, default=8768)
    ap.add_argument('--shots')
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(a.port), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    run = Run(a.shots)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=a.chrome) if a.chrome else p.chromium.launch()
            for size in ([a.only] if a.only else list(SIZES)):
                try:
                    test_size(browser, f'http://127.0.0.1:{a.port}/', size, run, labs=size == 'desktop')
                except Exception as e:  # a step that threw: count it, go on with the next size
                    run.check(size, 'the run itself', False, str(e).split('\n')[0][:200])
            browser.close()
    finally:
        srv.kill()
    print(f'\n{run.oks} ok, {len(run.fails)} failed')
    for f in run.fails:
        print('  FAIL ' + f)
    sys.exit(1 if run.fails else 0)


if __name__ == '__main__':
    main()
