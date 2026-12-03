# UI snapshot

Renders every screen and many UI states (every building expanded, system panels, the Hangar with every sort and
ship, a battle from setup to report, a raid's defender choice, the Bot Lab with runs, hover texts) from the same
seeded tester game, on a desktop and a phone viewport, and saves the HTML. Comparing two snapshots shows whether a
change altered anything players see.

```sh
git worktree add /tmp/old HEAD                                   # the version before your change
python3 tools/snapshot/snapshot.py /tmp/before.json --root /tmp/old
python3 tools/snapshot/snapshot.py /tmp/after.json               # this checkout
python3 tools/snapshot/compare.py /tmp/before.json /tmp/after.json
git worktree remove /tmp/old
```

Options: `--chrome PATH` for a Chrome binary, `--url` to use a running server, `--seed N`. Needs Playwright
(`pip install playwright`).

What it doesn't cover: canvases (the maps, ship sprites are drawn into images), animations and timing, and anything
only reachable by playing on (late-game screens, a lost game). Use the smoke test (`tools/smoke`) for behaviour.
