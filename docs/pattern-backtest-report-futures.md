# Pattern Scanner backtest (perpetual futures)

Generated 2026-12-12T18:30:11.106Z by `node scripts/pattern-backtest.js`. Evidence only: the live `DEFAULTS` in `src/services/pattern-scanner.js` are unchanged.

## Method

- **Data:** Binance USDT-margined perpetual futures klines (`data.binance.vision` archive), closed candles only. 25 symbols × 1h / 4h / 1D.
- **Walk-forward:** at every bar the detectors get the same 80 closed candles the live scanner would have had at that close, and nothing later. Pattern window 36, impulse window 20, pivot order 3, minR2 0.35.
- **Look-ahead checks:** 690,994 bar views were checked to end on the current bar with 80 ordered bars, and 162,765 divergence detections were checked to have a second pivot at least 3 bars old (fully confirmed). None failed. The unit tests also check that changing future bars never changes past events.
- **Events:** what `signal-bot.js` logs into the pattern tracker: a flag/wedge on the bar its close first crosses the trendline (`breakoutCrossed`), scored in the breakout direction, with a repeat of the same pattern and direction within 6 bars skipped as the same setup; an RSI divergence the first time its second pivot is newer than the last one seen for that type.
- **Scoring:** same as `pattern-tracker.js`. Entry at the detection close; exit at the candle closing exactly 24h after (1h), 96h after (4h), 240h after (1D); hit ≥ +2%, miss ≤ −2% in the bias direction, otherwise flat. **Hit rate = hits / (hits + misses)**, as on the tracker page. MFE/MAE come from candle highs and lows over the horizon, signed in the bias direction and clamped at 0. An event whose horizon candle is missing from the data is left unscored, as the tracker leaves it pending.
- **Variants:** `default` is the live set (impulseMin 0.04, breakoutBuffer 0.002). ATR variants set impulseMin = k × ATR14% and/or breakoutBuffer = k × ATR14% at each bar; `fixed` keeps that one parameter at its live value. Divergence ignores both parameters, so it has no variants.
- **Out-of-sample:** each series is split by bar at 70%. The ATR variant is picked per timeframe (all symbols pooled) by the best in-sample average directional return with at least 30 in-sample events. In-sample events must also resolve before the split. All tables report the last 30% unless they say otherwise.
- **Caveats:** cells marked ⚠ have fewer than 30 samples and are **inconclusive**. Events close together share forward bars, so samples are not independent and the effective sample size is lower than `n`. Returns are gross except the **Net** column in "What predicts the outcome?", which charges 0.30% per round trip (the spot figure, kept for comparison: above the usual perp taker fee, and funding payments are not included).

## Data coverage

| Symbol | TF | Bars | From | To | OOS from | Median ATR% | 4% impulse in ATRs | 0.2% buffer in ATRs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.59% | 6.7 | 0.34 |
| BTCUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.28% | 3.1 | 0.16 |
| BTCUSDT | 1D | 2538 | 2019-12-31 | 2026-12-11 | 2024-11-10 | 4.10% | 1.0 | 0.05 |
| ETHUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.91% | 4.4 | 0.22 |
| ETHUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.76% | 2.3 | 0.11 |
| ETHUSDT | 1D | 2538 | 2019-12-31 | 2026-12-11 | 2024-11-10 | 5.50% | 0.7 | 0.04 |
| SOLUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.06% | 3.8 | 0.19 |
| SOLUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.44% | 1.6 | 0.08 |
| SOLUSDT | 1D | 2275 | 2020-09-14 | 2026-12-11 | 2025-01-28 | 7.72% | 0.5 | 0.03 |
| XRPUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.96% | 4.2 | 0.21 |
| XRPUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.94% | 2.1 | 0.10 |
| XRPUSDT | 1D | 2527 | 2020-01-06 | 2026-12-11 | 2024-11-13 | 6.14% | 0.7 | 0.03 |
| BNBUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.64% | 6.2 | 0.31 |
| BNBUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.45% | 2.8 | 0.14 |
| BNBUSDT | 1D | 2497 | 2020-02-10 | 2026-12-11 | 2024-11-22 | 4.74% | 0.8 | 0.04 |
| DOGEUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.13% | 3.5 | 0.18 |
| DOGEUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.40% | 1.7 | 0.08 |
| DOGEUSDT | 1D | 2346 | 2020-07-10 | 2026-12-11 | 2025-01-07 | 7.27% | 0.6 | 0.03 |
| ADAUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.22% | 3.3 | 0.16 |
| ADAUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.35% | 1.7 | 0.09 |
| ADAUSDT | 1D | 2507 | 2020-01-31 | 2026-12-11 | 2024-11-19 | 7.01% | 0.6 | 0.03 |
| AVAXUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.17% | 3.4 | 0.17 |
| AVAXUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.51% | 1.6 | 0.08 |
| AVAXUSDT | 1D | 2271 | 2020-09-23 | 2026-12-11 | 2025-01-29 | 7.77% | 0.5 | 0.03 |
| LINKUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.15% | 3.5 | 0.17 |
| LINKUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.36% | 1.7 | 0.08 |
| LINKUSDT | 1D | 2521 | 2020-01-17 | 2026-12-11 | 2024-11-15 | 7.24% | 0.6 | 0.03 |
| SUIUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.36% | 2.9 | 0.15 |
| SUIUSDT | 4h | 7910 | 2023-05-03 | 2026-12-11 | 2025-11-11 | 3.20% | 1.3 | 0.06 |
| SUIUSDT | 1D | 1319 | 2023-05-03 | 2026-12-11 | 2025-11-11 | 8.36% | 0.5 | 0.02 |
| DOTUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.22% | 3.3 | 0.16 |
| DOTUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.32% | 1.7 | 0.09 |
| DOTUSDT | 1D | 2303 | 2020-08-22 | 2026-12-11 | 2025-01-20 | 7.21% | 0.6 | 0.03 |
| NEARUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.49% | 2.7 | 0.13 |
| NEARUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.04% | 1.3 | 0.07 |
| NEARUSDT | 1D | 2244 | 2020-10-15 | 2026-12-11 | 2025-02-06 | 9.01% | 0.4 | 0.02 |
| INJUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.56% | 2.6 | 0.13 |
| INJUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.38% | 1.2 | 0.06 |
| INJUSDT | 1D | 1578 | 2022-08-17 | 2026-12-11 | 2025-08-25 | 8.95% | 0.4 | 0.02 |
| OPUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.44% | 2.8 | 0.14 |
| OPUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.06% | 1.3 | 0.07 |
| OPUSDT | 1D | 1655 | 2022-06-01 | 2026-12-11 | 2025-08-02 | 8.79% | 0.5 | 0.02 |
| ARBUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.43% | 2.8 | 0.14 |
| ARBUSDT | 4h | 8157 | 2023-03-23 | 2026-12-11 | 2025-10-30 | 2.85% | 1.4 | 0.07 |
| ARBUSDT | 1D | 1360 | 2023-03-23 | 2026-12-11 | 2025-10-29 | 7.88% | 0.5 | 0.03 |
| PENDLEUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.54% | 2.6 | 0.13 |
| PENDLEUSDT | 4h | 7398 | 2023-07-28 | 2026-12-11 | 2025-12-07 | 3.38% | 1.2 | 0.06 |
| PENDLEUSDT | 1D | 1233 | 2023-07-28 | 2026-12-11 | 2025-12-07 | 8.76% | 0.5 | 0.02 |
| WIFUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.66% | 2.4 | 0.12 |
| WIFUSDT | 4h | 6351 | 2024-01-18 | 2026-12-11 | 2026-01-28 | 4.02% | 1.0 | 0.05 |
| WIFUSDT | 1D | 1059 | 2024-01-18 | 2026-12-11 | 2026-01-28 | 10.80% | 0.4 | 0.02 |
| FETUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.59% | 2.5 | 0.13 |
| FETUSDT | 4h | 8550 | 2023-01-17 | 2026-12-11 | 2025-10-10 | 3.50% | 1.1 | 0.06 |
| FETUSDT | 1D | 1425 | 2023-01-17 | 2026-12-11 | 2025-10-10 | 9.08% | 0.4 | 0.02 |
| PEPEUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.47% | 2.7 | 0.14 |
| PEPEUSDT | 4h | 7898 | 2023-05-05 | 2026-12-11 | 2025-11-12 | 3.52% | 1.1 | 0.06 |
| PEPEUSDT | 1D | 1317 | 2023-05-05 | 2026-12-11 | 2025-11-11 | 9.81% | 0.4 | 0.02 |
| LTCUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.97% | 4.1 | 0.21 |
| LTCUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.95% | 2.0 | 0.10 |
| LTCUSDT | 1D | 2524 | 2020-01-09 | 2026-12-11 | 2024-11-14 | 6.16% | 0.6 | 0.03 |
| TONUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.90% | 4.4 | 0.22 |
| TONUSDT | 4h | 6093 | 2024-03-01 | 2026-12-11 | 2026-02-10 | 2.08% | 1.9 | 0.10 |
| TONUSDT | 1D | 1016 | 2024-03-01 | 2026-12-11 | 2026-02-10 | 5.75% | 0.7 | 0.03 |
| APTUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.36% | 3.0 | 0.15 |
| APTUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.93% | 1.4 | 0.07 |
| APTUSDT | 1D | 1515 | 2022-10-19 | 2026-12-11 | 2025-09-13 | 7.97% | 0.5 | 0.03 |
| UNIUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.39% | 2.9 | 0.14 |
| UNIUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.71% | 1.5 | 0.07 |
| UNIUSDT | 1D | 2276 | 2020-09-18 | 2026-12-11 | 2025-01-28 | 8.21% | 0.5 | 0.02 |
| TRXUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 0.39% | 10.4 | 0.52 |
| TRXUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 0.95% | 4.2 | 0.21 |
| TRXUSDT | 1D | 2518 | 2020-01-15 | 2026-12-11 | 2024-11-16 | 3.54% | 1.1 | 0.06 |
| SHIBUSDT | 1h | 17502 | 2024-12-12 | 2026-12-11 | 2026-05-07 | 1.03% | 3.9 | 0.19 |
| SHIBUSDT | 4h | 8756 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.31% | 1.7 | 0.09 |
| SHIBUSDT | 1D | 2042 | 2021-05-10 | 2026-12-11 | 2025-04-08 | 7.10% | 0.6 | 0.03 |

A fixed threshold means a different thing on every row: the last two columns show the live impulseMin and breakoutBuffer in units of each series' median ATR.

## Headline: defaults vs tuned ATR variant (out-of-sample)

| TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | default | 1297 | 45.5% | 50% | -0.09% | 3.17% | -3.19% |
| 1h | tuned: atr imp=4x buf=0.5x | 1183 | 46.0% | 51% | -0.05% | 3.08% | -3.06% |
| 1h | baseline: long every bar | 130675 | 44.3% | 53% | -0.13% | 2.95% | -3.10% |
| 1h | divergence (all types) | 3849 | 51.4% | 47% | 0.09% | 3.35% | -3.32% |
| 4h | default | 731 | 43.2% | 27% | -1.22% | 6.46% | -7.02% |
| 4h | tuned: atr imp=6x buf=0.25x | 587 | 41.3% | 28% | -1.55% | 6.42% | -7.20% |
| 4h | baseline: long every bar | 62396 | 39.9% | 29% | -0.76% | 6.10% | -6.80% |
| 4h | divergence (all types) | 2080 | 48.7% | 28% | 0.00% | 6.70% | -6.72% |
| 1D | default | 255 | 47.9% | 15% | -1.25% | 10.14% | -10.57% |
| 1D | tuned: atr imp=fixed buf=0.1x | 244 | 50.2% | 15% | -0.91% | 10.44% | -10.43% |
| 1D | baseline: long every bar | 11005 | 40.3% | 16% | -1.25% | 10.43% | -11.06% |
| 1D | divergence (all types) | 501 | 46.9% | 16% | -1.27% | 10.32% | -11.03% |

- **1h:** selected `atr imp=4x buf=0.5x` on in-sample avg -0.06% (n 2864) vs default -0.09% (n 3314).
- **4h:** selected `atr imp=6x buf=0.25x` on in-sample avg 0.20% (n 1210) vs default -0.19% (n 1571).
- **1D:** selected `atr imp=fixed buf=0.1x` on in-sample avg 2.45% (n 438) vs default 2.21% (n 447).

Breakout rows pool every pattern and symbol. The baseline is the forward return from going long at every bar. Short-side drift is its negative, so a pattern needs to beat it in its own direction to show an edge.

## What predicts the outcome? (out-of-sample, live defaults)

A hit rate only means something next to what the market gave anyway. **Drift hit rate** is the hit rate of calling the same direction on every bar of the same series over the same period (long for bullish events, short for bearish ones), averaged over the events. **Edge vs drift** is the event's directional return minus that series' average return in the same direction; the ± is a normal-approximation 95% interval and is too narrow, because overlapping events share forward bars. An interval that includes 0 is no evidence of edge. **False breakouts** are breakouts whose close came back inside the broken trendline (extended at its slope) within 3 bars.

### Overall

| TF | Events | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts | Net avg return (after 0.30% costs) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | breakouts (all patterns) | 1297 | 45.5% | 49.9% | -0.09% ± 0.25 | 28% | -0.39% |
| 1h | divergence (all types) | 3849 | 51.4% | 50.0% | +0.09% ± 0.14 | n/a | -0.21% |
| 4h | breakouts (all patterns) | 731 | 43.2% | 48.8% | -1.11% ± 0.61 | 30% | -1.52% |
| 4h | divergence (all types) | 2080 | 48.7% | 50.4% | -0.05% ± 0.37 | n/a | -0.30% |
| 1D | breakouts (all patterns) | 255 | 47.9% | 47.7% | -1.13% ± 1.93 | 33% | -1.55% |
| 1D | divergence (all types) | 501 | 46.9% | 49.6% | -1.13% ± 1.30 | n/a | -1.57% |

