"""Checks app.py with a stand-in for Yahoo Finance. Run: python tests/test_app.py"""
import json
import math
import sys
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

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


def fake_load(symbol, kind):
    return app.load(symbol, kind, FakeTicker)


def serve(port=0):
    app.Handler.loader = staticmethod(fake_load)
    return ThreadingHTTPServer(("127.0.0.1", port), app.Handler)


def main():
    stock = fake_load("TEST", "stock")
    assert len(stock["history"]) == 899 and stock["date"] == "2026-12-24"
    assert stock["price"] == stock["history"][-1][1]
    assert abs(stock["yield"] - 2 / stock["price"]) < 1e-9, stock["yield"]
    assert fake_load("BRK.B", "stock")["symbol"] == "BRK-B"
    corn = fake_load("", "ZC")
    assert 4 < corn["price"] < 5.1 and corn["yield"] == 0 and corn["symbol"] == "ZC=F"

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
    assert get("/")[0] == 200 and get("/app.js")[0] == 200
    for path in ("/../app.py", "/%2e%2e/app.py", "/app.py", "/../.env", "//etc/passwd"):
        assert get(path)[0] == 404, path
    server.shutdown()
    print("Python server checks passed")


if __name__ == "__main__":
    main()
