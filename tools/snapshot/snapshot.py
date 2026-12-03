#!/usr/bin/env python3
"""Voyager UI snapshot: render every screen and many UI states from the same seeded tester game and save the HTML.

Use it around a refactor that shouldn't change what players see: take a snapshot of the old code, change the code,
take one of the new code, and compare the two (compare.py). Rendering runs in Chrome through Playwright.

  python3 tools/snapshot/snapshot.py before.json                # serves this checkout on a free port
  python3 tools/snapshot/snapshot.py after.json --url http://127.0.0.1:8766/   # or an already running server
  python3 tools/snapshot/compare.py before.json after.json

To snapshot an older version, check it out in a separate folder (git worktree add /tmp/old HEAD~1) and run this
script with --root /tmp/old.
"""
import argparse, contextlib, functools, hashlib, http.server, json, os, socket, threading
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('out', help='where to write the snapshot (JSON)')
ap.add_argument('--url', help='a running server to use (default: serve --root on a free port)')
ap.add_argument('--root', default=os.path.join(os.path.dirname(__file__), '..', '..'), help='the game folder to serve')
ap.add_argument('--chrome', default=None, help='path to a Chrome / Chromium binary (default: Playwright\'s own)')
ap.add_argument('--seed', type=int, default=12345)
args = ap.parse_args()

# The same game every time: Math.random is replaced by a seeded generator before any game script runs.
SEED = "(() => { let s = %d; Math.random = () => { s = (s * 16807) %% 2147483647; return (s - 1) / 2147483646; }; })();" % args.seed

