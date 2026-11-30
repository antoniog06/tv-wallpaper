# Wick

*Formerly TV Wallpaper. Same install: existing setups update to the new name on their own.*

Wallpapers (including animated GIFs), custom candle colors, custom order-fill sounds, extra indicators and ad hiding for TradingView charts, in the browser and in the TradingView desktop app. It only changes what your screen shows: nothing is sent anywhere and your TradingView settings are never changed.

## Browser (Chrome, Edge, Brave)

1. Install the free [Tampermonkey](https://www.tampermonkey.net/) extension.
2. Open this link and click **Install**: https://raw.githubusercontent.com/antoniog06/tv-wallpaper/main/tvwp.user.js
3. Open or refresh a TradingView chart. A small square button with a candlestick logo appears near the bottom left. Click it to open the settings window, or drag it anywhere. **Alt+Shift+W** also opens it. The window has a page for each feature on the left and can be dragged by its title bar.

   - **Quick switches** (bottom of the sidebar): **Skins** turns the wallpaper and candle colors on or off together (**Alt+Shift+B**) and remembers which ones were on; **Scripts** pauses Wick's own indicators without losing which ones you picked; **Sounds**; **Streamer** (**Alt+Shift+S**).
   - The card under the logo shows your broker, how many charts are open, and whether Skins are on. While Streamer mode is on, a red **Streamer** badge sits in the title bar on every page (click it to turn Streamer off).
   - The arrow next to the logo collapses the sidebar to icons. Your name (Settings) and a theme button (Auto / Dark / Light) are at the bottom.

Tampermonkey checks for updates on its own.

## Wick app (Windows) — recommended

The Wick app runs on its own in the tray. It opens the TradingView desktop app with Wick already loaded, and keeps **one journal, one set of settings and one lockout** for Chrome and the desktop app.

1. Download **Wick-Setup-x.y.z.exe** from [Releases](https://github.com/antoniog06/tv-wallpaper/releases/latest) and run it. Windows may say "unknown publisher" (the app isn't code-signed yet): click **More info → Run anyway**.
2. Open Wick from the taskbar. (In the TradingView desktop app there's no Wick button on the chart while the Wick app runs; **Alt+Shift+W** there brings the Wick window forward.) Open TradingView from Wick (the **Wick** desktop shortcut, the tray icon, or **Open TradingView** on the Wick app page). If you open TradingView some other way, Wick offers to reopen it with Wick in it.
3. In Chrome, open Wick on a chart → **Wick app** → switch on **Connect this browser to the Wick app**. Once connected, the Wick button disappears from Chrome's chart too (Wick is in the taskbar; Alt+Shift+W brings it forward). If the app is closed, the button comes back. The first time, Chrome asks to let tradingview.com reach apps on this device: click **Allow**.

What's shared: trades (a trade seen by both Chrome and the desktop app is recorded once), chart videos (stored once, in the app; any window can play them), settings, and the daily lockout (locking in one locks everywhere). What stays per window: the panel's position and folder access. Wallpapers are one shared library too: add, pick or remove one anywhere and every window follows.

The app updates itself (it checks GitHub Releases), and the Wick script inside TradingView updates from this repo. Your data stays on your PC in `%APPDATA%\Wick\data`. The app replaces the PowerShell launcher below: if you pinned the old Wick shortcut to the taskbar, unpin it and pin the new one.

## Drawings (unlimited)

TradingView's free plan caps how many drawings a chart can have. Wick draws its own versions of these tools on its own layer over the chart, so they don't count toward that cap: **Horizontal Ray, Vertical Line, Trend Line, Rectangle, Curve, Highlighter, Long Position, Short Position, Price Range, Trend-Based Fib Extension**. (Fib Retracement was removed from Wick; TradingView's own Fib Retracement button works as normal.) They look like TradingView's (same default colors and handles), stay pinned to price and time when you scroll, zoom or change timeframe, and are kept per symbol and shared between Chrome and the TradingView app through the Wick app.

- TradingView's own buttons for these tools (Alt+J / Alt+V draw the ray / vertical line right where your mouse is, like TradingView; Alt+T and Alt+Shift+R pick Trend Line and Rectangle) start Wick's version. Turn this off in **Drawings** to get TradingView's versions back.
- Or use the small Wick drawing toolbar on the chart (drag it by its handle; hide it in Drawings).
- Click a drawing to select it, and you get TradingView's floating toolbar: template, line color, background, text color (TradingView's palette with opacity), width, line style, settings, lock, remove, and More (clone, bring to front, send to back, hide). **Del** removes, **Esc** cancels.
- Double-click a drawing (or the settings button) for TradingView's Settings dialog: **Style** (extend, border, middle line, background; trend line ends, middle point, price labels and stats), **Text** (color, size, bold, italic, alignment), **Coordinates** and **Visibility** (which timeframes it shows on). Cancel puts everything back.
- Templates: save, apply, apply default. Your TradingView drawing templates (Trend Line, Rectangle, Curve, Long / Short Position and the other Wick tools) are copied into Wick automatically, with their colors, text, middle line and position settings (including target / stop distance), and kept in step every few hours; Drawings page → Copy from TradingView does it right away. TradingView's templates are only read, never changed or removed.
- The Drawings page shows which of TradingView's buttons Wick found on your toolbars.
- **Long / Short Position**: one click places it. Drag the entry, target, stop or right edge. Shows Target / Stop (points, %, ticks, amount), Qty, Risk/Reward and open or closed P&L once price trades through it. **Inputs** tab: account size, lot size, risk (% or USD), entry price, profit and stop level in ticks or price. Tick size and $ per tick come from your broker, or Wick's futures table (NQ, MNQ, ES, MGC…).
- **Price Range**: change in points, % and ticks.
- **Trend-Based Fib Extension** (3 clicks): TradingView's 24 levels and colors, trend line, extend, background, reverse, prices / levels / percents and label position.
- **Your drawings** (top of the Drawings page): how many Wick drawings you have on each symbol and what they are, with Open, Hide and Remove per symbol, plus Hide all / Remove all. It also shows how many of TradingView's own drawings are on the chart (those count toward its cap).
- Wick's drawing toolbar has TradingView's **eye** (hide all Wick drawings) and **trash** (remove on this symbol / everywhere) at the end.
- Colors: TradingView's palette, your **custom colors** (the **+** opens the hex / color square picker; Add saves it to the row) and opacity.
- **Magnet** (Weak / Strong), like TradingView's: Weak snaps a point to the bar's open, high, low or close when you're within about 45 pixels of one (measured on TradingView); Strong always snaps. It's the same switch as TradingView's own magnet, and holding Ctrl flips it while you draw. The button is on Wick's drawing toolbar (the arrow picks Weak or Strong). With the magnet on, TradingView's crosshair shows where a point will land before you click: pick a tool and skim the candles, and the crosshair (with its price and time labels and the OHLC legend) jumps to the open / high / low / close you'd snap to. It stays on the snapped point while you place the drawing or drag a point.
- **Shift**, like TradingView: on a Trend Line the point snaps to horizontal, vertical or 45°; on a Rectangle a corner makes a perfect square and a side grows the other way by the same amount; on every drawing, Shift while moving it locks the move to straight sideways or straight up/down.
- **Alerts** on Wick drawings (the alarm button on the drawing's toolbar), with TradingView's conditions: Crossing / Crossing Up / Crossing Down / Greater Than / Less Than (lines, Fib Extension level), Entering / Exiting / Inside / Outside Channel (rectangle), Target / Stop / Entry reached (positions), Time reached (vertical line); triggers Only once / Once per bar / Once per bar close / Once per minute. You get a pop-up on the chart, a sound and a Windows notification. Wick checks them while a chart with that symbol is open in TradingView.
- **Vertical Line → Extend** runs the line through the indicator panes too.
- **Undo / redo** (Ctrl+Z / Ctrl+Y) and **copy / cut / paste** (Ctrl+C / Ctrl+X / Ctrl+V) work on Wick drawings. Wick only takes the key when its own change or copy was the most recent one, so TradingView's own undo and paste keep working too.
- Magnet keys match TradingView: holding **Ctrl** while drawing or dragging a point flips the magnet (if it was off you get the Strong magnet); holding **Shift** turns it off.
- Highlighter matches TradingView (thickness 8–96 px, 20% red, Style + Visibility tabs).

## TradingView desktop app without the Wick app (PowerShell launcher)

Paste this into a normal PowerShell window (no admin needed):

```powershell
$d="$env:LOCALAPPDATA\TVWallpaper"; New-Item -ItemType Directory -Force $d | Out-Null; Invoke-WebRequest https://raw.githubusercontent.com/antoniog06/tv-wallpaper/main/TV-Wallpaper.ps1 -UseBasicParsing -OutFile "$d\TV-Wallpaper.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$d\TV-Wallpaper.ps1" -InstallShortcut
```

This puts a **Wick** shortcut on your desktop. Open TradingView with that shortcut from now on. It downloads the latest script each time and runs quietly in the background until you close TradingView.

The desktop app keeps its own wallpapers and settings, separate from the browser's.

**Note:** while TradingView is open through the shortcut, it accepts a local debug connection on port 9222. Other programs on the same PC could use that connection, so only use this on your own computer.

## Files

- `tvwp.user.js`: the script, used by both the browser and the desktop app
- `TV-Wallpaper.ps1`: the desktop launcher
- `Install-Desktop-Shortcut.bat`: another way to create the desktop shortcut from a downloaded copy

## Order sounds

The **Sounds** tab plays a sound when your orders fill. It works with any broker you connect inside TradingView (Paper Trading, Tradovate, NinjaTrader and others), because it listens to TradingView's own order updates. It only listens; it never places or changes orders.

- A separate sound for each fill type: market, limit, stop, stop limit, take profit, stop loss and trailing stop.
- Optional sounds for partial fills, placed, cancelled and rejected orders.
- **One sound for all fills** switch.
- Built-in tones, or upload your own MP3/WAV files (up to 10 MB each).
- **Mute TradingView's own fill sound** turns off TradingView's built-in sound while this is on, and turns it back on when you switch this off.

## Indicators

The **Indicators** tab draws EMA, SMA, WMA, daily VWAP and Bollinger Bands on the main chart pane, with their own settings (length, source, offset, color, line width and style, Bollinger multiplier and fill, VWAP anchor and bands). Together with the indicators you add in TradingView, the ones showing stay within your plan's indicators-per-chart limit, the same way TradingView counts hidden indicators as not taking a slot (Basic 2, Essential 5, Plus 10, Premium 25, Ultimate 50).

Also in the Indicators tab, written for this project (not copied from any TradingView script):

- **Quarterly Theory**: Daye's time quarters in New York time. 6-hour sessions (Asia, London, NY AM, NY PM), 90-minute and optional 22.5-minute quarters, session shading and labels, plus daily (00:00), session (2nd 90-minute quarter) and weekly (Monday 18:00) True Opens.
- **Power of Three**: the last few 1H / 4H / daily / weekly candles drawn to the right of price, with the current higher-timeframe candle's open, high and low lines.

## Streamer mode

In the **Extras** tab, or with **Alt+Shift+S**, Streamer mode blurs (or fully covers) your P&L and balances so they don't show on a stream or screen share: the account panel (Unrealized/Realized P&L, equity, margin, available funds), the balance on the account button, money columns in your history tables, any amount shown with a currency, or in ticks, pips or points, anywhere on the page, and the P&L on position lines on the chart. Prices, symbols and percentages stay visible. The settings button gets a red ring while it's on.

## Trade brackets (Tradovate and similar brokers)

Some brokers turn your take-profit and stop-loss brackets into plain limit and stop orders once you're in a trade, so TradingView stops showing what you'd win or lose. With **Show win / lose on TP & SL orders** on (Extras tab), the script labels those exit orders with the projected result, in ticks, money or both, using your position's average price and the contract's tick value. Brokers whose brackets TradingView already labels (like Paper Trading) are left alone. It only reads your orders and never changes them.

## Journal (trade recording)

The **Journal** page records every trade automatically once **Record my trades** is on: symbol, long/short, size, average entry and exit, ticks, gross and net P&L (after commission), and time held. It builds trades from your broker's actual fills, so scale-ins, scale-outs and long-to-short reversals are handled. It works with any broker connected in TradingView, keeps recording in a background tab or with the desktop app minimized, and when you reopen TradingView it catches up on trades made while it was closed (including trades placed on your broker's own app). Export everything to CSV for Excel or Google Sheets.

**Record chart video** films the chart from entry until 8 seconds after exit. Pick the quality under **Video quality**: Small (fits Notion's free plan), 720p, 1080p, 1440p, 4K, or **Native**, which records at your chart's real screen pixels (the sharpest your screen can give). 1440p and up are recorded as MP4 on your graphics card when it supports that, and the settings show whether it does; lower settings are WebM. It's a video you can watch or download from the trade's ▶ button. It needs no permission pop-ups and works in both Chrome and the desktop app. Only the newest videos are kept (you choose how many). Trades and videos are stored only on your computer, separately in Chrome and in the desktop app.

## Risk tools

- **Limits**: a daily loss limit (closed trades plus open P&L), max trades per day (with a trade counter on the chart you can drag anywhere: amber on your last trade, red when you're done) and an optional profit lock. When one is hit, TradingView turns down every new order until the next session (6 PM New York), however it's placed: Buy/Sell buttons, order panel, price ladder, right-click menus, the + on the price scale, hotkeys. You are never locked inside a trade: if you hit the limit while in a position you can still close or shrink it (but not add to it or reverse), and the lock starts once you're flat. While locked, your limits can't be changed, "Turn everything off" doesn't stop the lockout, recording can't be switched off, and clearing the journal doesn't reset today's count. With **Journal → Save to a folder** set to the same folder in Chrome and the desktop app, a lock in one locks the other (within about 10 seconds). Unlocking early takes a 5-minute wait and typing a sentence, and lasts only for that day. It covers TradingView only, not your broker's own app.
- **Trading symbols** (in Limits): list the markets you trade, e.g. `MNQ, MGC`. Orders on anything else are turned down and the Buy/Sell buttons dim, so charting NQ and clicking Buy can't put you in NQ. A banner offers one click to switch the chart to your micro. Closing a position always works.
- **Position size**: type how much you want to risk and it shows roughly how many contracts that is, for the chart's market and its micro or mini. With no stop entered, it assumes a typical stop of one average candle on your chart (adjustable), and a small table shows the count for tighter and wider stops. Switch the stop to **Manual** to type your own stop in points. A **Classic** style brings back the original layout (symbol, risk and stop distance). Under Options you can pick another symbol, set your own stop, or risk a % of your account. Tick values come from your broker or standard contract specs (NQ, MNQ, ES, MES, GC, MGC, CL, MCL and more).
- **Prop tracker**: starting balance, max loss limit (trailing end-of-day, trailing intraday or static, optionally stopping at the starting balance), daily loss limit, profit target and max contracts, tracked live from your connected account with warnings near each limit. Reaching the max loss limit (or a buffer before it you choose) or the daily loss limit locks new orders until 6 PM ET, even with the Limits lockout off. If you're in a trade you can still close it.
- **Consistency** (Prop page): set your firm's rule (your best day can be at most X% of total profit). Wick tracks your daily profit on the account, shows your best day, the total profit you actually need (a big day raises it), today's cap, and a day-by-day plan to the target with a 10% cushion under the cap. It warns as today nears the cap, and can lock trading for the day when you reach it. Works as a plain calculator too, from just the target and the rule.
- **Firm presets** (Prop page): pick your account and its evaluation rules fill in (target, max loss limit and how it trails, daily loss limit, consistency, max contracts). Included: Lucid Flex / Pro / Direct, Topstep Combine, Take Profit Trader Test, MyFundedFutures Rapid / Pro, Tradeify Select / Growth, FundedNext Legacy / Rapid. Every field stays editable; firms change rules often, so check your dashboard.
- **News**: high-impact US events from TradingView's economic calendar, a countdown banner on the chart before each one, an optional beep, and an optional pause on new entries for a few minutes either side.

### Where recordings are kept

Trades and videos live inside the browser's storage for tradingview.com (separately in Chrome and in the desktop app), and the script asks the browser to protect that storage from automatic cleanup. Clearing site data for tradingview.com, or uninstalling the desktop app, still deletes it.

To keep real files, turn on **Journal → Save to a folder** and pick a folder once. The script then keeps `trades.csv` (opens in Excel), `journal-backup.json` (a full copy you can restore from with **Restore trades from folder**) and a `Videos` subfolder with one `.webm` per trade, named like `2026-11-15 09-31-04 Long 2 MNQZ2026 WIN.webm`, up to date after every trade. Clearing the journal never deletes anything from the folder. After a browser restart Chrome may ask you to allow access again (one click, or choose "Allow on every visit").

## Send trades to Notion

`TV-Notion-Sync.ps1` copies each finished trade into your Notion trade journal database, with its chart video when it fits your Notion plan. It runs on your PC (Notion doesn't let web pages call it directly) and reads the folder from **Journal → Save to a folder**, so it covers both Chrome and the desktop app.

1. In Wick: **Journal → Save to a folder** on. On Notion's free plan, set **Video quality → Small** so videos of trades up to about 2 minutes fit under the 5 MB upload limit.
2. Go to notion.so/profile/integrations, create an **internal integration**, and copy its secret.
3. Open your Trades database in Notion, then **••• → Connections →** add your integration.
4. Download `TV-Notion-Sync.ps1`, right-click it → **Run with PowerShell** (or run `powershell -ExecutionPolicy Bypass -File TV-Notion-Sync.ps1 -Setup`), and paste the secret and your database link when asked.

It then checks every 5 minutes in the background. Each trade becomes a page with Trade, Ticker, Direction, Account, Market, Entry/Exit Price and Time, Size, Fees, Multiplier, Session and Timeframe, and only fills properties your database already has, with matching types. A video that's too big gets a note on the page saying where it is on your PC. Your secret is stored encrypted for your Windows user only, never in TradingView or this repo. `-Uninstall` removes the background task.
