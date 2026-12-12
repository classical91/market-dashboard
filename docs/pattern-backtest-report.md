# Pattern Scanner backtest

Generated 2026-12-12T02:19:06.730Z by `node scripts/pattern-backtest.js`. Evidence only: the live `DEFAULTS` in `src/services/pattern-scanner.js` are unchanged.

## Method

- **Data:** Binance spot klines (`data-api.binance.vision`), closed candles only. 10 symbols × 1h / 4h / 1D.
- **Walk-forward:** at every bar the detectors get the same 80 closed candles the live scanner would have had at that close, and nothing later. Pattern window 36, impulse window 20, pivot order 3, minR2 0.35.
- **Look-ahead checks:** 280,399 bar views were checked to end on the current bar with 80 ordered bars, and 67,939 divergence detections were checked to have a second pivot at least 3 bars old (fully confirmed). None failed. The unit tests also check that changing future bars never changes past events.
- **Events:** what `signal-bot.js` logs into the pattern tracker: a flag/wedge on the bar its close first crosses the trendline (`breakoutCrossed`), scored in the breakout direction, with a repeat of the same pattern and direction within 6 bars skipped as the same setup; an RSI divergence the first time its second pivot is newer than the last one seen for that type.
- **Scoring:** same as `pattern-tracker.js`. Entry at the detection close; exit at the candle closing exactly 24h after (1h), 96h after (4h), 240h after (1D); hit ≥ +2%, miss ≤ −2% in the bias direction, otherwise flat. **Hit rate = hits / (hits + misses)**, as on the tracker page. MFE/MAE come from candle highs and lows over the horizon, signed in the bias direction and clamped at 0. An event whose horizon candle is missing from the data is left unscored, as the tracker leaves it pending.
- **Variants:** `default` is the live set (impulseMin 0.04, breakoutBuffer 0.002). ATR variants set impulseMin = k × ATR14% and/or breakoutBuffer = k × ATR14% at each bar; `fixed` keeps that one parameter at its live value. Divergence ignores both parameters, so it has no variants.
- **Out-of-sample:** each series is split by bar at 70%. The ATR variant is picked per timeframe (all symbols pooled) by the best in-sample average directional return with at least 30 in-sample events. In-sample events must also resolve before the split. All tables report the last 30% unless they say otherwise.
- **Caveats:** cells marked ⚠ have fewer than 30 samples and are **inconclusive**. Events close together share forward bars, so samples are not independent and the effective sample size is lower than `n`. No fees or slippage.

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
| DOGEUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.11% | 3.6 | 0.18 |
| DOGEUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.36% | 1.7 | 0.08 |
| DOGEUSDT | 1D | 2717 | 2019-07-05 | 2026-12-11 | 2024-09-17 | 6.92% | 0.6 | 0.03 |
| AVAXUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.17% | 3.4 | 0.17 |
| AVAXUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.49% | 1.6 | 0.08 |
| AVAXUSDT | 1D | 2272 | 2020-09-22 | 2026-12-11 | 2025-01-29 | 7.69% | 0.5 | 0.03 |
| LINKUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.16% | 3.4 | 0.17 |
| LINKUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 2.35% | 1.7 | 0.09 |
| LINKUSDT | 1D | 2887 | 2019-01-16 | 2026-12-11 | 2024-07-28 | 7.45% | 0.5 | 0.03 |
| INJUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.54% | 2.6 | 0.13 |
| INJUSDT | 4h | 8760 | 2022-12-13 | 2026-12-11 | 2025-09-30 | 3.38% | 1.2 | 0.06 |
| INJUSDT | 1D | 2243 | 2020-10-21 | 2026-12-11 | 2025-02-07 | 9.95% | 0.4 | 0.02 |
| WIFUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.72% | 2.3 | 0.12 |
| WIFUSDT | 4h | 6069 | 2024-03-05 | 2026-12-11 | 2026-02-11 | 3.99% | 1.0 | 0.05 |
| WIFUSDT | 1D | 1012 | 2024-03-05 | 2026-12-11 | 2026-02-11 | 10.74% | 0.4 | 0.02 |
| PEPEUSDT | 1h | 17520 | 2024-12-12 | 2026-12-12 | 2026-05-07 | 1.58% | 2.5 | 0.13 |
| PEPEUSDT | 4h | 7898 | 2023-05-05 | 2026-12-11 | 2025-11-12 | 3.70% | 1.1 | 0.05 |
| PEPEUSDT | 1D | 1317 | 2023-05-05 | 2026-12-11 | 2025-11-11 | 9.83% | 0.4 | 0.02 |

A fixed threshold means a different thing on every row: the last two columns show the live impulseMin and breakoutBuffer in units of each series' median ATR.

## Headline: defaults vs tuned ATR variant (out-of-sample)

| TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | default | 501 | 43.2% | 55% | -0.30% | 2.64% | -2.99% |
| 1h | tuned: atr imp=fixed buf=0.25x | 498 | 41.4% | 56% | -0.34% | 2.52% | -2.99% |
| 1h | baseline: long every bar | 52320 | 44.3% | 54% | -0.12% | 2.81% | -2.95% |
| 1h | divergence (all types) | 1593 | 50.5% | 50% | 0.01% | 2.99% | -3.09% |
| 4h | default | 282 | 38.8% | 30% | -1.47% | 5.39% | -6.60% |
| 4h | tuned: atr imp=6x buf=0.1x | 227 | 36.8% | 32% | -1.57% | 5.46% | -6.26% |
| 4h | baseline: long every bar | 24975 | 40.7% | 29% | -0.76% | 5.80% | -6.51% |
| 4h | divergence (all types) | 869 | 50.3% | 30% | -0.08% | 5.93% | -6.11% |
| 1D | default | 127 | 51.9% | 17% | -0.14% | 10.83% | -10.41% |
| 1D | tuned: atr imp=fixed buf=0.1x | 123 | 54.8% | 15% | 0.52% | 11.11% | -9.88% |
| 1D | baseline: long every bar | 6964 | 44.1% | 15% | -0.14% | 10.52% | -10.30% |
| 1D | divergence (all types) | 238 | 49.5% | 14% | -0.67% | 10.80% | -10.45% |

- **1h:** selected `atr imp=fixed buf=0.25x` on in-sample avg -0.18% (n 1289) vs default -0.20% (n 1325).
- **4h:** selected `atr imp=6x buf=0.1x` on in-sample avg 0.68% (n 484) vs default 0.03% (n 618).
- **1D:** selected `atr imp=fixed buf=0.1x` on in-sample avg 2.30% (n 225) vs default 3.06% (n 226): **no ATR variant beat the defaults in-sample**.

Breakout rows pool every pattern and symbol. The baseline is the forward return from going long at every bar. Short-side drift is its negative, so a pattern needs to beat it in its own direction to show an edge.

## What predicts the outcome? (out-of-sample, live defaults)

A hit rate only means something next to what the market gave anyway. **Drift hit rate** is the hit rate of calling the same direction on every bar of the same series over the same period (long for bullish events, short for bearish ones), averaged over the events. **Edge vs drift** is the event's directional return minus that series' average return in the same direction; the ± is a normal-approximation 95% interval and is too narrow, because overlapping events share forward bars. An interval that includes 0 is no evidence of edge. **False breakouts** are breakouts whose close came back inside the broken trendline (extended at its slope) within 3 bars.

