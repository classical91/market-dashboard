# Pattern Scanner backtest

Generated 2026-12-12T02:30:17.381Z by `node scripts/pattern-backtest.js`. Evidence only: the live `DEFAULTS` in `src/services/pattern-scanner.js` are unchanged.

## Method

- **Data:** Binance spot klines (`data-api.binance.vision`), closed candles only. 25 symbols × 1h / 4h / 1D.
- **Walk-forward:** at every bar the detectors get the same 80 closed candles the live scanner would have had at that close, and nothing later. Pattern window 36, impulse window 20, pivot order 3, minR2 0.35.
- **Look-ahead checks:** 691,003 bar views were checked to end on the current bar with 80 ordered bars, and 164,212 divergence detections were checked to have a second pivot at least 3 bars old (fully confirmed). None failed. The unit tests also check that changing future bars never changes past events.
- **Events:** what `signal-bot.js` logs into the pattern tracker: a flag/wedge on the bar its close first crosses the trendline (`breakoutCrossed`), scored in the breakout direction, with a repeat of the same pattern and direction within 6 bars skipped as the same setup; an RSI divergence the first time its second pivot is newer than the last one seen for that type.
- **Scoring:** same as `pattern-tracker.js`. Entry at the detection close; exit at the candle closing exactly 24h after (1h), 96h after (4h), 240h after (1D); hit ≥ +2%, miss ≤ −2% in the bias direction, otherwise flat. **Hit rate = hits / (hits + misses)**, as on the tracker page. MFE/MAE come from candle highs and lows over the horizon, signed in the bias direction and clamped at 0. An event whose horizon candle is missing from the data is left unscored, as the tracker leaves it pending.
- **Variants:** `default` is the live set (impulseMin 0.04, breakoutBuffer 0.002). ATR variants set impulseMin = k × ATR14% and/or breakoutBuffer = k × ATR14% at each bar; `fixed` keeps that one parameter at its live value. Divergence ignores both parameters, so it has no variants.
- **Out-of-sample:** each series is split by bar at 70%. The ATR variant is picked per timeframe (all symbols pooled) by the best in-sample average directional return with at least 30 in-sample events. In-sample events must also resolve before the split. All tables report the last 30% unless they say otherwise.
- **Caveats:** cells marked ⚠ have fewer than 30 samples and are **inconclusive**. Events close together share forward bars, so samples are not independent and the effective sample size is lower than `n`. Returns are gross except the **Net** column in "What predicts the outcome?", which charges 0.30% per round trip (Binance spot taker fee plus assumed slippage, both sides).

## Data coverage

| Symbol | TF | Bars | From | To | OOS from | Median ATR% | 4% impulse in ATRs | 0.2% buffer in ATRs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.58% | 6.9 | 0.35 |
| BTCUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.26% | 3.2 | 0.16 |
| BTCUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 4.11% | 1.0 | 0.05 |
| ETHUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.89% | 4.5 | 0.22 |
| ETHUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.71% | 2.3 | 0.12 |
| ETHUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 5.58% | 0.7 | 0.04 |
| SOLUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.05% | 3.8 | 0.19 |
| SOLUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.42% | 1.7 | 0.08 |
| SOLUSDT | 1D | 2314 | 2020-08-11 | 2026-12-11 | 2025-01-16 | 7.68% | 0.5 | 0.03 |
| XRPUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.95% | 4.2 | 0.21 |
| XRPUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.90% | 2.1 | 0.11 |
| XRPUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 5.94% | 0.7 | 0.03 |
| BNBUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.63% | 6.4 | 0.32 |
| BNBUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.43% | 2.8 | 0.14 |
| BNBUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 5.03% | 0.8 | 0.04 |
| DOGEUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.11% | 3.6 | 0.18 |
| DOGEUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.36% | 1.7 | 0.08 |
| DOGEUSDT | 1D | 2717 | 2019-07-05 | 2026-12-11 | 2024-09-17 | 6.92% | 0.6 | 0.03 |
| ADAUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.20% | 3.3 | 0.17 |
| ADAUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.32% | 1.7 | 0.09 |
| ADAUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 6.91% | 0.6 | 0.03 |
| AVAXUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.17% | 3.4 | 0.17 |
| AVAXUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.49% | 1.6 | 0.08 |
| AVAXUSDT | 1D | 2272 | 2020-09-22 | 2026-12-11 | 2025-01-29 | 7.69% | 0.5 | 0.03 |
| LINKUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.16% | 3.4 | 0.17 |
| LINKUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.35% | 1.7 | 0.09 |
| LINKUSDT | 1D | 2887 | 2019-01-16 | 2026-12-11 | 2024-07-28 | 7.45% | 0.5 | 0.03 |
| SUIUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.35% | 3.0 | 0.15 |
| SUIUSDT | 4h | 7911 | 2023-05-03 | 2026-12-11 | 2025-11-11 | 3.17% | 1.3 | 0.06 |
| SUIUSDT | 1D | 1319 | 2023-05-03 | 2026-12-11 | 2025-11-11 | 8.31% | 0.5 | 0.02 |
| DOTUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.19% | 3.4 | 0.17 |
| DOTUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.29% | 1.7 | 0.09 |
| DOTUSDT | 1D | 2307 | 2020-08-18 | 2026-12-11 | 2025-01-18 | 7.15% | 0.6 | 0.03 |
| NEARUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.46% | 2.7 | 0.14 |
| NEARUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.02% | 1.3 | 0.07 |
| NEARUSDT | 1D | 2250 | 2020-10-14 | 2026-12-11 | 2025-02-05 | 8.93% | 0.4 | 0.02 |
| INJUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.54% | 2.6 | 0.13 |
| INJUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.38% | 1.2 | 0.06 |
| INJUSDT | 1D | 2243 | 2020-10-21 | 2026-12-11 | 2025-02-07 | 9.95% | 0.4 | 0.02 |
| OPUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.42% | 2.8 | 0.14 |
| OPUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.04% | 1.3 | 0.07 |
| OPUSDT | 1D | 1655 | 2022-06-01 | 2026-12-11 | 2025-08-02 | 8.73% | 0.5 | 0.02 |
| ARBUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.39% | 2.9 | 0.14 |
| ARBUSDT | 4h | 8157 | 2023-03-23 | 2026-12-11 | 2025-10-30 | 2.80% | 1.4 | 0.07 |
| ARBUSDT | 1D | 1360 | 2023-03-23 | 2026-12-11 | 2025-10-29 | 7.74% | 0.5 | 0.03 |
| PENDLEUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.51% | 2.6 | 0.13 |
| PENDLEUSDT | 4h | 7546 | 2023-07-03 | 2026-12-11 | 2025-11-29 | 3.36% | 1.2 | 0.06 |
| PENDLEUSDT | 1D | 1258 | 2023-07-03 | 2026-12-11 | 2025-11-29 | 8.78% | 0.5 | 0.02 |
| WIFUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.72% | 2.3 | 0.12 |
| WIFUSDT | 4h | 6069 | 2024-03-05 | 2026-12-11 | 2026-02-11 | 3.99% | 1.0 | 0.05 |
| WIFUSDT | 1D | 1012 | 2024-03-05 | 2026-12-11 | 2026-02-11 | 10.74% | 0.4 | 0.02 |
| FETUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.59% | 2.5 | 0.13 |
| FETUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.52% | 1.1 | 0.06 |
| FETUSDT | 1D | 2844 | 2019-02-28 | 2026-12-11 | 2024-08-10 | 10.39% | 0.4 | 0.02 |
| PEPEUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.58% | 2.5 | 0.13 |
| PEPEUSDT | 4h | 7898 | 2023-05-05 | 2026-12-11 | 2025-11-12 | 3.70% | 1.1 | 0.05 |
| PEPEUSDT | 1D | 1317 | 2023-05-05 | 2026-12-11 | 2025-11-11 | 9.83% | 0.4 | 0.02 |
| LTCUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.96% | 4.1 | 0.21 |
| LTCUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 1.93% | 2.1 | 0.10 |
| LTCUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 6.30% | 0.6 | 0.03 |
| TONUSDT | 1h | 13561 | 2024-12-12 | 2026-06-30 | 2026-01-11 | 1.04% | 3.8 | 0.19 |
| TONUSDT | 4h | 4145 | 2024-08-08 | 2026-06-30 | 2025-12-04 | 2.18% | 1.8 | 0.09 |
| TONUSDT | 1D | 692 | 2024-08-08 | 2026-06-30 | 2025-12-05 | 5.86% | 0.7 | 0.03 |
| APTUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.33% | 3.0 | 0.15 |
| APTUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.90% | 1.4 | 0.07 |
| APTUSDT | 1D | 1515 | 2022-10-19 | 2026-12-11 | 2025-09-13 | 7.84% | 0.5 | 0.03 |
| UNIUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.37% | 2.9 | 0.15 |
| UNIUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.67% | 1.5 | 0.07 |
| UNIUSDT | 1D | 2277 | 2020-09-17 | 2026-12-11 | 2025-01-27 | 8.16% | 0.5 | 0.02 |
| TRXUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 0.35% | 11.4 | 0.57 |
| TRXUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 0.87% | 4.6 | 0.23 |
| TRXUSDT | 1D | 2920 | 2018-12-14 | 2026-12-11 | 2024-07-18 | 4.24% | 0.9 | 0.05 |
| SHIBUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.08% | 3.7 | 0.18 |
| SHIBUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.32% | 1.7 | 0.09 |
| SHIBUSDT | 1D | 2042 | 2021-05-10 | 2026-12-11 | 2025-04-08 | 7.00% | 0.6 | 0.03 |

A fixed threshold means a different thing on every row: the last two columns show the live impulseMin and breakoutBuffer in units of each series' median ATR.

## Headline: defaults vs tuned ATR variant (out-of-sample)

| TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | default | 1269 | 45.5% | 50% | -0.06% | 3.17% | -3.22% |
| 1h | tuned: atr imp=fixed buf=0.25x | 1261 | 44.8% | 51% | -0.09% | 3.09% | -3.17% |
| 1h | baseline: long every bar | 129613 | 44.3% | 51% | -0.12% | 3.02% | -3.14% |
| 1h | divergence (all types) | 3876 | 50.7% | 48% | 0.03% | 3.26% | -3.30% |
| 4h | default | 734 | 43.5% | 27% | -1.05% | 6.57% | -6.96% |
| 4h | tuned: atr imp=6x buf=fixed | 594 | 42.8% | 27% | -1.15% | 6.54% | -6.90% |
| 4h | baseline: long every bar | 61852 | 39.9% | 28% | -0.78% | 6.18% | -6.87% |
| 4h | divergence (all types) | 2108 | 48.7% | 27% | -0.08% | 6.53% | -6.70% |
| 1D | default | 276 | 48.7% | 14% | -0.61% | 10.72% | -10.51% |
| 1D | tuned: atr imp=fixed buf=0.1x | 267 | 51.1% | 15% | -0.31% | 10.92% | -10.38% |
| 1D | baseline: long every bar | 16183 | 42.8% | 15% | -0.51% | 10.76% | -10.68% |
| 1D | divergence (all types) | 541 | 47.9% | 15% | -1.10% | 10.62% | -11.22% |

- **1h:** selected `atr imp=fixed buf=0.25x` on in-sample avg -0.12% (n 3219) vs default -0.12% (n 3306): **no ATR variant beat the defaults in-sample**.
- **4h:** selected `atr imp=6x buf=fixed` on in-sample avg 0.28% (n 1214) vs default -0.15% (n 1571).
- **1D:** selected `atr imp=fixed buf=0.1x` on in-sample avg 1.75% (n 486) vs default 2.16% (n 494): **no ATR variant beat the defaults in-sample**.

Breakout rows pool every pattern and symbol. The baseline is the forward return from going long at every bar. Short-side drift is its negative, so a pattern needs to beat it in its own direction to show an edge.

## What predicts the outcome? (out-of-sample, live defaults)

A hit rate only means something next to what the market gave anyway. **Drift hit rate** is the hit rate of calling the same direction on every bar of the same series over the same period (long for bullish events, short for bearish ones), averaged over the events. **Edge vs drift** is the event's directional return minus that series' average return in the same direction; the ± is a normal-approximation 95% interval and is too narrow, because overlapping events share forward bars. An interval that includes 0 is no evidence of edge. **False breakouts** are breakouts whose close came back inside the broken trendline (extended at its slope) within 3 bars.

### Overall

| TF | Events | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts | Net avg return (after 0.30% costs) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | breakouts (all patterns) | 1269 | 45.5% | 50.0% | -0.07% ± 0.26 | 27% | -0.36% |
| 1h | divergence (all types) | 3876 | 50.7% | 50.1% | +0.03% ± 0.15 | n/a | -0.27% |
| 4h | breakouts (all patterns) | 734 | 43.5% | 48.6% | -0.92% ± 0.61 | 30% | -1.35% |
| 4h | divergence (all types) | 2108 | 48.7% | 50.3% | -0.12% ± 0.36 | n/a | -0.38% |
| 1D | breakouts (all patterns) | 276 | 48.7% | 48.0% | -0.54% ± 1.58 | 32% | -0.91% |
| 1D | divergence (all types) | 541 | 47.9% | 50.0% | -1.12% ± 1.14 | n/a | -1.40% |

Net return is what trading every event in its direction, entry at the detection close and exit at the horizon close, would have kept after costs. It is not compared with drift, so it also contains the market's direction over the period.

### Does a higher scanner score mean a better outcome?

