# Voyager — notes for Claude

- **`docs/concept.md` is the source of truth for the design.** Build what it says. When a change alters a rule, a number the player sees or a system, update the matching section of the concept in the same change (and `docs/combat.md` for battle rules). If the code and the concept disagree, say so and fix one of them deliberately; don't silently follow the code.
- **Bump the version with every change.** Update `VERSION` in `js/version.js` (MINOR for features, PATCH for fixes/tweaks, today's date) and add an entry at the top of `CHANGELOG.md`. The number is shown in the bottom-right corner of the game.
- Plain HTML/JS/CSS, no build step; `index.html` loads the scripts in order. All game content lives in `js/data.js`.
- **Save format:** add new fields with defaults and a load migration in `State.load` where possible. Only when that isn't enough, bump `State.saveVersion` in `js/state.js`, so old saves start a new game instead of breaking (the save key, `DATA.config.saveKey`, stays `voyager_save`).
- Whenever a game system changes, update the tutorial (`DATA.tutorial`) in the same change.
- The game is published with GitHub Pages from `main` (https://voyager.playle.io/); every push deploys. Keep all paths relative.
- Balance changes: check them with the playtest bot, `python3 tools/playtest/playtest.py` (see `tools/playtest/README.md`), before and after.