### Overall

| TF | Events | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | breakouts (all patterns) | 501 | 43.2% | 50.2% | -0.31% ± 0.35 | 28% |
| 1h | divergence (all types) | 1593 | 50.5% | 50.0% | +0.00% ± 0.21 | n/a |
| 4h | breakouts (all patterns) | 282 | 38.8% | 48.3% | -1.31% ± 0.77 | 30% |
| 4h | divergence (all types) | 869 | 50.3% | 49.8% | -0.08% ± 0.48 | n/a |
| 1D | breakouts (all patterns) | 127 | 51.9% | 48.7% | -0.14% ± 2.36 | 32% |
| 1D | divergence (all types) | 238 | 49.5% | 50.2% | -0.65% ± 1.63 | n/a |

### Does a higher scanner score mean a better outcome?

The score shown on the Pattern Scanner (0–100: trendline fit, compression, impulse size, volume drying up). If it were calibrated, edge would rise from the lowest bucket to the highest.

| TF | Score | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | 0–39 | 125 | 57.7% | 51.0% | +0.46% ± 0.67 | 34% |
| 1h | 40–54 | 250 | 38.8% | 49.8% | -0.59% ± 0.50 | 24% |
| 1h | 55–69 | 113 | 39.6% | 49.9% | -0.48% ± 0.71 | 30% |
| 1h | 70+ | 13 ⚠ | 33.3% | 50.5% | -1.06% ± 2.30 | 23% |
| 4h | 0–39 | 47 | 36.7% | 49.3% | -1.30% ± 1.95 | 40% |
| 4h | 40–54 | 132 | 34.4% | 48.1% | -1.50% ± 1.11 | 24% |
| 4h | 55–69 | 90 | 40.3% | 48.3% | -1.58% ± 1.42 | 34% |
| 4h | 70+ | 13 ⚠ | 100.0% | 46.8% | +2.54% ± 1.57 | 15% |
| 1D | 0–39 | 15 ⚠ | 58.3% | 51.6% | -2.97% ± 7.78 | 27% |
| 1D | 40–54 | 46 | 40.0% | 47.6% | -2.57% ± 4.20 | 43% |
| 1D | 55–69 | 52 | 61.9% | 48.6% | +2.74% ± 3.42 | 21% |
| 1D | 70+ | 14 ⚠ | 50.0% | 49.3% | +0.16% ± 5.73 | 43% |

### Do confirmation filters help?

Not applied by the live scanner; these slices test whether they would have helped. **Breakout volume**: the breakout candle's volume vs the mean of the 20 bars before it (confirmed at ≥ 1.5×). **Higher-timeframe trend**: the next timeframe up (1h → 4h, 4h → 1D) closed above or below its EMA50, using only HTF candles closed by the event's close; 1D has no higher timeframe here.

| TF | Breakouts | n | Hit rate | Drift hit rate | Edge vs drift (±95%) | False breakouts |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | all breakouts | 501 | 43.2% | 50.2% | -0.31% ± 0.35 | 28% |
| 1h | volume ≥ 1.5× | 149 | 36.8% | 50.6% | -0.72% ± 0.54 | 31% |
| 1h | volume < 1.5× | 352 | 45.9% | 49.9% | -0.14% ± 0.44 | 27% |
| 1h | with HTF trend | 219 | 37.2% | 51.8% | -0.51% ± 0.52 | 32% |
| 1h | against HTF trend | 282 | 47.4% | 48.9% | -0.16% ± 0.46 | 25% |
| 1h | volume ≥ 1.5× and with HTF | 82 | 27.5% | 51.2% | -1.25% ± 0.79 | 32% |
| 4h | all breakouts | 282 | 38.8% | 48.3% | -1.31% ± 0.77 | 30% |
| 4h | volume ≥ 1.5× | 82 | 32.8% | 49.0% | -1.99% ± 1.52 | 26% |
| 4h | volume < 1.5× | 200 | 41.5% | 48.0% | -1.03% ± 0.89 | 32% |
| 4h | with HTF trend | 114 | 52.1% | 54.5% | -0.04% ± 1.09 | 33% |
| 4h | against HTF trend | 168 | 30.9% | 44.1% | -2.16% ± 1.04 | 27% |
| 4h | volume ≥ 1.5× and with HTF | 32 | 40.0% | 56.5% | -1.93% ± 2.49 | 38% |
| 1D | all breakouts | 127 | 51.9% | 48.7% | -0.14% ± 2.36 | 32% |
| 1D | volume ≥ 1.5× | 29 ⚠ | 72.0% | 48.6% | +4.99% ± 4.59 | 24% |
| 1D | volume < 1.5× | 98 | 45.7% | 48.7% | -1.66% ± 2.68 | 35% |

### RSI divergence against drift

| TF | Type | Filter | n | Hit rate | Drift hit rate | Edge vs drift (±95%) |
| --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | all | 386 | 48.8% | 43.9% | +0.17% ± 0.41 |
| 1h | Hidden Bullish | all | 416 | 41.2% | 43.8% | -0.11% ± 0.36 |
| 1h | Regular Bearish | all | 354 | 58.6% | 56.1% | -0.10% ± 0.52 |
| 1h | Hidden Bearish | all | 437 | 52.8% | 56.4% | +0.05% ± 0.37 |
| 1h | all types | with HTF trend | 761 | 49.0% | 52.0% | +0.02% ± 0.28 |
| 1h | all types | against HTF trend | 832 | 51.7% | 48.2% | -0.01% ± 0.30 |
| 4h | Regular Bullish | all | 241 | 36.5% | 40.5% | -0.79% ± 1.04 |
| 4h | Hidden Bullish | all | 196 | 38.5% | 40.9% | -0.40% ± 0.90 |
| 4h | Regular Bearish | all | 159 | 56.6% | 58.4% | -0.43% ± 1.06 |
| 4h | Hidden Bearish | all | 273 | 67.4% | 59.4% | +1.00% ± 0.85 |
| 4h | all types | with HTF trend | 436 | 55.0% | 54.4% | +0.41% ± 0.65 |
| 4h | all types | against HTF trend | 433 | 45.8% | 45.2% | -0.56% ± 0.71 |
| 1D | Regular Bullish | all | 56 | 31.3% | 42.9% | -4.98% ± 2.80 |
| 1D | Hidden Bullish | all | 59 | 41.7% | 44.9% | -2.02% ± 2.72 |
| 1D | Regular Bearish | all | 49 | 58.1% | 55.4% | +0.82% ± 4.16 |
| 1D | Hidden Bearish | all | 74 | 63.1% | 56.6% | +2.76% ± 3.10 |

## Variant grid (in-sample → out-of-sample)