The score shown on the Pattern Scanner (0–100: trendline fit, compression, impulse size, volume drying up). If it were calibrated, edge would rise from the lowest bucket to the highest.

| TF | Score | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | 0–39 | 261 | 55.4% | 50.2% | +0.41% ± 0.50 | 30% |
| 1h | 40–54 | 655 | 42.6% | 50.2% | -0.30% ± 0.33 | 25% |
| 1h | 55–69 | 310 | 43.8% | 49.5% | -0.00% ± 0.64 | 31% |
| 1h | 70+ | 43 | 50.0% | 49.7% | +0.00% ± 1.13 | 16% |
| 4h | 0–39 | 106 | 39.7% | 50.7% | -0.92% ± 1.70 | 36% |
| 4h | 40–54 | 337 | 42.2% | 48.8% | -1.17% ± 0.88 | 26% |
| 4h | 55–69 | 242 | 40.9% | 48.2% | -1.35% ± 1.01 | 33% |
| 4h | 70+ | 49 | 74.3% | 45.1% | +2.97% ± 2.67 | 22% |
| 1D | 0–39 | 22 ⚠ | 57.9% | 52.3% | -1.33% ± 5.73 | 36% |
| 1D | 40–54 | 101 | 44.3% | 49.3% | -1.85% ± 2.66 | 31% |
| 1D | 55–69 | 104 | 53.5% | 47.4% | +0.82% ± 2.52 | 30% |
| 1D | 70+ | 49 | 44.4% | 44.8% | -0.39% ± 3.75 | 37% |

### Do confirmation filters help?

Not applied by the live scanner; these slices test whether they would have helped. **Breakout volume**: the breakout candle's volume vs the mean of the 20 bars before it (confirmed at ≥ 1.5×). **Higher-timeframe trend**: the next timeframe up (1h → 4h, 4h → 1D) closed above or below its EMA50, using only HTF candles closed by the event's close; 1D has no higher timeframe here.

| TF | Breakouts | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | all breakouts | 1269 | 45.5% | 50.0% | -0.07% ± 0.26 | 27% |
| 1h | volume ≥ 1.5× | 374 | 39.5% | 50.6% | -0.38% ± 0.43 | 31% |
| 1h | volume < 1.5× | 895 | 48.2% | 49.8% | +0.06% ± 0.32 | 26% |
| 1h | with HTF trend | 571 | 42.5% | 51.5% | -0.08% ± 0.42 | 30% |
| 1h | against HTF trend | 698 | 48.2% | 48.8% | -0.06% ± 0.32 | 25% |
| 1h | volume ≥ 1.5× and with HTF | 211 | 35.3% | 51.6% | -0.54% ± 0.61 | 34% |
| 4h | all breakouts | 734 | 43.5% | 48.6% | -0.92% ± 0.61 | 30% |
| 4h | volume ≥ 1.5× | 233 | 42.5% | 49.6% | -1.51% ± 1.30 | 33% |
| 4h | volume < 1.5× | 501 | 44.0% | 48.2% | -0.65% ± 0.65 | 29% |
| 4h | with HTF trend | 311 | 51.6% | 55.1% | -0.20% ± 0.91 | 32% |
| 4h | against HTF trend | 423 | 37.8% | 43.9% | -1.45% ± 0.81 | 29% |
| 4h | volume ≥ 1.5× and with HTF | 103 | 54.7% | 56.5% | -0.04% ± 2.19 | 34% |
| 1D | all breakouts | 276 | 48.7% | 48.0% | -0.54% ± 1.58 | 32% |
| 1D | volume ≥ 1.5× | 64 | 58.9% | 49.5% | +1.87% ± 2.94 | 28% |
| 1D | volume < 1.5× | 212 | 45.6% | 47.6% | -1.27% ± 1.84 | 33% |

### RSI divergence against drift

| TF | Type | Filter | n | Hit rate | Drift hit rate | Edge vs drift (±95%) |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | all | 981 | 46.6% | 43.7% | +0.08% ± 0.28 |
| 1h | Hidden Bullish | all | 952 | 45.8% | 43.8% | +0.23% ± 0.30 |
| 1h | Regular Bearish | all | 870 | 55.2% | 56.4% | -0.28% ± 0.35 |
| 1h | Hidden Bearish | all | 1073 | 55.1% | 56.4% | +0.07% ± 0.25 |
| 1h | all types | with HTF trend | 1903 | 50.9% | 51.8% | +0.16% ± 0.21 |
| 1h | all types | against HTF trend | 1973 | 50.5% | 48.5% | -0.09% ± 0.20 |
| 4h | Regular Bullish | all | 565 | 36.2% | 39.9% | -0.70% ± 0.76 |
| 4h | Hidden Bullish | all | 459 | 34.5% | 40.7% | -0.53% ± 0.72 |
| 4h | Regular Bearish | all | 410 | 55.4% | 59.2% | -0.46% ± 0.76 |
| 4h | Hidden Bearish | all | 674 | 65.0% | 60.2% | +0.86% ± 0.62 |
| 4h | all types | with HTF trend | 1082 | 55.3% | 55.1% | +0.49% ± 0.51 |
| 4h | all types | against HTF trend | 1026 | 41.7% | 45.2% | -0.75% ± 0.49 |
| 1D | Regular Bullish | all | 141 | 31.1% | 41.3% | -3.20% ± 2.00 |
| 1D | Hidden Bullish | all | 135 | 38.2% | 44.7% | -3.11% ± 2.07 |
| 1D | Regular Bearish | all | 96 | 55.4% | 55.1% | -0.41% ± 3.01 |
| 1D | Hidden Bearish | all | 169 | 65.1% | 58.4% | +1.80% ± 2.13 |

## Variant grid (in-sample → out-of-sample)

### 1h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 3306 | 49.3% | -0.12% | 1269 | 45.5% | -0.06% | 3.17% | -3.22% |
| atr imp=fixed buf=0.1x | 3379 | 49.1% | -0.15% | 1323 | 46.0% | -0.07% | 3.11% | -3.15% |
| atr imp=fixed buf=0.25x **← selected** | 3219 | 49.4% | -0.12% | 1261 | 44.8% | -0.09% | 3.09% | -3.17% |
| atr imp=fixed buf=0.5x | 2931 | 49.8% | -0.14% | 1154 | 46.7% | -0.01% | 3.11% | -3.09% |
| atr imp=2x buf=fixed | 3618 | 49.0% | -0.12% | 1400 | 44.9% | -0.08% | 3.07% | -3.16% |
| atr imp=2x buf=0.1x | 3716 | 48.8% | -0.15% | 1470 | 45.3% | -0.09% | 3.00% | -3.09% |
| atr imp=2x buf=0.25x | 3518 | 49.0% | -0.13% | 1391 | 44.2% | -0.10% | 3.01% | -3.12% |
| atr imp=2x buf=0.5x | 3183 | 49.1% | -0.16% | 1260 | 46.1% | -0.01% | 3.05% | -3.06% |
| atr imp=3x buf=fixed | 3347 | 48.8% | -0.14% | 1301 | 44.7% | -0.10% | 3.08% | -3.18% |
| atr imp=3x buf=0.1x | 3434 | 48.6% | -0.17% | 1369 | 45.4% | -0.08% | 3.02% | -3.09% |
| atr imp=3x buf=0.25x | 3260 | 48.9% | -0.13% | 1295 | 44.4% | -0.09% | 3.02% | -3.11% |
| atr imp=3x buf=0.5x | 2969 | 49.5% | -0.14% | 1180 | 46.4% | -0.01% | 3.04% | -3.04% |
| atr imp=4x buf=fixed | 3166 | 49.1% | -0.13% | 1240 | 44.7% | -0.11% | 3.10% | -3.18% |
| atr imp=4x buf=0.1x | 3251 | 48.8% | -0.16% | 1301 | 45.5% | -0.09% | 3.05% | -3.10% |
| atr imp=4x buf=0.25x | 3100 | 49.2% | -0.13% | 1232 | 44.6% | -0.08% | 3.04% | -3.11% |
| atr imp=4x buf=0.5x | 2829 | 49.9% | -0.13% | 1131 | 46.7% | -0.01% | 3.07% | -3.06% |
| atr imp=6x buf=fixed | 3013 | 49.0% | -0.12% | 1189 | 45.7% | -0.06% | 3.13% | -3.17% |
| atr imp=6x buf=0.1x | 3081 | 48.7% | -0.17% | 1245 | 46.3% | -0.05% | 3.07% | -3.10% |
| atr imp=6x buf=0.25x | 2956 | 49.0% | -0.13% | 1183 | 45.2% | -0.07% | 3.05% | -3.11% |
| atr imp=6x buf=0.5x | 2715 | 49.6% | -0.14% | 1087 | 47.5% | 0.02% | 3.09% | -3.07% |
| atr imp=8x buf=fixed | 2956 | 48.9% | -0.13% | 1172 | 45.7% | -0.06% | 3.12% | -3.17% |
| atr imp=8x buf=0.1x | 3023 | 48.7% | -0.17% | 1226 | 46.1% | -0.05% | 3.07% | -3.09% |
| atr imp=8x buf=0.25x | 2908 | 49.1% | -0.13% | 1168 | 45.1% | -0.07% | 3.05% | -3.11% |
| atr imp=8x buf=0.5x | 2679 | 49.7% | -0.15% | 1075 | 47.2% | 0.02% | 3.08% | -3.07% |

### 4h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 1571 | 48.6% | -0.15% | 734 | 43.5% | -1.05% | 6.57% | -6.96% |
| atr imp=fixed buf=0.1x | 1567 | 48.6% | -0.21% | 743 | 42.8% | -1.11% | 6.51% | -6.98% |
| atr imp=fixed buf=0.25x | 1526 | 47.6% | -0.43% | 707 | 42.5% | -1.23% | 6.43% | -7.08% |
| atr imp=fixed buf=0.5x | 1461 | 47.2% | -0.50% | 610 | 39.3% | -1.36% | 6.21% | -7.12% |
| atr imp=2x buf=fixed | 1507 | 49.3% | 0.06% | 727 | 43.2% | -1.08% | 6.36% | -6.82% |
| atr imp=2x buf=0.1x | 1503 | 49.2% | -0.03% | 735 | 42.6% | -1.09% | 6.30% | -6.76% |
| atr imp=2x buf=0.25x | 1476 | 48.1% | -0.25% | 703 | 42.4% | -1.21% | 6.24% | -6.89% |
| atr imp=2x buf=0.5x | 1417 | 47.8% | -0.31% | 606 | 39.3% | -1.36% | 6.01% | -7.03% |
| atr imp=3x buf=fixed | 1358 | 49.5% | 0.11% | 669 | 43.0% | -1.12% | 6.45% | -6.93% |
| atr imp=3x buf=0.1x | 1353 | 49.2% | 0.03% | 677 | 42.2% | -1.15% | 6.39% | -6.89% |
| atr imp=3x buf=0.25x | 1343 | 47.8% | -0.26% | 655 | 42.6% | -1.26% | 6.35% | -7.01% |
| atr imp=3x buf=0.5x | 1299 | 48.0% | -0.32% | 563 | 40.0% | -1.35% | 6.15% | -7.07% |
| atr imp=4x buf=fixed | 1280 | 50.4% | 0.22% | 628 | 43.1% | -1.04% | 6.61% | -6.83% |
| atr imp=4x buf=0.1x | 1279 | 50.0% | 0.14% | 634 | 42.7% | -1.04% | 6.57% | -6.80% |
| atr imp=4x buf=0.25x | 1267 | 48.3% | -0.18% | 613 | 42.7% | -1.25% | 6.49% | -7.07% |
| atr imp=4x buf=0.5x | 1231 | 48.4% | -0.25% | 534 | 39.6% | -1.37% | 6.20% | -7.16% |
| atr imp=6x buf=fixed **← selected** | 1214 | 50.5% | 0.28% | 594 | 42.8% | -1.15% | 6.54% | -6.90% |
| atr imp=6x buf=0.1x | 1211 | 50.3% | 0.21% | 601 | 42.1% | -1.17% | 6.47% | -6.88% |
| atr imp=6x buf=0.25x | 1205 | 48.6% | -0.15% | 586 | 42.5% | -1.29% | 6.45% | -7.10% |
| atr imp=6x buf=0.5x | 1178 | 48.4% | -0.29% | 516 | 39.5% | -1.36% | 6.25% | -7.19% |
| atr imp=8x buf=fixed | 1202 | 50.5% | 0.26% | 584 | 43.1% | -1.13% | 6.60% | -6.92% |
| atr imp=8x buf=0.1x | 1201 | 50.2% | 0.19% | 592 | 42.5% | -1.15% | 6.54% | -6.89% |
| atr imp=8x buf=0.25x | 1193 | 48.5% | -0.18% | 579 | 42.7% | -1.29% | 6.50% | -7.12% |
| atr imp=8x buf=0.5x | 1170 | 48.2% | -0.33% | 508 | 40.1% | -1.33% | 6.33% | -7.20% |

