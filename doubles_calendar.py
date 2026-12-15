"""Release late-2026 results to the simulator as batches after each tournament.
No changes to the source CSV, the frozen training panel or historical backtest."""
from collections import Counter
import csv,json,re
from pathlib import Path
from dataclasses import replace
from datetime import date,datetime
HERE=Path(__file__).resolve().parent

def add_results(matches,good,root,uid,names,check):
    cutoff=date(2026,7,5)
    old=[m for m in matches if uid(m) in good]
    if max(m.day for m in old)!=cutoff:
        raise ValueError("Re-audit overlap against the new reference sample")
    cache={}
    for area in ("tour","team"):
        for path in (root/"input"/"wikipedia"/area).glob("*2026*.json"):
            if area=="team" and "Asian_Games" not in path.name:continue
            j=json.loads(path.read_bytes())["parse"]
            line=re.search(r"(?m)^\|\s*dates\s*=\s*([^\r\n]+)",j["wikitext"])
            if not line: continue
            value=re.search(r"(\d{1,2})\s+([A-Za-z]+)(?:\s+2026)?\s*$",line[1])
            if value:
                cache[str(j["revid"])]=datetime.strptime(f'{value[1]} {value[2]} 2026',"%d %B %Y").date()
    meta={}
    for d in ('md','wd','xd'):
        with (root/'clean'/f'{d}.csv').open(encoding='utf-8-sig',newline='') as f:
            for r in csv.DictReader(f):
                if r['date']<=str(cutoff) or r['status']!='complete':continue
                k=(d.upper(),r['tournament'],r['date'],r['team1'],r['team2'],r['score'])
                if k in meta:raise ValueError(k)
                meta[k]=r
    audit=[]; added=[]
    for m in matches:
        if m.day<=cutoff:continue
        r=meta.pop((m.discipline,m.tournament,str(m.day),*m.names,m.score))
        src=r['source'];revision=src.split("oldid=")[-1]
        if m.tournament=="Asian Games 2026" and revision=="272175692":revision="1381700342"
        if m.tournament=="Kaohsiung Masters 2026" and src.endswith('/chang-ko/'):revision='1388665616'
        release=cache[revision]
        if not (m.day<=release<=date(2026,12,13) and (release-m.day).days<=7):
            raise ValueError((m,release))
        # Keep separate records for rematches, including group then final.
        if (m.discipline,m.tournament,m.names[1])==('XD','Korea Masters 2026','GEONHUI KANG / Ji Soo LIM'):
            # Original event sheet and https://sportnet.vn/bwf/tournament/5596/korea-masters-2026/matches
            assert m.names[0]=='Joon Young KIM / LEE Yu Lim' and m.score=='21-14 21-7'
            m=replace(m,names=(m.names[0],'GEONHUI KANG / LIM Ji Yoon'))
        added.append(replace(m,day=release))
        audit.append([uid(m),m.discipline,m.tournament,m.round,*m.names,m.score,r['winner'],r['date_quality'],m.day,release,src,'https://en.wikipedia.org/w/index.php?oldid='+revision])
    if check:
        check.mkdir(parents=True,exist_ok=True)
        with (check/'release.csv').open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.writer(f);w.writerow('uid discipline event round team1 team2 score winner date_quality input_date release_date result_source calendar'.split());w.writerows(audit)
    print("Added",Counter(m.discipline for m in added),"Excluded",len(meta),flush=True)
    for k in meta: print('Excluded',k,flush=True)
    return old+sorted(added,key=lambda m:m.day)