Net return is what trading every event in its direction, entry at the detection close and exit at the horizon close, would have kept after costs. It is not compared with drift, so it also contains the market's direction over the period.

### Does a higher scanner score mean a better outcome?

The score shown on the Pattern Scanner (0–100: trendline fit, compression, impulse size, volume drying up). If it were calibrated, edge would rise from the lowest bucket to the highest.

| TF | Score | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | 0–39 | 297 | 48.9% | 50.4% | +0.16% ± 0.46 | 30% |
| 1h | 40–54 | 657 | 43.1% | 49.8% | -0.29% ± 0.33 | 27% |
| 1h | 55–69 | 307 | 46.6% | 49.9% | +0.05% ± 0.63 | 28% |
| 1h | 70+ | 36 | 52.9% | 49.5% | +0.31% ± 1.04 | 19% |
| 4h | 0–39 | 109 | 34.2% | 51.1% | -2.34% ± 1.52 | 36% |
| 4h | 40–54 | 342 | 43.2% | 49.1% | -0.99% ± 0.93 | 26% |
| 4h | 55–69 | 233 | 42.5% | 48.4% | -1.29% ± 1.02 | 32% |
| 4h | 70+ | 47 | 67.6% | 43.8% | +1.72% ± 2.55 | 34% |
| 1D | 0–39 | 21 ⚠ | 58.8% | 55.0% | -2.65% ± 6.91 | 43% |
| 1D | 40–54 | 87 | 46.1% | 48.7% | +0.02% ± 3.69 | 26% |
| 1D | 55–69 | 103 | 51.9% | 47.8% | -0.80% ± 2.66 | 32% |
| 1D | 70+ | 44 | 39.5% | 42.5% | -3.03% ± 4.67 | 41% |

### Do confirmation filters help?

Not applied by the live scanner; these slices test whether they would have helped. **Breakout volume**: the breakout candle's volume vs the mean of the 20 bars before it (confirmed at ≥ 1.5×). **Higher-timeframe trend**: the next timeframe up (1h → 4h, 4h → 1D) closed above or below its EMA50, using only HTF candles closed by the event's close; 1D has no higher timeframe here.

| TF | Breakouts | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | all breakouts | 1297 | 45.5% | 49.9% | -0.09% ± 0.25 | 28% |
| 1h | volume ≥ 1.5× | 407 | 42.9% | 50.2% | -0.13% ± 0.42 | 31% |
| 1h | volume < 1.5× | 890 | 46.8% | 49.8% | -0.07% ± 0.31 | 26% |
| 1h | with HTF trend | 583 | 40.7% | 51.8% | -0.23% ± 0.38 | 33% |
| 1h | against HTF trend | 714 | 49.9% | 48.5% | +0.03% ± 0.32 | 24% |
| 1h | volume ≥ 1.5× and with HTF | 232 | 37.0% | 51.5% | -0.51% ± 0.57 | 37% |
| 4h | all breakouts | 731 | 43.2% | 48.8% | -1.11% ± 0.61 | 30% |
| 4h | volume ≥ 1.5× | 231 | 45.3% | 50.8% | -1.09% ± 1.24 | 32% |
| 4h | volume < 1.5× | 500 | 42.2% | 47.9% | -1.12% ± 0.69 | 29% |
| 4h | with HTF trend | 307 | 51.4% | 55.5% | -0.46% ± 0.89 | 32% |
| 4h | against HTF trend | 424 | 37.5% | 44.0% | -1.59% ± 0.83 | 29% |
| 4h | volume ≥ 1.5× and with HTF | 105 | 57.7% | 57.5% | -0.11% ± 1.99 | 33% |
| 1D | all breakouts | 255 | 47.9% | 47.7% | -1.13% ± 1.93 | 33% |
| 1D | volume ≥ 1.5× | 54 | 56.3% | 51.0% | +1.31% ± 4.08 | 28% |
| 1D | volume < 1.5× | 201 | 45.6% | 46.8% | -1.80% ± 2.19 | 34% |

### RSI divergence against drift

| TF | Type | Filter | n | Hit rate | Drift hit rate | Edge vs drift (±95%) |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | all | 968 | 46.1% | 43.7% | +0.10% ± 0.28 |
| 1h | Hidden Bullish | all | 965 | 47.2% | 43.7% | +0.28% ± 0.30 |
| 1h | Regular Bearish | all | 851 | 56.8% | 56.4% | -0.10% ± 0.34 |
| 1h | Hidden Bearish | all | 1065 | 55.8% | 56.4% | +0.08% ± 0.25 |
| 1h | all types | with HTF trend | 1881 | 51.4% | 51.7% | +0.17% ± 0.21 |
| 1h | all types | against HTF trend | 1968 | 51.4% | 48.4% | +0.02% ± 0.20 |
| 4h | Regular Bullish | all | 555 | 35.2% | 40.0% | -0.77% ± 0.78 |
| 4h | Hidden Bullish | all | 454 | 35.7% | 40.9% | -0.19% ± 0.76 |
| 4h | Regular Bearish | all | 408 | 54.5% | 59.3% | -0.68% ± 0.76 |
| 4h | Hidden Bearish | all | 663 | 65.6% | 60.2% | +1.03% ± 0.62 |
| 4h | all types | with HTF trend | 1080 | 55.3% | 55.0% | +0.53% ± 0.51 |
| 4h | all types | against HTF trend | 1000 | 41.7% | 45.5% | -0.68% ± 0.52 |
| 1D | Regular Bullish | all | 142 | 32.2% | 38.9% | -1.94% ± 2.16 |
| 1D | Hidden Bullish | all | 122 | 33.0% | 41.8% | -4.70% ± 2.70 |
| 1D | Regular Bearish | all | 85 | 57.1% | 57.6% | +0.53% ± 2.99 |
| 1D | Hidden Bearish | all | 152 | 64.9% | 60.6% | +1.33% ± 2.51 |

## Variant grid (in-sample → out-of-sample)

### 1h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 3314 | 49.9% | -0.09% | 1297 | 45.5% | -0.09% | 3.17% | -3.19% |
| atr imp=fixed buf=0.1x | 3412 | 49.3% | -0.12% | 1360 | 46.3% | -0.06% | 3.13% | -3.14% |
| atr imp=fixed buf=0.25x | 3246 | 49.7% | -0.13% | 1306 | 45.7% | -0.14% | 3.08% | -3.20% |
| atr imp=fixed buf=0.5x | 2992 | 50.6% | -0.07% | 1205 | 46.1% | -0.03% | 3.14% | -3.09% |
| atr imp=2x buf=fixed | 3633 | 49.7% | -0.10% | 1414 | 44.7% | -0.10% | 3.06% | -3.13% |
| atr imp=2x buf=0.1x | 3771 | 49.2% | -0.13% | 1496 | 45.2% | -0.09% | 3.01% | -3.08% |
| atr imp=2x buf=0.25x | 3557 | 49.5% | -0.14% | 1422 | 45.0% | -0.15% | 2.98% | -3.13% |
| atr imp=2x buf=0.5x | 3238 | 49.8% | -0.11% | 1296 | 45.4% | -0.02% | 3.07% | -3.03% |
| atr imp=3x buf=fixed | 3347 | 49.3% | -0.13% | 1325 | 45.1% | -0.10% | 3.09% | -3.14% |
| atr imp=3x buf=0.1x | 3466 | 48.8% | -0.15% | 1393 | 46.0% | -0.05% | 3.07% | -3.08% |
| atr imp=3x buf=0.25x | 3284 | 49.2% | -0.15% | 1328 | 45.5% | -0.14% | 3.02% | -3.14% |
| atr imp=3x buf=0.5x | 3017 | 50.2% | -0.07% | 1231 | 46.0% | -0.03% | 3.07% | -3.04% |
| atr imp=4x buf=fixed | 3155 | 49.7% | -0.10% | 1267 | 45.2% | -0.11% | 3.11% | -3.15% |
| atr imp=4x buf=0.1x | 3272 | 49.1% | -0.13% | 1332 | 46.0% | -0.07% | 3.08% | -3.10% |
| atr imp=4x buf=0.25x | 3108 | 49.6% | -0.12% | 1273 | 45.5% | -0.15% | 3.03% | -3.15% |
| atr imp=4x buf=0.5x **← selected** | 2864 | 50.6% | -0.06% | 1183 | 46.0% | -0.05% | 3.08% | -3.06% |
| atr imp=6x buf=fixed | 3003 | 49.7% | -0.10% | 1210 | 46.0% | -0.09% | 3.12% | -3.16% |
| atr imp=6x buf=0.1x | 3103 | 49.1% | -0.14% | 1275 | 46.5% | -0.08% | 3.07% | -3.11% |
| atr imp=6x buf=0.25x | 2965 | 49.6% | -0.12% | 1221 | 45.9% | -0.14% | 3.02% | -3.16% |
| atr imp=6x buf=0.5x | 2745 | 50.5% | -0.07% | 1132 | 46.5% | -0.04% | 3.08% | -3.07% |
| atr imp=8x buf=fixed | 2953 | 49.8% | -0.10% | 1191 | 45.8% | -0.10% | 3.11% | -3.16% |
| atr imp=8x buf=0.1x | 3051 | 49.2% | -0.14% | 1257 | 46.4% | -0.07% | 3.06% | -3.11% |
| atr imp=8x buf=0.25x | 2921 | 49.8% | -0.12% | 1204 | 45.7% | -0.15% | 3.01% | -3.16% |
| atr imp=8x buf=0.5x | 2715 | 50.5% | -0.08% | 1113 | 46.4% | -0.04% | 3.08% | -3.07% |

### 4h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 1571 | 47.6% | -0.19% | 731 | 43.2% | -1.22% | 6.46% | -7.02% |
| atr imp=fixed buf=0.1x | 1564 | 47.2% | -0.26% | 739 | 42.5% | -1.37% | 6.29% | -7.12% |
| atr imp=fixed buf=0.25x | 1539 | 47.8% | -0.21% | 709 | 42.7% | -1.36% | 6.43% | -7.20% |
| atr imp=fixed buf=0.5x | 1450 | 47.2% | -0.32% | 609 | 40.1% | -1.57% | 6.06% | -7.17% |
| atr imp=2x buf=fixed | 1507 | 48.3% | 0.05% | 726 | 42.9% | -1.23% | 6.34% | -6.90% |
| atr imp=2x buf=0.1x | 1503 | 48.0% | -0.02% | 736 | 42.4% | -1.33% | 6.17% | -6.91% |
| atr imp=2x buf=0.25x | 1477 | 48.6% | 0.04% | 703 | 42.3% | -1.35% | 6.32% | -7.01% |
| atr imp=2x buf=0.5x | 1400 | 48.0% | -0.07% | 605 | 40.5% | -1.50% | 6.00% | -7.05% |
| atr imp=3x buf=fixed | 1374 | 48.2% | 0.05% | 667 | 42.1% | -1.31% | 6.43% | -7.01% |
| atr imp=3x buf=0.1x | 1366 | 47.8% | -0.01% | 674 | 41.4% | -1.44% | 6.25% | -7.04% |
| atr imp=3x buf=0.25x | 1350 | 48.4% | 0.03% | 651 | 41.7% | -1.48% | 6.39% | -7.17% |
| atr imp=3x buf=0.5x | 1285 | 47.9% | -0.09% | 570 | 40.2% | -1.59% | 6.03% | -7.13% |
| atr imp=4x buf=fixed | 1283 | 49.0% | 0.14% | 626 | 42.5% | -1.28% | 6.57% | -7.06% |
| atr imp=4x buf=0.1x | 1280 | 48.6% | 0.07% | 632 | 41.8% | -1.41% | 6.39% | -7.08% |
| atr imp=4x buf=0.25x | 1265 | 49.3% | 0.17% | 613 | 42.1% | -1.42% | 6.50% | -7.17% |
| atr imp=4x buf=0.5x | 1219 | 48.4% | -0.04% | 540 | 40.4% | -1.63% | 6.10% | -7.21% |
| atr imp=6x buf=fixed | 1216 | 49.1% | 0.19% | 597 | 42.1% | -1.41% | 6.48% | -7.11% |
| atr imp=6x buf=0.1x | 1213 | 48.8% | 0.13% | 603 | 41.4% | -1.52% | 6.33% | -7.13% |
| atr imp=6x buf=0.25x **← selected** | 1210 | 49.6% | 0.20% | 587 | 41.3% | -1.55% | 6.42% | -7.20% |
| atr imp=6x buf=0.5x | 1169 | 48.3% | -0.09% | 522 | 39.7% | -1.69% | 6.12% | -7.25% |
| atr imp=8x buf=fixed | 1201 | 49.3% | 0.20% | 589 | 42.3% | -1.41% | 6.54% | -7.13% |
| atr imp=8x buf=0.1x | 1199 | 49.0% | 0.13% | 595 | 41.6% | -1.52% | 6.38% | -7.15% |
| atr imp=8x buf=0.25x | 1195 | 49.6% | 0.19% | 581 | 41.4% | -1.55% | 6.46% | -7.22% |
| atr imp=8x buf=0.5x | 1159 | 48.4% | -0.10% | 519 | 39.9% | -1.67% | 6.15% | -7.25% |

