. .venv/bin/activate.fish
pip install playwright && python -m playwright install chromium
python3 tools/smoke/smoke.py