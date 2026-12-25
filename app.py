"""Options strategy explorer with delayed prices, run on your own computer.

    pip install -r requirements.txt
    python app.py

Prices come from Yahoo Finance through yfinance, straight to the computer running this file.
Option quotes come from Alpaca when a key is saved in .env, and from Yahoo otherwise.
Both are for personal use, so do not host this for other people.
"""
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from zoneinfo import ZoneInfo

import yfinance as yf
from yfinance.exceptions import YFRateLimitError

ROOT = Path(__file__).resolve().parent / "public"
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".csv": "text/csv"}
FUTURES = {"CL", "BZ", "NG", "GC", "SI", "HG", "ZC", "ZS", "ZW"}
TARGET_DAYS = (15, 30, 45, 60, 80, 120, 200, 300)  # expiries the strategies ask for
ALPACA = "https://data.alpaca.markets/v1beta1/options/snapshots/"
OCC = re.compile(r"([A-Z0-9]+?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})")
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
       "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; "
       "form-action 'none'; frame-ancestors 'none'")
MAX_REPLY = 20_000_000  # bytes accepted from Alpaca in one answer
MAX_SAVED = 64  # tickers kept in memory
KEEP_SECONDS = 300  # how long a loaded ticker is reused before asking Yahoo again


class DataError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def check(symbol):
    if not re.fullmatch(r"\^?[A-Z0-9][A-Z0-9.\-]{0,11}", symbol):
        raise DataError(400, "Type a ticker, such as AAPL.")


def yahoo_code(symbol):
    return re.sub(r"\.([AB])$", r"-\1", symbol)  # Yahoo writes BRK.B as BRK-B


def load(symbol, kind="stock", ticker=yf.Ticker):
    """Latest price, trailing dividend yield and ten years of daily closes for one market."""
    future = kind in FUTURES
    if not future:
        check(symbol if kind == "stock" else "")
    code = f"{kind}=F" if future else yahoo_code(symbol)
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


def keys():
    """Alpaca key and secret, from the environment or the .env file beside this one."""
    found = {}
    file = Path(__file__).resolve().parent / ".env"
    if file.is_file():
        for line in file.read_text(encoding="utf-8-sig").splitlines():
            name, equals, value = line.partition("=")
            if equals and not name.lstrip().startswith("#"):
                found[name.strip()] = value.strip().strip("\"'")
    pair = [os.environ.get(name) or found.get(name) for name in ("ALPACA_KEY_ID", "ALPACA_SECRET_KEY")]
    return pair if all(pair) else None


def choose_expiries(days, today):
    """The listed expiries closest to the ones the strategies use, each taken once."""
    left, picked = sorted(set(days)), []
    for target in TARGET_DAYS:
        if left:
            best = min(left, key=lambda day: abs((date.fromisoformat(day) - today).days - target))
            picked.append(best)
            left.remove(best)
    return sorted(picked)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Following a redirect would send the key to another address, so treat one as an error."""

    def redirect_request(self, *args):
        return None


ALPACA_OPENER = urllib.request.build_opener(NoRedirect)


def alpaca_get(symbol, params, pair):
    request = urllib.request.Request(
        ALPACA + quote(symbol, safe="") + "?" + urlencode(params),
        headers={"APCA-API-KEY-ID": pair[0], "APCA-API-SECRET-KEY": pair[1], "Accept": "application/json"},
    )
    with ALPACA_OPENER.open(request, timeout=15) as reply:
        body = reply.read(MAX_REPLY + 1)
    if len(body) > MAX_REPLY:
        raise ValueError("reply too large")
    return json.loads(body)


def alpaca_quotes(symbol, price, today, pair, get):
    """Quotes from Alpaca's free indicative feed, and the time of the newest one."""

    def rows(low, high, **dates):
        found, token = [], None
        for _ in range(6):
            params = {"feed": "indicative", "limit": 1000, "strike_price_gte": round(price * low, 2),
                      "strike_price_lte": round(price * high, 2), **dates}
            if token:
                params["page_token"] = token
            page = get(symbol, params, pair)
            for contract, snapshot in (page.get("snapshots") or {}).items():
                name = OCC.fullmatch(contract)
                if not name or name[1] != symbol.replace(".", ""):  # skip contracts changed by a split or merger
                    continue
                latest = snapshot.get("latestQuote") or {}
                found.append(([f"20{name[2]}-{name[3]}-{name[4]}", name[5], int(name[6]) / 1000, latest.get("bp") or 0,
                               latest.get("ap") or 0, snapshot.get("impliedVolatility") or None], latest.get("t") or ""))
            token = page.get("next_page_token")
            if not token:
                break
        return found

    width = 0.12 if price < 30 else 0.03
    near = rows(1 - width, 1 + width, expiration_date_gte=str(today + timedelta(days=7)),
                expiration_date_lte=str(today + timedelta(days=420)))
    found = [row for day in choose_expiries([row[0][0] for row in near], today)
             for row in rows(0.5, 1.7, expiration_date=day)]
    return [row for row, _ in found], max((when for _, when in found), default="") or None