### 1D

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 494 | 51.7% | 2.16% | 276 | 48.7% | -0.61% | 10.72% | -10.51% |
| atr imp=fixed buf=0.1x **← selected** | 486 | 51.1% | 1.75% | 267 | 51.1% | -0.31% | 10.92% | -10.38% |
| atr imp=fixed buf=0.25x | 479 | 47.3% | 0.97% | 257 | 49.3% | -0.65% | 10.50% | -9.96% |
| atr imp=fixed buf=0.5x | 430 | 45.1% | 0.37% | 232 | 48.0% | -1.52% | 9.39% | -10.41% |
| atr imp=2x buf=fixed | 407 | 52.3% | 1.17% | 249 | 48.6% | -0.51% | 10.49% | -10.37% |
| atr imp=2x buf=0.1x | 405 | 51.0% | 0.62% | 242 | 50.7% | -0.43% | 10.66% | -10.42% |
| atr imp=2x buf=0.25x | 413 | 47.1% | -0.02% | 230 | 48.5% | -0.86% | 10.12% | -9.99% |
| atr imp=2x buf=0.5x | 377 | 45.0% | -0.59% | 204 | 47.2% | -1.80% | 9.10% | -10.37% |
| atr imp=3x buf=fixed | 372 | 51.3% | 0.79% | 219 | 45.5% | -1.00% | 10.38% | -10.60% |
| atr imp=3x buf=0.1x | 370 | 50.6% | 0.35% | 215 | 47.5% | -0.96% | 10.58% | -10.77% |
| atr imp=3x buf=0.25x | 378 | 46.6% | -0.34% | 208 | 47.5% | -0.96% | 10.40% | -10.06% |
| atr imp=3x buf=0.5x | 343 | 44.0% | -1.12% | 190 | 46.3% | -1.86% | 9.25% | -10.45% |
| atr imp=4x buf=fixed | 353 | 51.0% | 0.81% | 209 | 46.4% | -0.95% | 10.63% | -10.76% |
| atr imp=4x buf=0.1x | 350 | 50.2% | 0.35% | 206 | 48.6% | -0.93% | 10.80% | -10.90% |
| atr imp=4x buf=0.25x | 359 | 45.9% | -0.44% | 200 | 47.7% | -0.97% | 10.55% | -10.17% |
| atr imp=4x buf=0.5x | 330 | 43.8% | -1.19% | 181 | 46.8% | -1.88% | 9.39% | -10.59% |
| atr imp=6x buf=fixed | 338 | 50.9% | 0.67% | 199 | 45.0% | -1.27% | 10.63% | -11.15% |
| atr imp=6x buf=0.1x | 335 | 49.8% | 0.25% | 197 | 47.0% | -1.27% | 10.77% | -11.27% |
| atr imp=6x buf=0.25x | 344 | 45.6% | -0.53% | 192 | 46.4% | -1.18% | 10.62% | -10.45% |
| atr imp=6x buf=0.5x | 317 | 43.9% | -1.15% | 173 | 44.7% | -2.27% | 9.36% | -10.92% |
| atr imp=8x buf=fixed | 332 | 51.1% | 0.73% | 199 | 45.0% | -1.27% | 10.63% | -11.15% |
| atr imp=8x buf=0.1x | 330 | 50.0% | 0.30% | 197 | 47.0% | -1.27% | 10.77% | -11.27% |
| atr imp=8x buf=0.25x | 340 | 45.6% | -0.53% | 191 | 46.7% | -1.15% | 10.67% | -10.47% |
| atr imp=8x buf=0.5x | 314 | 44.0% | -1.12% | 172 | 45.0% | -2.25% | 9.41% | -10.95% |

The selection uses only the IS columns. The OOS columns for variants that were not selected are shown for transparency; picking the best of them afterwards would bring back the overfitting the split exists to avoid.

## By pattern × timeframe (out-of-sample)

A pattern can break either way (a Bull Flag can break down), and the event is scored in the breakout direction, so each pattern is split by breakout direction.

| TF | Pattern / breakout | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag ↑ | default | 50 | 48.3% | 42% | 0.52% | 4.37% | -3.44% |
| 1h | Bull Flag ↑ | tuned | 47 | 45.8% | 49% | 0.22% | 3.96% | -3.31% |
| 1h | Bull Flag ↓ | default | 9 ⚠ | 0.0% | 56% | -2.11% | 2.05% | -4.66% |
| 1h | Bull Flag ↓ | tuned | 9 ⚠ | 0.0% | 56% | -2.49% | 1.68% | -5.12% |
| 1h | Bear Flag ↑ | default | 6 ⚠ | 100.0% | 33% | 3.46% | 5.98% | -0.98% |
| 1h | Bear Flag ↑ | tuned | 7 ⚠ | 80.0% | 29% | 2.00% | 5.25% | -1.93% |
| 1h | Bear Flag ↓ | default | 41 | 45.5% | 46% | -0.52% | 3.07% | -4.00% |
| 1h | Bear Flag ↓ | tuned | 37 | 45.0% | 46% | -0.49% | 3.23% | -4.01% |
| 1h | Rising Wedge ↑ | default | 117 | 33.8% | 44% | -0.17% | 4.21% | -3.21% |
| 1h | Rising Wedge ↑ | tuned | 116 | 36.7% | 48% | -0.01% | 3.99% | -3.05% |
| 1h | Rising Wedge ↓ | default | 426 | 51.2% | 51% | -0.13% | 2.82% | -3.08% |
| 1h | Rising Wedge ↓ | tuned | 435 | 51.2% | 53% | -0.06% | 2.80% | -2.93% |
| 1h | Falling Wedge ↑ | default | 481 | 44.6% | 50% | 0.13% | 3.15% | -3.24% |
| 1h | Falling Wedge ↑ | tuned | 475 | 42.5% | 49% | -0.01% | 3.07% | -3.31% |
| 1h | Falling Wedge ↓ | default | 139 | 41.2% | 51% | -0.55% | 3.03% | -3.32% |
| 1h | Falling Wedge ↓ | tuned | 135 | 40.3% | 54% | -0.50% | 2.95% | -3.20% |
| 4h | Bull Flag ↑ | default | 67 | 16.0% | 25% | -3.85% | 3.69% | -8.94% |
| 4h | Bull Flag ↑ | tuned | 12 ⚠ | 0.0% | 50% | -3.47% | 2.91% | -6.34% |
| 4h | Bull Flag ↓ | default | 18 ⚠ | 66.7% | 33% | 4.78% | 13.43% | -5.12% |
| 4h | Bull Flag ↓ | tuned | 1 ⚠ | 100.0% | 0% | 2.93% | 3.16% | -3.98% |
| 4h | Bear Flag ↑ | default | 8 ⚠ | 66.7% | 25% | 0.49% | 5.29% | -4.91% |
| 4h | Bear Flag ↑ | tuned | 0 ⚠ | – | – | – | – | – |
| 4h | Bear Flag ↓ | default | 61 | 67.4% | 25% | 0.76% | 7.53% | -5.92% |
| 4h | Bear Flag ↓ | tuned | 1 ⚠ | 100.0% | 0% | 2.16% | 15.39% | -0.70% |
| 4h | Rising Wedge ↑ | default | 31 | 25.0% | 23% | -2.14% | 5.54% | -5.32% |
| 4h | Rising Wedge ↑ | tuned | 31 | 25.0% | 23% | -2.14% | 5.54% | -5.32% |
| 4h | Rising Wedge ↓ | default | 146 | 56.2% | 28% | 0.53% | 6.56% | -5.57% |
| 4h | Rising Wedge ↓ | tuned | 146 | 56.2% | 28% | 0.53% | 6.56% | -5.57% |
| 4h | Falling Wedge ↑ | default | 311 | 32.3% | 26% | -2.45% | 5.72% | -7.86% |
| 4h | Falling Wedge ↑ | tuned | 311 | 32.3% | 26% | -2.45% | 5.72% | -7.86% |
| 4h | Falling Wedge ↓ | default | 92 | 66.7% | 28% | 1.11% | 10.00% | -6.46% |
| 4h | Falling Wedge ↓ | tuned | 92 | 66.7% | 28% | 1.11% | 10.00% | -6.46% |
| 1D | Bull Flag ↑ | default | 24 ⚠ | 47.4% | 21% | -2.79% | 7.63% | -11.34% |
| 1D | Bull Flag ↑ | tuned | 21 ⚠ | 52.9% | 19% | -1.15% | 8.08% | -10.15% |
| 1D | Bull Flag ↓ | default | 10 ⚠ | 100.0% | 10% | 8.54% | 13.96% | -4.30% |
| 1D | Bull Flag ↓ | tuned | 10 ⚠ | 100.0% | 10% | 8.43% | 13.50% | -4.42% |
| 1D | Bear Flag ↑ | default | 7 ⚠ | 14.3% | 0% | -3.55% | 14.81% | -13.57% |
| 1D | Bear Flag ↑ | tuned | 7 ⚠ | 14.3% | 0% | -3.55% | 14.81% | -13.57% |
| 1D | Bear Flag ↓ | default | 36 | 62.5% | 11% | 2.53% | 11.62% | -7.55% |
| 1D | Bear Flag ↓ | tuned | 32 | 67.9% | 13% | 4.09% | 12.03% | -6.18% |
| 1D | Rising Wedge ↑ | default | 17 ⚠ | 60.0% | 12% | 2.28% | 13.35% | -6.90% |
| 1D | Rising Wedge ↑ | tuned | 16 ⚠ | 64.3% | 13% | 2.71% | 13.15% | -6.77% |
| 1D | Rising Wedge ↓ | default | 34 | 65.4% | 24% | 0.17% | 8.61% | -7.84% |
| 1D | Rising Wedge ↓ | tuned | 34 | 73.1% | 24% | 2.57% | 9.62% | -6.68% |
| 1D | Falling Wedge ↑ | default | 123 | 37.0% | 12% | -2.21% | 10.66% | -12.36% |
| 1D | Falling Wedge ↑ | tuned | 123 | 37.1% | 15% | -2.84% | 10.71% | -12.86% |
| 1D | Falling Wedge ↓ | default | 25 ⚠ | 50.0% | 12% | -0.98% | 11.37% | -12.54% |
| 1D | Falling Wedge ↓ | tuned | 24 ⚠ | 52.4% | 13% | -1.30% | 11.11% | -12.64% |

## By symbol × timeframe, all patterns (out-of-sample)