### 1D

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 447 | 51.9% | 2.21% | 255 | 47.9% | -1.25% | 10.14% | -10.57% |
| atr imp=fixed buf=0.1x **← selected** | 438 | 51.5% | 2.45% | 244 | 50.2% | -0.91% | 10.44% | -10.43% |
| atr imp=fixed buf=0.25x | 426 | 50.0% | 2.07% | 233 | 47.8% | -1.15% | 10.19% | -10.01% |
| atr imp=fixed buf=0.5x | 381 | 46.9% | 1.15% | 206 | 46.4% | -2.19% | 9.20% | -10.57% |
| atr imp=2x buf=fixed | 367 | 52.8% | 1.22% | 230 | 47.2% | -1.31% | 9.90% | -10.43% |
| atr imp=2x buf=0.1x | 367 | 52.4% | 1.60% | 222 | 48.9% | -1.23% | 10.14% | -10.56% |
| atr imp=2x buf=0.25x | 364 | 50.5% | 1.04% | 212 | 46.5% | -1.41% | 9.93% | -10.09% |
| atr imp=2x buf=0.5x | 331 | 47.8% | 0.42% | 185 | 45.0% | -2.53% | 8.97% | -10.59% |
| atr imp=3x buf=fixed | 335 | 51.2% | 1.33% | 206 | 43.4% | -1.95% | 9.67% | -10.74% |
| atr imp=3x buf=0.1x | 337 | 50.9% | 0.95% | 200 | 45.2% | -1.86% | 9.97% | -10.92% |
| atr imp=3x buf=0.25x | 336 | 49.1% | 0.45% | 193 | 44.6% | -1.68% | 9.98% | -10.21% |
| atr imp=3x buf=0.5x | 300 | 46.4% | -0.27% | 174 | 43.7% | -2.64% | 9.09% | -10.71% |
| atr imp=4x buf=fixed | 320 | 50.7% | 1.36% | 196 | 43.3% | -2.12% | 9.77% | -10.97% |
| atr imp=4x buf=0.1x | 321 | 50.6% | 1.00% | 191 | 45.3% | -1.98% | 10.08% | -11.17% |
| atr imp=4x buf=0.25x | 320 | 48.7% | 0.47% | 184 | 44.0% | -1.87% | 10.07% | -10.43% |
| atr imp=4x buf=0.5x | 288 | 46.7% | -0.16% | 164 | 43.3% | -2.77% | 9.26% | -10.93% |
| atr imp=6x buf=fixed | 305 | 50.6% | 1.17% | 189 | 42.1% | -2.28% | 9.87% | -11.29% |
| atr imp=6x buf=0.1x | 307 | 50.4% | 0.85% | 185 | 43.9% | -2.15% | 10.15% | -11.47% |
| atr imp=6x buf=0.25x | 309 | 48.9% | 0.39% | 178 | 42.6% | -2.02% | 10.16% | -10.69% |
| atr imp=6x buf=0.5x | 280 | 46.8% | -0.23% | 159 | 42.0% | -2.96% | 9.29% | -11.18% |
| atr imp=8x buf=fixed | 300 | 50.4% | 1.12% | 188 | 42.4% | -2.26% | 9.91% | -11.30% |
| atr imp=8x buf=0.1x | 303 | 50.0% | 0.77% | 184 | 44.2% | -2.12% | 10.20% | -11.48% |
| atr imp=8x buf=0.25x | 304 | 48.4% | 0.31% | 178 | 42.6% | -2.02% | 10.16% | -10.69% |
| atr imp=8x buf=0.5x | 275 | 46.3% | -0.32% | 159 | 42.0% | -2.96% | 9.29% | -11.18% |

The selection uses only the IS columns. The OOS columns for variants that were not selected are shown for transparency; picking the best of them afterwards would bring back the overfitting the split exists to avoid.

## By pattern × timeframe (out-of-sample)

A pattern can break either way (a Bull Flag can break down), and the event is scored in the breakout direction, so each pattern is split by breakout direction.

| TF | Pattern / breakout | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag ↑ | default | 50 | 46.7% | 40% | 0.66% | 4.65% | -3.10% |
| 1h | Bull Flag ↑ | tuned | 42 | 43.5% | 45% | 0.23% | 3.89% | -2.68% |
| 1h | Bull Flag ↓ | default | 9 ⚠ | 33.3% | 67% | -0.74% | 2.54% | -3.58% |
| 1h | Bull Flag ↓ | tuned | 5 ⚠ | 0.0% | 80% | -0.74% | 1.92% | -4.04% |
| 1h | Bear Flag ↑ | default | 5 ⚠ | 100.0% | 60% | 1.86% | 4.79% | -1.61% |
| 1h | Bear Flag ↑ | tuned | 5 ⚠ | 0.0% | 80% | -1.11% | 1.93% | -2.12% |
| 1h | Bear Flag ↓ | default | 47 | 40.0% | 47% | -0.31% | 3.24% | -3.87% |
| 1h | Bear Flag ↓ | tuned | 23 ⚠ | 44.4% | 61% | -0.15% | 2.48% | -2.75% |
| 1h | Rising Wedge ↑ | default | 124 | 38.2% | 45% | -0.16% | 3.91% | -3.11% |
| 1h | Rising Wedge ↑ | tuned | 94 | 31.5% | 43% | -0.71% | 3.66% | -3.41% |
| 1h | Rising Wedge ↓ | default | 431 | 49.7% | 57% | -0.21% | 2.81% | -3.04% |
| 1h | Rising Wedge ↓ | tuned | 422 | 50.0% | 55% | -0.10% | 2.83% | -2.89% |
| 1h | Falling Wedge ↑ | default | 494 | 47.1% | 48% | 0.16% | 3.15% | -3.19% |
| 1h | Falling Wedge ↑ | tuned | 486 | 48.8% | 49% | 0.31% | 3.19% | -3.05% |
| 1h | Falling Wedge ↓ | default | 137 | 36.1% | 47% | -0.71% | 3.12% | -3.57% |
| 1h | Falling Wedge ↓ | tuned | 106 | 36.0% | 53% | -0.87% | 2.99% | -3.65% |
| 4h | Bull Flag ↑ | default | 59 | 19.0% | 29% | -3.23% | 3.99% | -8.05% |
| 4h | Bull Flag ↑ | tuned | 6 ⚠ | 0.0% | 33% | -3.72% | 1.78% | -6.28% |
| 4h | Bull Flag ↓ | default | 16 ⚠ | 58.3% | 25% | 3.92% | 9.99% | -4.82% |
| 4h | Bull Flag ↓ | tuned | 1 ⚠ | 100.0% | 0% | 2.96% | 3.12% | -4.05% |
| 4h | Bear Flag ↑ | default | 6 ⚠ | 80.0% | 17% | 2.78% | 7.05% | -4.72% |
| 4h | Bear Flag ↑ | tuned | 0 ⚠ | – | – | – | – | – |
| 4h | Bear Flag ↓ | default | 63 | 66.0% | 25% | 0.70% | 7.24% | -5.81% |
| 4h | Bear Flag ↓ | tuned | 1 ⚠ | – | 100% | 0.49% | 14.72% | -1.54% |
| 4h | Rising Wedge ↑ | default | 30 | 26.3% | 37% | -2.17% | 4.17% | -4.81% |
| 4h | Rising Wedge ↑ | tuned | 30 | 22.2% | 40% | -2.28% | 4.47% | -4.83% |
| 4h | Rising Wedge ↓ | default | 154 | 53.6% | 29% | -0.07% | 6.22% | -5.78% |
| 4h | Rising Wedge ↓ | tuned | 153 | 53.3% | 30% | -0.04% | 6.13% | -5.71% |
| 4h | Falling Wedge ↑ | default | 313 | 32.8% | 23% | -2.66% | 5.95% | -8.23% |
| 4h | Falling Wedge ↑ | tuned | 314 | 33.2% | 23% | -2.74% | 5.81% | -8.34% |
| 4h | Falling Wedge ↓ | default | 90 | 63.9% | 32% | 0.92% | 9.85% | -6.43% |
| 4h | Falling Wedge ↓ | tuned | 82 | 62.3% | 35% | 0.50% | 10.28% | -6.66% |
| 1D | Bull Flag ↑ | default | 18 ⚠ | 46.7% | 17% | -4.13% | 4.91% | -12.08% |
| 1D | Bull Flag ↑ | tuned | 15 ⚠ | 53.8% | 13% | -2.74% | 5.08% | -10.59% |
| 1D | Bull Flag ↓ | default | 10 ⚠ | 100.0% | 10% | 8.67% | 13.89% | -4.37% |
| 1D | Bull Flag ↓ | tuned | 10 ⚠ | 100.0% | 10% | 8.43% | 13.54% | -4.44% |
| 1D | Bear Flag ↑ | default | 7 ⚠ | 14.3% | 0% | -3.22% | 13.98% | -12.49% |
| 1D | Bear Flag ↑ | tuned | 7 ⚠ | 14.3% | 0% | -3.22% | 13.98% | -12.49% |
| 1D | Bear Flag ↓ | default | 32 | 71.4% | 13% | 3.62% | 12.40% | -6.93% |
| 1D | Bear Flag ↓ | tuned | 28 ⚠ | 79.2% | 14% | 5.31% | 12.86% | -5.04% |
| 1D | Rising Wedge ↑ | default | 11 ⚠ | 70.0% | 9% | 4.45% | 14.93% | -4.96% |
| 1D | Rising Wedge ↑ | tuned | 10 ⚠ | 77.8% | 10% | 5.35% | 14.76% | -4.55% |
| 1D | Rising Wedge ↓ | default | 28 ⚠ | 65.0% | 29% | -1.59% | 7.05% | -8.13% |
| 1D | Rising Wedge ↓ | tuned | 28 ⚠ | 66.7% | 25% | -0.16% | 7.92% | -7.28% |
| 1D | Falling Wedge ↑ | default | 121 | 33.7% | 14% | -3.53% | 9.72% | -12.68% |
| 1D | Falling Wedge ↑ | tuned | 120 | 34.3% | 15% | -3.68% | 9.91% | -13.03% |
| 1D | Falling Wedge ↓ | default | 28 ⚠ | 50.0% | 14% | -0.08% | 11.65% | -10.97% |
| 1D | Falling Wedge ↓ | tuned | 26 ⚠ | 54.5% | 15% | 0.06% | 12.23% | -11.54% |

## By symbol × timeframe, all patterns (out-of-sample)

