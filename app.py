"""Options strategy explorer with delayed prices, run on your own computer.

    pip install -r requirements.txt
    python app.py

Prices come from Yahoo Finance through yfinance, straight to the computer running this file.
Yahoo intends them for personal use, so do not host this for other people.
"""
import json
import math
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import yfinance as yf
from yfinance.exceptions import YFRateLimitError

ROOT = Path(__file__).resolve().parent / "public"
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".csv": "text/csv"}
FUTURES = {"CL", "BZ", "NG", "GC", "SI", "HG", "ZC", "ZS", "ZW"}
KEEP_SECONDS = 300  # how long a loaded ticker is reused before asking Yahoo again


class DataError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def load(symbol, kind="stock", ticker=yf.Ticker):
    """Latest price, trailing dividend yield and ten years of daily closes for one market."""
    future = kind in FUTURES
    if not future and (kind != "stock" or not re.fullmatch(r"\^?[A-Z0-9][A-Z0-9.\-]{0,11}", symbol)):
        raise DataError(400, "Type a ticker, such as AAPL.")
    code = f"{kind}=F" if future else re.sub(r"\.([AB])$", r"-\1", symbol)  # Yahoo writes BRK.B as BRK-B
    try:
        source = ticker(code)
        table = source.history(period="10y", interval="1d", auto_adjust=True)
        meta = source.history_metadata or {}
    except YFRateLimitError:
        raise DataError(429, "Yahoo Finance is limiting requests. Wait a few minutes and try again.")
    except Exception as error:
        print(f"{code}: {error!r}")
        raise DataError(502, "Yahoo Finance did not answer. Check your connection and try again.")
    table = table[table["Close"].notna()] if len(table) else table
    if not len(table):
        raise DataError(404, f"Yahoo Finance returned no prices for {code}. Check the ticker and your connection.")

    currency = meta.get("currency") or "USD"
    if currency not in ("USD", "USX"):
        raise DataError(400, f"{code} trades in {currency}. This page only works in US dollars.")
    scale = 0.01 if currency == "USX" else 1  # grain futures are quoted in cents
    history = [[day.strftime("%Y-%m-%d"), round(float(close) * scale, 4)] for day, close in table["Close"].items()]
    price = history[-1][1]
    if not price > 0:
        raise DataError(422, f"The latest price of {code} is not above zero, so the model cannot price it.")

    paid = 0.0
    if not future and "Dividends" in table:
        paid = float(table["Dividends"][table.index > table.index[-1] - timedelta(days=365)].sum())
    traded = meta.get("regularMarketTime")
    if isinstance(traded, (int, float)):
        traded = datetime.fromtimestamp(traded, timezone.utc)
    return {
        "symbol": code,
        "price": price,
        "time": traded.isoformat() if hasattr(traded, "isoformat") else None,
        "date": history[-1][0],
        "yield": paid / price if math.isfinite(paid) else 0.0,
        "quotes": [],
        "history": history,
        "missing": [],
    }


class Handler(BaseHTTPRequestHandler):
    loader = staticmethod(load)
    saved = {}
    lock = threading.Lock()

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == "/api/market":
            return self.market(parse_qs(url.query))
        file = (ROOT / (url.path.lstrip("/") or "index.html")).resolve()
        if ROOT not in file.parents or file.suffix not in TYPES or not file.is_file():
            return self.reply(404, b"Not found", "text/plain")
        self.reply(200, file.read_bytes(), TYPES[file.suffix])

    def market(self, query):
        symbol = query.get("symbol", [""])[0].strip().upper()
        kind = query.get("kind", ["stock"])[0]
        if not symbol and kind == "stock":
            return self.json(200, {"live": True, "ready": True, "source": "yahoo"})
        key = (kind, symbol if kind == "stock" else "")
        try:
            with self.lock:  # one request to Yahoo at a time
                when, data = self.saved.get(key, (0, None))
                if data is None or time.time() - when > KEEP_SECONDS:
                    data = self.loader(symbol, kind)
                    self.saved[key] = (time.time(), data)
            self.json(200, data)
        except DataError as error:
            self.json(error.status, {"error": str(error)})
        except Exception as error:
            print(repr(error))
            self.json(500, {"error": "Something went wrong while reading the prices."})

    def json(self, status, body):
        self.reply(status, json.dumps(body, allow_nan=False).encode(), "application/json")

    def reply(self, status, body, kind):
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print(f"Open http://localhost:{port}  (press Ctrl+C to stop)")
    try:
        ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