# Everything rendered, in the page. grab(key) stores the main area, the top bar and the menu.
STATES = r"""((seed) => {
  // the game's timers draw random numbers and read the clock in the background: from here on, everything is
  // synchronous, with a fresh seed and a frozen clock, so a battle plays out the same way every time
  { let s = seed; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  const realNow = Date.now, frozen = realNow(); Date.now = () => frozen;
  try { return snapshotStates(); } finally { Date.now = realNow; }
  function snapshotStates() {
  Voice.enabled = false; if (UI.modalOpen) UI.closeModal(); if (Music.stop) Music.stop();
  const out = {}, main = () => document.getElementById('main').innerHTML;
  const grab = (k) => { out[k] = main() + '||TOP||' + document.getElementById('top-res').innerHTML + '||NAV||' + document.getElementById('nav').innerHTML; };
  const modal = (k) => { out[k] = document.getElementById('modal').innerHTML; };
  const show = (screen, k) => { UI.screen = screen; UI.render(); grab(k || screen); };
  const pick = (f) => G.systems.find(f);
  const home = G.homeId;

  // every screen (the battle screen comes later, with a battle)
  for (const sc of UI.screens.map((s) => s[0]).filter((s) => s !== 'battle')) show(sc);

  // the Star Map: your capital, an alien world, an unclaimed one, a guarded one, an uncharted one; hover cards
  UI.screen = 'map';
  for (const [k, sys] of [['home', G.systems[home]], ['alien', pick((s) => s.owner && s.owner !== 'player' && s.explored)],
    ['free', pick((s) => s.explored && !s.owner && !Missions.guard(s) && s.planets.length)], ['guard', pick((s) => s.explored && Missions.guard(s))], ['dark', pick((s) => !s.explored)]]) {
    if (!sys) { out['map-' + k] = 'none'; continue; }
    UI.selSys = sys.id; UI.render(); grab('map-' + k); out['hover-' + k] = UI.hoverCard(sys);
  }
  const fs = pick((s) => s.explored && !s.owner && !Missions.guard(s) && s.planets.length > 1);
  if (fs) {
    G.expeditions.push({ target: fs.id, planet: 0, eta: 2 }); UI.selSys = fs.id; UI.render(); grab('map-expedition'); G.expeditions.pop();
    const r = G.res.metal; G.res.metal = 0; UI.render(); grab('map-poor'); G.res.metal = r;
  }
  UI.selSys = home;

  // the Solar System with a planet picked; one colony's buildings; every building type expanded
  UI.selPlanet = 0; show('system', 'system-p0'); UI.selPlanet = null;
  UI.bColony = home + ':0'; show('buildings', 'buildings-colony'); UI.bColony = null;
  UI.screen = 'buildings'; for (const k of Object.keys(DATA.buildings)) { UI.bOpen = k; UI.render(); grab('bopen-' + k); } UI.bOpen = null;

  // statistics as a table, settings with the track list, trade with a post picked
  UI.statsView = 'table'; show('stats', 'stats-table');
  UI.setOpen = { tracks: true }; show('settings', 'settings-tracks'); UI.setOpen = {};
  if (G.trade && G.trade.length) { UI.tradeSel = G.trade[G.trade.length - 1].id; show('trade', 'trade-sel'); UI.tradeSel = null; }

  // the Hangar: every sort, every ship selected in turn (first ten), the forge's last weapon, a new ship
  for (const k of Object.keys(UI.hangarSorts())) { UI.hangarSort = k; show('fleets', 'hangar-sort-' + k); }
  UI.hangarSort = 'built';
  for (const sh of Ships.all().slice(0, 10)) { UI.selShip = sh.id; show('fleets', 'hangar-ship-' + sh.id); }
  UI.selShip = null;
  if (G.armory.length) { UI.lastWeapon = G.armory[0].id; show('fleets', 'hangar-forged'); UI.lastWeapon = null; }

  // the Bot Lab with two synthetic runs, so every part of a run card shows
  const dig = (k) => ({ n: 3, survived: 3 - k, defWin: 7 + k, defAll: 12, won: k, lostAt: k ? [140] : [], c50: [8, 9, 10], c100: [30 + k, 40, 50], c200: [90, 100, 110], firstRaid: [30, 35, 40 + k],
    lostColonies: 4 + k, attAll: 3, attWin: 2, ships: 7, xenos: 20, trades: 50, late: { advfab: 1.5, officers: 3, hired: 2, specials: 1, fitted: 2, blueprints: 4, bpBuilt: 1, bpTrades: 2 }, errors: k ? ['boom'] : [],
    econ: Object.fromEntries(Bot.econRes.map((r, i) => [r, { net50: i - 2, net100: 10 + k, net200: null, share: 20, low: 10 * i + k, short: 5 * i, end: 100 * i }])),
    combat: { ratio: 110 + k, weaker: { n: 4, won: 4 }, even: { n: 5, won: 3 }, stronger: { n: 6, won: 1 + k }, nofleet: { n: 2, won: 0 }, rounds: 7.5, mine: [2, 1, 1], raid: [3, 1, 0], sizes: [3, 2, 1] } });
  const game = (o) => ({ over: o, cycle: 150, planets: 40, ships: 6, raids: 5, firstRaid: 33, def: { win: 3, lose: 2 }, lost: 2, att: { win: 1, lose: 0 }, ai: [20, 25], errors: o === 'lose' ? ['err'] : [] });
  const run = (k, v) => ({ version: v, at: '2026-12-0' + (k + 1), games: 3, cycles: 200, seconds: 60, cancelled: !k, diffs: { learning: { digest: dig(k), games: [game(null), game('lose'), game('win')] }, commander: { digest: dig(k + 1), games: [game(null)] } } });
  const hist = Bot.history; Bot.history = () => [run(1, '0.200.0'), run(0, '0.199.0')]; show('botlab', 'botlab-runs'); Bot.history = hist;

  // a battle: an attack on a guarded (or made-up) target, its setup, the fight after a few steps, its report
  const f = Ships.byReadiness(Ships.idleFleets())[0];
  const tgt = pick((s) => s.explored && Missions.guard(s)) || pick((s) => s.owner && s.owner !== 'player');
  if (f && tgt) {
    if (!Missions.guard(tgt)) tgt.guard = { owner: tgt.owner, name: 'Test garrison', ships: AI.composeRaid(tgt.owner, 300) };
    G.battle = null; G.battleQueue = [];
    Battle.queue({ kind: 'attack', sys: tgt.id, fleetId: f.id }); G.battle.auto = false;
    show('battle', 'battle-start');
    let g = 0; while (G.battle.phase === 'fight' && !Battle.waiting() && g++ < 200) Battle.step();
    if (G.battle.phase === 'fight') {
      G.battle.beat = null; G.battle.moves = null; show('battle', 'battle-turn');
      // your turn with a move planned (the row as it will be, the confirm button), then the plan changed (ships slide)
      const cur = Battle.current(), lanes = Battle.laneCount();
      if (cur && Battle.waiting()) {
        const to = [...Array(lanes).keys()].filter((l) => l !== cur.lane && Battle.canSwapTo(cur, l));
        if (to.length) { UI.swapPick = { key: `${G.battle.round}:${G.battle.turn}`, lane: to[0] }; show('battle', 'battle-plan'); }
        if (to.length > 1) { UI.swapPick.lane = to[to.length - 1]; show('battle', 'battle-plan2'); }
        UI.swapPick = null;
      }
    }
    Battle.resolve(); show('battle', 'battle-over');
  }
  // a raid on a colony of yours: choosing defenders
  const raidSys = Colonies.playerSystems()[0];
  if (raidSys) {
    G.battle = null; G.battleQueue = [];
    Battle.queue({ kind: 'defend', sys: raidSys.id, threat: { id: 'tx', owner: 'chorus', name: 'Test Raid', target: raidSys.id, eta: 0, total: 1, ships: AI.composeRaid('chorus', 200) } });
    show('battle', 'battle-defend-setup');
    G.battle = null; G.battleQueue = [];
  }

  // hover texts of the top bar
  for (const k of ['res:metal', 'cap:power', 'res:research', 'ration']) { try { out['tip-' + k] = UI.tipHtml(k); } catch (e) { out['tip-' + k] = 'ERR ' + e.message; } }
  return out;
  }
})(__SEED__)""".replace('__SEED__', str(args.seed))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def serve(root):
    handler = functools.partial(QuietHandler, directory=os.path.abspath(root))
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{port}/'