### 1h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 1325 | 48.5% | -0.20% | 501 | 43.2% | -0.30% | 2.64% | -2.99% |
| atr imp=fixed buf=0.1x | 1362 | 47.9% | -0.28% | 530 | 43.2% | -0.33% | 2.59% | -2.95% |
| atr imp=fixed buf=0.25x **← selected** | 1289 | 48.3% | -0.18% | 498 | 41.4% | -0.34% | 2.52% | -2.99% |
| atr imp=fixed buf=0.5x | 1190 | 47.9% | -0.22% | 463 | 43.1% | -0.24% | 2.56% | -2.92% |
| atr imp=2x buf=fixed | 1455 | 48.1% | -0.21% | 555 | 43.2% | -0.26% | 2.62% | -2.94% |
| atr imp=2x buf=0.1x | 1498 | 47.9% | -0.26% | 588 | 43.3% | -0.33% | 2.54% | -2.91% |
| atr imp=2x buf=0.25x | 1408 | 47.7% | -0.21% | 548 | 41.8% | -0.30% | 2.52% | -2.95% |
| atr imp=2x buf=0.5x | 1294 | 47.0% | -0.28% | 507 | 43.0% | -0.20% | 2.56% | -2.90% |
| atr imp=3x buf=fixed | 1349 | 48.1% | -0.22% | 519 | 43.5% | -0.27% | 2.60% | -2.94% |
| atr imp=3x buf=0.1x | 1388 | 47.7% | -0.28% | 549 | 43.7% | -0.30% | 2.56% | -2.90% |
| atr imp=3x buf=0.25x | 1310 | 47.9% | -0.20% | 515 | 41.7% | -0.31% | 2.49% | -2.94% |
| atr imp=3x buf=0.5x | 1213 | 47.6% | -0.24% | 477 | 43.6% | -0.19% | 2.54% | -2.84% |
| atr imp=4x buf=fixed | 1270 | 47.7% | -0.23% | 495 | 42.5% | -0.32% | 2.59% | -2.97% |
| atr imp=4x buf=0.1x | 1308 | 47.4% | -0.29% | 526 | 43.3% | -0.33% | 2.56% | -2.92% |
| atr imp=4x buf=0.25x | 1236 | 47.5% | -0.22% | 493 | 40.9% | -0.35% | 2.48% | -2.96% |
| atr imp=4x buf=0.5x | 1153 | 47.4% | -0.25% | 458 | 43.4% | -0.22% | 2.55% | -2.88% |
| atr imp=6x buf=fixed | 1201 | 47.7% | -0.23% | 474 | 42.8% | -0.32% | 2.60% | -2.98% |
| atr imp=6x buf=0.1x | 1234 | 47.4% | -0.30% | 507 | 42.9% | -0.35% | 2.55% | -2.94% |
| atr imp=6x buf=0.25x | 1174 | 47.7% | -0.20% | 472 | 41.0% | -0.37% | 2.47% | -2.98% |
| atr imp=6x buf=0.5x | 1096 | 47.5% | -0.25% | 440 | 43.8% | -0.22% | 2.56% | -2.92% |
| atr imp=8x buf=fixed | 1178 | 47.8% | -0.22% | 470 | 42.3% | -0.34% | 2.58% | -2.99% |
| atr imp=8x buf=0.1x | 1208 | 47.5% | -0.29% | 500 | 42.4% | -0.37% | 2.54% | -2.95% |
| atr imp=8x buf=0.25x | 1154 | 47.8% | -0.20% | 467 | 40.4% | -0.39% | 2.46% | -2.99% |
| atr imp=8x buf=0.5x | 1080 | 47.4% | -0.25% | 434 | 42.9% | -0.25% | 2.54% | -2.94% |

### 4h

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 618 | 47.2% | 0.03% | 282 | 38.8% | -1.47% | 5.39% | -6.60% |
| atr imp=fixed buf=0.1x | 623 | 47.3% | -0.05% | 286 | 39.0% | -1.41% | 5.40% | -6.45% |
| atr imp=fixed buf=0.25x | 603 | 44.9% | -0.43% | 271 | 37.1% | -1.84% | 5.09% | -6.51% |
| atr imp=fixed buf=0.5x | 589 | 44.6% | -0.20% | 240 | 33.3% | -2.02% | 5.09% | -6.71% |
| atr imp=2x buf=fixed | 602 | 47.8% | 0.19% | 282 | 37.5% | -1.45% | 5.32% | -6.38% |
| atr imp=2x buf=0.1x | 607 | 48.1% | 0.12% | 286 | 37.5% | -1.39% | 5.32% | -6.22% |
| atr imp=2x buf=0.25x | 591 | 45.6% | -0.24% | 273 | 36.5% | -1.78% | 5.04% | -6.31% |
| atr imp=2x buf=0.5x | 578 | 45.6% | -0.01% | 241 | 33.3% | -1.89% | 5.01% | -6.52% |
| atr imp=3x buf=fixed | 546 | 48.8% | 0.43% | 256 | 37.9% | -1.51% | 5.37% | -6.48% |
| atr imp=3x buf=0.1x | 548 | 48.8% | 0.38% | 262 | 37.6% | -1.45% | 5.35% | -6.37% |
| atr imp=3x buf=0.25x | 538 | 46.2% | -0.10% | 251 | 37.2% | -1.82% | 5.10% | -6.43% |
| atr imp=3x buf=0.5x | 530 | 46.5% | 0.08% | 218 | 35.0% | -1.82% | 5.22% | -6.53% |
| atr imp=4x buf=fixed | 510 | 49.6% | 0.58% | 234 | 38.4% | -1.44% | 5.57% | -6.31% |
| atr imp=4x buf=0.1x | 515 | 49.7% | 0.58% | 239 | 38.4% | -1.38% | 5.55% | -6.20% |
| atr imp=4x buf=0.25x | 508 | 47.0% | 0.08% | 230 | 37.5% | -1.83% | 5.25% | -6.45% |
| atr imp=4x buf=0.5x | 502 | 46.5% | 0.14% | 202 | 35.1% | -1.86% | 5.30% | -6.55% |
| atr imp=6x buf=fixed | 481 | 49.5% | 0.67% | 221 | 37.0% | -1.63% | 5.49% | -6.35% |
| atr imp=6x buf=0.1x **← selected** | 484 | 49.9% | 0.68% | 227 | 36.8% | -1.57% | 5.46% | -6.26% |
| atr imp=6x buf=0.25x | 480 | 46.8% | 0.08% | 221 | 36.0% | -2.01% | 5.16% | -6.58% |
| atr imp=6x buf=0.5x | 480 | 46.5% | 0.07% | 195 | 34.0% | -1.99% | 5.25% | -6.63% |
| atr imp=8x buf=fixed | 477 | 49.6% | 0.66% | 216 | 37.5% | -1.63% | 5.58% | -6.41% |
| atr imp=8x buf=0.1x | 481 | 50.0% | 0.66% | 222 | 37.3% | -1.57% | 5.54% | -6.31% |
| atr imp=8x buf=0.25x | 477 | 46.9% | 0.07% | 216 | 36.5% | -2.02% | 5.24% | -6.64% |
| atr imp=8x buf=0.5x | 478 | 46.5% | 0.05% | 191 | 34.5% | -2.00% | 5.32% | -6.68% |

### 1D