| Symbol | TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | default | 49 | 53.3% | 69% | -0.04% | 2.11% | -1.99% |
| BTCUSDT | 1h | tuned | 51 | 46.7% | 71% | 0.17% | 1.91% | -1.60% |
| BTCUSDT | 4h | default | 30 | 50.0% | 40% | 0.04% | 4.08% | -3.43% |
| BTCUSDT | 4h | tuned | 28 ⚠ | 47.1% | 39% | -0.30% | 3.95% | -3.47% |
| BTCUSDT | 1D | default | 12 ⚠ | 66.7% | 25% | 1.65% | 6.39% | -4.74% |
| BTCUSDT | 1D | tuned | 12 ⚠ | 66.7% | 25% | 1.65% | 6.39% | -4.74% |
| ETHUSDT | 1h | default | 49 | 31.3% | 67% | -0.34% | 1.84% | -2.49% |
| ETHUSDT | 1h | tuned | 44 | 26.7% | 66% | -0.78% | 1.60% | -2.98% |
| ETHUSDT | 4h | default | 29 ⚠ | 45.0% | 31% | -1.48% | 4.07% | -6.05% |
| ETHUSDT | 4h | tuned | 22 ⚠ | 25.0% | 45% | -3.04% | 3.99% | -6.37% |
| ETHUSDT | 1D | default | 12 ⚠ | 45.5% | 8% | -4.25% | 8.94% | -13.42% |
| ETHUSDT | 1D | tuned | 11 ⚠ | 54.5% | 0% | 0.24% | 11.09% | -10.01% |
| SOLUSDT | 1h | default | 64 | 48.0% | 61% | -0.20% | 1.98% | -2.27% |
| SOLUSDT | 1h | tuned | 57 | 47.8% | 60% | -0.24% | 2.03% | -2.22% |
| SOLUSDT | 4h | default | 34 | 34.6% | 24% | -1.52% | 5.49% | -6.98% |
| SOLUSDT | 4h | tuned | 29 ⚠ | 30.4% | 21% | -1.81% | 5.37% | -6.98% |
| SOLUSDT | 1D | default | 21 ⚠ | 58.3% | 43% | -0.36% | 7.25% | -9.77% |
| SOLUSDT | 1D | tuned | 20 ⚠ | 50.0% | 40% | -1.04% | 6.56% | -10.70% |
| XRPUSDT | 1h | default | 52 | 57.1% | 60% | -0.01% | 2.29% | -2.30% |
| XRPUSDT | 1h | tuned | 41 | 63.2% | 54% | 0.29% | 2.55% | -2.20% |
| XRPUSDT | 4h | default | 25 ⚠ | 43.8% | 36% | -0.70% | 5.26% | -5.56% |
| XRPUSDT | 4h | tuned | 20 ⚠ | 50.0% | 30% | -0.31% | 5.41% | -5.24% |
| XRPUSDT | 1D | default | 10 ⚠ | 60.0% | 0% | 0.97% | 14.46% | -8.97% |
| XRPUSDT | 1D | tuned | 9 ⚠ | 66.7% | 0% | 2.86% | 15.50% | -6.97% |
| BNBUSDT | 1h | default | 50 | 64.7% | 66% | 0.66% | 2.57% | -1.69% |
| BNBUSDT | 1h | tuned | 52 | 66.7% | 65% | 0.64% | 2.55% | -1.79% |
| BNBUSDT | 4h | default | 28 ⚠ | 41.2% | 39% | 0.50% | 4.88% | -3.94% |
| BNBUSDT | 4h | tuned | 24 ⚠ | 46.2% | 46% | 0.42% | 4.08% | -3.87% |
| BNBUSDT | 1D | default | 11 ⚠ | 62.5% | 27% | -0.12% | 4.81% | -4.29% |
| BNBUSDT | 1D | tuned | 9 ⚠ | 71.4% | 22% | 0.14% | 5.26% | -4.21% |
| DOGEUSDT | 1h | default | 49 | 31.8% | 55% | -0.43% | 2.45% | -3.10% |
| DOGEUSDT | 1h | tuned | 47 | 34.8% | 51% | -0.16% | 2.88% | -2.97% |
| DOGEUSDT | 4h | default | 22 ⚠ | 33.3% | 32% | -1.72% | 5.94% | -6.81% |
| DOGEUSDT | 4h | tuned | 18 ⚠ | 23.1% | 28% | -5.29% | 4.18% | -9.94% |
| DOGEUSDT | 1D | default | 14 ⚠ | 61.5% | 7% | 4.33% | 15.18% | -8.62% |
| DOGEUSDT | 1D | tuned | 13 ⚠ | 66.7% | 8% | 6.28% | 16.15% | -7.08% |
| ADAUSDT | 1h | default | 41 | 54.5% | 46% | -0.16% | 2.97% | -2.73% |
| ADAUSDT | 1h | tuned | 45 | 40.9% | 51% | -0.46% | 2.79% | -2.81% |
| ADAUSDT | 4h | default | 31 | 48.1% | 13% | -1.23% | 8.25% | -6.80% |
| ADAUSDT | 4h | tuned | 25 ⚠ | 52.4% | 16% | -0.95% | 9.60% | -6.48% |
| ADAUSDT | 1D | default | 12 ⚠ | 44.4% | 25% | 0.55% | 15.56% | -7.48% |
| ADAUSDT | 1D | tuned | 12 ⚠ | 50.0% | 33% | -0.49% | 15.04% | -8.80% |
| AVAXUSDT | 1h | default | 48 | 60.0% | 58% | 0.22% | 2.75% | -2.69% |
| AVAXUSDT | 1h | tuned | 45 | 60.0% | 67% | 0.20% | 2.44% | -2.77% |
| AVAXUSDT | 4h | default | 27 ⚠ | 45.0% | 26% | -1.83% | 4.50% | -6.89% |
| AVAXUSDT | 4h | tuned | 23 ⚠ | 42.1% | 17% | -2.36% | 4.48% | -7.17% |
| AVAXUSDT | 1D | default | 15 ⚠ | 23.1% | 13% | -9.72% | 6.64% | -17.45% |
| AVAXUSDT | 1D | tuned | 15 ⚠ | 23.1% | 13% | -9.72% | 6.64% | -17.45% |
| LINKUSDT | 1h | default | 53 | 39.1% | 57% | -0.25% | 2.77% | -2.71% |
| LINKUSDT | 1h | tuned | 52 | 27.8% | 65% | -0.67% | 2.27% | -2.79% |
| LINKUSDT | 4h | default | 36 | 22.7% | 39% | -2.81% | 4.39% | -6.52% |
| LINKUSDT | 4h | tuned | 28 ⚠ | 17.6% | 39% | -2.67% | 4.59% | -6.26% |
| LINKUSDT | 1D | default | 13 ⚠ | 25.0% | 8% | -3.79% | 8.73% | -15.96% |
| LINKUSDT | 1D | tuned | 13 ⚠ | 25.0% | 8% | -3.86% | 7.96% | -16.26% |
| SUIUSDT | 1h | default | 50 | 50.0% | 48% | 0.16% | 3.85% | -3.30% |
| SUIUSDT | 1h | tuned | 37 | 72.2% | 51% | 1.12% | 4.12% | -2.64% |
| SUIUSDT | 4h | default | 34 | 48.0% | 26% | -2.03% | 5.78% | -6.96% |
| SUIUSDT | 4h | tuned | 27 ⚠ | 44.4% | 33% | -2.30% | 5.93% | -7.43% |
| SUIUSDT | 1D | default | 8 ⚠ | 66.7% | 25% | -0.03% | 9.64% | -10.62% |
| SUIUSDT | 1D | tuned | 8 ⚠ | 66.7% | 25% | 0.16% | 11.40% | -10.56% |
| DOTUSDT | 1h | default | 51 | 40.7% | 47% | -0.64% | 2.59% | -3.92% |
| DOTUSDT | 1h | tuned | 53 | 34.5% | 45% | -0.87% | 2.51% | -3.88% |
| DOTUSDT | 4h | default | 33 | 63.0% | 18% | 2.10% | 11.34% | -5.86% |
| DOTUSDT | 4h | tuned | 29 ⚠ | 60.0% | 14% | 2.12% | 11.93% | -6.23% |
| DOTUSDT | 1D | default | 11 ⚠ | 60.0% | 9% | 1.61% | 10.41% | -9.15% |
| DOTUSDT | 1D | tuned | 10 ⚠ | 55.6% | 10% | 0.31% | 9.82% | -9.59% |
| NEARUSDT | 1h | default | 71 | 60.4% | 32% | 1.22% | 5.13% | -4.17% |
| NEARUSDT | 1h | tuned | 61 | 60.5% | 30% | 1.53% | 5.33% | -3.74% |
| NEARUSDT | 4h | default | 30 | 40.0% | 17% | -2.96% | 6.37% | -8.76% |
| NEARUSDT | 4h | tuned | 26 ⚠ | 30.0% | 23% | -5.06% | 5.79% | -11.38% |
| NEARUSDT | 1D | default | 16 ⚠ | 50.0% | 13% | -1.68% | 11.51% | -11.45% |
| NEARUSDT | 1D | tuned | 15 ⚠ | 53.8% | 13% | -1.13% | 11.23% | -11.84% |
| INJUSDT | 1h | default | 64 | 42.9% | 34% | -0.24% | 4.36% | -4.62% |
| INJUSDT | 1h | tuned | 46 | 40.6% | 30% | -0.64% | 3.79% | -5.31% |
| INJUSDT | 4h | default | 32 | 39.3% | 13% | -2.51% | 6.97% | -8.51% |
| INJUSDT | 4h | tuned | 23 ⚠ | 35.0% | 13% | -3.54% | 7.10% | -9.21% |
| INJUSDT | 1D | default | 10 ⚠ | 66.7% | 10% | 2.52% | 11.12% | -6.74% |
| INJUSDT | 1D | tuned | 11 ⚠ | 70.0% | 9% | 2.89% | 10.97% | -6.86% |
| OPUSDT | 1h | default | 51 | 43.8% | 37% | -0.45% | 3.70% | -4.10% |
| OPUSDT | 1h | tuned | 44 | 33.3% | 39% | -0.84% | 3.45% | -4.00% |
| OPUSDT | 4h | default | 44 | 39.5% | 14% | -1.52% | 9.26% | -9.87% |
| OPUSDT | 4h | tuned | 34 | 42.3% | 24% | -2.16% | 7.71% | -9.81% |
| OPUSDT | 1D | default | 8 ⚠ | 25.0% | 0% | -8.12% | 10.35% | -16.65% |
| OPUSDT | 1D | tuned | 8 ⚠ | 25.0% | 0% | -4.20% | 12.40% | -12.83% |
| ARBUSDT | 1h | default | 45 | 25.9% | 40% | -0.14% | 5.19% | -4.83% |
| ARBUSDT | 1h | tuned | 41 | 28.0% | 39% | 0.53% | 5.89% | -4.71% |
| ARBUSDT | 4h | default | 29 ⚠ | 36.0% | 14% | -2.65% | 6.31% | -9.79% |
| ARBUSDT | 4h | tuned | 23 ⚠ | 38.1% | 9% | -1.12% | 7.08% | -9.26% |
| ARBUSDT | 1D | default | 8 ⚠ | 25.0% | 0% | -3.82% | 13.65% | -11.22% |
| ARBUSDT | 1D | tuned | 7 ⚠ | 28.6% | 0% | -4.55% | 13.44% | -11.57% |
| PENDLEUSDT | 1h | default | 58 | 55.3% | 34% | 0.55% | 4.18% | -3.83% |
| PENDLEUSDT | 1h | tuned | 50 | 60.6% | 34% | 0.70% | 4.04% | -3.16% |
| PENDLEUSDT | 4h | default | 29 ⚠ | 45.0% | 31% | -0.94% | 6.30% | -7.97% |
| PENDLEUSDT | 4h | tuned | 19 ⚠ | 40.0% | 21% | -2.53% | 5.53% | -9.15% |
| PENDLEUSDT | 1D | default | 3 ⚠ | 66.7% | 0% | 1.11% | 11.11% | -11.11% |
| PENDLEUSDT | 1D | tuned | 3 ⚠ | 66.7% | 0% | 1.11% | 11.11% | -11.11% |
| WIFUSDT | 1h | default | 54 | 33.3% | 44% | -0.97% | 2.99% | -4.23% |
| WIFUSDT | 1h | tuned | 46 | 34.6% | 43% | -0.86% | 3.16% | -4.33% |
| WIFUSDT | 4h | default | 25 ⚠ | 50.0% | 20% | 0.78% | 7.99% | -6.70% |
| WIFUSDT | 4h | tuned | 19 ⚠ | 57.1% | 26% | 1.96% | 8.93% | -5.57% |
| WIFUSDT | 1D | default | 6 ⚠ | 40.0% | 17% | 2.62% | 18.56% | -9.95% |
| WIFUSDT | 1D | tuned | 6 ⚠ | 40.0% | 17% | 2.62% | 18.56% | -9.95% |
| FETUSDT | 1h | default | 62 | 38.9% | 42% | -0.65% | 3.77% | -4.11% |
| FETUSDT | 1h | tuned | 50 | 43.8% | 36% | -0.46% | 3.79% | -4.22% |
| FETUSDT | 4h | default | 28 ⚠ | 43.5% | 18% | -2.48% | 7.43% | -9.52% |
| FETUSDT | 4h | tuned | 23 ⚠ | 33.3% | 35% | -3.07% | 8.00% | -10.32% |
| FETUSDT | 1D | default | 12 ⚠ | 25.0% | 0% | -7.43% | 9.63% | -19.16% |
| FETUSDT | 1D | tuned | 12 ⚠ | 25.0% | 0% | -9.02% | 9.73% | -21.07% |
| PEPEUSDT | 1h | default | 58 | 55.2% | 50% | 0.27% | 3.50% | -3.08% |
| PEPEUSDT | 1h | tuned | 55 | 55.6% | 51% | 0.36% | 3.63% | -2.76% |
| PEPEUSDT | 4h | default | 31 | 57.1% | 32% | 0.77% | 10.55% | -6.37% |
| PEPEUSDT | 4h | tuned | 26 ⚠ | 45.0% | 23% | -0.44% | 9.75% | -7.07% |
| PEPEUSDT | 1D | default | 5 ⚠ | 75.0% | 20% | 4.97% | 16.04% | -5.76% |
| PEPEUSDT | 1D | tuned | 5 ⚠ | 75.0% | 20% | 1.81% | 17.27% | -5.86% |
| LTCUSDT | 1h | default | 42 | 37.5% | 62% | 0.01% | 2.16% | -2.16% |
| LTCUSDT | 1h | tuned | 43 | 50.0% | 58% | 0.07% | 2.16% | -2.09% |
| LTCUSDT | 4h | default | 37 | 31.0% | 22% | -1.94% | 4.56% | -6.77% |
| LTCUSDT | 4h | tuned | 28 ⚠ | 35.0% | 29% | -2.07% | 4.18% | -7.18% |
| LTCUSDT | 1D | default | 16 ⚠ | 42.9% | 13% | -1.92% | 7.27% | -8.09% |
| LTCUSDT | 1D | tuned | 15 ⚠ | 50.0% | 20% | -0.59% | 8.14% | -7.40% |
| TONUSDT | 1h | default | 11 ⚠ | 33.3% | 45% | -0.79% | 5.02% | -5.36% |
| TONUSDT | 1h | tuned | 10 ⚠ | 28.6% | 30% | -1.60% | 4.25% | -5.73% |
| TONUSDT | 4h | default | 10 ⚠ | 42.9% | 30% | 0.49% | 10.96% | -5.15% |
| TONUSDT | 4h | tuned | 10 ⚠ | 71.4% | 30% | 2.55% | 10.71% | -2.74% |
| TONUSDT | 1D | default | 2 ⚠ | 0.0% | 50% | -6.61% | 2.48% | -10.28% |
| TONUSDT | 1D | tuned | 2 ⚠ | 0.0% | 50% | -6.61% | 2.48% | -10.28% |
| APTUSDT | 1h | default | 65 | 41.5% | 37% | -0.53% | 3.13% | -3.52% |
| APTUSDT | 1h | tuned | 55 | 41.4% | 47% | -0.67% | 3.16% | -3.41% |
| APTUSDT | 4h | default | 31 | 64.0% | 19% | -0.38% | 8.55% | -8.66% |
| APTUSDT | 4h | tuned | 20 ⚠ | 56.3% | 20% | -2.20% | 7.89% | -9.73% |
| APTUSDT | 1D | default | 7 ⚠ | 57.1% | 0% | 2.46% | 14.60% | -12.49% |
| APTUSDT | 1D | tuned | 7 ⚠ | 57.1% | 0% | 1.24% | 14.07% | -12.78% |
| UNIUSDT | 1h | default | 65 | 36.4% | 32% | -0.30% | 3.90% | -3.74% |
| UNIUSDT | 1h | tuned | 58 | 37.5% | 31% | -0.27% | 3.87% | -3.99% |
| UNIUSDT | 4h | default | 26 ⚠ | 43.8% | 38% | -2.35% | 5.09% | -10.28% |
| UNIUSDT | 4h | tuned | 18 ⚠ | 46.2% | 28% | 0.28% | 6.26% | -8.98% |
| UNIUSDT | 1D | default | 7 ⚠ | 40.0% | 29% | -2.92% | 8.82% | -11.82% |
| UNIUSDT | 1D | tuned | 7 ⚠ | 50.0% | 43% | -1.41% | 8.95% | -10.99% |
| TRXUSDT | 1h | default | 43 | 50.0% | 95% | 0.11% | 0.80% | -0.69% |
| TRXUSDT | 1h | tuned | 53 | 50.0% | 96% | 0.08% | 0.72% | -0.65% |
| TRXUSDT | 4h | default | 23 ⚠ | 28.6% | 70% | -0.44% | 1.30% | -2.05% |
| TRXUSDT | 4h | tuned | 23 ⚠ | 25.0% | 65% | -0.49% | 1.33% | -2.03% |
| TRXUSDT | 1D | default | 3 ⚠ | 50.0% | 33% | 0.04% | 2.42% | -3.27% |
| TRXUSDT | 1D | tuned | 2 ⚠ | 50.0% | 0% | 0.14% | 2.08% | -4.21% |
| SHIBUSDT | 1h | default | 52 | 52.6% | 63% | 0.05% | 2.94% | -2.22% |
| SHIBUSDT | 1h | tuned | 47 | 66.7% | 62% | 0.42% | 3.18% | -2.04% |
| SHIBUSDT | 4h | default | 27 ⚠ | 35.0% | 26% | -1.99% | 6.12% | -5.82% |
| SHIBUSDT | 4h | tuned | 22 ⚠ | 41.2% | 23% | -2.34% | 8.06% | -6.32% |
| SHIBUSDT | 1D | default | 13 ⚠ | 58.3% | 8% | 0.91% | 9.82% | -8.76% |
| SHIBUSDT | 1D | tuned | 12 ⚠ | 63.6% | 8% | 1.64% | 10.34% | -7.83% |

