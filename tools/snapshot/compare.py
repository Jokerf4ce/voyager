#!/usr/bin/env python3
"""Compare two UI snapshots (snapshot.py). Whitespace runs count as one space, as the browser renders them, and
class lists ignore their spacing; anything else that differs is shown.

  python3 tools/snapshot/compare.py before.json after.json [--all]
Exit code 1 if any snapshot differs.
"""
import difflib, json, re, sys

if len(sys.argv) < 3: sys.exit(__doc__)
a, b = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
show_all = '--all' in sys.argv
cls = lambda m: 'class="' + ' '.join(m.group(1).split()) + '"'
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r'class="([^"]*)"', cls, s)).strip() if isinstance(s, str) else s
bad = 0
for k in sorted(set(a) | set(b)):
    x, y = norm(a.get(k)), norm(b.get(k))
    if x == y: continue
    bad += 1
    if bad > 6 and not show_all: continue
    print('DIFF', k)
    split = lambda s: (s if isinstance(s, str) else json.dumps(s)).replace('><', '>\n<').split('\n')
    for line in list(difflib.unified_diff(split(x or ''), split(y or ''), lineterm='', n=0))[2:16]: print('   ', line[:220])
print(f'{bad} of {len(set(a) | set(b))} snapshots differ' + (' (first 6 shown; --all for every one)' if bad > 6 and not show_all else ''))
sys.exit(1 if bad else 0)