| Variant | IS n | IS hit | IS avg | OOS n | OOS hit | OOS avg | OOS MFE | OOS MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| default | 226 | 53.9% | 3.06% | 127 | 51.9% | -0.14% | 10.83% | -10.41% |
| atr imp=fixed buf=0.1x **← selected** | 225 | 53.4% | 2.30% | 123 | 54.8% | 0.52% | 11.11% | -9.88% |
| atr imp=fixed buf=0.25x | 222 | 53.0% | 2.15% | 120 | 54.9% | 0.56% | 10.92% | -9.24% |
| atr imp=fixed buf=0.5x | 203 | 52.7% | 1.78% | 103 | 53.5% | -0.82% | 9.42% | -9.96% |
| atr imp=2x buf=fixed | 185 | 51.3% | 1.97% | 114 | 51.0% | -0.30% | 10.55% | -10.47% |
| atr imp=2x buf=0.1x | 185 | 50.3% | 1.08% | 110 | 53.2% | 0.09% | 10.81% | -10.00% |
| atr imp=2x buf=0.25x | 185 | 50.3% | 1.12% | 104 | 53.3% | -0.06% | 10.22% | -9.38% |
| atr imp=2x buf=0.5x | 170 | 51.1% | 0.82% | 90 | 52.0% | -1.70% | 8.70% | -10.25% |
| atr imp=3x buf=fixed | 168 | 50.3% | 1.48% | 99 | 50.0% | -0.48% | 10.50% | -10.54% |
| atr imp=3x buf=0.1x | 168 | 50.4% | 0.72% | 98 | 51.8% | -0.21% | 10.78% | -10.27% |
| atr imp=3x buf=0.25x | 170 | 50.4% | 0.62% | 96 | 53.0% | -0.05% | 10.48% | -9.46% |
| atr imp=3x buf=0.5x | 155 | 50.4% | 0.23% | 86 | 51.4% | -1.81% | 8.71% | -10.40% |
| atr imp=4x buf=fixed | 158 | 50.7% | 1.78% | 94 | 51.3% | -0.34% | 10.85% | -10.75% |
| atr imp=4x buf=0.1x | 158 | 50.8% | 1.00% | 94 | 53.2% | -0.11% | 11.06% | -10.39% |
| atr imp=4x buf=0.25x | 160 | 50.4% | 0.74% | 92 | 54.4% | 0.06% | 10.75% | -9.55% |
| atr imp=4x buf=0.5x | 147 | 50.8% | 0.37% | 82 | 52.9% | -1.77% | 8.93% | -10.54% |
| atr imp=6x buf=fixed | 148 | 50.4% | 1.43% | 90 | 51.3% | -0.53% | 10.98% | -11.00% |
| atr imp=6x buf=0.1x | 148 | 50.0% | 0.74% | 90 | 53.2% | -0.29% | 11.20% | -10.62% |
| atr imp=6x buf=0.25x | 150 | 50.0% | 0.57% | 88 | 54.5% | -0.12% | 10.87% | -9.75% |
| atr imp=6x buf=0.5x | 139 | 50.9% | 0.28% | 79 | 52.2% | -1.90% | 9.15% | -10.70% |
| atr imp=8x buf=fixed | 145 | 51.2% | 1.58% | 90 | 51.3% | -0.53% | 10.98% | -11.00% |
| atr imp=8x buf=0.1x | 146 | 50.8% | 0.88% | 90 | 53.2% | -0.29% | 11.20% | -10.62% |
| atr imp=8x buf=0.25x | 149 | 50.4% | 0.60% | 88 | 54.5% | -0.12% | 10.87% | -9.75% |
| atr imp=8x buf=0.5x | 138 | 51.4% | 0.32% | 79 | 52.2% | -1.90% | 9.15% | -10.70% |

The selection uses only the IS columns. The OOS columns for variants that were not selected are shown for transparency; picking the best of them afterwards would bring back the overfitting the split exists to avoid.

## By pattern × timeframe (out-of-sample)

A pattern can break either way (a Bull Flag can break down), and the event is scored in the breakout direction, so each pattern is split by breakout direction.

| TF | Pattern / breakout | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag ↑ | default | 18 ⚠ | 70.0% | 44% | 1.12% | 4.06% | -3.11% |
| 1h | Bull Flag ↑ | tuned | 17 ⚠ | 66.7% | 47% | 0.87% | 3.82% | -3.21% |
| 1h | Bull Flag ↓ | default | 3 ⚠ | – | 100% | 0.70% | 2.60% | -1.91% |
| 1h | Bull Flag ↓ | tuned | 3 ⚠ | – | 100% | 0.70% | 2.60% | -1.91% |
| 1h | Bear Flag ↑ | default | 1 ⚠ | – | 100% | 0.98% | 5.69% | 0.00% |
| 1h | Bear Flag ↑ | tuned | 1 ⚠ | – | 100% | 0.98% | 5.69% | 0.00% |
| 1h | Bear Flag ↓ | default | 13 ⚠ | 40.0% | 62% | -0.42% | 2.67% | -2.87% |
| 1h | Bear Flag ↓ | tuned | 13 ⚠ | 50.0% | 69% | 0.06% | 3.12% | -2.42% |
| 1h | Rising Wedge ↑ | default | 49 | 17.4% | 53% | -1.36% | 2.77% | -3.06% |
| 1h | Rising Wedge ↑ | tuned | 46 | 19.0% | 54% | -1.29% | 2.65% | -2.97% |
| 1h | Rising Wedge ↓ | default | 176 | 56.2% | 59% | 0.09% | 2.61% | -2.74% |
| 1h | Rising Wedge ↓ | tuned | 177 | 53.4% | 59% | 0.08% | 2.55% | -2.69% |
| 1h | Falling Wedge ↑ | default | 182 | 41.9% | 49% | -0.21% | 2.49% | -3.03% |
| 1h | Falling Wedge ↑ | tuned | 182 | 39.1% | 49% | -0.41% | 2.29% | -3.17% |
| 1h | Falling Wedge ↓ | default | 59 | 21.7% | 61% | -1.37% | 2.58% | -3.71% |
| 1h | Falling Wedge ↓ | tuned | 59 | 19.0% | 64% | -1.18% | 2.51% | -3.47% |
| 4h | Bull Flag ↑ | default | 29 ⚠ | 14.3% | 28% | -4.13% | 2.81% | -10.09% |
| 4h | Bull Flag ↑ | tuned | 5 ⚠ | 0.0% | 60% | -1.68% | 1.66% | -4.16% |
| 4h | Bull Flag ↓ | default | 9 ⚠ | 50.0% | 56% | 0.27% | 3.62% | -5.10% |
| 4h | Bull Flag ↓ | tuned | 0 ⚠ | – | – | – | – | – |
| 4h | Bear Flag ↑ | default | 5 ⚠ | 75.0% | 20% | 1.13% | 4.91% | -3.28% |
| 4h | Bear Flag ↑ | tuned | 0 ⚠ | – | – | – | – | – |
| 4h | Bear Flag ↓ | default | 23 ⚠ | 73.3% | 35% | 2.16% | 7.68% | -5.38% |
| 4h | Bear Flag ↓ | tuned | 0 ⚠ | – | – | – | – | – |
| 4h | Rising Wedge ↑ | default | 12 ⚠ | 30.0% | 17% | -3.00% | 5.70% | -6.28% |
| 4h | Rising Wedge ↑ | tuned | 12 ⚠ | 30.0% | 17% | -3.00% | 5.70% | -6.28% |
| 4h | Rising Wedge ↓ | default | 60 | 58.1% | 28% | 0.81% | 6.99% | -4.95% |
| 4h | Rising Wedge ↓ | tuned | 64 | 59.1% | 31% | 0.87% | 6.84% | -4.78% |
| 4h | Falling Wedge ↑ | default | 121 | 23.5% | 30% | -3.21% | 4.62% | -7.38% |
| 4h | Falling Wedge ↑ | tuned | 123 | 22.4% | 31% | -3.22% | 4.58% | -7.33% |
| 4h | Falling Wedge ↓ | default | 23 ⚠ | 64.3% | 39% | 1.04% | 6.87% | -5.13% |
| 4h | Falling Wedge ↓ | tuned | 23 ⚠ | 64.3% | 39% | 1.17% | 6.99% | -5.14% |
| 1D | Bull Flag ↑ | default | 11 ⚠ | 12.5% | 27% | -8.74% | 4.09% | -16.27% |
| 1D | Bull Flag ↑ | tuned | 8 ⚠ | 16.7% | 25% | -6.04% | 4.31% | -14.62% |
| 1D | Bull Flag ↓ | default | 7 ⚠ | 100.0% | 14% | 9.26% | 14.60% | -4.17% |
| 1D | Bull Flag ↓ | tuned | 7 ⚠ | 100.0% | 14% | 9.10% | 13.95% | -4.34% |
| 1D | Bear Flag ↑ | default | 3 ⚠ | 33.3% | 0% | 8.03% | 22.94% | -10.62% |
| 1D | Bear Flag ↑ | tuned | 3 ⚠ | 33.3% | 0% | 8.03% | 22.94% | -10.62% |
| 1D | Bear Flag ↓ | default | 16 ⚠ | 61.5% | 19% | 2.28% | 10.74% | -5.79% |
| 1D | Bear Flag ↓ | tuned | 15 ⚠ | 66.7% | 20% | 3.35% | 10.56% | -5.38% |
| 1D | Rising Wedge ↑ | default | 8 ⚠ | 75.0% | 0% | 7.72% | 17.97% | -6.45% |
| 1D | Rising Wedge ↑ | tuned | 8 ⚠ | 75.0% | 0% | 7.72% | 17.97% | -6.45% |
| 1D | Rising Wedge ↓ | default | 18 ⚠ | 58.3% | 33% | -3.50% | 7.36% | -10.59% |
| 1D | Rising Wedge ↓ | tuned | 18 ⚠ | 66.7% | 33% | -1.19% | 7.73% | -8.78% |
| 1D | Falling Wedge ↑ | default | 52 | 41.3% | 12% | -1.54% | 10.50% | -12.16% |
| 1D | Falling Wedge ↑ | tuned | 54 | 41.7% | 11% | -2.10% | 10.46% | -12.31% |
| 1D | Falling Wedge ↓ | default | 12 ⚠ | 70.0% | 17% | 2.80% | 13.79% | -9.60% |
| 1D | Falling Wedge ↓ | tuned | 10 ⚠ | 77.8% | 10% | 4.72% | 16.00% | -8.11% |

