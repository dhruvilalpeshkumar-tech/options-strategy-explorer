"""Checks app.py with a stand-in for Yahoo Finance. Run: python tests/test_app.py"""
import email.message
import io
import json
import math
import sys
import threading
import urllib.error
import urllib.request
from datetime import date
from http.server import ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
from yfinance.exceptions import YFRateLimitError

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app  # noqa: E402

asked = []


class FakeTicker:
    def __init__(self, code):
        asked.append(code)
        self.code = code
        self.history_metadata = {
            "currency": {"ZC=F": "USX", "VOD.L": "GBp"}.get(code, "USD"),
            "regularMarketTime": 1798218000,
        }

    def history(self, **kwargs):
        if self.code == "LIMIT":
            raise YFRateLimitError()
        if self.code == "DOWN":
            raise ConnectionError("no network")
        if self.code == "NOPE":
            return pd.DataFrame({"Close": []})
        days = pd.bdate_range(end="2026-12-24", periods=900, tz="America/New_York")
        level = 450 if self.code == "ZC=F" else 200
        close = [level * math.exp(0.1 * math.sin(i / 9)) for i in range(900)]
        close[5] = float("nan")
        if self.code == "NEG":
            close[-1] = -37.63
        paid = [0.5 if i % 63 == 0 else 0.0 for i in range(900)]
        return pd.DataFrame({"Close": close, "Dividends": paid}, index=days)


    options = ("2026-12-28", "2027-01-15", "2027-02-19", "2027-06-18", "2029-01-19")

    def option_chain(self, day):
        table = pd.DataFrame({"strike": [20.0, 195.0, 200.0, 205.0], "bid": [180.0, 9.0, 6.0, float("nan")],
                              "ask": [181.0, 9.5, 6.4, float("nan")], "impliedVolatility": [0.5, 0.31, 0.3, 0.00001]})
        return SimpleNamespace(calls=table, puts=table)


class NoOptions(FakeTicker):
    options = ()


TODAY = date(2026, 12, 25)
calls = []


def fake_alpaca(symbol, params, pair):
    """Two pages for every request, in Alpaca's layout."""
    calls.append(params)
    if pair[1] != "secret":
        raise urllib.error.HTTPError("", 401, "", email.message.Message(), io.BytesIO())
    if symbol == "EMPTY":
        return {"snapshots": {}, "next_page_token": None}
    day = params.get("expiration_date")
    days = [day] if day else ["2027-01-15", "2027-02-19"]
    strike = 200 if params.get("page_token") else 195
    root = symbol.replace(".", "")
    found = {f"{r}{d[2:].replace('-', '')}{t}{strike * 1000:08d}":
             {"latestQuote": {"bp": 6, "ap": 6.4, "t": f"2026-12-24T18:0{i}:00Z"}, "impliedVolatility": 0.3}
             for d in days for i, (r, t) in enumerate(((root, "C"), (root, "P"), (root + "1", "C")))}
    return {"snapshots": found, "next_page_token": None if params.get("page_token") else "more"}


def check_options():
    def ask(symbol="TEST", pair=("key", "secret"), ticker=FakeTicker):
        return app.options(symbol, 200, ticker, fake_alpaca, pair, TODAY)

    good = ask()
    assert good["source"] == "alpaca" and good["time"] == "2026-12-24T18:01:00Z" and good["why"] is None
    assert len(good["quotes"]) == 8, "two expiries, two types, two pages, changed contracts skipped"
    assert ["2027-01-15", "C", 195.0, 6, 6.4, 0.3] in good["quotes"]
    assert all(c["feed"] == "indicative" for c in calls)
    assert ask("BRK.B")["source"] == "alpaca"
    plain = ask(pair=None)
    assert plain["source"] == "yahoo" and plain["why"] is None
    assert {row[0] for row in plain["quotes"]} == {"2027-01-15", "2027-02-19", "2027-06-18"}
    assert all(100 <= row[2] <= 340 for row in plain["quotes"])
    json.dumps(plain, allow_nan=False)
    refused = ask(pair=("key", "wrong"))
    assert refused["source"] == "yahoo" and "refused" in refused["why"] and "wrong" not in json.dumps(refused)
    assert ask("EMPTY")["source"] == "yahoo" and ask("^SPX")["source"] == "yahoo"
    try:
        ask(pair=None, ticker=NoOptions)
        raise AssertionError("no options should be an error")
    except app.DataError as error:
        assert error.status == 404


def fake_load(symbol, kind):
    return app.load(symbol, kind, FakeTicker)


def serve(port=0):
    app.Handler.loader = staticmethod(fake_load)
    app.Handler.quoter = staticmethod(lambda s, p: app.options(s, p, FakeTicker, fake_alpaca, ("key", "secret"), TODAY))
    return ThreadingHTTPServer(("127.0.0.1", port), app.Handler)


def main():
    stock = fake_load("TEST", "stock")
    assert len(stock["history"]) == 899 and stock["date"] == "2026-12-24"
    assert stock["price"] == stock["history"][-1][1]
    assert abs(stock["yield"] - 2 / stock["price"]) < 1e-9, stock["yield"]
    assert fake_load("BRK.B", "stock")["symbol"] == "BRK-B"
    corn = fake_load("", "ZC")
    assert 4 < corn["price"] < 5.1 and corn["yield"] == 0 and corn["symbol"] == "ZC=F"

    check_options()

    server = serve()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"

    def get(path):
        try:
            with urllib.request.urlopen(base + path) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    assert json.loads(get("/api/market")[1]) == {"live": True, "ready": True, "source": "yahoo"}
    assert get("/api/market?symbol=test")[0] == 200
    count = len(asked)
    assert get("/api/market?symbol=TEST")[0] == 200 and len(asked) == count, "reuses a recent answer"
    for query, status in {"symbol=NOPE": 404, "symbol=VOD.L": 400, "symbol=NEG": 422, "symbol=LIMIT": 429,
                          "symbol=DOWN": 502, "symbol=../x": 400, "symbol=A&kind=zzz": 400}.items():
        got, body = get("/api/market?" + query)
        assert got == status and json.loads(body)["error"], (query, got, body)
    assert get("/api/options?symbol=test&price=200")[0] == 200
    for query in ("symbol=TEST2&price=x", "symbol=TEST2&price=nan", "symbol=../x&price=5"):
        assert get("/api/options?" + query)[0] == 400, query
    assert get("/")[0] == 200 and get("/app.js")[0] == 200
    for path in ("/../app.py", "/%2e%2e/app.py", "/app.py", "/../.env", "/.env", "//etc/passwd"):
        assert get(path)[0] == 404, path
    server.shutdown()
    print("Python server checks passed")


if __name__ == "__main__":
    main()
