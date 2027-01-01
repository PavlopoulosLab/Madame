"""The published studies as MADAME opens them. They are read from their official sources into app/.cache/examples on first use."""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_ready = False


def example_path(name):
    global _ready
    if not _ready:
        subprocess.run(['node', str(ROOT / 'app/scripts/fetch_examples.mjs')], check=True, stdout=subprocess.DEVNULL)
        _ready = True
    return ROOT / 'app/.cache/examples' / f'{name}.json'