## By symbol × timeframe, all patterns (out-of-sample)

| Symbol | TF | Set | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTCUSDT | 1h | default | 50 | 64.3% | 72% | 0.15% | 2.08% | -1.87% |
| BTCUSDT | 1h | tuned | 54 | 60.0% | 72% | 0.18% | 1.98% | -1.91% |
| BTCUSDT | 4h | default | 31 | 52.6% | 39% | 0.28% | 4.09% | -3.28% |
| BTCUSDT | 4h | tuned | 31 | 47.1% | 45% | -0.07% | 3.82% | -3.30% |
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
| SOLUSDT | 4h | tuned | 27 ⚠ | 23.8% | 22% | -2.73% | 5.14% | -7.55% |
| SOLUSDT | 1D | default | 19 ⚠ | 50.0% | 47% | -1.20% | 6.58% | -10.58% |
| SOLUSDT | 1D | tuned | 18 ⚠ | 40.0% | 44% | -1.93% | 6.22% | -11.20% |
| XRPUSDT | 1h | default | 56 | 52.2% | 59% | -0.16% | 2.24% | -2.27% |
| XRPUSDT | 1h | tuned | 56 | 50.0% | 57% | -0.18% | 2.18% | -2.36% |
| XRPUSDT | 4h | default | 21 ⚠ | 46.7% | 29% | -0.39% | 5.90% | -5.19% |
| XRPUSDT | 4h | tuned | 19 ⚠ | 50.0% | 26% | -0.29% | 5.42% | -4.94% |
| XRPUSDT | 1D | default | 11 ⚠ | 63.6% | 0% | 1.39% | 14.03% | -8.68% |
| XRPUSDT | 1D | tuned | 10 ⚠ | 70.0% | 0% | 3.06% | 14.86% | -6.90% |
| DOGEUSDT | 1h | default | 48 | 31.8% | 54% | -0.39% | 2.51% | -2.98% |
| DOGEUSDT | 1h | tuned | 47 | 31.8% | 53% | -0.40% | 2.52% | -2.98% |
| DOGEUSDT | 4h | default | 21 ⚠ | 35.7% | 33% | -1.60% | 6.13% | -6.43% |
| DOGEUSDT | 4h | tuned | 16 ⚠ | 54.5% | 31% | 0.13% | 7.74% | -5.67% |
| DOGEUSDT | 1D | default | 17 ⚠ | 68.8% | 6% | 6.50% | 18.02% | -8.23% |
| DOGEUSDT | 1D | tuned | 16 ⚠ | 73.3% | 6% | 8.22% | 18.98% | -6.95% |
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
| INJUSDT | 1h | default | 60 | 38.1% | 30% | -0.58% | 4.08% | -4.75% |
| INJUSDT | 1h | tuned | 53 | 32.4% | 30% | -1.17% | 3.50% | -5.17% |
| INJUSDT | 4h | default | 30 | 34.6% | 13% | -3.29% | 6.27% | -9.68% |
| INJUSDT | 4h | tuned | 23 ⚠ | 35.0% | 13% | -3.68% | 6.61% | -9.16% |
| INJUSDT | 1D | default | 16 ⚠ | 53.3% | 6% | 1.06% | 12.13% | -8.11% |
| INJUSDT | 1D | tuned | 18 ⚠ | 58.8% | 6% | 1.57% | 11.70% | -8.71% |
| WIFUSDT | 1h | default | 49 | 35.7% | 43% | -1.18% | 2.95% | -4.35% |
| WIFUSDT | 1h | tuned | 47 | 33.3% | 43% | -1.31% | 2.87% | -4.44% |
| WIFUSDT | 4h | default | 24 ⚠ | 26.7% | 38% | -0.57% | 5.96% | -5.88% |
| WIFUSDT | 4h | tuned | 18 ⚠ | 20.0% | 44% | -0.66% | 6.33% | -6.39% |
| WIFUSDT | 1D | default | 3 ⚠ | 100.0% | 33% | 14.90% | 28.65% | -3.88% |
| WIFUSDT | 1D | tuned | 3 ⚠ | 100.0% | 33% | 14.90% | 28.65% | -3.88% |
| PEPEUSDT | 1h | default | 33 | 44.4% | 45% | -0.63% | 2.93% | -3.70% |
| PEPEUSDT | 1h | tuned | 32 | 47.1% | 47% | -0.62% | 2.96% | -3.69% |
| PEPEUSDT | 4h | default | 28 ⚠ | 50.0% | 36% | -0.30% | 8.22% | -6.85% |
| PEPEUSDT | 4h | tuned | 23 ⚠ | 46.7% | 35% | -0.84% | 7.93% | -6.60% |
| PEPEUSDT | 1D | default | 5 ⚠ | 75.0% | 20% | 5.67% | 16.19% | -5.92% |
| PEPEUSDT | 1D | tuned | 5 ⚠ | 75.0% | 20% | 2.51% | 17.41% | -6.06% |

