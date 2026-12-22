"""Bring new results data from badminton-singles-ratings/site into this site.

Pages, scripts and styles here are maintained in this repository. This script never
writes them: until 2026-12-21 it copied the older site-v2 pages over the newer ones.

    python sync-from-official.py [source-folder] [--dry-run] [--no-build]

What happens to each file:
  copied     DATA below: rating curves, simulator data and big-title records, whose only
             source is the ratings repository.
  merged     players-index.json, names-zh.json and bwf-ranking.json. New rows come in;
             Chinese names corrected here and newer doubles rankings stay.
  rebuilt    home-data.json, career-projection.json (with its age path) and data/ from
             the files above, by build-home.py, build-age.py and build-shards.py.
  left alone everything else. HELD lists the data files with a separate source, so a
             run says when they fall behind the singles data.

Everything is prepared and checked in a temporary folder first. A failed check or a
failed build leaves this site exactly as it was.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "badminton-singles-ratings" / "site"
DATA = ["career-data.json", "basis-analysis.json", "sim-data.json", "sim-meet.json",
        "sim-draws.json", "worlds-strength.json"]
MERGED = ["players-index.json", "names-zh.json", "bwf-ranking.json"]
PROJECTION = "career-projection.json"
HELD = {
    "doubles-data.json": "doubles-performance-lab/stability/stabilize.py",
    "doubles-index.json": "doubles-performance-lab/stability/stabilize.py",
    "doubles-projection.json": "doubles-performance-lab/age-eras-20261214/sync_base.py，再运行 build-age.py --write",
    "major-scores.json": "build-events.py --write",
    "career-stages-MS.json": "singles-performance-lab/whr-careers-20261217",
    "career-stages-WS.json": "singles-performance-lab/whr-careers-20261217",
    "sim-research-MS.json": "build-sim-research.py",
    "sim-research-WS.json": "build-sim-research.py",
    "sim-pairs-MD.json": "build-sim-doubles.py",
    "sim-pairs-WD.json": "build-sim-doubles.py",
    "sim-pairs-XD.json": "build-sim-doubles.py",
}
OTHER_SITE = b"badminton-" + b"analysis"
# A refresh may drop a few merged names. More than this means a broken export.
MAX_LOSS = 0.02
LOCAL_KEYS = {"doublesSources"}     # only this site's bwf-ranking.json has it


class SyncError(Exception):
    pass


def read(path):
    try:
        raw = path.read_bytes()
        if OTHER_SITE in raw:
            raise SyncError(f"{path.name}：含有另一个站点的标识，停止同步")
        return json.loads(raw)
    except FileNotFoundError:
        raise SyncError(f"缺少文件：{path}")
    except ValueError as error:
        raise SyncError(f"{path.name}：不是有效的 JSON（{error}）")


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def key(row):
    return row["d"], row["n"]


def last_match(name, value):
    if name == "career-data.json":
        return max(p["last"] for p in value)
    return value.get("lastMatch", "") if isinstance(value, dict) else ""


def check(name, new, old):
    """Refuse an export that lost players or went back in time."""
    if type(new) is not type(old):
        raise SyncError(f"{name}：结构变了（{type(old).__name__} → {type(new).__name__}）")
    parts = [("", new, old)]
    if isinstance(old, dict):
        # The tables inside, for example the players and meetings in sim-data.json.
        parts = [(k, new.get(k, ()), v) for k, v in old.items()
                 if isinstance(v, (list, dict)) and k not in LOCAL_KEYS]
    for part, now, was in parts:
        if len(now) < len(was) * (1 - MAX_LOSS):
            raise SyncError(f"{name} {part}：条数从 {len(was)} 减到 {len(now)}，不像正常更新")
    if last_match(name, new) < last_match(name, old):
        raise SyncError(f"{name}：来源的最后比赛日比网站旧（{last_match(name, new)} < {last_match(name, old)}）")


def merge_names(new, old):
    """Names checked by hand here win over the generated table."""
    return dict(sorted({**new, **old}.items()))


def merge_index(new, names):
    return [{**row, "zh": names.get(row["n"], row.get("zh", ""))} for row in new]


def merge_ranking(new, old):
    out = {**old}
    if new.get("asOf", "") >= old.get("asOf", ""):
        out.update({k: new[k] for k in ("source", "asOf", "MS", "WS") if k in new})
    # Doubles here may come from a later list than the Wikipedia page.
    if new.get("asOf", "") > (old.get("doublesAsOf") or old.get("asOf", "")):
        out.update({k: new[k] for k in ("MD", "WD", "XD") if k in new})
        out.pop("doublesAsOf", None)
        out.pop("doublesSources", None)
    return out


def same(a, b):
    return b.exists() and a.read_bytes().replace(b"\r\n", b"\n") == b.read_bytes().replace(b"\r\n", b"\n")


def prepare(source, stage):
    """Write the new data files to `stage` and return the names that differ from the site."""
    values = {}
    for name in DATA + MERGED:
        values[name] = read(source / name)
        if name != "names-zh.json":     # merged with the names here, so it cannot shrink
            check(name, values[name], read(HERE / name))
    career = {key(p) for p in values["career-data.json"]}
    if career != {key(p) for p in values["players-index.json"]}:
        raise SyncError("players-index.json 和 career-data.json 的球员不一致，先重跑 build-site-index.py")
    for name in DATA:
        shutil.copyfile(source / name, stage / name)
    names = merge_names(values["names-zh.json"], read(HERE / "names-zh.json"))
    dump(stage / "names-zh.json", names)
    dump(stage / "players-index.json", merge_index(values["players-index.json"], names))
    dump(stage / "bwf-ranking.json", merge_ranking(values["bwf-ranking.json"], read(HERE / "bwf-ranking.json")))
    return [name for name in DATA + MERGED if not same(stage / name, HERE / name)]


def rebuild(source, stage, changed):
    """Run the site's own builders on a full copy of its data. Returns the files they made."""
    if "career-data.json" in changed:
        base = read(source / PROJECTION)
        check(PROJECTION, base, {k: v for k, v in read(HERE / PROJECTION).items()
                                 if k not in ("ageVersion", "sourceHash")})
        dump(stage / PROJECTION, base)
    for path in HERE.glob("*.json"):
        if not (stage / path.name).exists():
            shutil.copyfile(path, stage / path.name)
    steps = [["build-home.py"]]
    if "career-data.json" in changed:
        steps.append(["build-age.py", "--write"])
    if (HERE / "build-shards.py").exists():
        steps.append(["build-shards.py"])
    for script, *args in steps:
        # The builders work in their own folder, so a copy never touches the live files.
        shutil.copyfile(HERE / script, stage / script)
        run = subprocess.run([sys.executable, "-B", str(stage / script), *args], cwd=stage,
                             env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                             capture_output=True, text=True, encoding="utf-8", errors="replace")
        if run.returncode:
            raise SyncError(f"{script} 失败：\n{(run.stdout + run.stderr)[-1500:]}")
        print(f"已运行 {script}")
    made = ["home-data.json"] + ([PROJECTION, "doubles-projection.json"] if "career-data.json" in changed else [])
    return [name for name in made if not same(stage / name, HERE / name)]


