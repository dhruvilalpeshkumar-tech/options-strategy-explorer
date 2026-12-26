# Options strategy explorer

An interactive tool for exploring 26 option strategies. It shows profit and loss, how each Greek behaves and why it changes character, how a trading desk would hedge the position, and how that hedge did on real prices. It is for learning and is not financial advice.

## Try it with real tickers

You need [Python](https://www.python.org/downloads/) 3.10 or newer. No account or key is needed.

```
pip install -r requirements.txt
python app.py
```

Open http://localhost:8000, select "Change market", type a ticker such as AAPL and load it. Named commodities, such as crude oil, gold and corn, load their front-month futures.

Prices come from Yahoo Finance through [yfinance](https://github.com/ranaroussi/yfinance) and can be about 15 minutes old. Theoretical option prices use Black-Scholes-Merton for stocks and Black-76 for futures. Real bid and ask quotes are shown beside them for stocks, ETFs and indexes. There are no quotes for commodity futures.

Each person's own computer asks Yahoo for the prices, which Yahoo intends for personal use. Do not host `app.py` for other people.

## Volatility by strike

Market options at different strikes imply different volatilities, which is called skew. When quotes are loaded, the app fits an SVI curve (Gatheral's stochastic volatility inspired formula) to the out-of-the-money quotes of each expiry, weighted by vega. Curves that would imply a negative probability, and so a free butterfly spread, are rejected. The curve feeds the prices, the Greeks and the desk view. Between expiries, total variance is joined by a straight line. Prices are not checked for free trades between different expiries.

You can switch back to one volatility for every strike, measured from the last 30 trading days. Commodity futures always use that. So does the history test, day by day, because old option prices are not available.

## Security

- `app.py` listens only on your own computer, and refuses requests that come from other websites or under another host name.
- It sends only the files in `public/`. A key in `.env` is never sent to the page, and is only sent to Alpaca.
- The page contacts no other website. It runs no script except its own files, and treats loaded files, quotes and saved settings as plain numbers and text.
- Do not change `127.0.0.1` in `app.py` to open it to a network. It has no login.

Please report a problem to the repository owner instead of posting it publicly.

## Optional: option quotes from Alpaca

Without a key, option quotes come from Yahoo Finance. To use your own free Alpaca account instead:

1. Copy `.env.example` to a file named `.env`, next to `app.py`.
2. Fill in `ALPACA_KEY_ID` and `ALPACA_SECRET_KEY`. Leave `ACCESS_CODE` empty.
3. Stop the app with Ctrl+C and run `python app.py` again. It prints "Option quotes: Alpaca, using your key".

Alpaca's free feed gives quotes that are close to the real ones but not exact. If Alpaca cannot supply a ticker, such as an index, Yahoo is used and the page says so.

Never commit or share `.env`. Each person needs their own key, because [Alpaca does not allow its API data to be redistributed](https://alpaca.markets/support/redistribute-alpaca-api).

## Public website

`npm run build` makes a public version in `site/`. Visitors type a US stock or ETF and see option values, Greeks, the desk view and the hedging test. It is plain files, with no server, key or sign-in.

- Prices are closing prices from the IEX exchange and stop on 12 November 2026, when IEX stopped offering its free files. They are not updated. About 5,500 tickers are included.
- "Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the [IEX Historical Data Terms of Use](https://iextrading.com/iex-historical-data-terms/)." Keep this credit on the page. The closes were compiled by [edge-price-data](https://github.com/BlackAndGoldStandard/edge-price-data).
- Every strike uses one volatility, measured from the last 30 trading days, because there are no option quotes.
- Confirmed stock splits are adjusted. Where a jump might be an unconfirmed split, the earlier days are dropped or the ticker is left out. Small splits, such as 5 for 4, and spin-offs are not detected.
- Yahoo, Alpaca and Cboe data is left out, because those sources do not allow it to be passed on.

To put it online for free with [Cloudflare Pages](https://developers.cloudflare.com/pages/get-started/direct-upload/): open Workers & Pages, choose Create application, Get started, then "Drag and drop your files". Enter a name, drop in the `site` folder or a zip of it, and deploy. The address is `your-name.pages.dev`.

## How it is organised

| Path | What it does |
| --- | --- |
| `public/engine.js` | Black-Scholes-Merton and Black-76 pricing, Greeks, and the check for misbehaving Greeks |
| `public/strategies.js` | The strategies, their definitions and legs |
| `public/desk.js` | The hedging simulation and its profit breakdown |
| `public/market.js` | Reading option chains and price histories, and the test on real prices |
| `public/app.js` | The page itself |
| `app.py` | The Python server that loads delayed prices and option quotes |
| `server.js`, `api/market.js`, `lib/alpaca.js` | A separate Node server for a private hosted copy, with an access code. Run it with `npm start` after filling in all of `.env` |
| `tools/build_closes.py`, `tools/build_site.mjs`, `data/` | The public website: cleaning the closing prices, and building `site/` |

Run the checks with `python tests/test_app.py` and `npm test`. They use made-up data and need no key.

## Data and limits

- S&P 500 daily closes (2019 to 2020) come from Yahoo Finance, as saved in the repository for *Hands-On Data Analysis with Pandas*. VIX and OVX closes come from Cboe, through public repositories. WTI spot prices come from the US Energy Information Administration.
- Option prices in the history test are modelled from a volatility index, not recorded.
- Yahoo prices are limited to markets priced in US dollars.
- Alpaca option quotes use Alpaca's free indicative feed. Trades are delayed and quotes are modified. Its stock prices come from one exchange, IEX.
- Options are priced without early exercise. The guide inside the app lists the other limits.