def yahoo_quotes(symbol, price, today, ticker):
    source = ticker(yahoo_code(symbol))
    listed = [day for day in source.options if 7 <= (date.fromisoformat(day) - today).days <= 420]
    quotes = []
    for day in choose_expiries(listed, today):
        chain = source.option_chain(day)
        for kind, table in (("C", chain.calls), ("P", chain.puts)):
            for row in table.itertuples():
                if price * 0.5 <= row.strike <= price * 1.7:
                    bid, ask, vol = (float(x) if x == x else 0.0 for x in (row.bid, row.ask, row.impliedVolatility))
                    quotes.append([day, kind, float(row.strike), bid, ask, vol if vol > 0.01 else None])
    return quotes, None


def options(symbol, price, ticker=yf.Ticker, get=alpaca_get, pair=None, today=None):
    """Market quotes for the expiries the strategies use. Yahoo fills in when Alpaca cannot."""
    check(symbol)
    if not (math.isfinite(price) and price > 0):
        raise DataError(400, "The price is missing.")
    today = today or datetime.now(ZoneInfo("America/New_York")).date()
    why = None
    if pair and not symbol.startswith("^"):
        try:
            quotes, when = alpaca_quotes(symbol, price, today, pair, get)
            if any(row[4] > 0 for row in quotes):
                return {"date": str(today), "source": "alpaca", "time": when, "quotes": quotes, "why": None}
            why = "Alpaca had no quotes for this ticker"
        except urllib.error.HTTPError as error:
            why = "Alpaca refused the key saved in .env" if error.code in (401, 403) else "Alpaca could not supply quotes"
            print(f"Alpaca answered {error.code} for {symbol}")
        except Exception as error:
            why = "Alpaca did not answer"
            print(f"Alpaca: {type(error).__name__}")
    try:
        quotes, when = yahoo_quotes(symbol, price, today, ticker)
    except YFRateLimitError:
        raise DataError(429, "Yahoo Finance is limiting requests, so there are no option quotes for now.")
    except Exception as error:
        print(f"{symbol} options: {error!r}")
        raise DataError(502, "Yahoo Finance did not send option quotes.")
    if not any(row[4] > 0 for row in quotes):
        raise DataError(404, "No option quotes were found for this ticker.")
    return {"date": str(today), "source": "yahoo", "time": when, "quotes": quotes, "why": why}


# Only these files are ever sent, whatever address is asked for
FILES = {"/" + file.name: file for file in ROOT.iterdir() if file.is_file() and file.suffix in TYPES}
FILES["/"] = ROOT / "index.html"


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, reusing the address would let a second program answer on the same port
    allow_reuse_address = os.name != "nt"


class Handler(BaseHTTPRequestHandler):
    server_version = "explorer"
    sys_version = ""
    timeout = 20
    loader = staticmethod(load)
    quoter = staticmethod(lambda symbol, price: options(symbol, price, pair=keys()))
    saved = {}
    lock = threading.Lock()

    def do_GET(self):
        # Another website could point its own name at this computer, or call this server from the
        # visitor's browser. Answer only to this computer's names and to this app's own page.
        port = self.server.server_port
        if self.headers.get("Host", "").lower() not in (f"localhost:{port}", f"127.0.0.1:{port}"):
            return self.reply(403, b"Open this app at http://localhost", "text/plain")
        try:
            url = urlsplit(self.path)
        except ValueError:
            return self.reply(400, b"Bad address", "text/plain")
        if url.path.startswith("/api/") and self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
            return self.json(403, {"error": "Only this app's own page can ask for prices."})
        if url.path == "/api/market":
            return self.market(parse_qs(url.query))
        if url.path == "/api/options":
            query = parse_qs(url.query)
            symbol = query.get("symbol", [""])[0].strip().upper()
            try:
                price = float(query.get("price", ["0"])[0])
            except ValueError:
                price = 0.0
            return self.answer(("options", symbol), lambda: self.quoter(symbol, price))
        file = FILES.get(url.path)
        if file is None:
            return self.reply(404, b"Not found", "text/plain")
        self.reply(200, file.read_bytes(), TYPES[file.suffix])

    def market(self, query):
        symbol = query.get("symbol", [""])[0].strip().upper()
        kind = query.get("kind", ["stock"])[0]
        if not symbol and kind == "stock":
            return self.json(200, {"live": True, "ready": True, "source": "yahoo"})
        self.answer((kind, symbol if kind == "stock" else ""), lambda: self.loader(symbol, kind))

    def answer(self, key, fetch):
        try:
            with self.lock:  # one request at a time, so nobody is asked twice for the same thing
                when, data = self.saved.get(key, (0, None))
                if data is None or time.time() - when > KEEP_SECONDS:
                    data = fetch()
                    self.saved.pop(key, None)
                    while len(self.saved) >= MAX_SAVED:
                        self.saved.pop(next(iter(self.saved)))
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
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    try:
        server = Server(("127.0.0.1", port), Handler)  # this address cannot be reached from other computers
    except OSError:
        raise SystemExit(f"Port {port} is already in use. Close the other copy of this app, then try again.")
    print("Option quotes: " + ("Alpaca, using your key" if keys() else "Yahoo Finance"))
    print(f"Open http://localhost:{port}  (press Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
