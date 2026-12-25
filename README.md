# Options strategy explorer

An interactive tool for exploring 26 option strategies. It shows profit and loss, how each Greek behaves and why it changes character, how a trading desk would hedge the position, and how that hedge did on real prices. It is for learning and is not financial advice.

## Try it with real tickers

You need [Python](https://www.python.org/downloads/) 3.10 or newer. No account or key is needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000, select "Change market", type a ticker such as AAPL and load it. Named commodities, such as crude oil, gold and corn, load their front-month futures.

Prices come from Yahoo Finance through [yfinance](https://github.com/ranaroussi/yfinance) and can be about 15 minutes old. Option prices are theoretical: Black-Scholes-Merton for stocks and Black-76 for futures, using how much the price moved over the last 30 trading days as volatility.

Each person's own computer asks Yahoo for the prices, which Yahoo intends for personal use. Do not host `app.py` for other people.

## Optional: real option quotes from Alpaca

With an Alpaca account, a second server loads real option quotes, so each strike gets its own market volatility. It needs [Node.js](https://nodejs.org) 20.6 or newer.

1. Copy `.env.example` to `.env`. Fill in your key ID, your secret key and an access code you make up, at least 12 characters long.
2. Run `npm start` and open http://localhost:3000.

Never commit `.env`. The access code is there because [Alpaca does not allow its API data to be redistributed](https://alpaca.markets/support/redistribute-alpaca-api).

## How it is organised

| Path | What it does |
| --- | --- |
| `public/engine.js` | Black-Scholes-Merton and Black-76 pricing, Greeks, and the check for misbehaving Greeks |
| `public/strategies.js` | The strategies, their definitions and legs |
| `public/desk.js` | The hedging simulation and its profit breakdown |
| `public/market.js` | Reading option chains and price histories, and the test on real prices |
| `public/app.js` | The page itself |
| `app.py` | The Python server that loads delayed prices |
| `server.js`, `api/market.js`, `lib/alpaca.js` | The optional Alpaca server, which keeps the key private |

Run the checks with `python tests/test_app.py` and `npm test`. They use made-up data and need no key.

## Data and limits

- S&P 500 daily closes (2019 to 2020) come from Yahoo Finance, as saved in the repository for *Hands-On Data Analysis with Pandas*. VIX and OVX closes come from Cboe, through public repositories. WTI spot prices come from the US Energy Information Administration.
- Option prices in the history test are modelled from a volatility index, not recorded.
- Yahoo prices are limited to markets priced in US dollars.
- Alpaca option quotes use Alpaca's free indicative feed. Trades are delayed and quotes are modified. Its stock prices come from one exchange, IEX.
- Options are priced without early exercise. The guide inside the app lists the other limits.