## RSI divergence (out-of-sample)

| TF | Type | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | 968 | 46.1% | 44% | -0.03% | 3.08% | -3.48% |
| 1h | Hidden Bullish | 965 | 47.2% | 49% | 0.16% | 3.53% | -3.26% |
| 1h | Regular Bearish | 851 | 56.8% | 42% | 0.01% | 3.36% | -3.63% |
| 1h | Hidden Bearish | 1065 | 55.8% | 51% | 0.22% | 3.41% | -2.99% |
| 4h | Regular Bullish | 555 | 35.2% | 24% | -1.54% | 6.34% | -8.48% |
| 4h | Hidden Bullish | 454 | 35.7% | 31% | -0.89% | 6.03% | -6.49% |
| 4h | Regular Bearish | 408 | 54.5% | 29% | 0.05% | 6.19% | -6.76% |
| 4h | Hidden Bearish | 663 | 65.6% | 28% | 1.88% | 7.77% | -5.37% |
| 1D | Regular Bullish | 142 | 32.2% | 15% | -3.55% | 9.28% | -11.57% |
| 1D | Hidden Bullish | 122 | 33.0% | 20% | -4.48% | 8.22% | -11.45% |
| 1D | Regular Bearish | 85 | 57.1% | 18% | -0.45% | 9.94% | -10.50% |
| 1D | Hidden Bearish | 152 | 64.9% | 12% | 2.98% | 13.19% | -10.48% |

### By symbol × timeframe, all divergence types

| Symbol | TF | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | 152 | 49.0% | 68% | 0.03% | 1.87% | -1.79% |
| BTCUSDT | 4h | 106 | 55.0% | 43% | -0.08% | 4.04% | -3.97% |
| BTCUSDT | 1D | 23 ⚠ | 46.7% | 35% | -0.45% | 5.62% | -4.98% |
| ETHUSDT | 1h | 167 | 53.0% | 60% | 0.09% | 2.39% | -2.33% |
| ETHUSDT | 4h | 102 | 43.9% | 35% | -1.04% | 4.52% | -6.15% |
| ETHUSDT | 1D | 26 ⚠ | 45.0% | 23% | -2.40% | 6.73% | -8.78% |
| SOLUSDT | 1h | 151 | 51.4% | 54% | -0.15% | 2.66% | -2.66% |
| SOLUSDT | 4h | 92 | 51.5% | 28% | 0.46% | 5.50% | -4.79% |
| SOLUSDT | 1D | 24 ⚠ | 36.8% | 21% | -3.23% | 8.47% | -11.89% |
| XRPUSDT | 1h | 146 | 41.4% | 52% | -0.50% | 2.35% | -2.97% |
| XRPUSDT | 4h | 79 | 53.2% | 41% | 0.22% | 5.51% | -4.65% |
| XRPUSDT | 1D | 26 ⚠ | 62.5% | 8% | -0.52% | 13.63% | -11.89% |
| BNBUSDT | 1h | 136 | 41.7% | 74% | -0.07% | 1.78% | -1.82% |
| BNBUSDT | 4h | 66 | 51.2% | 35% | 0.23% | 4.27% | -4.69% |
| BNBUSDT | 1D | 23 ⚠ | 46.7% | 35% | -0.07% | 6.42% | -5.37% |
| DOGEUSDT | 1h | 154 | 51.5% | 56% | 0.16% | 2.53% | -2.61% |
| DOGEUSDT | 4h | 84 | 49.3% | 18% | -0.11% | 5.76% | -6.58% |
| DOGEUSDT | 1D | 28 ⚠ | 65.0% | 29% | 0.20% | 10.88% | -8.64% |
| ADAUSDT | 1h | 157 | 45.2% | 41% | -0.41% | 3.09% | -3.48% |
| ADAUSDT | 4h | 84 | 42.4% | 21% | -0.65% | 6.55% | -7.00% |
| ADAUSDT | 1D | 18 ⚠ | 41.2% | 6% | -0.54% | 13.99% | -10.75% |
| AVAXUSDT | 1h | 161 | 55.7% | 45% | 0.13% | 3.31% | -3.21% |
| AVAXUSDT | 4h | 91 | 55.0% | 34% | 0.07% | 6.72% | -6.44% |
| AVAXUSDT | 1D | 22 ⚠ | 35.0% | 9% | -4.43% | 8.30% | -13.68% |
| LINKUSDT | 1h | 149 | 63.9% | 52% | 0.51% | 3.01% | -2.65% |
| LINKUSDT | 4h | 88 | 47.1% | 23% | 0.26% | 5.75% | -6.03% |
| LINKUSDT | 1D | 24 ⚠ | 43.5% | 4% | -1.28% | 11.52% | -12.69% |
| SUIUSDT | 1h | 168 | 51.0% | 43% | 0.05% | 3.65% | -3.85% |
| SUIUSDT | 4h | 83 | 46.3% | 19% | 0.54% | 7.47% | -6.64% |
| SUIUSDT | 1D | 10 ⚠ | 40.0% | 0% | -1.18% | 10.58% | -9.83% |
| DOTUSDT | 1h | 159 | 52.3% | 46% | 0.39% | 3.28% | -2.75% |
| DOTUSDT | 4h | 96 | 50.0% | 23% | 0.62% | 6.89% | -7.13% |
| DOTUSDT | 1D | 20 ⚠ | 47.1% | 15% | 0.09% | 12.72% | -9.03% |
| NEARUSDT | 1h | 175 | 50.0% | 28% | 0.36% | 4.99% | -4.84% |
| NEARUSDT | 4h | 102 | 47.4% | 24% | -0.09% | 9.21% | -9.71% |
| NEARUSDT | 1D | 20 ⚠ | 61.1% | 10% | 2.76% | 13.85% | -12.15% |
| INJUSDT | 1h | 190 | 44.0% | 29% | -0.17% | 4.33% | -4.64% |
| INJUSDT | 4h | 83 | 45.6% | 18% | -0.79% | 8.99% | -8.91% |
| INJUSDT | 1D | 20 ⚠ | 55.6% | 10% | 2.72% | 15.17% | -10.02% |
| OPUSDT | 1h | 178 | 55.6% | 44% | 0.18% | 3.90% | -3.89% |
| OPUSDT | 4h | 93 | 39.0% | 17% | -1.00% | 7.43% | -9.35% |
| OPUSDT | 1D | 22 ⚠ | 33.3% | 18% | -5.44% | 9.01% | -16.15% |
| ARBUSDT | 1h | 158 | 53.2% | 41% | 0.55% | 4.65% | -4.12% |
| ARBUSDT | 4h | 91 | 51.3% | 14% | -0.09% | 9.73% | -8.78% |
| ARBUSDT | 1D | 13 ⚠ | 41.7% | 8% | -2.76% | 8.82% | -13.03% |
| PENDLEUSDT | 1h | 168 | 53.4% | 30% | 0.23% | 4.04% | -3.97% |
| PENDLEUSDT | 4h | 71 | 56.9% | 18% | 0.07% | 8.35% | -7.74% |
| PENDLEUSDT | 1D | 15 ⚠ | 53.3% | 0% | -1.17% | 13.46% | -13.52% |
| WIFUSDT | 1h | 165 | 55.7% | 41% | 0.56% | 4.12% | -3.79% |
| WIFUSDT | 4h | 60 | 47.7% | 27% | -0.34% | 7.35% | -7.91% |
| WIFUSDT | 1D | 13 ⚠ | 38.5% | 0% | -1.84% | 12.74% | -10.52% |
| FETUSDT | 1h | 168 | 48.0% | 40% | -0.09% | 4.12% | -4.20% |
| FETUSDT | 4h | 80 | 53.8% | 19% | 2.22% | 10.65% | -6.95% |
| FETUSDT | 1D | 20 ⚠ | 38.9% | 10% | -3.47% | 12.33% | -20.77% |
| PEPEUSDT | 1h | 164 | 54.8% | 37% | 0.25% | 4.03% | -3.88% |
| PEPEUSDT | 4h | 77 | 49.1% | 29% | 0.69% | 8.28% | -8.16% |
| PEPEUSDT | 1D | 13 ⚠ | 63.6% | 15% | 1.56% | 13.36% | -11.67% |
| LTCUSDT | 1h | 166 | 50.0% | 65% | 0.00% | 2.36% | -2.36% |
| LTCUSDT | 4h | 81 | 47.1% | 37% | -0.18% | 4.96% | -5.53% |
| LTCUSDT | 1D | 25 ⚠ | 19.0% | 16% | -5.76% | 7.26% | -12.79% |
| TONUSDT | 1h | 31 | 40.9% | 29% | -0.33% | 4.44% | -5.27% |
| TONUSDT | 4h | 22 ⚠ | 46.2% | 41% | -1.05% | 6.58% | -6.02% |
| TONUSDT | 1D | 5 ⚠ | 66.7% | 40% | 7.64% | 15.95% | -12.22% |
| APTUSDT | 1h | 159 | 51.0% | 36% | -0.16% | 3.66% | -3.81% |
| APTUSDT | 4h | 77 | 49.2% | 18% | -1.46% | 6.87% | -9.16% |
| APTUSDT | 1D | 14 ⚠ | 46.2% | 7% | -3.41% | 8.60% | -11.13% |
| UNIUSDT | 1h | 165 | 54.9% | 38% | 0.28% | 4.37% | -3.97% |
| UNIUSDT | 4h | 98 | 44.0% | 23% | -0.07% | 8.98% | -8.53% |
| UNIUSDT | 1D | 25 ⚠ | 52.0% | 0% | -1.07% | 12.86% | -13.63% |
| TRXUSDT | 1h | 97 | 43.8% | 84% | -0.18% | 0.87% | -1.08% |
| TRXUSDT | 4h | 94 | 45.2% | 67% | -0.08% | 1.92% | -1.98% |
| TRXUSDT | 1D | 27 ⚠ | 52.9% | 37% | -0.27% | 5.81% | -5.27% |
| SHIBUSDT | 1h | 165 | 56.6% | 54% | 0.15% | 2.83% | -2.75% |
| SHIBUSDT | 4h | 80 | 52.5% | 26% | 1.28% | 5.90% | -5.04% |
| SHIBUSDT | 1D | 25 ⚠ | 55.0% | 20% | -0.13% | 9.74% | -10.00% |

## Appendix: full period, live defaults, by pattern × timeframe × symbol

Covers all bars (in-sample + out-of-sample), so nothing here was tuned. Use it for sample sizes, not as an out-of-sample result.