| Symbol | TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | default | 50 | 64.3% | 72% | 0.15% | 2.08% | -1.87% |
| BTCUSDT | 1h | tuned | 54 | 60.0% | 72% | 0.18% | 1.98% | -1.91% |
| BTCUSDT | 4h | default | 31 | 52.6% | 39% | 0.28% | 4.09% | -3.28% |
| BTCUSDT | 4h | tuned | 28 ⚠ | 52.9% | 39% | 0.19% | 4.06% | -3.18% |
| BTCUSDT | 1D | default | 14 ⚠ | 72.7% | 21% | 2.23% | 6.86% | -4.55% |
| BTCUSDT | 1D | tuned | 14 ⚠ | 72.7% | 21% | 2.32% | 6.78% | -4.59% |
| ETHUSDT | 1h | default | 47 | 31.3% | 66% | -0.38% | 1.94% | -2.54% |
| ETHUSDT | 1h | tuned | 47 | 31.3% | 66% | -0.36% | 1.99% | -2.52% |
| ETHUSDT | 4h | default | 28 ⚠ | 47.4% | 32% | -1.26% | 4.18% | -5.96% |
| ETHUSDT | 4h | tuned | 19 ⚠ | 30.0% | 47% | -2.22% | 3.61% | -5.99% |
| ETHUSDT | 1D | default | 13 ⚠ | 41.7% | 8% | -5.41% | 8.29% | -15.09% |
| ETHUSDT | 1D | tuned | 12 ⚠ | 54.5% | 8% | 0.19% | 10.40% | -9.30% |
| SOLUSDT | 1h | default | 61 | 44.0% | 59% | -0.27% | 2.00% | -2.29% |
| SOLUSDT | 1h | tuned | 61 | 43.5% | 62% | -0.04% | 2.03% | -2.08% |
| SOLUSDT | 4h | default | 34 | 36.0% | 26% | -1.57% | 5.24% | -6.82% |
| SOLUSDT | 4h | tuned | 26 ⚠ | 25.0% | 23% | -2.75% | 5.08% | -7.69% |
| SOLUSDT | 1D | default | 19 ⚠ | 50.0% | 47% | -1.20% | 6.58% | -10.58% |
| SOLUSDT | 1D | tuned | 18 ⚠ | 40.0% | 44% | -1.93% | 6.22% | -11.20% |
| XRPUSDT | 1h | default | 56 | 52.2% | 59% | -0.16% | 2.24% | -2.27% |
| XRPUSDT | 1h | tuned | 56 | 50.0% | 57% | -0.18% | 2.18% | -2.36% |
| XRPUSDT | 4h | default | 21 ⚠ | 46.7% | 29% | -0.39% | 5.90% | -5.19% |
| XRPUSDT | 4h | tuned | 17 ⚠ | 50.0% | 18% | -0.18% | 5.97% | -5.15% |
| XRPUSDT | 1D | default | 11 ⚠ | 63.6% | 0% | 1.39% | 14.03% | -8.68% |
| XRPUSDT | 1D | tuned | 10 ⚠ | 70.0% | 0% | 3.06% | 14.86% | -6.90% |
| BNBUSDT | 1h | default | 40 | 57.1% | 65% | 0.40% | 2.47% | -1.71% |
| BNBUSDT | 1h | tuned | 49 | 58.8% | 65% | 0.35% | 2.21% | -1.64% |
| BNBUSDT | 4h | default | 29 ⚠ | 41.2% | 41% | -0.34% | 4.12% | -4.03% |
| BNBUSDT | 4h | tuned | 25 ⚠ | 42.9% | 44% | -0.29% | 3.67% | -4.18% |
| BNBUSDT | 1D | default | 9 ⚠ | 71.4% | 22% | 0.52% | 5.44% | -3.79% |
| BNBUSDT | 1D | tuned | 8 ⚠ | 83.3% | 25% | 1.13% | 5.78% | -3.58% |
| DOGEUSDT | 1h | default | 48 | 31.8% | 54% | -0.39% | 2.51% | -2.98% |
| DOGEUSDT | 1h | tuned | 47 | 31.8% | 53% | -0.40% | 2.52% | -2.98% |
| DOGEUSDT | 4h | default | 21 ⚠ | 35.7% | 33% | -1.60% | 6.13% | -6.43% |
| DOGEUSDT | 4h | tuned | 16 ⚠ | 45.5% | 31% | -0.79% | 7.02% | -6.15% |
| DOGEUSDT | 1D | default | 17 ⚠ | 68.8% | 6% | 6.50% | 18.02% | -8.23% |
| DOGEUSDT | 1D | tuned | 16 ⚠ | 73.3% | 6% | 8.22% | 18.98% | -6.95% |
| ADAUSDT | 1h | default | 42 | 54.5% | 48% | 0.38% | 3.10% | -2.80% |
| ADAUSDT | 1h | tuned | 41 | 52.2% | 44% | 0.22% | 3.12% | -2.65% |
| ADAUSDT | 4h | default | 33 | 43.3% | 9% | -1.73% | 8.00% | -6.78% |
| ADAUSDT | 4h | tuned | 27 ⚠ | 41.7% | 11% | -1.65% | 8.79% | -6.86% |
| ADAUSDT | 1D | default | 13 ⚠ | 54.5% | 15% | 3.10% | 15.91% | -7.76% |
| ADAUSDT | 1D | tuned | 13 ⚠ | 60.0% | 23% | 2.15% | 15.44% | -8.98% |
| AVAXUSDT | 1h | default | 47 | 57.9% | 60% | 0.21% | 2.72% | -2.76% |
| AVAXUSDT | 1h | tuned | 49 | 57.9% | 61% | 0.20% | 2.69% | -2.75% |
| AVAXUSDT | 4h | default | 27 ⚠ | 47.6% | 22% | -1.08% | 4.97% | -6.43% |
| AVAXUSDT | 4h | tuned | 21 ⚠ | 50.0% | 14% | -0.68% | 5.06% | -6.26% |
| AVAXUSDT | 1D | default | 14 ⚠ | 25.0% | 14% | -7.69% | 7.27% | -15.69% |
| AVAXUSDT | 1D | tuned | 15 ⚠ | 23.1% | 13% | -9.71% | 6.65% | -17.39% |
| LINKUSDT | 1h | default | 50 | 45.0% | 60% | 0.13% | 2.92% | -2.54% |
| LINKUSDT | 1h | tuned | 52 | 40.0% | 62% | 0.02% | 2.79% | -2.54% |
| LINKUSDT | 4h | default | 38 | 16.7% | 37% | -3.74% | 3.95% | -8.44% |
| LINKUSDT | 4h | tuned | 30 | 15.8% | 37% | -3.50% | 4.38% | -6.95% |
| LINKUSDT | 1D | default | 15 ⚠ | 23.1% | 13% | -4.30% | 8.23% | -15.70% |
| LINKUSDT | 1D | tuned | 12 ⚠ | 27.3% | 8% | -3.19% | 8.31% | -16.55% |
| SUIUSDT | 1h | default | 47 | 58.3% | 49% | 0.42% | 3.88% | -3.13% |
| SUIUSDT | 1h | tuned | 44 | 60.9% | 48% | 0.61% | 4.08% | -3.04% |
| SUIUSDT | 4h | default | 30 | 60.9% | 23% | -0.88% | 6.38% | -6.47% |
| SUIUSDT | 4h | tuned | 27 ⚠ | 57.1% | 22% | -1.22% | 6.16% | -6.85% |
| SUIUSDT | 1D | default | 8 ⚠ | 66.7% | 25% | 1.66% | 10.34% | -8.91% |
| SUIUSDT | 1D | tuned | 8 ⚠ | 66.7% | 25% | 0.15% | 11.35% | -10.47% |
| DOTUSDT | 1h | default | 53 | 53.6% | 47% | -0.01% | 2.82% | -3.31% |
| DOTUSDT | 1h | tuned | 54 | 55.6% | 50% | 0.13% | 2.86% | -3.27% |
| DOTUSDT | 4h | default | 34 | 56.7% | 12% | 1.25% | 10.92% | -6.55% |
| DOTUSDT | 4h | tuned | 30 | 55.6% | 10% | 1.37% | 11.46% | -6.64% |
| DOTUSDT | 1D | default | 11 ⚠ | 60.0% | 9% | 1.62% | 10.38% | -9.08% |
| DOTUSDT | 1D | tuned | 11 ⚠ | 60.0% | 9% | 2.39% | 11.29% | -8.92% |
| NEARUSDT | 1h | default | 70 | 52.1% | 31% | 0.86% | 4.79% | -4.60% |
| NEARUSDT | 1h | tuned | 69 | 54.2% | 30% | 0.88% | 5.15% | -4.55% |
| NEARUSDT | 4h | default | 32 | 57.1% | 13% | 0.32% | 8.78% | -7.44% |
| NEARUSDT | 4h | tuned | 27 ⚠ | 56.5% | 15% | 0.56% | 9.38% | -7.58% |
| NEARUSDT | 1D | default | 17 ⚠ | 53.3% | 12% | -0.17% | 12.30% | -10.82% |
| NEARUSDT | 1D | tuned | 16 ⚠ | 53.8% | 19% | -1.14% | 11.76% | -12.05% |
| INJUSDT | 1h | default | 60 | 38.1% | 30% | -0.58% | 4.08% | -4.75% |
| INJUSDT | 1h | tuned | 53 | 32.4% | 30% | -1.17% | 3.50% | -5.17% |
| INJUSDT | 4h | default | 30 | 34.6% | 13% | -3.29% | 6.27% | -9.68% |
| INJUSDT | 4h | tuned | 23 ⚠ | 35.0% | 13% | -3.58% | 6.68% | -9.08% |
| INJUSDT | 1D | default | 16 ⚠ | 53.3% | 6% | 1.06% | 12.13% | -8.11% |
| INJUSDT | 1D | tuned | 18 ⚠ | 58.8% | 6% | 1.57% | 11.70% | -8.71% |
| OPUSDT | 1h | default | 54 | 50.0% | 44% | -0.32% | 3.54% | -4.00% |
| OPUSDT | 1h | tuned | 49 | 46.4% | 43% | -0.51% | 3.39% | -3.99% |
| OPUSDT | 4h | default | 39 | 40.0% | 10% | -1.40% | 10.17% | -9.86% |
| OPUSDT | 4h | tuned | 33 | 44.8% | 12% | -1.66% | 8.84% | -9.97% |
| OPUSDT | 1D | default | 8 ⚠ | 25.0% | 0% | -8.12% | 10.31% | -16.72% |
| OPUSDT | 1D | tuned | 7 ⚠ | 28.6% | 0% | -4.08% | 11.68% | -11.69% |
| ARBUSDT | 1h | default | 52 | 28.1% | 38% | -0.26% | 5.07% | -4.82% |
| ARBUSDT | 1h | tuned | 52 | 23.5% | 35% | -0.39% | 5.17% | -5.16% |
| ARBUSDT | 4h | default | 36 | 40.0% | 31% | -1.27% | 6.19% | -8.42% |
| ARBUSDT | 4h | tuned | 28 ⚠ | 35.0% | 29% | -2.02% | 5.81% | -9.10% |
| ARBUSDT | 1D | default | 8 ⚠ | 25.0% | 0% | -5.37% | 11.84% | -13.00% |
| ARBUSDT | 1D | tuned | 8 ⚠ | 25.0% | 0% | -6.49% | 10.53% | -13.40% |
| PENDLEUSDT | 1h | default | 56 | 52.6% | 32% | 0.38% | 4.00% | -3.91% |
| PENDLEUSDT | 1h | tuned | 55 | 52.9% | 38% | 0.07% | 3.64% | -3.71% |
| PENDLEUSDT | 4h | default | 34 | 44.0% | 26% | -1.50% | 6.06% | -7.94% |
| PENDLEUSDT | 4h | tuned | 25 ⚠ | 44.4% | 28% | -1.91% | 5.69% | -8.43% |
| PENDLEUSDT | 1D | default | 5 ⚠ | 40.0% | 0% | -6.81% | 8.70% | -14.89% |
| PENDLEUSDT | 1D | tuned | 5 ⚠ | 40.0% | 0% | -6.81% | 8.70% | -14.89% |
| WIFUSDT | 1h | default | 49 | 35.7% | 43% | -1.18% | 2.95% | -4.35% |
| WIFUSDT | 1h | tuned | 47 | 33.3% | 43% | -1.31% | 2.87% | -4.44% |
| WIFUSDT | 4h | default | 24 ⚠ | 26.7% | 38% | -0.57% | 5.96% | -5.88% |
| WIFUSDT | 4h | tuned | 18 ⚠ | 20.0% | 44% | -0.66% | 6.33% | -6.39% |
| WIFUSDT | 1D | default | 3 ⚠ | 100.0% | 33% | 14.90% | 28.65% | -3.88% |
| WIFUSDT | 1D | tuned | 3 ⚠ | 100.0% | 33% | 14.90% | 28.65% | -3.88% |
| FETUSDT | 1h | default | 74 | 42.2% | 39% | -0.18% | 3.85% | -4.15% |
| FETUSDT | 1h | tuned | 72 | 43.2% | 39% | -0.17% | 3.87% | -4.10% |
| FETUSDT | 4h | default | 34 | 53.8% | 24% | 1.59% | 11.47% | -7.82% |
| FETUSDT | 4h | tuned | 27 ⚠ | 42.9% | 22% | -0.45% | 9.27% | -9.06% |
| FETUSDT | 1D | default | 20 ⚠ | 26.3% | 5% | -3.70% | 13.43% | -16.84% |
| FETUSDT | 1D | tuned | 19 ⚠ | 27.8% | 5% | -4.77% | 13.38% | -18.09% |
| PEPEUSDT | 1h | default | 33 | 44.4% | 45% | -0.63% | 2.93% | -3.70% |
| PEPEUSDT | 1h | tuned | 32 | 47.1% | 47% | -0.62% | 2.96% | -3.69% |
| PEPEUSDT | 4h | default | 28 ⚠ | 50.0% | 36% | -0.30% | 8.22% | -6.85% |
| PEPEUSDT | 4h | tuned | 23 ⚠ | 46.7% | 35% | -0.97% | 7.81% | -6.59% |
| PEPEUSDT | 1D | default | 5 ⚠ | 75.0% | 20% | 5.67% | 16.19% | -5.92% |
| PEPEUSDT | 1D | tuned | 5 ⚠ | 75.0% | 20% | 2.51% | 17.41% | -6.06% |
| LTCUSDT | 1h | default | 48 | 47.4% | 60% | -0.10% | 2.04% | -2.18% |
| LTCUSDT | 1h | tuned | 49 | 47.4% | 61% | -0.02% | 2.16% | -2.23% |
| LTCUSDT | 4h | default | 36 | 28.6% | 22% | -2.01% | 4.63% | -6.65% |
| LTCUSDT | 4h | tuned | 29 ⚠ | 27.3% | 24% | -2.40% | 4.27% | -7.02% |
| LTCUSDT | 1D | default | 18 ⚠ | 37.5% | 11% | -2.43% | 6.43% | -9.13% |
| LTCUSDT | 1D | tuned | 17 ⚠ | 42.9% | 18% | -1.29% | 7.15% | -8.58% |
| TONUSDT | 1h | default | 36 | 46.7% | 58% | 0.52% | 4.18% | -3.01% |
| TONUSDT | 1h | tuned | 33 | 58.3% | 64% | 1.08% | 4.10% | -2.68% |
| TONUSDT | 4h | default | 17 ⚠ | 58.3% | 29% | 1.06% | 8.48% | -4.41% |
| TONUSDT | 4h | tuned | 16 ⚠ | 63.6% | 31% | 1.32% | 8.80% | -4.36% |
| TONUSDT | 1D | default | 2 ⚠ | 0.0% | 50% | -6.52% | 5.81% | -14.92% |
| TONUSDT | 1D | tuned | 2 ⚠ | 0.0% | 50% | -6.52% | 5.81% | -14.92% |
| APTUSDT | 1h | default | 62 | 36.1% | 42% | -0.71% | 3.03% | -3.42% |
| APTUSDT | 1h | tuned | 59 | 34.4% | 46% | -0.62% | 3.04% | -3.34% |
| APTUSDT | 4h | default | 25 ⚠ | 57.1% | 16% | -1.61% | 8.15% | -9.50% |
| APTUSDT | 4h | tuned | 18 ⚠ | 60.0% | 17% | -1.36% | 8.79% | -9.48% |
| APTUSDT | 1D | default | 5 ⚠ | 60.0% | 0% | 5.63% | 14.96% | -10.21% |
| APTUSDT | 1D | tuned | 5 ⚠ | 60.0% | 0% | 5.63% | 14.96% | -10.21% |
| UNIUSDT | 1h | default | 59 | 37.5% | 32% | -0.30% | 4.04% | -3.83% |
| UNIUSDT | 1h | tuned | 57 | 34.2% | 33% | -0.63% | 3.75% | -4.00% |
| UNIUSDT | 4h | default | 28 ⚠ | 41.2% | 39% | -2.68% | 5.97% | -10.47% |
| UNIUSDT | 4h | tuned | 21 ⚠ | 50.0% | 43% | -0.54% | 7.12% | -8.36% |
| UNIUSDT | 1D | default | 6 ⚠ | 50.0% | 33% | -1.59% | 9.65% | -11.72% |
| UNIUSDT | 1D | tuned | 7 ⚠ | 50.0% | 43% | -1.39% | 8.84% | -10.95% |
| TRXUSDT | 1h | default | 30 | 100.0% | 97% | 0.14% | 0.81% | -0.67% |
| TRXUSDT | 1h | tuned | 39 | 100.0% | 95% | 0.23% | 0.88% | -0.63% |
| TRXUSDT | 4h | default | 20 ⚠ | 16.7% | 70% | -0.36% | 1.14% | -2.01% |
| TRXUSDT | 4h | tuned | 20 ⚠ | 16.7% | 70% | -0.36% | 1.14% | -2.01% |
| TRXUSDT | 1D | default | 7 ⚠ | 50.0% | 14% | 1.05% | 6.55% | -4.43% |
| TRXUSDT | 1D | tuned | 6 ⚠ | 40.0% | 17% | 0.60% | 6.25% | -5.35% |
| SHIBUSDT | 1h | default | 45 | 55.0% | 56% | 0.54% | 3.19% | -2.15% |
| SHIBUSDT | 1h | tuned | 41 | 52.6% | 54% | 0.41% | 3.15% | -2.07% |
| SHIBUSDT | 4h | default | 25 ⚠ | 36.8% | 24% | -1.68% | 6.13% | -5.75% |
| SHIBUSDT | 4h | tuned | 20 ⚠ | 40.0% | 25% | -1.68% | 6.78% | -5.89% |
| SHIBUSDT | 1D | default | 12 ⚠ | 63.6% | 8% | 2.04% | 10.55% | -7.68% |
| SHIBUSDT | 1D | tuned | 12 ⚠ | 63.6% | 8% | 2.04% | 10.55% | -7.68% |