def split_is_stale():
    """Whether data/ was built from other files than the ones here now, for example after
    doubles-data.json was replaced by hand."""
    meta = HERE / "data" / "meta.json"
    if not meta.exists():
        return True
    seen = json.loads(meta.read_text(encoding="utf-8"))
    files = {"career-data.json": seen.get("career"), "doubles-data.json": seen.get("doubles"), **seen.get("sim", {})}
    return any(hashlib.sha256((HERE / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest() != mark
               for name, mark in files.items())


def install(stage, names, folder=None):
    """Replace files one by one; put the old ones back if any replacement fails."""
    with tempfile.TemporaryDirectory(prefix=".sync-old-", dir=HERE) as keep:
        keep, done, moved = Path(keep), [], False
        try:
            for name in names:
                shutil.copyfile(HERE / name, keep / name)
                shutil.copyfile(stage / name, HERE / (name + ".new"))
                os.replace(HERE / (name + ".new"), HERE / name)
                done.append(name)
            if folder and (stage / folder).is_dir():
                if (HERE / folder).exists():
                    os.replace(HERE / folder, keep / folder)
                moved = True
                shutil.copytree(stage / folder, HERE / folder)
        except OSError:
            for name in done:
                os.replace(keep / name, HERE / name)
            for name in names:
                (HERE / (name + ".new")).unlink(missing_ok=True)
            if moved:
                shutil.rmtree(HERE / folder, ignore_errors=True)
                if (keep / folder).exists():
                    os.replace(keep / folder, HERE / folder)
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", nargs="?", type=Path, default=SOURCE)
    parser.add_argument("--dry-run", action="store_true", help="只检查并列出会更新的文件")
    parser.add_argument("--no-build", action="store_true", help="只更新数据，不重建首页、走势和拆分文件")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="site-sync-") as folder:
            stage = Path(folder)
            changed = prepare(args.source.resolve(), stage)
            print("有新内容：" + ("、".join(changed) or "无"))
            if args.dry_run:
                print("只检查，没有写入任何文件。页面、脚本和样式不在同步范围内。")
                return 0
            if not changed and not args.no_build and split_is_stale():
                rebuild(args.source.resolve(), stage, [])
                install(stage, [], "data")
                print("data/ 已按现有数据重新拆分")
            if changed:
                made = [] if args.no_build else rebuild(args.source.resolve(), stage, changed)
                install(stage, changed + made, None if args.no_build else "data")
                print("已更新：" + "、".join(changed + made))
            if "career-data.json" in changed or "worlds-strength.json" in changed:
                print("下面这些文件另有来源，这次没有更新：")
                for name, origin in HELD.items():
                    print(f"  {name}  ←  {origin}")
    except SyncError as error:
        print(f"同步停止，网站没有改动。{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