| TF | Pattern | Symbol | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bull Flag | ETHUSDT | 8 ⚠ | 100.0% | 50% | 4.12% | 8.00% | -0.89% |
| 1h | Bull Flag | SOLUSDT | 6 ⚠ | 66.7% | 50% | 0.82% | 3.02% | -2.48% |
| 1h | Bull Flag | XRPUSDT | 6 ⚠ | 50.0% | 67% | -0.79% | 3.16% | -3.38% |
| 1h | Bull Flag | BNBUSDT | 4 ⚠ | 25.0% | 0% | -1.27% | 2.64% | -3.77% |
| 1h | Bull Flag | DOGEUSDT | 7 ⚠ | 60.0% | 29% | 1.20% | 4.51% | -3.16% |
| 1h | Bull Flag | ADAUSDT | 12 ⚠ | 62.5% | 33% | 1.50% | 4.25% | -2.52% |
| 1h | Bull Flag | AVAXUSDT | 16 ⚠ | 50.0% | 38% | -0.52% | 2.88% | -3.67% |
| 1h | Bull Flag | LINKUSDT | 12 ⚠ | 50.0% | 50% | 0.77% | 4.46% | -3.22% |
| 1h | Bull Flag | SUIUSDT | 10 ⚠ | 71.4% | 30% | 3.47% | 8.30% | -2.84% |
| 1h | Bull Flag | DOTUSDT | 11 ⚠ | 42.9% | 36% | -0.45% | 3.94% | -3.75% |
| 1h | Bull Flag | NEARUSDT | 12 ⚠ | 55.6% | 25% | 2.84% | 5.64% | -3.31% |
| 1h | Bull Flag | INJUSDT | 10 ⚠ | 37.5% | 20% | -0.95% | 3.55% | -5.04% |
| 1h | Bull Flag | OPUSDT | 12 ⚠ | 28.6% | 42% | -0.83% | 3.75% | -3.36% |
| 1h | Bull Flag | ARBUSDT | 13 ⚠ | 61.5% | 0% | 1.73% | 6.39% | -3.88% |
| 1h | Bull Flag | PENDLEUSDT | 22 ⚠ | 50.0% | 36% | 1.01% | 4.94% | -3.78% |
| 1h | Bull Flag | WIFUSDT | 10 ⚠ | 33.3% | 10% | -1.46% | 3.48% | -5.72% |
| 1h | Bull Flag | FETUSDT | 21 ⚠ | 50.0% | 33% | -0.20% | 4.08% | -3.93% |
| 1h | Bull Flag | PEPEUSDT | 19 ⚠ | 50.0% | 47% | 0.46% | 5.90% | -5.10% |
| 1h | Bull Flag | LTCUSDT | 5 ⚠ | 40.0% | 0% | -4.26% | 3.40% | -7.40% |
| 1h | Bull Flag | TONUSDT | 6 ⚠ | 0.0% | 50% | -3.19% | 4.28% | -4.99% |
| 1h | Bull Flag | APTUSDT | 6 ⚠ | 60.0% | 17% | 0.84% | 4.00% | -3.80% |
| 1h | Bull Flag | UNIUSDT | 15 ⚠ | 70.0% | 33% | 4.32% | 7.99% | -2.24% |
| 1h | Bull Flag | TRXUSDT | 1 ⚠ | 100.0% | 0% | 3.78% | 5.48% | -0.53% |
| 1h | Bull Flag | SHIBUSDT | 9 ⚠ | 50.0% | 56% | 0.33% | 3.03% | -2.84% |
| 1h | Bear Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bear Flag | ETHUSDT | 6 ⚠ | 50.0% | 67% | 0.37% | 3.08% | -1.95% |
| 1h | Bear Flag | SOLUSDT | 7 ⚠ | 60.0% | 29% | -0.22% | 3.31% | -4.29% |
| 1h | Bear Flag | XRPUSDT | 6 ⚠ | 100.0% | 67% | 1.92% | 4.22% | -2.27% |
| 1h | Bear Flag | BNBUSDT | 2 ⚠ | – | 100% | 0.84% | 2.36% | -4.63% |
| 1h | Bear Flag | DOGEUSDT | 11 ⚠ | 60.0% | 55% | 0.11% | 3.29% | -4.46% |
| 1h | Bear Flag | ADAUSDT | 12 ⚠ | 66.7% | 50% | -0.14% | 3.17% | -4.30% |
| 1h | Bear Flag | AVAXUSDT | 8 ⚠ | 33.3% | 63% | -0.05% | 3.84% | -2.90% |
| 1h | Bear Flag | LINKUSDT | 16 ⚠ | 66.7% | 44% | 0.97% | 3.73% | -3.04% |
| 1h | Bear Flag | SUIUSDT | 15 ⚠ | 33.3% | 40% | -2.03% | 3.21% | -6.19% |
| 1h | Bear Flag | DOTUSDT | 12 ⚠ | 44.4% | 25% | -0.58% | 3.19% | -3.73% |
| 1h | Bear Flag | NEARUSDT | 10 ⚠ | 40.0% | 50% | 0.51% | 3.73% | -3.74% |
| 1h | Bear Flag | INJUSDT | 17 ⚠ | 55.6% | 47% | -0.62% | 3.70% | -3.90% |
| 1h | Bear Flag | OPUSDT | 12 ⚠ | 30.0% | 17% | -1.99% | 2.88% | -6.26% |
| 1h | Bear Flag | ARBUSDT | 15 ⚠ | 30.0% | 33% | -0.78% | 4.43% | -5.12% |
| 1h | Bear Flag | PENDLEUSDT | 16 ⚠ | 50.0% | 25% | -0.97% | 4.08% | -6.21% |
| 1h | Bear Flag | WIFUSDT | 22 ⚠ | 29.4% | 23% | -1.92% | 4.09% | -6.66% |
| 1h | Bear Flag | FETUSDT | 13 ⚠ | 42.9% | 46% | -0.99% | 4.06% | -5.19% |
| 1h | Bear Flag | PEPEUSDT | 10 ⚠ | 71.4% | 30% | 1.20% | 5.72% | -3.77% |
| 1h | Bear Flag | LTCUSDT | 10 ⚠ | 50.0% | 40% | -0.68% | 2.52% | -3.51% |
| 1h | Bear Flag | TONUSDT | 5 ⚠ | 66.7% | 40% | 0.16% | 3.65% | -2.06% |
| 1h | Bear Flag | APTUSDT | 13 ⚠ | 50.0% | 54% | 0.22% | 4.09% | -4.69% |
| 1h | Bear Flag | UNIUSDT | 7 ⚠ | 40.0% | 29% | 0.10% | 3.02% | -2.75% |
| 1h | Bear Flag | TRXUSDT | 1 ⚠ | 0.0% | 0% | -2.82% | 1.37% | -3.74% |
| 1h | Bear Flag | SHIBUSDT | 6 ⚠ | 0.0% | 50% | -2.07% | 0.99% | -4.08% |
| 1h | Rising Wedge | BTCUSDT | 71 | 53.3% | 79% | 0.03% | 1.62% | -1.63% |
| 1h | Rising Wedge | ETHUSDT | 78 | 45.7% | 55% | -0.35% | 2.10% | -2.86% |
| 1h | Rising Wedge | SOLUSDT | 115 | 58.3% | 48% | 0.33% | 2.76% | -2.67% |
| 1h | Rising Wedge | XRPUSDT | 68 | 59.4% | 53% | 0.34% | 2.92% | -2.26% |
| 1h | Rising Wedge | BNBUSDT | 99 | 52.9% | 66% | 0.19% | 2.06% | -1.63% |
| 1h | Rising Wedge | DOGEUSDT | 88 | 47.9% | 45% | 0.08% | 3.96% | -3.49% |
| 1h | Rising Wedge | ADAUSDT | 74 | 50.0% | 43% | -0.53% | 2.69% | -3.47% |
| 1h | Rising Wedge | AVAXUSDT | 76 | 58.5% | 46% | 0.40% | 3.53% | -2.96% |
| 1h | Rising Wedge | LINKUSDT | 89 | 36.7% | 45% | -0.59% | 2.73% | -3.11% |
| 1h | Rising Wedge | SUIUSDT | 82 | 50.0% | 49% | 0.37% | 4.03% | -3.50% |
| 1h | Rising Wedge | DOTUSDT | 77 | 50.0% | 40% | 0.05% | 3.26% | -3.36% |
| 1h | Rising Wedge | NEARUSDT | 77 | 44.9% | 36% | -0.56% | 4.23% | -4.60% |
| 1h | Rising Wedge | INJUSDT | 66 | 48.9% | 32% | -0.46% | 3.68% | -4.41% |
| 1h | Rising Wedge | OPUSDT | 78 | 55.8% | 33% | 0.25% | 4.21% | -3.56% |
| 1h | Rising Wedge | ARBUSDT | 80 | 37.0% | 33% | -1.00% | 3.41% | -4.42% |
| 1h | Rising Wedge | PENDLEUSDT | 72 | 60.9% | 36% | 0.77% | 5.12% | -3.69% |
| 1h | Rising Wedge | WIFUSDT | 66 | 57.5% | 39% | 0.28% | 4.63% | -4.42% |
| 1h | Rising Wedge | FETUSDT | 73 | 46.2% | 29% | -0.44% | 3.95% | -4.42% |
| 1h | Rising Wedge | PEPEUSDT | 81 | 43.1% | 37% | -0.81% | 4.21% | -4.89% |
| 1h | Rising Wedge | LTCUSDT | 89 | 55.0% | 55% | -0.15% | 2.30% | -2.44% |
| 1h | Rising Wedge | TONUSDT | 38 | 57.1% | 45% | 0.94% | 3.71% | -3.09% |
| 1h | Rising Wedge | APTUSDT | 96 | 52.8% | 45% | -0.10% | 3.12% | -3.32% |
| 1h | Rising Wedge | UNIUSDT | 86 | 46.2% | 40% | -0.11% | 3.66% | -3.59% |
| 1h | Rising Wedge | TRXUSDT | 70 | 44.4% | 87% | 0.06% | 1.17% | -1.13% |
| 1h | Rising Wedge | SHIBUSDT | 91 | 38.5% | 57% | -0.37% | 2.77% | -2.87% |
| 1h | Falling Wedge | BTCUSDT | 79 | 53.6% | 65% | 0.07% | 2.08% | -1.82% |
| 1h | Falling Wedge | ETHUSDT | 75 | 47.1% | 55% | -0.22% | 3.21% | -3.24% |
| 1h | Falling Wedge | SOLUSDT | 95 | 37.5% | 58% | -0.36% | 2.72% | -3.07% |
| 1h | Falling Wedge | XRPUSDT | 99 | 51.4% | 65% | 0.03% | 2.68% | -2.48% |
| 1h | Falling Wedge | BNBUSDT | 65 | 70.6% | 74% | 0.81% | 2.30% | -1.48% |
| 1h | Falling Wedge | DOGEUSDT | 85 | 39.0% | 52% | -0.61% | 2.79% | -3.65% |
| 1h | Falling Wedge | ADAUSDT | 79 | 46.2% | 34% | -0.29% | 3.88% | -3.42% |
| 1h | Falling Wedge | AVAXUSDT | 85 | 45.5% | 35% | -0.63% | 3.03% | -4.61% |
| 1h | Falling Wedge | LINKUSDT | 86 | 45.0% | 53% | -0.19% | 3.18% | -2.90% |
| 1h | Falling Wedge | SUIUSDT | 89 | 53.7% | 39% | 0.25% | 3.82% | -3.48% |
| 1h | Falling Wedge | DOTUSDT | 94 | 44.2% | 45% | -0.41% | 2.95% | -3.40% |
| 1h | Falling Wedge | NEARUSDT | 102 | 56.3% | 37% | 0.30% | 4.51% | -4.26% |
| 1h | Falling Wedge | INJUSDT | 95 | 47.8% | 29% | -0.04% | 4.71% | -4.45% |
| 1h | Falling Wedge | OPUSDT | 77 | 52.6% | 26% | 0.51% | 4.48% | -4.01% |
| 1h | Falling Wedge | ARBUSDT | 89 | 46.2% | 42% | 0.75% | 5.16% | -3.86% |
| 1h | Falling Wedge | PENDLEUSDT | 88 | 49.1% | 35% | -0.59% | 3.83% | -4.04% |
| 1h | Falling Wedge | WIFUSDT | 86 | 35.7% | 35% | -1.37% | 4.27% | -5.90% |
| 1h | Falling Wedge | FETUSDT | 98 | 47.5% | 38% | -0.20% | 4.85% | -4.34% |
| 1h | Falling Wedge | PEPEUSDT | 99 | 46.0% | 36% | -0.73% | 3.69% | -4.64% |
| 1h | Falling Wedge | LTCUSDT | 59 | 61.5% | 56% | 0.51% | 3.02% | -2.36% |
| 1h | Falling Wedge | TONUSDT | 68 | 50.0% | 62% | -0.33% | 2.66% | -3.02% |
| 1h | Falling Wedge | APTUSDT | 102 | 47.0% | 35% | 0.04% | 3.85% | -3.63% |
| 1h | Falling Wedge | UNIUSDT | 87 | 38.9% | 38% | -0.63% | 3.50% | -4.04% |
| 1h | Falling Wedge | TRXUSDT | 69 | 60.0% | 78% | 0.23% | 1.42% | -1.34% |
| 1h | Falling Wedge | SHIBUSDT | 81 | 57.1% | 57% | 0.02% | 2.97% | -2.48% |
| 4h | Bull Flag | BTCUSDT | 4 ⚠ | 0.0% | 50% | -2.00% | 2.32% | -3.19% |
| 4h | Bull Flag | ETHUSDT | 10 ⚠ | 60.0% | 50% | -0.94% | 4.47% | -4.98% |
| 4h | Bull Flag | SOLUSDT | 10 ⚠ | 33.3% | 70% | -0.05% | 5.77% | -4.54% |
| 4h | Bull Flag | XRPUSDT | 14 ⚠ | 33.3% | 14% | 0.13% | 5.14% | -5.76% |
| 4h | Bull Flag | BNBUSDT | 7 ⚠ | 42.9% | 0% | -1.48% | 6.27% | -5.98% |
| 4h | Bull Flag | DOGEUSDT | 10 ⚠ | 50.0% | 60% | 0.22% | 5.77% | -4.90% |
| 4h | Bull Flag | ADAUSDT | 9 ⚠ | 37.5% | 11% | -1.41% | 6.47% | -7.54% |
| 4h | Bull Flag | AVAXUSDT | 14 ⚠ | 33.3% | 14% | -1.14% | 6.74% | -9.21% |
| 4h | Bull Flag | LINKUSDT | 10 ⚠ | 37.5% | 20% | 0.55% | 8.13% | -6.39% |
| 4h | Bull Flag | SUIUSDT | 6 ⚠ | 25.0% | 33% | -2.45% | 6.35% | -9.26% |
| 4h | Bull Flag | DOTUSDT | 11 ⚠ | 66.7% | 45% | 2.16% | 6.63% | -5.83% |
| 4h | Bull Flag | NEARUSDT | 10 ⚠ | 44.4% | 10% | -0.53% | 6.78% | -6.87% |
| 4h | Bull Flag | INJUSDT | 21 ⚠ | 25.0% | 24% | -2.87% | 7.75% | -10.35% |
| 4h | Bull Flag | OPUSDT | 11 ⚠ | 37.5% | 27% | -0.52% | 11.82% | -9.17% |
| 4h | Bull Flag | ARBUSDT | 8 ⚠ | 60.0% | 38% | 3.04% | 10.72% | -6.86% |
| 4h | Bull Flag | PENDLEUSDT | 17 ⚠ | 28.6% | 18% | -2.21% | 8.46% | -10.37% |
| 4h | Bull Flag | WIFUSDT | 8 ⚠ | 62.5% | 0% | 6.02% | 13.03% | -5.83% |
| 4h | Bull Flag | FETUSDT | 6 ⚠ | 50.0% | 33% | 5.29% | 20.34% | -7.74% |
| 4h | Bull Flag | PEPEUSDT | 10 ⚠ | 22.2% | 10% | -10.00% | 10.81% | -16.83% |
| 4h | Bull Flag | LTCUSDT | 16 ⚠ | 15.4% | 19% | -3.57% | 4.07% | -8.63% |
| 4h | Bull Flag | TONUSDT | 9 ⚠ | 25.0% | 56% | -2.21% | 4.12% | -6.42% |
| 4h | Bull Flag | APTUSDT | 12 ⚠ | 80.0% | 17% | 4.00% | 9.72% | -6.98% |
| 4h | Bull Flag | UNIUSDT | 18 ⚠ | 46.2% | 28% | -1.51% | 7.36% | -6.66% |
| 4h | Bull Flag | TRXUSDT | 2 ⚠ | – | 100% | -0.90% | 6.19% | -2.47% |
| 4h | Bull Flag | SHIBUSDT | 11 ⚠ | 12.5% | 27% | -2.79% | 5.05% | -8.27% |
| 4h | Bear Flag | BTCUSDT | 3 ⚠ | 100.0% | 33% | 4.77% | 7.58% | -1.36% |
| 4h | Bear Flag | ETHUSDT | 12 ⚠ | 55.6% | 25% | 2.03% | 5.48% | -4.42% |
| 4h | Bear Flag | SOLUSDT | 11 ⚠ | 45.5% | 0% | -1.28% | 7.52% | -7.26% |
| 4h | Bear Flag | XRPUSDT | 9 ⚠ | 60.0% | 44% | -1.35% | 7.47% | -6.32% |
| 4h | Bear Flag | BNBUSDT | 4 ⚠ | 100.0% | 50% | 4.60% | 7.43% | -1.93% |
| 4h | Bear Flag | DOGEUSDT | 8 ⚠ | 20.0% | 38% | -1.44% | 5.91% | -5.05% |
| 4h | Bear Flag | ADAUSDT | 11 ⚠ | 75.0% | 27% | 1.86% | 5.94% | -4.66% |
| 4h | Bear Flag | AVAXUSDT | 12 ⚠ | 33.3% | 25% | -2.11% | 6.72% | -7.80% |
| 4h | Bear Flag | LINKUSDT | 6 ⚠ | 75.0% | 33% | 0.85% | 6.53% | -4.69% |
| 4h | Bear Flag | SUIUSDT | 11 ⚠ | 70.0% | 9% | -1.88% | 7.27% | -8.62% |
| 4h | Bear Flag | DOTUSDT | 9 ⚠ | 57.1% | 22% | 0.09% | 6.58% | -6.12% |
| 4h | Bear Flag | NEARUSDT | 19 ⚠ | 35.3% | 11% | -5.18% | 6.26% | -11.84% |
| 4h | Bear Flag | INJUSDT | 13 ⚠ | 55.6% | 31% | -1.37% | 7.58% | -9.92% |
| 4h | Bear Flag | OPUSDT | 12 ⚠ | 22.2% | 25% | -3.60% | 7.77% | -8.22% |
| 4h | Bear Flag | ARBUSDT | 10 ⚠ | 37.5% | 20% | -3.07% | 7.73% | -9.40% |
| 4h | Bear Flag | PENDLEUSDT | 12 ⚠ | 62.5% | 33% | 1.31% | 10.26% | -8.05% |
| 4h | Bear Flag | WIFUSDT | 11 ⚠ | 36.4% | 0% | -10.25% | 12.89% | -22.96% |
| 4h | Bear Flag | FETUSDT | 16 ⚠ | 53.3% | 6% | 0.91% | 8.35% | -7.13% |
| 4h | Bear Flag | PEPEUSDT | 11 ⚠ | 62.5% | 27% | 2.23% | 11.25% | -4.43% |
| 4h | Bear Flag | LTCUSDT | 15 ⚠ | 36.4% | 27% | -2.12% | 5.18% | -6.56% |
| 4h | Bear Flag | TONUSDT | 4 ⚠ | 0.0% | 25% | -3.18% | 5.86% | -8.37% |
| 4h | Bear Flag | APTUSDT | 8 ⚠ | 66.7% | 25% | -1.74% | 4.65% | -8.39% |
| 4h | Bear Flag | UNIUSDT | 18 ⚠ | 50.0% | 11% | -1.34% | 7.02% | -8.60% |
| 4h | Bear Flag | TRXUSDT | 1 ⚠ | 0.0% | 0% | -3.79% | 2.48% | -5.51% |
| 4h | Bear Flag | SHIBUSDT | 10 ⚠ | 57.1% | 30% | -0.02% | 5.38% | -5.01% |
| 4h | Rising Wedge | BTCUSDT | 38 | 47.8% | 39% | -0.21% | 3.83% | -3.64% |
| 4h | Rising Wedge | ETHUSDT | 44 | 51.5% | 25% | -0.42% | 4.57% | -4.40% |
| 4h | Rising Wedge | SOLUSDT | 28 ⚠ | 45.5% | 21% | -0.53% | 6.82% | -6.23% |
| 4h | Rising Wedge | XRPUSDT | 25 ⚠ | 52.9% | 32% | 0.23% | 5.16% | -4.95% |
| 4h | Rising Wedge | BNBUSDT | 41 | 40.0% | 39% | -1.26% | 3.47% | -4.88% |
| 4h | Rising Wedge | DOGEUSDT | 23 ⚠ | 47.1% | 26% | 0.09% | 8.12% | -8.03% |
| 4h | Rising Wedge | ADAUSDT | 41 | 61.3% | 24% | 2.09% | 8.85% | -5.66% |
| 4h | Rising Wedge | AVAXUSDT | 29 ⚠ | 45.8% | 17% | -0.71% | 7.70% | -7.06% |
| 4h | Rising Wedge | LINKUSDT | 38 | 50.0% | 32% | 0.63% | 8.31% | -5.95% |
| 4h | Rising Wedge | SUIUSDT | 36 | 40.0% | 17% | -0.30% | 9.49% | -9.75% |
| 4h | Rising Wedge | DOTUSDT | 33 | 40.7% | 18% | 0.11% | 6.99% | -6.43% |
| 4h | Rising Wedge | NEARUSDT | 37 | 54.5% | 11% | -0.39% | 9.30% | -8.83% |
| 4h | Rising Wedge | INJUSDT | 37 | 56.3% | 14% | -0.47% | 9.14% | -9.10% |
| 4h | Rising Wedge | OPUSDT | 27 ⚠ | 45.8% | 11% | -0.48% | 7.09% | -9.25% |
| 4h | Rising Wedge | ARBUSDT | 25 ⚠ | 47.6% | 16% | -2.14% | 7.36% | -8.67% |
| 4h | Rising Wedge | PENDLEUSDT | 31 | 48.1% | 13% | -0.47% | 9.26% | -11.09% |
| 4h | Rising Wedge | WIFUSDT | 18 ⚠ | 60.0% | 17% | 3.40% | 14.98% | -10.79% |
| 4h | Rising Wedge | FETUSDT | 14 ⚠ | 16.7% | 14% | -10.03% | 5.75% | -19.35% |
| 4h | Rising Wedge | PEPEUSDT | 26 ⚠ | 56.5% | 12% | 1.77% | 12.00% | -8.08% |
| 4h | Rising Wedge | LTCUSDT | 43 | 43.8% | 26% | 0.06% | 6.41% | -5.38% |
| 4h | Rising Wedge | TONUSDT | 22 ⚠ | 62.5% | 27% | 1.42% | 8.61% | -7.13% |
| 4h | Rising Wedge | APTUSDT | 34 | 70.4% | 21% | 1.84% | 8.31% | -6.61% |
| 4h | Rising Wedge | UNIUSDT | 33 | 57.1% | 36% | 0.73% | 7.66% | -5.28% |
| 4h | Rising Wedge | TRXUSDT | 44 | 47.6% | 52% | -2.01% | 2.56% | -5.88% |
| 4h | Rising Wedge | SHIBUSDT | 28 ⚠ | 44.4% | 36% | 0.39% | 6.95% | -4.96% |
| 4h | Falling Wedge | BTCUSDT | 40 | 50.0% | 30% | -0.20% | 4.18% | -3.84% |
| 4h | Falling Wedge | ETHUSDT | 38 | 42.9% | 26% | -0.82% | 4.95% | -5.70% |
| 4h | Falling Wedge | SOLUSDT | 44 | 35.5% | 30% | -1.66% | 5.44% | -6.98% |
| 4h | Falling Wedge | XRPUSDT | 41 | 37.5% | 41% | -1.18% | 4.35% | -5.88% |
| 4h | Falling Wedge | BNBUSDT | 36 | 41.7% | 33% | 0.13% | 4.56% | -4.09% |
| 4h | Falling Wedge | DOGEUSDT | 37 | 52.2% | 38% | -0.67% | 5.91% | -6.18% |
| 4h | Falling Wedge | ADAUSDT | 38 | 44.8% | 24% | -0.71% | 7.37% | -6.36% |
| 4h | Falling Wedge | AVAXUSDT | 46 | 44.4% | 22% | 0.07% | 7.40% | -6.22% |
| 4h | Falling Wedge | LINKUSDT | 43 | 34.4% | 26% | -1.01% | 5.58% | -6.29% |
| 4h | Falling Wedge | SUIUSDT | 41 | 40.7% | 34% | -1.49% | 9.66% | -7.60% |
| 4h | Falling Wedge | DOTUSDT | 44 | 65.7% | 20% | 2.12% | 10.03% | -5.80% |
| 4h | Falling Wedge | NEARUSDT | 38 | 41.2% | 11% | -0.88% | 9.01% | -9.06% |
| 4h | Falling Wedge | INJUSDT | 47 | 47.4% | 19% | -0.00% | 8.76% | -8.72% |
| 4h | Falling Wedge | OPUSDT | 47 | 41.7% | 23% | -2.68% | 7.52% | -10.41% |
| 4h | Falling Wedge | ARBUSDT | 33 | 37.9% | 12% | -4.19% | 7.61% | -11.90% |
| 4h | Falling Wedge | PENDLEUSDT | 35 | 65.5% | 17% | 3.18% | 11.34% | -7.54% |
| 4h | Falling Wedge | WIFUSDT | 29 ⚠ | 37.5% | 17% | 4.47% | 17.29% | -11.34% |
| 4h | Falling Wedge | FETUSDT | 48 | 39.5% | 21% | -1.60% | 8.10% | -9.23% |
| 4h | Falling Wedge | PEPEUSDT | 42 | 44.1% | 19% | 0.44% | 12.57% | -8.87% |
| 4h | Falling Wedge | LTCUSDT | 38 | 50.0% | 32% | 0.32% | 5.54% | -5.72% |
| 4h | Falling Wedge | TONUSDT | 28 ⚠ | 36.4% | 21% | -1.49% | 6.80% | -6.27% |
| 4h | Falling Wedge | APTUSDT | 55 | 55.6% | 18% | 0.12% | 9.51% | -7.99% |
| 4h | Falling Wedge | UNIUSDT | 44 | 52.9% | 23% | -0.06% | 6.54% | -7.62% |
| 4h | Falling Wedge | TRXUSDT | 20 ⚠ | 40.0% | 50% | -0.28% | 2.53% | -3.83% |
| 4h | Falling Wedge | SHIBUSDT | 43 | 37.1% | 19% | -1.83% | 6.99% | -7.70% |
| 1D | Bull Flag | BTCUSDT | 4 ⚠ | 100.0% | 25% | 6.55% | 10.45% | -2.99% |
| 1D | Bull Flag | ETHUSDT | 4 ⚠ | 50.0% | 0% | 6.22% | 15.23% | -6.27% |
| 1D | Bull Flag | SOLUSDT | 8 ⚠ | 0.0% | 25% | -11.32% | 4.42% | -17.24% |
| 1D | Bull Flag | XRPUSDT | 6 ⚠ | 66.7% | 0% | 8.45% | 24.64% | -9.37% |
| 1D | Bull Flag | BNBUSDT | 2 ⚠ | 100.0% | 0% | 10.81% | 21.09% | -0.65% |
| 1D | Bull Flag | DOGEUSDT | 8 ⚠ | 12.5% | 0% | -8.54% | 4.16% | -15.32% |
| 1D | Bull Flag | ADAUSDT | 2 ⚠ | 50.0% | 0% | -3.05% | 11.71% | -8.40% |
| 1D | Bull Flag | AVAXUSDT | 5 ⚠ | 75.0% | 20% | 8.89% | 25.56% | -12.69% |
| 1D | Bull Flag | LINKUSDT | 5 ⚠ | 50.0% | 20% | -0.60% | 11.08% | -12.75% |
| 1D | Bull Flag | SUIUSDT | 3 ⚠ | 100.0% | 0% | 9.47% | 14.32% | -6.10% |
| 1D | Bull Flag | DOTUSDT | 1 ⚠ | 100.0% | 0% | 2.20% | 3.50% | -8.50% |
| 1D | Bull Flag | NEARUSDT | 5 ⚠ | 40.0% | 0% | 2.49% | 16.30% | -15.44% |
| 1D | Bull Flag | INJUSDT | 2 ⚠ | 0.0% | 50% | -2.55% | 6.57% | -14.79% |
| 1D | Bull Flag | OPUSDT | 3 ⚠ | 66.7% | 0% | 10.76% | 29.28% | -7.44% |
| 1D | Bull Flag | ARBUSDT | 1 ⚠ | 0.0% | 0% | -3.14% | 2.59% | -14.61% |
| 1D | Bull Flag | PENDLEUSDT | 1 ⚠ | 0.0% | 0% | -15.51% | 11.40% | -20.80% |
| 1D | Bull Flag | WIFUSDT | 2 ⚠ | 100.0% | 0% | 21.05% | 54.96% | -13.58% |
| 1D | Bull Flag | FETUSDT | 3 ⚠ | 50.0% | 33% | 17.58% | 31.36% | -9.94% |
| 1D | Bull Flag | PEPEUSDT | 3 ⚠ | 100.0% | 0% | 39.10% | 56.66% | -12.10% |
| 1D | Bull Flag | LTCUSDT | 7 ⚠ | 50.0% | 14% | 0.04% | 12.86% | -9.94% |
| 1D | Bull Flag | TONUSDT | 2 ⚠ | 0.0% | 50% | -4.26% | 3.54% | -11.72% |
| 1D | Bull Flag | APTUSDT | 0 ⚠ | – | – | – | – | – |
| 1D | Bull Flag | UNIUSDT | 5 ⚠ | 20.0% | 0% | -10.32% | 10.08% | -17.69% |
| 1D | Bull Flag | TRXUSDT | 5 ⚠ | 80.0% | 0% | 7.08% | 18.24% | -5.11% |
| 1D | Bull Flag | SHIBUSDT | 2 ⚠ | 50.0% | 0% | -6.25% | 8.51% | -14.81% |
| 1D | Bear Flag | BTCUSDT | 2 ⚠ | 0.0% | 50% | -1.03% | 3.47% | -8.75% |
| 1D | Bear Flag | ETHUSDT | 6 ⚠ | 40.0% | 17% | -0.60% | 6.96% | -4.71% |
| 1D | Bear Flag | SOLUSDT | 5 ⚠ | 75.0% | 20% | 3.83% | 13.82% | -8.85% |
| 1D | Bear Flag | XRPUSDT | 10 ⚠ | 66.7% | 40% | 11.31% | 24.02% | -8.93% |
| 1D | Bear Flag | BNBUSDT | 7 ⚠ | 28.6% | 0% | -1.93% | 6.79% | -7.46% |
| 1D | Bear Flag | DOGEUSDT | 5 ⚠ | 100.0% | 20% | 7.32% | 11.07% | -4.52% |
| 1D | Bear Flag | ADAUSDT | 7 ⚠ | 100.0% | 29% | 8.25% | 16.30% | -3.19% |
| 1D | Bear Flag | AVAXUSDT | 8 ⚠ | 83.3% | 25% | 5.58% | 13.25% | -9.45% |
| 1D | Bear Flag | LINKUSDT | 8 ⚠ | 37.5% | 0% | 2.02% | 13.79% | -10.01% |
| 1D | Bear Flag | SUIUSDT | 3 ⚠ | 100.0% | 33% | 8.99% | 21.19% | -8.37% |
| 1D | Bear Flag | DOTUSDT | 7 ⚠ | 71.4% | 0% | 12.38% | 18.51% | -7.77% |
| 1D | Bear Flag | NEARUSDT | 8 ⚠ | 75.0% | 0% | 11.34% | 24.30% | -17.47% |
| 1D | Bear Flag | INJUSDT | 8 ⚠ | 85.7% | 13% | 16.16% | 29.85% | -4.59% |
| 1D | Bear Flag | OPUSDT | 4 ⚠ | 0.0% | 0% | -18.22% | 8.99% | -31.17% |
| 1D | Bear Flag | ARBUSDT | 3 ⚠ | 100.0% | 0% | 11.04% | 24.57% | -2.65% |
| 1D | Bear Flag | PENDLEUSDT | 0 ⚠ | – | – | – | – | – |
| 1D | Bear Flag | WIFUSDT | 4 ⚠ | 66.7% | 25% | 3.63% | 14.78% | -8.33% |
| 1D | Bear Flag | FETUSDT | 4 ⚠ | 33.3% | 25% | -3.10% | 9.66% | -12.55% |
| 1D | Bear Flag | PEPEUSDT | 6 ⚠ | 83.3% | 0% | 6.64% | 20.10% | -12.19% |
| 1D | Bear Flag | LTCUSDT | 5 ⚠ | 40.0% | 0% | -1.25% | 7.14% | -15.95% |
| 1D | Bear Flag | TONUSDT | 1 ⚠ | 100.0% | 0% | 7.31% | 10.79% | -10.04% |
| 1D | Bear Flag | APTUSDT | 4 ⚠ | 50.0% | 0% | -0.75% | 13.90% | -10.21% |
| 1D | Bear Flag | UNIUSDT | 3 ⚠ | 33.3% | 0% | -2.27% | 7.64% | -11.15% |
| 1D | Bear Flag | TRXUSDT | 3 ⚠ | 33.3% | 0% | -3.63% | 4.64% | -8.62% |
| 1D | Bear Flag | SHIBUSDT | 6 ⚠ | 66.7% | 0% | -8.26% | 60.81% | -55.55% |
| 1D | Rising Wedge | BTCUSDT | 16 ⚠ | 70.0% | 38% | 2.90% | 8.07% | -5.36% |
| 1D | Rising Wedge | ETHUSDT | 13 ⚠ | 72.7% | 15% | 1.77% | 12.77% | -11.01% |
| 1D | Rising Wedge | SOLUSDT | 10 ⚠ | 75.0% | 20% | 10.96% | 23.95% | -9.75% |
| 1D | Rising Wedge | XRPUSDT | 4 ⚠ | 100.0% | 0% | 7.08% | 10.71% | -4.86% |
| 1D | Rising Wedge | BNBUSDT | 9 ⚠ | 57.1% | 22% | -1.26% | 8.32% | -6.34% |
| 1D | Rising Wedge | DOGEUSDT | 9 ⚠ | 55.6% | 0% | 10.62% | 35.01% | -12.07% |
| 1D | Rising Wedge | ADAUSDT | 9 ⚠ | 71.4% | 22% | 1.82% | 11.11% | -9.76% |
| 1D | Rising Wedge | AVAXUSDT | 4 ⚠ | 25.0% | 0% | -13.42% | 8.63% | -20.44% |
| 1D | Rising Wedge | LINKUSDT | 7 ⚠ | 33.3% | 14% | -2.49% | 8.06% | -13.36% |
| 1D | Rising Wedge | SUIUSDT | 6 ⚠ | 80.0% | 17% | 5.37% | 13.17% | -7.76% |
| 1D | Rising Wedge | DOTUSDT | 10 ⚠ | 40.0% | 0% | -9.52% | 7.13% | -18.46% |
| 1D | Rising Wedge | NEARUSDT | 4 ⚠ | 50.0% | 0% | 0.72% | 14.60% | -8.13% |
| 1D | Rising Wedge | INJUSDT | 8 ⚠ | 37.5% | 0% | -6.13% | 11.35% | -17.32% |
| 1D | Rising Wedge | OPUSDT | 2 ⚠ | 50.0% | 0% | -0.42% | 14.38% | -4.68% |
| 1D | Rising Wedge | ARBUSDT | 1 ⚠ | 100.0% | 0% | 23.70% | 32.84% | -12.30% |
| 1D | Rising Wedge | PENDLEUSDT | 3 ⚠ | 33.3% | 0% | -10.52% | 8.25% | -16.88% |
| 1D | Rising Wedge | WIFUSDT | 4 ⚠ | 100.0% | 0% | 15.49% | 35.21% | -4.11% |
| 1D | Rising Wedge | FETUSDT | 5 ⚠ | 75.0% | 20% | 4.73% | 16.69% | -6.37% |
| 1D | Rising Wedge | PEPEUSDT | 2 ⚠ | 100.0% | 50% | 2.61% | 9.29% | -5.42% |
| 1D | Rising Wedge | LTCUSDT | 12 ⚠ | 50.0% | 17% | 2.54% | 10.30% | -7.60% |
| 1D | Rising Wedge | TONUSDT | 1 ⚠ | 100.0% | 0% | 21.63% | 22.78% | -0.25% |
| 1D | Rising Wedge | APTUSDT | 2 ⚠ | 100.0% | 0% | 12.83% | 15.24% | -5.66% |
| 1D | Rising Wedge | UNIUSDT | 5 ⚠ | 100.0% | 20% | 10.56% | 22.16% | -9.38% |
| 1D | Rising Wedge | TRXUSDT | 6 ⚠ | 33.3% | 50% | 0.35% | 6.42% | -3.44% |
| 1D | Rising Wedge | SHIBUSDT | 2 ⚠ | 100.0% | 0% | 8.77% | 11.04% | -1.26% |
| 1D | Falling Wedge | BTCUSDT | 9 ⚠ | 14.3% | 22% | -3.24% | 3.95% | -8.72% |
| 1D | Falling Wedge | ETHUSDT | 11 ⚠ | 30.0% | 9% | -7.65% | 8.11% | -14.96% |
| 1D | Falling Wedge | SOLUSDT | 17 ⚠ | 50.0% | 29% | -1.00% | 8.34% | -11.08% |
| 1D | Falling Wedge | XRPUSDT | 13 ⚠ | 61.5% | 0% | 1.94% | 12.11% | -7.68% |
| 1D | Falling Wedge | BNBUSDT | 9 ⚠ | 66.7% | 33% | 0.17% | 7.72% | -9.09% |
| 1D | Falling Wedge | DOGEUSDT | 22 ⚠ | 47.4% | 14% | 6.03% | 20.31% | -10.50% |
| 1D | Falling Wedge | ADAUSDT | 18 ⚠ | 42.9% | 22% | -1.89% | 11.79% | -6.76% |
| 1D | Falling Wedge | AVAXUSDT | 24 ⚠ | 27.3% | 8% | -7.55% | 10.09% | -15.75% |
| 1D | Falling Wedge | LINKUSDT | 10 ⚠ | 11.1% | 10% | -10.19% | 7.02% | -19.77% |
| 1D | Falling Wedge | SUIUSDT | 10 ⚠ | 22.2% | 10% | -1.54% | 14.70% | -16.32% |
| 1D | Falling Wedge | DOTUSDT | 21 ⚠ | 37.5% | 24% | -1.71% | 9.74% | -9.52% |
| 1D | Falling Wedge | NEARUSDT | 21 ⚠ | 38.9% | 14% | -6.24% | 14.59% | -15.82% |
| 1D | Falling Wedge | INJUSDT | 12 ⚠ | 41.7% | 0% | 0.58% | 16.78% | -10.02% |
| 1D | Falling Wedge | OPUSDT | 11 ⚠ | 36.4% | 0% | 1.54% | 16.08% | -12.78% |
| 1D | Falling Wedge | ARBUSDT | 13 ⚠ | 16.7% | 8% | -6.86% | 11.48% | -13.49% |
| 1D | Falling Wedge | PENDLEUSDT | 6 ⚠ | 50.0% | 0% | 0.53% | 19.99% | -20.69% |
| 1D | Falling Wedge | WIFUSDT | 12 ⚠ | 66.7% | 0% | 5.67% | 25.13% | -11.62% |
| 1D | Falling Wedge | FETUSDT | 15 ⚠ | 33.3% | 0% | 1.22% | 17.76% | -16.04% |
| 1D | Falling Wedge | PEPEUSDT | 8 ⚠ | 62.5% | 0% | 6.87% | 18.30% | -8.98% |
| 1D | Falling Wedge | LTCUSDT | 17 ⚠ | 50.0% | 29% | -0.42% | 7.30% | -7.43% |
| 1D | Falling Wedge | TONUSDT | 4 ⚠ | 0.0% | 50% | -4.37% | 3.91% | -7.29% |
| 1D | Falling Wedge | APTUSDT | 12 ⚠ | 30.0% | 17% | -2.35% | 11.98% | -13.64% |
| 1D | Falling Wedge | UNIUSDT | 17 ⚠ | 46.7% | 12% | -1.38% | 12.26% | -11.11% |
| 1D | Falling Wedge | TRXUSDT | 10 ⚠ | 71.4% | 30% | 0.72% | 4.55% | -3.77% |
| 1D | Falling Wedge | SHIBUSDT | 12 ⚠ | 44.4% | 25% | 1.16% | 12.33% | -9.19% |