## RSI divergence (out-of-sample)

| TF | Type | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | 981 | 46.6% | 45% | -0.04% | 3.06% | -3.41% |
| 1h | Hidden Bullish | 952 | 45.8% | 52% | 0.12% | 3.47% | -3.18% |
| 1h | Regular Bearish | 870 | 55.2% | 45% | -0.18% | 3.18% | -3.72% |
| 1h | Hidden Bearish | 1073 | 55.1% | 50% | 0.20% | 3.32% | -2.98% |
| 4h | Regular Bullish | 565 | 36.2% | 25% | -1.49% | 6.27% | -8.38% |
| 4h | Hidden Bullish | 459 | 34.5% | 29% | -1.25% | 5.62% | -6.68% |
| 4h | Regular Bearish | 410 | 55.4% | 27% | 0.25% | 6.22% | -6.62% |
| 4h | Hidden Bearish | 674 | 65.0% | 28% | 1.71% | 7.57% | -5.36% |
| 1D | Regular Bullish | 141 | 31.1% | 13% | -3.95% | 9.82% | -12.41% |
| 1D | Hidden Bullish | 135 | 38.2% | 19% | -3.43% | 8.82% | -11.00% |
| 1D | Regular Bearish | 96 | 55.4% | 14% | -0.21% | 10.40% | -10.84% |
| 1D | Hidden Bearish | 169 | 65.1% | 14% | 2.62% | 12.85% | -10.63% |

### By symbol × timeframe, all divergence types

| Symbol | TF | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | 157 | 44.2% | 67% | -0.17% | 1.79% | -1.92% |
| BTCUSDT | 4h | 104 | 55.0% | 42% | 0.07% | 4.15% | -3.90% |
| BTCUSDT | 1D | 26 ⚠ | 55.6% | 31% | 0.99% | 7.09% | -4.63% |
| ETHUSDT | 1h | 168 | 52.2% | 60% | 0.06% | 2.41% | -2.34% |
| ETHUSDT | 4h | 101 | 43.3% | 34% | -0.93% | 4.46% | -5.98% |
| ETHUSDT | 1D | 27 ⚠ | 40.9% | 19% | -3.50% | 6.52% | -9.70% |
| SOLUSDT | 1h | 148 | 47.8% | 55% | -0.21% | 2.41% | -2.60% |
| SOLUSDT | 4h | 97 | 50.0% | 28% | 0.31% | 5.44% | -4.98% |
| SOLUSDT | 1D | 23 ⚠ | 36.8% | 17% | -3.00% | 8.51% | -12.15% |
| XRPUSDT | 1h | 149 | 40.8% | 52% | -0.58% | 2.22% | -2.99% |
| XRPUSDT | 4h | 79 | 55.1% | 38% | 0.47% | 5.59% | -4.65% |
| XRPUSDT | 1D | 29 ⚠ | 61.5% | 10% | -0.26% | 13.51% | -11.39% |
| BNBUSDT | 1h | 137 | 41.7% | 74% | 0.04% | 1.89% | -1.83% |
| BNBUSDT | 4h | 65 | 51.2% | 37% | 0.15% | 4.11% | -4.64% |
| BNBUSDT | 1D | 23 ⚠ | 40.0% | 35% | -0.47% | 5.86% | -5.79% |
| DOGEUSDT | 1h | 159 | 52.2% | 58% | 0.07% | 2.50% | -2.75% |
| DOGEUSDT | 4h | 83 | 50.0% | 20% | -0.14% | 5.78% | -6.42% |
| DOGEUSDT | 1D | 32 | 58.3% | 25% | 0.17% | 11.47% | -9.09% |
| ADAUSDT | 1h | 152 | 47.3% | 40% | -0.21% | 3.18% | -3.38% |
| ADAUSDT | 4h | 80 | 43.1% | 19% | -0.59% | 6.52% | -7.01% |
| ADAUSDT | 1D | 18 ⚠ | 41.2% | 6% | -0.54% | 13.86% | -10.72% |
| AVAXUSDT | 1h | 162 | 52.9% | 46% | 0.07% | 3.19% | -3.07% |
| AVAXUSDT | 4h | 91 | 58.1% | 32% | 0.70% | 7.34% | -6.39% |
| AVAXUSDT | 1D | 22 ⚠ | 35.0% | 9% | -4.59% | 8.26% | -13.75% |
| LINKUSDT | 1h | 150 | 58.9% | 51% | 0.32% | 2.82% | -2.70% |
| LINKUSDT | 4h | 89 | 46.3% | 25% | 0.20% | 5.34% | -6.06% |
| LINKUSDT | 1D | 26 ⚠ | 50.0% | 0% | -0.39% | 12.57% | -12.74% |
| SUIUSDT | 1h | 167 | 50.0% | 46% | -0.05% | 3.53% | -3.74% |
| SUIUSDT | 4h | 88 | 47.9% | 17% | 0.46% | 7.36% | -6.58% |
| SUIUSDT | 1D | 10 ⚠ | 40.0% | 0% | -2.22% | 10.27% | -10.70% |
| DOTUSDT | 1h | 144 | 47.4% | 47% | 0.06% | 2.95% | -2.93% |
| DOTUSDT | 4h | 94 | 43.8% | 22% | -0.22% | 6.32% | -7.62% |
| DOTUSDT | 1D | 20 ⚠ | 50.0% | 20% | 0.05% | 13.14% | -9.77% |
| NEARUSDT | 1h | 180 | 51.2% | 29% | 0.26% | 5.06% | -4.75% |
| NEARUSDT | 4h | 101 | 50.6% | 24% | 0.13% | 9.12% | -9.36% |
| NEARUSDT | 1D | 20 ⚠ | 61.1% | 10% | 2.75% | 13.75% | -12.09% |
| INJUSDT | 1h | 185 | 44.4% | 32% | -0.17% | 4.32% | -4.55% |
| INJUSDT | 4h | 90 | 45.1% | 21% | -0.95% | 8.38% | -8.68% |
| INJUSDT | 1D | 26 ⚠ | 60.9% | 12% | 5.06% | 16.58% | -9.85% |
| OPUSDT | 1h | 168 | 52.6% | 42% | 0.15% | 3.82% | -3.84% |
| OPUSDT | 4h | 101 | 45.8% | 18% | -0.21% | 7.65% | -8.94% |
| OPUSDT | 1D | 23 ⚠ | 36.8% | 17% | -4.92% | 8.93% | -15.68% |
| ARBUSDT | 1h | 165 | 53.0% | 39% | 0.48% | 4.62% | -4.12% |
| ARBUSDT | 4h | 94 | 47.5% | 15% | -0.80% | 9.19% | -8.88% |
| ARBUSDT | 1D | 12 ⚠ | 36.4% | 8% | -3.77% | 8.41% | -13.62% |
| PENDLEUSDT | 1h | 164 | 55.9% | 32% | 0.41% | 3.99% | -3.80% |
| PENDLEUSDT | 4h | 72 | 52.5% | 18% | -0.38% | 8.17% | -8.11% |
| PENDLEUSDT | 1D | 15 ⚠ | 60.0% | 0% | 0.18% | 14.67% | -12.85% |
| WIFUSDT | 1h | 159 | 59.8% | 45% | 0.60% | 3.95% | -3.63% |
| WIFUSDT | 4h | 61 | 52.4% | 31% | -0.43% | 6.60% | -6.70% |
| WIFUSDT | 1D | 13 ⚠ | 30.8% | 0% | -3.64% | 11.00% | -11.46% |
| FETUSDT | 1h | 170 | 47.1% | 39% | -0.23% | 3.91% | -4.35% |
| FETUSDT | 4h | 77 | 53.2% | 19% | 1.56% | 10.24% | -7.78% |
| FETUSDT | 1D | 30 | 42.3% | 13% | -4.68% | 13.03% | -21.83% |
| PEPEUSDT | 1h | 156 | 51.5% | 34% | 0.06% | 4.00% | -4.08% |
| PEPEUSDT | 4h | 74 | 51.9% | 27% | -0.12% | 7.11% | -8.21% |
| PEPEUSDT | 1D | 14 ⚠ | 53.8% | 7% | 0.46% | 12.36% | -11.74% |
| LTCUSDT | 1h | 161 | 46.3% | 66% | -0.16% | 2.23% | -2.42% |
| LTCUSDT | 4h | 79 | 44.2% | 34% | -0.34% | 4.89% | -5.52% |
| LTCUSDT | 1D | 28 ⚠ | 18.2% | 21% | -5.44% | 7.04% | -12.29% |
| TONUSDT | 1h | 122 | 45.9% | 50% | -0.41% | 3.33% | -3.86% |
| TONUSDT | 4h | 36 | 57.7% | 28% | -0.03% | 6.55% | -5.19% |
| TONUSDT | 1D | 7 ⚠ | 80.0% | 29% | 7.97% | 15.55% | -10.42% |
| APTUSDT | 1h | 162 | 49.5% | 39% | -0.31% | 3.42% | -3.70% |
| APTUSDT | 4h | 86 | 46.4% | 20% | -1.69% | 6.31% | -9.36% |
| APTUSDT | 1D | 15 ⚠ | 46.2% | 13% | -3.12% | 8.33% | -10.91% |
| UNIUSDT | 1h | 158 | 57.9% | 40% | 0.46% | 4.41% | -3.91% |
| UNIUSDT | 4h | 103 | 43.8% | 22% | 0.24% | 9.12% | -7.97% |
| UNIUSDT | 1D | 29 ⚠ | 51.7% | 0% | -1.10% | 11.83% | -12.87% |
| TRXUSDT | 1h | 99 | 40.0% | 90% | -0.21% | 0.87% | -1.07% |
| TRXUSDT | 4h | 88 | 48.3% | 67% | 0.11% | 1.85% | -1.82% |
| TRXUSDT | 1D | 28 ⚠ | 66.7% | 25% | 1.17% | 6.94% | -4.30% |
| SHIBUSDT | 1h | 134 | 58.7% | 53% | 0.34% | 2.89% | -2.59% |
| SHIBUSDT | 4h | 75 | 46.3% | 28% | 0.72% | 5.10% | -5.18% |
| SHIBUSDT | 1D | 25 ⚠ | 50.0% | 20% | -0.45% | 10.61% | -10.79% |

## Appendix: full period, live defaults, by pattern × timeframe × symbol

Covers all bars (in-sample + out-of-sample), so nothing here was tuned. Use it for sample sizes, not as an out-of-sample result.

