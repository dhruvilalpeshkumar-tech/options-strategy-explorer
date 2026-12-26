"""Build data/iex-closes.csv.gz for the public website.

Input: a folder of daily files named YYYY-MM-DD.csv with the columns symbol,close,
from https://github.com/BlackAndGoldStandard/edge-price-data (folder closes/).
IEX stopped offering its historical files for download in November 2026, so this
data ends on 2026-11-12 and is not updated.

    python tools/build_closes.py path/to/closes

Closing prices alone do not say whether a sudden halving was a stock split or a
crash. Splits in SPLITS were confirmed from announcements and are adjusted. For any
other jump that could be a split, the days before it are dropped, so no split is
ever read as a real move. A ticker with too few days left is left out.
"""
import csv, gzip, io, math, re, sys
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'data' / 'iex-closes.csv.gz'
# ticker: (first day at the new price, new shares per old share)
SPLITS = {'APH': ('2026-09-03', 2), 'RUSHA': ('2026-09-01', 1.5), 'RUSHB': ('2026-09-01', 1.5), 'DXJ': ('2026-10-09', 3),
          'EFG': ('2026-11-05', 3), 'ITA': ('2026-11-05', 3), 'SOXX': ('2026-11-05', 3), 'EFV': ('2026-11-05', 2), 'MTUM': ('2026-11-05', 4), 'QUAL': ('2026-11-05', 4)}
TESTS = re.compile(r'ZZT$|TEST$|^ZIEXT$|^ZEXIT$')   # made-up tickers exchanges use for testing
MIN_DAYS, MIN_PRICE = 60, 1


def may_be_split(before, after):
    fall = before / after
    return fall > 1.75 or fall < 1 / 1.85 or abs(math.log(fall / 1.5)) < 0.055


def clean(symbol, points):
    """points: [(day, close)] by date. Returns the days that can be trusted, or None."""
    if symbol in SPLITS:
        day, n = SPLITS[symbol]
        points = [(d, p / n if d < day else p) for d, p in points]
    start = 0
    for i in range(1, len(points)):
        gap = (date.fromisoformat(points[i][0]) - date.fromisoformat(points[i - 1][0])).days
        if gap > 14 or may_be_split(points[i - 1][1], points[i][1]):   # after a long gap a ticker may belong to another company
            start = i
    points = points[start:]
    if len(points) < MIN_DAYS or points[-1][1] < MIN_PRICE:
        return None
    # 31 closes should span about 43 days; more means it seldom trades on IEX
    if (date.fromisoformat(points[-1][0]) - date.fromisoformat(points[-31][0])).days > 47:
        return None
    return points


def main(folder):
    seen, days = {}, []
    for f in sorted(Path(folder).glob('????-??-??.csv')):
        days.append(f.stem)
        with f.open(newline='') as h:
            for r in csv.DictReader(h):
                if re.fullmatch(r'[A-Z]{1,5}(\.[A-Z])?', r['symbol']) and not TESTS.search(r['symbol']) and float(r['close']) > 0:
                    seen.setdefault(r['symbol'], []).append((f.stem, float(r['close'])))
    text = io.StringIO()
    out, kept = csv.writer(text, lineterminator='\n'), 0
    out.writerow(['symbol', *days])
    for s in sorted(seen):
        points = clean(s, seen[s]) if seen[s][-1][0] == days[-1] else None
        if points:
            at = dict(points)
            out.writerow([s, *(f'{at[d]:.6g}' if d in at else '' for d in days)])
            kept += 1
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(gzip.compress(text.getvalue().encode(), 9, mtime=0))
    print(f'{kept:,} tickers, {days[0]} to {days[-1]}, {OUT.stat().st_size:,} bytes')


if __name__ == '__main__':
    main(sys.argv[1])