## RSI divergence (out-of-sample)

| TF | Type | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Regular Bullish | 386 | 48.8% | 45% | 0.06% | 2.89% | -3.24% |
| 1h | Hidden Bullish | 416 | 41.2% | 56% | -0.23% | 2.80% | -2.85% |
| 1h | Regular Bearish | 354 | 58.6% | 46% | 0.01% | 3.04% | -3.44% |
| 1h | Hidden Bearish | 437 | 52.8% | 51% | 0.17% | 3.21% | -2.90% |
| 4h | Regular Bullish | 241 | 36.5% | 29% | -1.56% | 5.29% | -7.79% |
| 4h | Hidden Bullish | 196 | 38.5% | 31% | -1.15% | 5.19% | -5.94% |
| 4h | Regular Bearish | 159 | 56.6% | 29% | 0.28% | 5.60% | -6.15% |
| 4h | Hidden Bearish | 273 | 67.4% | 30% | 1.78% | 7.23% | -4.73% |
| 1D | Regular Bullish | 56 | 31.3% | 14% | -5.19% | 8.22% | -12.10% |
| 1D | Hidden Bullish | 59 | 41.7% | 19% | -2.19% | 8.96% | -9.96% |
| 1D | Regular Bearish | 49 | 58.1% | 12% | 0.86% | 11.17% | -10.86% |
| 1D | Hidden Bearish | 74 | 63.1% | 12% | 2.94% | 13.98% | -9.31% |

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
| DOGEUSDT | 1h | 159 | 52.2% | 58% | 0.07% | 2.50% | -2.75% |
| DOGEUSDT | 4h | 83 | 50.0% | 20% | -0.14% | 5.78% | -6.42% |
| DOGEUSDT | 1D | 32 | 58.3% | 25% | 0.17% | 11.47% | -9.09% |
| AVAXUSDT | 1h | 162 | 52.9% | 46% | 0.07% | 3.19% | -3.07% |
| AVAXUSDT | 4h | 91 | 58.1% | 32% | 0.70% | 7.34% | -6.39% |
| AVAXUSDT | 1D | 22 ⚠ | 35.0% | 9% | -4.59% | 8.26% | -13.75% |
| LINKUSDT | 1h | 150 | 58.9% | 51% | 0.32% | 2.82% | -2.70% |
| LINKUSDT | 4h | 89 | 46.3% | 25% | 0.20% | 5.34% | -6.06% |
| LINKUSDT | 1D | 26 ⚠ | 50.0% | 0% | -0.39% | 12.57% | -12.74% |
| INJUSDT | 1h | 185 | 44.4% | 32% | -0.17% | 4.32% | -4.55% |
| INJUSDT | 4h | 90 | 45.1% | 21% | -0.95% | 8.38% | -8.68% |
| INJUSDT | 1D | 26 ⚠ | 60.9% | 12% | 5.06% | 16.58% | -9.85% |
| WIFUSDT | 1h | 159 | 59.8% | 45% | 0.60% | 3.95% | -3.63% |
| WIFUSDT | 4h | 61 | 52.4% | 31% | -0.43% | 6.60% | -6.70% |
| WIFUSDT | 1D | 13 ⚠ | 30.8% | 0% | -3.64% | 11.00% | -11.46% |
| PEPEUSDT | 1h | 156 | 51.5% | 34% | 0.06% | 4.00% | -4.08% |
| PEPEUSDT | 4h | 74 | 51.9% | 27% | -0.12% | 7.11% | -8.21% |
| PEPEUSDT | 1D | 14 ⚠ | 53.8% | 7% | 0.46% | 12.36% | -11.74% |

## Appendix: full period, live defaults, by pattern × timeframe × symbol

Covers all bars (in-sample + out-of-sample), so nothing here was tuned. Use it for sample sizes, not as an out-of-sample result.