| TF | Pattern | Symbol | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bull Flag | ETHUSDT | 7 ⚠ | 100.0% | 43% | 4.43% | 8.38% | -1.07% |
| 1h | Bull Flag | SOLUSDT | 7 ⚠ | 75.0% | 43% | 1.28% | 3.03% | -2.00% |
| 1h | Bull Flag | XRPUSDT | 6 ⚠ | 100.0% | 67% | 1.29% | 3.74% | -2.22% |
| 1h | Bull Flag | BNBUSDT | 5 ⚠ | 40.0% | 0% | -0.44% | 3.29% | -2.98% |
| 1h | Bull Flag | DOGEUSDT | 7 ⚠ | 60.0% | 29% | 0.30% | 4.67% | -3.62% |
| 1h | Bull Flag | ADAUSDT | 8 ⚠ | 66.7% | 25% | 2.89% | 5.86% | -1.93% |
| 1h | Bull Flag | AVAXUSDT | 19 ⚠ | 50.0% | 37% | -0.27% | 2.99% | -3.94% |
| 1h | Bull Flag | LINKUSDT | 11 ⚠ | 60.0% | 55% | 1.22% | 4.67% | -2.93% |
| 1h | Bull Flag | SUIUSDT | 9 ⚠ | 57.1% | 22% | 1.56% | 7.12% | -3.59% |
| 1h | Bull Flag | DOTUSDT | 9 ⚠ | 50.0% | 33% | -0.37% | 4.23% | -3.95% |
| 1h | Bull Flag | NEARUSDT | 10 ⚠ | 71.4% | 30% | 3.66% | 5.93% | -3.30% |
| 1h | Bull Flag | INJUSDT | 10 ⚠ | 25.0% | 20% | -3.08% | 2.37% | -6.33% |
| 1h | Bull Flag | OPUSDT | 10 ⚠ | 28.6% | 30% | -1.37% | 2.93% | -4.23% |
| 1h | Bull Flag | ARBUSDT | 12 ⚠ | 63.6% | 8% | 1.95% | 6.52% | -3.37% |
| 1h | Bull Flag | PENDLEUSDT | 19 ⚠ | 41.7% | 37% | -0.42% | 4.06% | -4.66% |
| 1h | Bull Flag | WIFUSDT | 12 ⚠ | 55.6% | 25% | 0.09% | 4.59% | -5.01% |
| 1h | Bull Flag | FETUSDT | 22 ⚠ | 46.7% | 32% | 0.32% | 4.81% | -4.05% |
| 1h | Bull Flag | PEPEUSDT | 17 ⚠ | 66.7% | 29% | 0.55% | 6.57% | -5.99% |
| 1h | Bull Flag | LTCUSDT | 6 ⚠ | 40.0% | 17% | -3.45% | 3.05% | -6.48% |
| 1h | Bull Flag | TONUSDT | 5 ⚠ | 0.0% | 60% | -3.29% | 4.91% | -5.74% |
| 1h | Bull Flag | APTUSDT | 8 ⚠ | 40.0% | 38% | -0.10% | 3.28% | -3.37% |
| 1h | Bull Flag | UNIUSDT | 14 ⚠ | 55.6% | 36% | 2.85% | 6.45% | -2.80% |
| 1h | Bull Flag | TRXUSDT | 1 ⚠ | 100.0% | 0% | 3.78% | 5.28% | -0.52% |
| 1h | Bull Flag | SHIBUSDT | 7 ⚠ | 66.7% | 57% | 0.39% | 2.69% | -2.82% |
| 1h | Bear Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bear Flag | ETHUSDT | 5 ⚠ | 50.0% | 60% | 0.35% | 3.12% | -2.03% |
| 1h | Bear Flag | SOLUSDT | 7 ⚠ | 60.0% | 29% | -0.63% | 2.81% | -4.18% |
| 1h | Bear Flag | XRPUSDT | 4 ⚠ | 100.0% | 75% | 1.56% | 3.85% | -1.96% |
| 1h | Bear Flag | BNBUSDT | 2 ⚠ | – | 100% | 0.86% | 2.29% | -4.63% |
| 1h | Bear Flag | DOGEUSDT | 12 ⚠ | 66.7% | 50% | 0.55% | 3.50% | -4.13% |
| 1h | Bear Flag | ADAUSDT | 16 ⚠ | 50.0% | 38% | -0.30% | 3.08% | -5.01% |
| 1h | Bear Flag | AVAXUSDT | 11 ⚠ | 50.0% | 45% | -0.22% | 3.15% | -3.26% |
| 1h | Bear Flag | LINKUSDT | 14 ⚠ | 55.6% | 36% | 0.32% | 3.37% | -3.44% |
| 1h | Bear Flag | SUIUSDT | 13 ⚠ | 37.5% | 38% | -1.94% | 3.15% | -6.18% |
| 1h | Bear Flag | DOTUSDT | 8 ⚠ | 50.0% | 50% | -0.81% | 2.48% | -3.74% |
| 1h | Bear Flag | NEARUSDT | 13 ⚠ | 37.5% | 38% | -0.10% | 3.98% | -4.74% |
| 1h | Bear Flag | INJUSDT | 16 ⚠ | 33.3% | 44% | -1.86% | 3.01% | -4.93% |
| 1h | Bear Flag | OPUSDT | 12 ⚠ | 37.5% | 33% | -1.41% | 2.89% | -5.74% |
| 1h | Bear Flag | ARBUSDT | 17 ⚠ | 44.4% | 47% | 0.27% | 4.61% | -4.10% |
| 1h | Bear Flag | PENDLEUSDT | 12 ⚠ | 50.0% | 17% | -1.90% | 3.81% | -6.48% |
| 1h | Bear Flag | WIFUSDT | 18 ⚠ | 18.2% | 39% | -1.65% | 4.00% | -5.79% |
| 1h | Bear Flag | FETUSDT | 18 ⚠ | 63.6% | 39% | 0.08% | 4.33% | -4.38% |
| 1h | Bear Flag | PEPEUSDT | 13 ⚠ | 50.0% | 38% | 0.31% | 4.74% | -4.02% |
| 1h | Bear Flag | LTCUSDT | 5 ⚠ | 50.0% | 60% | -0.91% | 3.28% | -2.19% |
| 1h | Bear Flag | TONUSDT | 5 ⚠ | 66.7% | 40% | 0.16% | 3.63% | -2.06% |
| 1h | Bear Flag | APTUSDT | 9 ⚠ | 66.7% | 33% | 1.94% | 6.23% | -5.23% |
| 1h | Bear Flag | UNIUSDT | 6 ⚠ | 40.0% | 17% | 0.52% | 3.76% | -3.00% |
| 1h | Bear Flag | TRXUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bear Flag | SHIBUSDT | 6 ⚠ | 0.0% | 50% | -1.95% | 1.33% | -4.09% |
| 1h | Rising Wedge | BTCUSDT | 80 | 59.1% | 73% | 0.16% | 1.70% | -1.54% |
| 1h | Rising Wedge | ETHUSDT | 76 | 43.3% | 61% | -0.29% | 2.28% | -2.84% |
| 1h | Rising Wedge | SOLUSDT | 114 | 57.4% | 46% | 0.33% | 2.79% | -2.61% |
| 1h | Rising Wedge | XRPUSDT | 75 | 55.6% | 52% | 0.27% | 2.98% | -2.38% |
| 1h | Rising Wedge | BNBUSDT | 93 | 46.4% | 70% | 0.01% | 1.84% | -1.59% |
| 1h | Rising Wedge | DOGEUSDT | 91 | 48.1% | 43% | 0.21% | 4.00% | -3.32% |
| 1h | Rising Wedge | ADAUSDT | 76 | 54.8% | 45% | -0.34% | 2.80% | -3.34% |
| 1h | Rising Wedge | AVAXUSDT | 72 | 55.8% | 40% | 0.41% | 3.54% | -2.79% |
| 1h | Rising Wedge | LINKUSDT | 80 | 37.2% | 46% | -0.40% | 2.83% | -2.95% |
| 1h | Rising Wedge | SUIUSDT | 83 | 56.3% | 42% | 0.43% | 4.15% | -3.37% |
| 1h | Rising Wedge | DOTUSDT | 77 | 54.3% | 40% | 0.11% | 3.20% | -3.32% |
| 1h | Rising Wedge | NEARUSDT | 78 | 47.3% | 29% | -0.17% | 4.24% | -4.33% |
| 1h | Rising Wedge | INJUSDT | 58 | 47.4% | 34% | -0.51% | 3.91% | -4.27% |
| 1h | Rising Wedge | OPUSDT | 84 | 59.3% | 36% | 0.26% | 4.07% | -3.71% |
| 1h | Rising Wedge | ARBUSDT | 80 | 34.6% | 35% | -1.23% | 3.22% | -4.57% |
| 1h | Rising Wedge | PENDLEUSDT | 68 | 52.5% | 41% | 0.16% | 4.47% | -4.00% |
| 1h | Rising Wedge | WIFUSDT | 56 | 54.1% | 34% | 0.25% | 4.46% | -4.16% |
| 1h | Rising Wedge | FETUSDT | 67 | 48.9% | 30% | -0.05% | 4.32% | -4.30% |
| 1h | Rising Wedge | PEPEUSDT | 75 | 43.1% | 32% | -0.89% | 4.30% | -4.87% |
| 1h | Rising Wedge | LTCUSDT | 99 | 54.3% | 54% | -0.12% | 2.30% | -2.46% |
| 1h | Rising Wedge | TONUSDT | 44 | 54.5% | 50% | 0.75% | 3.48% | -2.96% |
| 1h | Rising Wedge | APTUSDT | 89 | 45.5% | 51% | -0.36% | 2.90% | -3.30% |
| 1h | Rising Wedge | UNIUSDT | 89 | 40.7% | 39% | -0.35% | 3.63% | -3.80% |
| 1h | Rising Wedge | TRXUSDT | 58 | 60.0% | 83% | 0.14% | 1.26% | -1.16% |
| 1h | Rising Wedge | SHIBUSDT | 86 | 40.5% | 51% | 0.01% | 2.82% | -2.70% |
| 1h | Falling Wedge | BTCUSDT | 78 | 57.7% | 67% | 0.16% | 2.14% | -1.78% |
| 1h | Falling Wedge | ETHUSDT | 72 | 45.2% | 57% | -0.15% | 2.84% | -2.88% |
| 1h | Falling Wedge | SOLUSDT | 91 | 40.0% | 56% | -0.35% | 2.76% | -3.07% |
| 1h | Falling Wedge | XRPUSDT | 104 | 43.6% | 63% | -0.17% | 2.55% | -2.53% |
| 1h | Falling Wedge | BNBUSDT | 66 | 47.8% | 65% | 0.41% | 2.21% | -1.68% |
| 1h | Falling Wedge | DOGEUSDT | 81 | 41.5% | 49% | -0.45% | 2.93% | -3.40% |
| 1h | Falling Wedge | ADAUSDT | 88 | 47.2% | 40% | -0.16% | 3.82% | -3.35% |
| 1h | Falling Wedge | AVAXUSDT | 77 | 46.9% | 36% | -0.70% | 2.85% | -4.35% |
| 1h | Falling Wedge | LINKUSDT | 86 | 48.8% | 50% | 0.03% | 3.42% | -2.85% |
| 1h | Falling Wedge | SUIUSDT | 87 | 51.9% | 40% | -0.14% | 3.56% | -3.60% |
| 1h | Falling Wedge | DOTUSDT | 99 | 39.2% | 48% | -0.58% | 2.86% | -3.41% |
| 1h | Falling Wedge | NEARUSDT | 104 | 46.9% | 38% | -0.17% | 4.14% | -4.56% |
| 1h | Falling Wedge | INJUSDT | 101 | 42.6% | 33% | -0.35% | 4.13% | -4.63% |
| 1h | Falling Wedge | OPUSDT | 79 | 58.2% | 30% | 0.85% | 4.68% | -3.70% |
| 1h | Falling Wedge | ARBUSDT | 98 | 45.0% | 39% | 0.48% | 5.02% | -3.95% |
| 1h | Falling Wedge | PENDLEUSDT | 91 | 51.9% | 41% | -0.20% | 4.05% | -4.13% |
| 1h | Falling Wedge | WIFUSDT | 83 | 35.2% | 35% | -1.68% | 4.40% | -6.36% |
| 1h | Falling Wedge | FETUSDT | 119 | 45.8% | 39% | -0.17% | 4.48% | -4.49% |
| 1h | Falling Wedge | PEPEUSDT | 82 | 41.2% | 38% | -1.03% | 3.64% | -4.90% |
| 1h | Falling Wedge | LTCUSDT | 65 | 70.4% | 58% | 0.81% | 3.32% | -2.19% |
| 1h | Falling Wedge | TONUSDT | 67 | 50.0% | 61% | -0.25% | 2.81% | -2.99% |
| 1h | Falling Wedge | APTUSDT | 99 | 46.9% | 35% | 0.12% | 3.81% | -3.39% |
| 1h | Falling Wedge | UNIUSDT | 85 | 38.8% | 42% | -0.59% | 3.44% | -3.94% |
| 1h | Falling Wedge | TRXUSDT | 60 | 76.9% | 78% | 0.40% | 1.47% | -1.10% |
| 1h | Falling Wedge | SHIBUSDT | 86 | 48.8% | 50% | -0.06% | 2.97% | -2.77% |
| 4h | Bull Flag | BTCUSDT | 6 ⚠ | 0.0% | 50% | -1.98% | 2.19% | -4.12% |
| 4h | Bull Flag | ETHUSDT | 10 ⚠ | 66.7% | 40% | -0.24% | 5.20% | -4.84% |
| 4h | Bull Flag | SOLUSDT | 9 ⚠ | 40.0% | 44% | -0.35% | 5.57% | -5.63% |
| 4h | Bull Flag | XRPUSDT | 13 ⚠ | 36.4% | 15% | 0.43% | 5.56% | -5.63% |
| 4h | Bull Flag | BNBUSDT | 6 ⚠ | 50.0% | 0% | 0.58% | 6.78% | -4.27% |
| 4h | Bull Flag | DOGEUSDT | 12 ⚠ | 40.0% | 58% | -0.27% | 6.06% | -5.96% |
| 4h | Bull Flag | ADAUSDT | 10 ⚠ | 44.4% | 10% | -0.64% | 6.55% | -6.35% |
| 4h | Bull Flag | AVAXUSDT | 12 ⚠ | 33.3% | 25% | -2.08% | 5.54% | -8.69% |
| 4h | Bull Flag | LINKUSDT | 14 ⚠ | 27.3% | 21% | -1.88% | 6.11% | -10.90% |
| 4h | Bull Flag | SUIUSDT | 7 ⚠ | 20.0% | 29% | -3.29% | 5.35% | -11.44% |
| 4h | Bull Flag | DOTUSDT | 9 ⚠ | 50.0% | 33% | -0.24% | 5.44% | -6.56% |
| 4h | Bull Flag | NEARUSDT | 10 ⚠ | 44.4% | 10% | -0.51% | 6.75% | -6.81% |
| 4h | Bull Flag | INJUSDT | 18 ⚠ | 23.1% | 28% | -2.71% | 7.26% | -11.31% |
| 4h | Bull Flag | OPUSDT | 10 ⚠ | 28.6% | 30% | 0.51% | 13.83% | -8.10% |
| 4h | Bull Flag | ARBUSDT | 11 ⚠ | 57.1% | 36% | 3.76% | 11.05% | -6.53% |
| 4h | Bull Flag | PENDLEUSDT | 18 ⚠ | 40.0% | 17% | -1.01% | 9.70% | -9.84% |
| 4h | Bull Flag | WIFUSDT | 9 ⚠ | 62.5% | 11% | 5.19% | 11.84% | -5.40% |
| 4h | Bull Flag | FETUSDT | 8 ⚠ | 60.0% | 38% | 3.82% | 18.28% | -8.48% |
| 4h | Bull Flag | PEPEUSDT | 10 ⚠ | 33.3% | 10% | -6.25% | 10.97% | -12.60% |
| 4h | Bull Flag | LTCUSDT | 14 ⚠ | 18.2% | 21% | -3.18% | 4.51% | -8.77% |
| 4h | Bull Flag | TONUSDT | 5 ⚠ | 33.3% | 40% | -2.64% | 4.02% | -7.67% |
| 4h | Bull Flag | APTUSDT | 12 ⚠ | 70.0% | 17% | 2.27% | 9.19% | -6.98% |
| 4h | Bull Flag | UNIUSDT | 18 ⚠ | 42.9% | 22% | -1.47% | 6.70% | -6.42% |
| 4h | Bull Flag | TRXUSDT | 2 ⚠ | 0.0% | 50% | -1.59% | 6.15% | -2.96% |
| 4h | Bull Flag | SHIBUSDT | 12 ⚠ | 27.3% | 8% | -1.54% | 5.94% | -7.71% |
| 4h | Bear Flag | BTCUSDT | 3 ⚠ | 100.0% | 33% | 4.76% | 7.47% | -1.36% |
| 4h | Bear Flag | ETHUSDT | 12 ⚠ | 55.6% | 25% | 1.53% | 4.94% | -4.18% |
| 4h | Bear Flag | SOLUSDT | 16 ⚠ | 35.7% | 13% | -3.07% | 6.09% | -8.31% |
| 4h | Bear Flag | XRPUSDT | 9 ⚠ | 50.0% | 56% | -1.41% | 7.44% | -6.29% |
| 4h | Bear Flag | BNBUSDT | 5 ⚠ | 66.7% | 40% | 0.85% | 4.37% | -2.78% |
| 4h | Bear Flag | DOGEUSDT | 8 ⚠ | 20.0% | 38% | -1.18% | 6.24% | -5.21% |
| 4h | Bear Flag | ADAUSDT | 12 ⚠ | 66.7% | 25% | 2.00% | 6.83% | -5.43% |
| 4h | Bear Flag | AVAXUSDT | 11 ⚠ | 22.2% | 18% | -4.07% | 5.38% | -8.91% |
| 4h | Bear Flag | LINKUSDT | 6 ⚠ | 75.0% | 33% | 0.87% | 6.49% | -4.65% |
| 4h | Bear Flag | SUIUSDT | 12 ⚠ | 81.8% | 8% | 0.32% | 9.83% | -8.47% |
| 4h | Bear Flag | DOTUSDT | 12 ⚠ | 55.6% | 25% | -0.37% | 6.23% | -5.66% |
| 4h | Bear Flag | NEARUSDT | 17 ⚠ | 37.5% | 6% | -5.31% | 6.31% | -12.14% |
| 4h | Bear Flag | INJUSDT | 14 ⚠ | 54.5% | 21% | -2.03% | 7.13% | -10.12% |
| 4h | Bear Flag | OPUSDT | 12 ⚠ | 22.2% | 25% | -3.56% | 7.99% | -8.37% |
| 4h | Bear Flag | ARBUSDT | 12 ⚠ | 40.0% | 17% | -2.82% | 7.55% | -8.74% |
| 4h | Bear Flag | PENDLEUSDT | 15 ⚠ | 54.5% | 27% | 0.14% | 10.63% | -9.36% |
| 4h | Bear Flag | WIFUSDT | 10 ⚠ | 30.0% | 0% | -13.05% | 12.17% | -24.82% |
| 4h | Bear Flag | FETUSDT | 16 ⚠ | 42.9% | 13% | -1.23% | 7.23% | -8.09% |
| 4h | Bear Flag | PEPEUSDT | 11 ⚠ | 55.6% | 18% | 1.20% | 11.66% | -7.06% |
| 4h | Bear Flag | LTCUSDT | 14 ⚠ | 30.0% | 29% | -2.44% | 5.36% | -6.43% |
| 4h | Bear Flag | TONUSDT | 1 ⚠ | 0.0% | 0% | -3.44% | 5.93% | -6.97% |
| 4h | Bear Flag | APTUSDT | 10 ⚠ | 50.0% | 20% | -3.53% | 4.58% | -9.59% |
| 4h | Bear Flag | UNIUSDT | 19 ⚠ | 47.1% | 11% | -0.99% | 7.51% | -8.26% |
| 4h | Bear Flag | TRXUSDT | 0 ⚠ | – | – | – | – | – |
| 4h | Bear Flag | SHIBUSDT | 10 ⚠ | 71.4% | 30% | 0.81% | 6.07% | -5.03% |
| 4h | Rising Wedge | BTCUSDT | 37 | 40.9% | 41% | -0.44% | 3.56% | -3.72% |
| 4h | Rising Wedge | ETHUSDT | 41 | 48.5% | 20% | -0.95% | 4.30% | -4.87% |
| 4h | Rising Wedge | SOLUSDT | 31 | 47.8% | 26% | -0.05% | 6.90% | -6.13% |
| 4h | Rising Wedge | XRPUSDT | 25 ⚠ | 52.9% | 32% | 0.24% | 5.05% | -4.86% |
| 4h | Rising Wedge | BNBUSDT | 41 | 40.0% | 39% | -1.06% | 3.40% | -4.71% |
| 4h | Rising Wedge | DOGEUSDT | 21 ⚠ | 56.3% | 24% | 1.49% | 9.29% | -7.40% |
| 4h | Rising Wedge | ADAUSDT | 43 | 60.6% | 23% | 1.95% | 8.47% | -5.49% |
| 4h | Rising Wedge | AVAXUSDT | 26 ⚠ | 52.2% | 12% | 0.27% | 8.36% | -6.28% |
| 4h | Rising Wedge | LINKUSDT | 37 | 50.0% | 35% | 0.82% | 7.74% | -5.38% |
| 4h | Rising Wedge | SUIUSDT | 34 | 51.9% | 21% | 1.40% | 10.12% | -8.71% |
| 4h | Rising Wedge | DOTUSDT | 30 | 37.5% | 20% | -0.32% | 7.11% | -7.52% |
| 4h | Rising Wedge | NEARUSDT | 35 | 51.6% | 11% | -1.45% | 8.58% | -9.10% |
| 4h | Rising Wedge | INJUSDT | 35 | 63.3% | 14% | 0.75% | 9.68% | -7.75% |
| 4h | Rising Wedge | OPUSDT | 25 ⚠ | 45.8% | 4% | -0.52% | 7.42% | -8.69% |
| 4h | Rising Wedge | ARBUSDT | 28 ⚠ | 42.9% | 25% | -1.81% | 7.31% | -9.54% |
| 4h | Rising Wedge | PENDLEUSDT | 32 | 53.3% | 6% | -0.67% | 9.29% | -11.05% |
| 4h | Rising Wedge | WIFUSDT | 16 ⚠ | 61.5% | 19% | 7.36% | 14.88% | -6.40% |
| 4h | Rising Wedge | FETUSDT | 21 ⚠ | 42.1% | 10% | -3.42% | 9.69% | -13.95% |
| 4h | Rising Wedge | PEPEUSDT | 26 ⚠ | 60.9% | 12% | 3.81% | 13.11% | -7.27% |
| 4h | Rising Wedge | LTCUSDT | 47 | 45.5% | 30% | 0.08% | 6.09% | -5.42% |
| 4h | Rising Wedge | TONUSDT | 21 ⚠ | 69.2% | 38% | 1.36% | 6.60% | -5.36% |
| 4h | Rising Wedge | APTUSDT | 33 | 65.4% | 21% | 1.66% | 8.09% | -5.98% |
| 4h | Rising Wedge | UNIUSDT | 36 | 60.0% | 31% | 1.04% | 8.60% | -5.60% |
| 4h | Rising Wedge | TRXUSDT | 39 | 55.0% | 49% | -1.78% | 2.73% | -5.98% |
| 4h | Rising Wedge | SHIBUSDT | 18 ⚠ | 45.5% | 39% | -1.95% | 5.93% | -7.58% |
| 4h | Falling Wedge | BTCUSDT | 37 | 55.6% | 27% | 0.14% | 4.39% | -3.65% |
| 4h | Falling Wedge | ETHUSDT | 37 | 40.0% | 32% | -1.10% | 4.56% | -5.62% |
| 4h | Falling Wedge | SOLUSDT | 39 | 39.3% | 28% | -0.64% | 5.79% | -6.49% |
| 4h | Falling Wedge | XRPUSDT | 39 | 37.9% | 26% | -1.48% | 4.91% | -6.32% |
| 4h | Falling Wedge | BNBUSDT | 34 | 47.4% | 44% | 0.28% | 4.12% | -3.59% |
| 4h | Falling Wedge | DOGEUSDT | 37 | 50.0% | 35% | -0.92% | 5.76% | -6.45% |
| 4h | Falling Wedge | ADAUSDT | 41 | 44.1% | 17% | -0.76% | 7.50% | -6.49% |
| 4h | Falling Wedge | AVAXUSDT | 48 | 52.6% | 21% | 1.33% | 8.60% | -5.50% |
| 4h | Falling Wedge | LINKUSDT | 41 | 33.3% | 27% | -1.18% | 5.68% | -6.38% |
| 4h | Falling Wedge | SUIUSDT | 39 | 48.1% | 31% | -0.57% | 10.38% | -7.14% |
| 4h | Falling Wedge | DOTUSDT | 46 | 59.0% | 15% | 1.28% | 9.77% | -6.34% |
| 4h | Falling Wedge | NEARUSDT | 42 | 55.6% | 14% | 1.80% | 10.15% | -6.85% |
| 4h | Falling Wedge | INJUSDT | 49 | 38.1% | 14% | -1.18% | 8.70% | -9.03% |
| 4h | Falling Wedge | OPUSDT | 44 | 41.2% | 23% | -2.28% | 7.98% | -9.94% |
| 4h | Falling Wedge | ARBUSDT | 38 | 43.3% | 21% | -2.79% | 7.51% | -10.75% |
| 4h | Falling Wedge | PENDLEUSDT | 37 | 58.6% | 22% | 1.95% | 9.69% | -7.15% |
| 4h | Falling Wedge | WIFUSDT | 29 ⚠ | 19.0% | 28% | -2.39% | 10.02% | -11.69% |
| 4h | Falling Wedge | FETUSDT | 51 | 41.0% | 24% | -0.67% | 8.77% | -8.77% |
| 4h | Falling Wedge | PEPEUSDT | 39 | 41.4% | 26% | -0.52% | 10.12% | -9.35% |
| 4h | Falling Wedge | LTCUSDT | 40 | 48.3% | 28% | 0.41% | 6.43% | -5.80% |
| 4h | Falling Wedge | TONUSDT | 29 ⚠ | 37.5% | 17% | -1.92% | 6.32% | -6.69% |
| 4h | Falling Wedge | APTUSDT | 48 | 53.7% | 15% | -0.27% | 9.31% | -8.18% |
| 4h | Falling Wedge | UNIUSDT | 49 | 55.3% | 22% | -0.18% | 6.46% | -7.11% |
| 4h | Falling Wedge | TRXUSDT | 29 ⚠ | 55.6% | 69% | 0.59% | 2.44% | -1.99% |
| 4h | Falling Wedge | SHIBUSDT | 41 | 37.1% | 15% | -1.51% | 6.88% | -7.44% |
| 1D | Bull Flag | BTCUSDT | 4 ⚠ | 100.0% | 25% | 6.22% | 10.63% | -2.86% |
| 1D | Bull Flag | ETHUSDT | 4 ⚠ | 50.0% | 0% | 6.20% | 14.97% | -6.22% |
| 1D | Bull Flag | SOLUSDT | 8 ⚠ | 0.0% | 25% | -11.30% | 4.40% | -17.00% |
| 1D | Bull Flag | XRPUSDT | 8 ⚠ | 50.0% | 0% | 3.99% | 19.38% | -10.24% |
| 1D | Bull Flag | BNBUSDT | 3 ⚠ | 66.7% | 0% | 4.50% | 14.19% | -3.66% |
| 1D | Bull Flag | DOGEUSDT | 8 ⚠ | 12.5% | 0% | -7.37% | 4.58% | -15.42% |
| 1D | Bull Flag | ADAUSDT | 2 ⚠ | 50.0% | 0% | -3.00% | 11.69% | -8.31% |
| 1D | Bull Flag | AVAXUSDT | 4 ⚠ | 100.0% | 25% | 13.30% | 28.84% | -13.37% |
| 1D | Bull Flag | LINKUSDT | 5 ⚠ | 50.0% | 20% | -2.46% | 11.35% | -12.82% |
| 1D | Bull Flag | SUIUSDT | 5 ⚠ | 80.0% | 0% | 5.15% | 13.09% | -10.58% |
| 1D | Bull Flag | DOTUSDT | 1 ⚠ | 100.0% | 0% | 2.23% | 3.50% | -8.47% |
| 1D | Bull Flag | NEARUSDT | 4 ⚠ | 50.0% | 0% | 7.14% | 19.37% | -12.97% |
| 1D | Bull Flag | INJUSDT | 4 ⚠ | 33.3% | 25% | -4.94% | 10.33% | -17.21% |
| 1D | Bull Flag | OPUSDT | 3 ⚠ | 66.7% | 0% | 10.78% | 29.31% | -7.39% |
| 1D | Bull Flag | ARBUSDT | 1 ⚠ | 0.0% | 0% | -3.19% | 3.51% | -14.57% |
| 1D | Bull Flag | PENDLEUSDT | 2 ⚠ | 50.0% | 0% | -4.95% | 14.13% | -12.98% |
| 1D | Bull Flag | WIFUSDT | 2 ⚠ | 100.0% | 0% | 21.04% | 54.55% | -13.60% |
| 1D | Bull Flag | FETUSDT | 6 ⚠ | 60.0% | 17% | 8.86% | 25.06% | -14.28% |
| 1D | Bull Flag | PEPEUSDT | 3 ⚠ | 100.0% | 0% | 39.14% | 56.53% | -12.09% |
| 1D | Bull Flag | LTCUSDT | 7 ⚠ | 42.9% | 0% | -0.64% | 12.74% | -11.43% |
| 1D | Bull Flag | TONUSDT | 2 ⚠ | 0.0% | 50% | -4.23% | 3.53% | -11.67% |
| 1D | Bull Flag | APTUSDT | 0 ⚠ | – | – | – | – | – |
| 1D | Bull Flag | UNIUSDT | 6 ⚠ | 16.7% | 0% | -11.19% | 8.06% | -16.23% |
| 1D | Bull Flag | TRXUSDT | 4 ⚠ | 66.7% | 25% | 6.11% | 19.70% | -7.36% |
| 1D | Bull Flag | SHIBUSDT | 2 ⚠ | 50.0% | 0% | -6.24% | 8.48% | -14.69% |
| 1D | Bear Flag | BTCUSDT | 5 ⚠ | 0.0% | 40% | -1.88% | 2.85% | -6.35% |
| 1D | Bear Flag | ETHUSDT | 6 ⚠ | 50.0% | 33% | 0.15% | 8.00% | -4.00% |
| 1D | Bear Flag | SOLUSDT | 7 ⚠ | 75.0% | 43% | 6.43% | 16.20% | -9.25% |
| 1D | Bear Flag | XRPUSDT | 9 ⚠ | 66.7% | 33% | 12.68% | 25.16% | -9.55% |
| 1D | Bear Flag | BNBUSDT | 5 ⚠ | 40.0% | 0% | -0.67% | 6.11% | -6.50% |
| 1D | Bear Flag | DOGEUSDT | 7 ⚠ | 83.3% | 14% | 2.53% | 10.24% | -8.38% |
| 1D | Bear Flag | ADAUSDT | 6 ⚠ | 100.0% | 33% | 8.01% | 14.31% | -4.79% |
| 1D | Bear Flag | AVAXUSDT | 8 ⚠ | 83.3% | 25% | 5.60% | 13.10% | -9.32% |
| 1D | Bear Flag | LINKUSDT | 8 ⚠ | 37.5% | 0% | 2.02% | 13.77% | -9.89% |
| 1D | Bear Flag | SUIUSDT | 3 ⚠ | 100.0% | 33% | 8.93% | 20.95% | -8.30% |
| 1D | Bear Flag | DOTUSDT | 7 ⚠ | 71.4% | 0% | 12.51% | 18.54% | -7.16% |
| 1D | Bear Flag | NEARUSDT | 6 ⚠ | 80.0% | 17% | 18.78% | 24.63% | -11.80% |
| 1D | Bear Flag | INJUSDT | 11 ⚠ | 72.7% | 0% | 10.34% | 22.00% | -8.06% |
| 1D | Bear Flag | OPUSDT | 4 ⚠ | 0.0% | 0% | -18.21% | 8.97% | -31.22% |
| 1D | Bear Flag | ARBUSDT | 4 ⚠ | 75.0% | 0% | 4.69% | 20.60% | -6.58% |
| 1D | Bear Flag | PENDLEUSDT | 0 ⚠ | – | – | – | – | – |
| 1D | Bear Flag | WIFUSDT | 3 ⚠ | 100.0% | 33% | 6.06% | 14.25% | -8.92% |
| 1D | Bear Flag | FETUSDT | 7 ⚠ | 16.7% | 14% | -10.96% | 9.73% | -21.89% |
| 1D | Bear Flag | PEPEUSDT | 5 ⚠ | 80.0% | 0% | 4.69% | 16.42% | -14.47% |
| 1D | Bear Flag | LTCUSDT | 10 ⚠ | 55.6% | 10% | -0.31% | 10.36% | -14.40% |
| 1D | Bear Flag | TONUSDT | 1 ⚠ | 100.0% | 0% | 7.29% | 10.83% | -9.95% |
| 1D | Bear Flag | APTUSDT | 5 ⚠ | 25.0% | 20% | -1.98% | 10.82% | -10.79% |
| 1D | Bear Flag | UNIUSDT | 3 ⚠ | 33.3% | 0% | 1.50% | 13.99% | -11.24% |
| 1D | Bear Flag | TRXUSDT | 7 ⚠ | 28.6% | 0% | -2.41% | 7.53% | -8.89% |
| 1D | Bear Flag | SHIBUSDT | 5 ⚠ | 80.0% | 0% | 45.52% | 72.63% | -9.41% |
| 1D | Rising Wedge | BTCUSDT | 21 ⚠ | 66.7% | 29% | 3.52% | 9.22% | -5.60% |
| 1D | Rising Wedge | ETHUSDT | 13 ⚠ | 72.7% | 15% | 1.77% | 12.67% | -10.93% |
| 1D | Rising Wedge | SOLUSDT | 9 ⚠ | 85.7% | 22% | 7.34% | 14.94% | -4.06% |
| 1D | Rising Wedge | XRPUSDT | 4 ⚠ | 66.7% | 25% | 4.19% | 7.27% | -6.03% |
| 1D | Rising Wedge | BNBUSDT | 10 ⚠ | 57.1% | 30% | -1.28% | 7.46% | -6.19% |
| 1D | Rising Wedge | DOGEUSDT | 10 ⚠ | 44.4% | 10% | 3.23% | 17.60% | -12.53% |
| 1D | Rising Wedge | ADAUSDT | 9 ⚠ | 85.7% | 22% | 6.46% | 13.95% | -7.11% |
| 1D | Rising Wedge | AVAXUSDT | 4 ⚠ | 25.0% | 0% | -13.45% | 7.99% | -20.19% |
| 1D | Rising Wedge | LINKUSDT | 7 ⚠ | 42.9% | 0% | -0.22% | 9.95% | -12.50% |
| 1D | Rising Wedge | SUIUSDT | 8 ⚠ | 85.7% | 13% | 8.28% | 17.30% | -6.43% |
| 1D | Rising Wedge | DOTUSDT | 8 ⚠ | 42.9% | 13% | -4.43% | 6.66% | -12.69% |
| 1D | Rising Wedge | NEARUSDT | 4 ⚠ | 50.0% | 0% | 0.74% | 14.49% | -8.05% |
| 1D | Rising Wedge | INJUSDT | 9 ⚠ | 33.3% | 0% | -9.07% | 15.20% | -19.76% |
| 1D | Rising Wedge | OPUSDT | 2 ⚠ | 50.0% | 0% | 2.29% | 17.20% | -4.01% |
| 1D | Rising Wedge | ARBUSDT | 1 ⚠ | 100.0% | 0% | 23.68% | 32.78% | -12.24% |
| 1D | Rising Wedge | PENDLEUSDT | 5 ⚠ | 25.0% | 20% | -7.99% | 10.93% | -12.54% |
| 1D | Rising Wedge | WIFUSDT | 3 ⚠ | 100.0% | 0% | 15.55% | 31.39% | -4.47% |
| 1D | Rising Wedge | FETUSDT | 6 ⚠ | 80.0% | 17% | 4.32% | 14.41% | -9.34% |
| 1D | Rising Wedge | PEPEUSDT | 2 ⚠ | 100.0% | 50% | 2.63% | 9.48% | -5.34% |
| 1D | Rising Wedge | LTCUSDT | 13 ⚠ | 54.5% | 15% | -0.54% | 11.89% | -10.43% |
| 1D | Rising Wedge | TONUSDT | 1 ⚠ | 100.0% | 0% | 21.68% | 22.68% | -0.22% |
| 1D | Rising Wedge | APTUSDT | 3 ⚠ | 100.0% | 0% | 9.58% | 12.24% | -5.68% |
| 1D | Rising Wedge | UNIUSDT | 7 ⚠ | 66.7% | 14% | 3.91% | 12.11% | -11.56% |
| 1D | Rising Wedge | TRXUSDT | 10 ⚠ | 42.9% | 30% | -1.32% | 6.64% | -5.73% |
| 1D | Rising Wedge | SHIBUSDT | 2 ⚠ | 100.0% | 0% | 8.72% | 10.75% | -1.44% |
| 1D | Falling Wedge | BTCUSDT | 12 ⚠ | 33.3% | 25% | -1.00% | 6.01% | -7.15% |
| 1D | Falling Wedge | ETHUSDT | 16 ⚠ | 46.2% | 19% | -2.69% | 9.73% | -13.22% |
| 1D | Falling Wedge | SOLUSDT | 15 ⚠ | 40.0% | 33% | -2.18% | 7.82% | -12.17% |
| 1D | Falling Wedge | XRPUSDT | 15 ⚠ | 69.2% | 13% | 2.89% | 12.54% | -5.65% |
| 1D | Falling Wedge | BNBUSDT | 10 ⚠ | 71.4% | 30% | 0.49% | 8.07% | -8.15% |
| 1D | Falling Wedge | DOGEUSDT | 24 ⚠ | 47.6% | 13% | 6.93% | 19.06% | -9.51% |
| 1D | Falling Wedge | ADAUSDT | 19 ⚠ | 50.0% | 16% | -0.45% | 10.15% | -7.13% |
| 1D | Falling Wedge | AVAXUSDT | 25 ⚠ | 33.3% | 4% | -5.49% | 10.61% | -13.86% |
| 1D | Falling Wedge | LINKUSDT | 14 ⚠ | 18.2% | 21% | -7.11% | 7.31% | -16.28% |
| 1D | Falling Wedge | SUIUSDT | 10 ⚠ | 33.3% | 10% | 3.46% | 16.61% | -12.98% |
| 1D | Falling Wedge | DOTUSDT | 22 ⚠ | 40.0% | 32% | -1.33% | 9.39% | -9.11% |
| 1D | Falling Wedge | NEARUSDT | 23 ⚠ | 45.0% | 13% | -4.02% | 15.88% | -14.23% |
| 1D | Falling Wedge | INJUSDT | 13 ⚠ | 50.0% | 8% | 1.09% | 16.82% | -9.11% |
| 1D | Falling Wedge | OPUSDT | 11 ⚠ | 36.4% | 0% | 1.53% | 16.09% | -12.75% |
| 1D | Falling Wedge | ARBUSDT | 13 ⚠ | 16.7% | 8% | -7.31% | 10.00% | -13.82% |
| 1D | Falling Wedge | PENDLEUSDT | 7 ⚠ | 42.9% | 0% | -2.18% | 19.50% | -21.54% |
| 1D | Falling Wedge | WIFUSDT | 10 ⚠ | 80.0% | 0% | 9.36% | 29.24% | -9.76% |
| 1D | Falling Wedge | FETUSDT | 22 ⚠ | 23.8% | 5% | -4.12% | 15.90% | -18.91% |
| 1D | Falling Wedge | PEPEUSDT | 8 ⚠ | 62.5% | 0% | 7.09% | 18.67% | -8.27% |
| 1D | Falling Wedge | LTCUSDT | 21 ⚠ | 41.2% | 19% | -2.63% | 7.72% | -10.52% |
| 1D | Falling Wedge | TONUSDT | 4 ⚠ | 33.3% | 25% | -3.37% | 5.83% | -9.64% |
| 1D | Falling Wedge | APTUSDT | 10 ⚠ | 22.2% | 10% | -3.92% | 11.63% | -14.17% |
| 1D | Falling Wedge | UNIUSDT | 15 ⚠ | 53.8% | 13% | 0.13% | 12.38% | -10.22% |
| 1D | Falling Wedge | TRXUSDT | 8 ⚠ | 80.0% | 38% | 0.73% | 5.90% | -6.13% |
| 1D | Falling Wedge | SHIBUSDT | 14 ⚠ | 45.5% | 21% | 1.89% | 13.03% | -8.25% |
