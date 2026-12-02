# Smoke test

`smoke.py` opens Voyager in a real (headless) browser and clicks through it, to catch breakage before a push. It
takes about two minutes and needs nothing but Playwright.

```
pip install playwright && python -m playwright install chromium   # once
python3 tools/smoke/smoke.py                                       # all four screen sizes
python3 tools/smoke/smoke.py --only phone                          # one: desktop, laptop, phone, small
python3 tools/smoke/smoke.py --shots /tmp/smoke                    # also a screenshot of every step
python3 tools/smoke/smoke.py --chrome /usr/bin/google-chrome       # an installed Chrome instead of Playwright's
```

On 1920×1080, 1366×768, a 390×844 phone and a 360×740 phone, each in a fresh browser profile (so a new tester game):

- the real game loads to its welcome, and tester mode generates its game, without a script error;
- every screen of the side menu renders with content and without a script error; on phones the page may not
  get wider than the screen;
- **Settings:** no tile cuts off its content (the check that would have caught v0.106's hidden Tracks button), and the music track list opens;
- **Hangar:** fleet cards are wide enough to read (at least 200 px on phones, 80 px otherwise: the check that would
  have caught the v0.98 phone layout), the ship panel opens (as a bottom sheet on phones), the scrap dialog warns
  that the weapons are destroyed, and a weapon is swapped from the armory;
- **Battle:** an attack starts, the board fits the screen (desktop and laptop), a weapon is fired, a move is planned
  and confirmed with ⇄ Confirm, Auto and Resolve instantly finish it; then a raid defence plays out;
- five Cycles end, and a save and reload keep the Cycle;
- on desktop also: the Combat Lab runs a small test and the Bot Lab one short game.

It prints `ok` or `FAIL` per check and a summary, and exits with 1 if anything failed, so it can gate a push.
Add a check whenever a screen or system gets a rule that a broken build would violate.