| TF | Pattern | Symbol | n | Hit rate | Flat | Avg dir. return | Avg MFE | Avg MAE |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1h | Bull Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bull Flag | ETHUSDT | 7 ⚠ | 100.0% | 43% | 4.43% | 8.38% | -1.07% |
| 1h | Bull Flag | SOLUSDT | 7 ⚠ | 75.0% | 43% | 1.28% | 3.03% | -2.00% |
| 1h | Bull Flag | XRPUSDT | 6 ⚠ | 100.0% | 67% | 1.29% | 3.74% | -2.22% |
| 1h | Bull Flag | DOGEUSDT | 7 ⚠ | 60.0% | 29% | 0.30% | 4.67% | -3.62% |
| 1h | Bull Flag | AVAXUSDT | 19 ⚠ | 50.0% | 37% | -0.27% | 2.99% | -3.94% |
| 1h | Bull Flag | LINKUSDT | 11 ⚠ | 60.0% | 55% | 1.22% | 4.67% | -2.93% |
| 1h | Bull Flag | INJUSDT | 10 ⚠ | 25.0% | 20% | -3.08% | 2.37% | -6.33% |
| 1h | Bull Flag | WIFUSDT | 12 ⚠ | 55.6% | 25% | 0.09% | 4.59% | -5.01% |
| 1h | Bull Flag | PEPEUSDT | 17 ⚠ | 66.7% | 29% | 0.55% | 6.57% | -5.99% |
| 1h | Bear Flag | BTCUSDT | 0 ⚠ | – | – | – | – | – |
| 1h | Bear Flag | ETHUSDT | 5 ⚠ | 50.0% | 60% | 0.35% | 3.12% | -2.03% |
| 1h | Bear Flag | SOLUSDT | 7 ⚠ | 60.0% | 29% | -0.63% | 2.81% | -4.18% |
| 1h | Bear Flag | XRPUSDT | 4 ⚠ | 100.0% | 75% | 1.56% | 3.85% | -1.96% |
| 1h | Bear Flag | DOGEUSDT | 12 ⚠ | 66.7% | 50% | 0.55% | 3.50% | -4.13% |
| 1h | Bear Flag | AVAXUSDT | 11 ⚠ | 50.0% | 45% | -0.22% | 3.15% | -3.26% |
| 1h | Bear Flag | LINKUSDT | 14 ⚠ | 55.6% | 36% | 0.32% | 3.37% | -3.44% |
| 1h | Bear Flag | INJUSDT | 16 ⚠ | 33.3% | 44% | -1.86% | 3.01% | -4.93% |
| 1h | Bear Flag | WIFUSDT | 18 ⚠ | 18.2% | 39% | -1.65% | 4.00% | -5.79% |
| 1h | Bear Flag | PEPEUSDT | 13 ⚠ | 50.0% | 38% | 0.31% | 4.74% | -4.02% |
| 1h | Rising Wedge | BTCUSDT | 80 | 59.1% | 73% | 0.16% | 1.70% | -1.54% |
| 1h | Rising Wedge | ETHUSDT | 76 | 43.3% | 61% | -0.29% | 2.28% | -2.84% |
| 1h | Rising Wedge | SOLUSDT | 114 | 57.4% | 46% | 0.33% | 2.79% | -2.61% |
| 1h | Rising Wedge | XRPUSDT | 75 | 55.6% | 52% | 0.27% | 2.98% | -2.38% |
| 1h | Rising Wedge | DOGEUSDT | 91 | 48.1% | 43% | 0.21% | 4.00% | -3.32% |
| 1h | Rising Wedge | AVAXUSDT | 72 | 55.8% | 40% | 0.41% | 3.54% | -2.79% |
| 1h | Rising Wedge | LINKUSDT | 80 | 37.2% | 46% | -0.40% | 2.83% | -2.95% |
| 1h | Rising Wedge | INJUSDT | 58 | 47.4% | 34% | -0.51% | 3.91% | -4.27% |
| 1h | Rising Wedge | WIFUSDT | 56 | 54.1% | 34% | 0.25% | 4.46% | -4.16% |
| 1h | Rising Wedge | PEPEUSDT | 75 | 43.1% | 32% | -0.89% | 4.30% | -4.87% |
| 1h | Falling Wedge | BTCUSDT | 78 | 57.7% | 67% | 0.16% | 2.14% | -1.78% |
| 1h | Falling Wedge | ETHUSDT | 72 | 45.2% | 57% | -0.15% | 2.84% | -2.88% |
| 1h | Falling Wedge | SOLUSDT | 91 | 40.0% | 56% | -0.35% | 2.76% | -3.07% |
| 1h | Falling Wedge | XRPUSDT | 104 | 43.6% | 63% | -0.17% | 2.55% | -2.53% |
| 1h | Falling Wedge | DOGEUSDT | 81 | 41.5% | 49% | -0.45% | 2.93% | -3.40% |
| 1h | Falling Wedge | AVAXUSDT | 77 | 46.9% | 36% | -0.70% | 2.85% | -4.35% |
| 1h | Falling Wedge | LINKUSDT | 86 | 48.8% | 50% | 0.03% | 3.42% | -2.85% |
| 1h | Falling Wedge | INJUSDT | 101 | 42.6% | 33% | -0.35% | 4.13% | -4.63% |
| 1h | Falling Wedge | WIFUSDT | 83 | 35.2% | 35% | -1.68% | 4.40% | -6.36% |
| 1h | Falling Wedge | PEPEUSDT | 82 | 41.2% | 38% | -1.03% | 3.64% | -4.90% |
| 4h | Bull Flag | BTCUSDT | 6 ⚠ | 0.0% | 50% | -1.98% | 2.19% | -4.12% |
| 4h | Bull Flag | ETHUSDT | 10 ⚠ | 66.7% | 40% | -0.24% | 5.20% | -4.84% |
| 4h | Bull Flag | SOLUSDT | 9 ⚠ | 40.0% | 44% | -0.35% | 5.57% | -5.63% |
| 4h | Bull Flag | XRPUSDT | 13 ⚠ | 36.4% | 15% | 0.43% | 5.56% | -5.63% |
| 4h | Bull Flag | DOGEUSDT | 12 ⚠ | 40.0% | 58% | -0.27% | 6.06% | -5.96% |
| 4h | Bull Flag | AVAXUSDT | 12 ⚠ | 33.3% | 25% | -2.08% | 5.54% | -8.69% |
| 4h | Bull Flag | LINKUSDT | 14 ⚠ | 27.3% | 21% | -1.88% | 6.11% | -10.90% |
| 4h | Bull Flag | INJUSDT | 18 ⚠ | 23.1% | 28% | -2.71% | 7.26% | -11.31% |
| 4h | Bull Flag | WIFUSDT | 9 ⚠ | 62.5% | 11% | 5.19% | 11.84% | -5.40% |
| 4h | Bull Flag | PEPEUSDT | 10 ⚠ | 33.3% | 10% | -6.25% | 10.97% | -12.60% |
| 4h | Bear Flag | BTCUSDT | 3 ⚠ | 100.0% | 33% | 4.76% | 7.47% | -1.36% |
| 4h | Bear Flag | ETHUSDT | 12 ⚠ | 55.6% | 25% | 1.53% | 4.94% | -4.18% |
| 4h | Bear Flag | SOLUSDT | 16 ⚠ | 35.7% | 13% | -3.07% | 6.09% | -8.31% |
| 4h | Bear Flag | XRPUSDT | 9 ⚠ | 50.0% | 56% | -1.41% | 7.44% | -6.29% |
| 4h | Bear Flag | DOGEUSDT | 8 ⚠ | 20.0% | 38% | -1.18% | 6.24% | -5.21% |
| 4h | Bear Flag | AVAXUSDT | 11 ⚠ | 22.2% | 18% | -4.07% | 5.38% | -8.91% |
| 4h | Bear Flag | LINKUSDT | 6 ⚠ | 75.0% | 33% | 0.87% | 6.49% | -4.65% |
| 4h | Bear Flag | INJUSDT | 14 ⚠ | 54.5% | 21% | -2.03% | 7.13% | -10.12% |
| 4h | Bear Flag | WIFUSDT | 10 ⚠ | 30.0% | 0% | -13.05% | 12.17% | -24.82% |
| 4h | Bear Flag | PEPEUSDT | 11 ⚠ | 55.6% | 18% | 1.20% | 11.66% | -7.06% |
| 4h | Rising Wedge | BTCUSDT | 37 | 40.9% | 41% | -0.44% | 3.56% | -3.72% |
| 4h | Rising Wedge | ETHUSDT | 41 | 48.5% | 20% | -0.95% | 4.30% | -4.87% |
| 4h | Rising Wedge | SOLUSDT | 31 | 47.8% | 26% | -0.05% | 6.90% | -6.13% |
| 4h | Rising Wedge | XRPUSDT | 25 ⚠ | 52.9% | 32% | 0.24% | 5.05% | -4.86% |
| 4h | Rising Wedge | DOGEUSDT | 21 ⚠ | 56.3% | 24% | 1.49% | 9.29% | -7.40% |
| 4h | Rising Wedge | AVAXUSDT | 26 ⚠ | 52.2% | 12% | 0.27% | 8.36% | -6.28% |
| 4h | Rising Wedge | LINKUSDT | 37 | 50.0% | 35% | 0.82% | 7.74% | -5.38% |
| 4h | Rising Wedge | INJUSDT | 35 | 63.3% | 14% | 0.75% | 9.68% | -7.75% |
| 4h | Rising Wedge | WIFUSDT | 16 ⚠ | 61.5% | 19% | 7.36% | 14.88% | -6.40% |
| 4h | Rising Wedge | PEPEUSDT | 26 ⚠ | 60.9% | 12% | 3.81% | 13.11% | -7.27% |
| 4h | Falling Wedge | BTCUSDT | 37 | 55.6% | 27% | 0.14% | 4.39% | -3.65% |
| 4h | Falling Wedge | ETHUSDT | 37 | 40.0% | 32% | -1.10% | 4.56% | -5.62% |
| 4h | Falling Wedge | SOLUSDT | 39 | 39.3% | 28% | -0.64% | 5.79% | -6.49% |
| 4h | Falling Wedge | XRPUSDT | 39 | 37.9% | 26% | -1.48% | 4.91% | -6.32% |
| 4h | Falling Wedge | DOGEUSDT | 37 | 50.0% | 35% | -0.92% | 5.76% | -6.45% |
| 4h | Falling Wedge | AVAXUSDT | 48 | 52.6% | 21% | 1.33% | 8.60% | -5.50% |
| 4h | Falling Wedge | LINKUSDT | 41 | 33.3% | 27% | -1.18% | 5.68% | -6.38% |
| 4h | Falling Wedge | INJUSDT | 49 | 38.1% | 14% | -1.18% | 8.70% | -9.03% |
| 4h | Falling Wedge | WIFUSDT | 29 ⚠ | 19.0% | 28% | -2.39% | 10.02% | -11.69% |
| 4h | Falling Wedge | PEPEUSDT | 39 | 41.4% | 26% | -0.52% | 10.12% | -9.35% |
| 1D | Bull Flag | BTCUSDT | 4 ⚠ | 100.0% | 25% | 6.22% | 10.63% | -2.86% |
| 1D | Bull Flag | ETHUSDT | 4 ⚠ | 50.0% | 0% | 6.20% | 14.97% | -6.22% |
| 1D | Bull Flag | SOLUSDT | 8 ⚠ | 0.0% | 25% | -11.30% | 4.40% | -17.00% |
| 1D | Bull Flag | XRPUSDT | 8 ⚠ | 50.0% | 0% | 3.99% | 19.38% | -10.24% |
| 1D | Bull Flag | DOGEUSDT | 8 ⚠ | 12.5% | 0% | -7.37% | 4.58% | -15.42% |
| 1D | Bull Flag | AVAXUSDT | 4 ⚠ | 100.0% | 25% | 13.30% | 28.84% | -13.37% |
| 1D | Bull Flag | LINKUSDT | 5 ⚠ | 50.0% | 20% | -2.46% | 11.35% | -12.82% |
| 1D | Bull Flag | INJUSDT | 4 ⚠ | 33.3% | 25% | -4.94% | 10.33% | -17.21% |
| 1D | Bull Flag | WIFUSDT | 2 ⚠ | 100.0% | 0% | 21.04% | 54.55% | -13.60% |
| 1D | Bull Flag | PEPEUSDT | 3 ⚠ | 100.0% | 0% | 39.14% | 56.53% | -12.09% |
| 1D | Bear Flag | BTCUSDT | 5 ⚠ | 0.0% | 40% | -1.88% | 2.85% | -6.35% |
| 1D | Bear Flag | ETHUSDT | 6 ⚠ | 50.0% | 33% | 0.15% | 8.00% | -4.00% |
| 1D | Bear Flag | SOLUSDT | 7 ⚠ | 75.0% | 43% | 6.43% | 16.20% | -9.25% |
| 1D | Bear Flag | XRPUSDT | 9 ⚠ | 66.7% | 33% | 12.68% | 25.16% | -9.55% |
| 1D | Bear Flag | DOGEUSDT | 7 ⚠ | 83.3% | 14% | 2.53% | 10.24% | -8.38% |
| 1D | Bear Flag | AVAXUSDT | 8 ⚠ | 83.3% | 25% | 5.60% | 13.10% | -9.32% |
| 1D | Bear Flag | LINKUSDT | 8 ⚠ | 37.5% | 0% | 2.02% | 13.77% | -9.89% |
| 1D | Bear Flag | INJUSDT | 11 ⚠ | 72.7% | 0% | 10.34% | 22.00% | -8.06% |
| 1D | Bear Flag | WIFUSDT | 3 ⚠ | 100.0% | 33% | 6.06% | 14.25% | -8.92% |
| 1D | Bear Flag | PEPEUSDT | 5 ⚠ | 80.0% | 0% | 4.69% | 16.42% | -14.47% |
| 1D | Rising Wedge | BTCUSDT | 21 ⚠ | 66.7% | 29% | 3.52% | 9.22% | -5.60% |
| 1D | Rising Wedge | ETHUSDT | 13 ⚠ | 72.7% | 15% | 1.77% | 12.67% | -10.93% |
| 1D | Rising Wedge | SOLUSDT | 9 ⚠ | 85.7% | 22% | 7.34% | 14.94% | -4.06% |
| 1D | Rising Wedge | XRPUSDT | 4 ⚠ | 66.7% | 25% | 4.19% | 7.27% | -6.03% |
| 1D | Rising Wedge | DOGEUSDT | 10 ⚠ | 44.4% | 10% | 3.23% | 17.60% | -12.53% |
| 1D | Rising Wedge | AVAXUSDT | 4 ⚠ | 25.0% | 0% | -13.45% | 7.99% | -20.19% |
| 1D | Rising Wedge | LINKUSDT | 7 ⚠ | 42.9% | 0% | -0.22% | 9.95% | -12.50% |
| 1D | Rising Wedge | INJUSDT | 9 ⚠ | 33.3% | 0% | -9.07% | 15.20% | -19.76% |
| 1D | Rising Wedge | WIFUSDT | 3 ⚠ | 100.0% | 0% | 15.55% | 31.39% | -4.47% |
| 1D | Rising Wedge | PEPEUSDT | 2 ⚠ | 100.0% | 50% | 2.63% | 9.48% | -5.34% |
| 1D | Falling Wedge | BTCUSDT | 12 ⚠ | 33.3% | 25% | -1.00% | 6.01% | -7.15% |
| 1D | Falling Wedge | ETHUSDT | 16 ⚠ | 46.2% | 19% | -2.69% | 9.73% | -13.22% |
| 1D | Falling Wedge | SOLUSDT | 15 ⚠ | 40.0% | 33% | -2.18% | 7.82% | -12.17% |
| 1D | Falling Wedge | XRPUSDT | 15 ⚠ | 69.2% | 13% | 2.89% | 12.54% | -5.65% |
| 1D | Falling Wedge | DOGEUSDT | 24 ⚠ | 47.6% | 13% | 6.93% | 19.06% | -9.51% |
| 1D | Falling Wedge | AVAXUSDT | 25 ⚠ | 33.3% | 4% | -5.49% | 10.61% | -13.86% |
| 1D | Falling Wedge | LINKUSDT | 14 ⚠ | 18.2% | 21% | -7.11% | 7.31% | -16.28% |
| 1D | Falling Wedge | INJUSDT | 13 ⚠ | 50.0% | 8% | 1.09% | 16.82% | -9.11% |
| 1D | Falling Wedge | WIFUSDT | 10 ⚠ | 80.0% | 0% | 9.36% | 29.24% | -9.76% |
| 1D | Falling Wedge | PEPEUSDT | 8 ⚠ | 62.5% | 0% | 7.09% | 18.67% | -8.27% |