with contextlib.ExitStack() as stack:
    url = args.url
    if not url:
        httpd, url = serve(args.root); stack.callback(httpd.shutdown)
    res = {}
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=args.chrome) if args.chrome else p.chromium.launch()
        for W, H in [(1400, 900), (390, 844)]:
            pg = b.new_page(viewport={'width': W, 'height': H})
            errs = []; pg.on('pageerror', lambda e, errs=errs: errs.append(str(e)))
            pg.add_init_script(SEED)
            pg.goto(url.rstrip('/') + '/index.html#tester')
            pg.wait_for_function('typeof G !== "undefined" && G && G.fleets', timeout=30000)
            # the ship pictures: decoded from the sheet (v0.113) or, before that, from data URIs one by one
            pg.wait_for_function('Sprites.shipsReady || Object.keys(Sprites.shipTpl).length >= Object.keys(ShipSprites.frames || ShipSprites.images).length', timeout=30000)
            pg.wait_for_timeout(300)
            for k, v in pg.evaluate(STATES).items(): res[f'{W}/{k}'] = v
            res[f'{W}/errors'] = errs
            pg.close()
        b.close()
    json.dump(res, open(args.out, 'w'), indent=0)
    errors = res['1400/errors'] + res['390/errors']
    print(f"{len(res)} snapshots -> {args.out} · hash {hashlib.md5(json.dumps(res, sort_keys=True).encode()).hexdigest()[:12]}" + (f" · {len(errors)} script errors: {errors[0]}" if errors else ''))
