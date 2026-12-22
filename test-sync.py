"""Run with python test-sync.py. Every case works on a temporary copy of the site."""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "badminton-singles-ratings" / "site"
PAGES = (".html", ".js", ".css", ".cjs")


def digest(folder):
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in folder.rglob("*") if p.is_file() and "__pycache__" not in p.parts}


class Sync(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.site, self.source = Path(self.temp.name) / "site", Path(self.temp.name) / "source"
        self.site.mkdir()
        for p in HERE.iterdir():
            # The big simulator files take no part in a sync.
            if p.is_file() and not p.name.startswith(("sim-pairs-", "sim-research-", "career-stages-")):
                shutil.copyfile(p, self.site / p.name)
        shutil.copytree(SOURCE, self.source)
        self.before = digest(self.site)

    def tearDown(self):
        self.temp.cleanup()

    def edit(self, name, change):
        path = self.source / name
        value = json.loads(path.read_bytes())
        value = change(value) or value
        path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

    def run_sync(self, *args):
        return subprocess.run([sys.executable, "-B", str(self.site / "sync-from-official.py"), str(self.source), *args],
                              capture_output=True, text=True, encoding="utf-8", errors="replace",
                              env={**__import__("os").environ, "PYTHONIOENCODING": "utf-8"})

    def changed(self):
        now = digest(self.site)
        return {k for k in now.keys() | self.before.keys() if now.get(k) != self.before.get(k)}

    def test_new_data_updates_only_data(self):
        def add(rows):
            for p in rows:
                if p["n"] == "LIN Dan":
                    p["m"] += 1
        self.edit("career-data.json", add)
        self.edit("names-zh.json", lambda z: {**z, "LIN Dan": "错名", "New PLAYER": "新人"})
        run = self.run_sync("--no-build")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(self.changed(), {"career-data.json", "names-zh.json"})
        names = json.loads((self.site / "names-zh.json").read_bytes())
        self.assertEqual((names["LIN Dan"], names["New PLAYER"]), ("林丹", "新人"))

    def test_pages_in_the_source_are_ignored(self):
        for name in ("index.html", "player.html", "site.js", "site.css", "home.js"):
            (self.source / name).write_text("old page", encoding="utf-8")
        run = self.run_sync("--no-build")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertFalse([n for n in self.changed() if n.endswith(PAGES)])

    def test_dry_run_writes_nothing(self):
        self.edit("sim-data.json", lambda v: v.update(lastMatch="2027-01-01"))
        run = self.run_sync("--dry-run")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertIn("sim-data.json", run.stdout)
        self.assertFalse(self.changed())

    def test_bad_sources_stop_before_writing(self):
        cases = [
            ("career-data.json", lambda v: v[:900]),
            ("sim-data.json", lambda v: v.update(lastMatch="2020-01-01")),
            ("sim-data.json", lambda v: v.update(players=v["players"][:3000])),
            ("worlds-strength.json", lambda v: v.update(note="badminton-" + "analysis")),
            ("players-index.json", lambda v: v[:-1]),
        ]
        for name, change in cases:
            with self.subTest(name):
                self.edit(name, change)
                self.edit("career-projection.json", lambda v: None)
                run = self.run_sync("--no-build")
                self.assertEqual(run.returncode, 1, run.stdout)
                self.assertFalse(self.changed())
                shutil.copyfile(SOURCE / name, self.source / name)
        (self.source / "sim-draws.json").write_text("{", encoding="utf-8")
        self.assertEqual(self.run_sync("--no-build").returncode, 1)
        self.assertFalse(self.changed())


if __name__ == "__main__":
    unittest.main()
