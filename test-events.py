"""Run with python test-events.py after building major-scores.json."""
import copy
import json
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parent
engine = runpy.run_path(str(root/'build-events.py'))
simulate = engine['simulate']
data = json.loads((root/'major-scores.json').read_bytes())
old = json.loads((root/'worlds-strength.json').read_bytes())


def edition(source,d,e,y):
    return next(r for r in source[d] if (r['ev'],r['y'])==(e,y))


class Scores(unittest.TestCase):
    def test_draw(self):
        for n,expected in [(32,1/32),(64,1/64),(24,1/16),(17,1/16)]:
            # At equal strength seed 2 gets a bye when at least two are open.
            self.assertAlmostEqual(simulate([200]*n,dict(groups=[]),22,512),expected)
        for sizes,qualify in [([4,4],2),([4,4,4,4],2),([3]*16,1)]:
            n = sum(sizes)
            self.assertAlmostEqual(simulate([200]*n,dict(groups=sizes,advance=qualify),22,16384),
                                   1/n,delta=.004)
        self.assertLess(simulate([400]*32,dict(groups=[]),42,512),1/32)

    def test_archive(self):
        for d in engine['DISC']:
            self.assertEqual([(r['ev'],r['y'],r['champ']) for r in data[d]],
                             [(r['ev'],r['y'],r['champ']) for r in old[d]])
            for row in data[d]:
                self.assertEqual(row['att']+len(row['miss']),min(10,row['pool']))
                self.assertEqual(len(row['weights']),len(row['beat']))
                self.assertEqual(row['knownWins'],sum(v[1] is not None for v in row['beat']))
                if row['layout']['groups']:
                    self.assertEqual(sum(row['layout']['groups']),row['n'])
                for v in ('chanceM','path'):
                    if row[v] is not None:
                        self.assertTrue(0<row[v]<=1)
                if row['path'] is not None:
                    self.assertLessEqual(row['path'],row['path4']+.000001)
                if row['perf'] is not None:
                    self.assertGreaterEqual(row['perfN'],3)
                self.assertNotIn('perfIdx',row)
                self.assertNotIn('perfIdxAll',row)
                for raw,k in [('chanceM','midx'),('path','rpidx')]:
                    for key in (k,k+'All'):
                        self.assertEqual(row[key] is None,row[raw] is None)
                        if row[key] is not None:
                            self.assertTrue(0<=row[key]<=100)

    def test_groups_and_retirement(self):
        md = edition(data,'MD','OG',2024)
        self.assertEqual(md['layout'],dict(groups=[4,4,4,5],advance=2,byes=0))
        self.assertEqual(md['knownWins'],7)
        self.assertEqual(round(md['perf']),229)
        self.assertEqual(len(set(r[0] for r in md['beat'])),6)
        self.assertLess(md['path'],md['path4'])
        self.assertTrue(0<edition(data,'MS','AE',2012)['weights'][-1]<1)
        self.assertEqual(edition(data,'WD','OG',2016)['layout']['groups'],[4]*4)
        self.assertEqual(edition(data,'MS','OG',2024)['layout']['byes'],3)
        self.assertEqual(edition(data,'MS','FIN',2026)['knownWins'],3)

    def test_future_isolation(self):
        # Withhold all live updates from the event month forward and all
        # matches after the event. Raw estimates must be invariant. Archive
        # percentiles are intentionally allowed to change with the peer set.
        build = engine['build']
        read = engine['read']
        db = json.loads((engine['SRC']/'reports/doubles-all.json').read_bytes())
        for d in ['MS','XD']:
            full = edition(data,d,'AE',2019)
            first = full['start'][:7]
            def truncated(name):
                for r in read(name):
                    if ('month' in r and r['month']<first) or ('date' in r and r['date'][:7]<=first):
                        yield r
            part = {'players':[dict(p,c=[r for r in p['c'] if r[0]<first])
                               for p in db['players'] if p['d']==d]}
            one = copy.deepcopy(edition(old,d,'AE',2019))
            with patch.dict(build.__globals__,read=truncated):
                build(d,[one],part,[])
            for k in ('att','miss','top8','depth','champLv','chanceM','path','perf','scale','pool'):
                self.assertEqual(one[k],full[k],(d,k))


if __name__=='__main__':
    unittest.main()
