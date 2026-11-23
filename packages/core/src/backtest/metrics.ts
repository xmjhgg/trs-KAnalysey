import type { Signal } from '../trading/types.ts';

export const DEFAULT_ROUND_TRIP_POINTS = 10;

export function summarizeTrades(signals: Signal[], quantity = 0.1, roundTripPoints = DEFAULT_ROUND_TRIP_POINTS) {
  const unknown = signals.filter(s => s.exitReason === 'intrabar_conflict' || s.exitReason === 'data_gap');
  const open = signals.filter(s => s.outcome === 'open');
  const closed = signals.filter(s => s.outcome !== 'open' && s.exitReason !== 'intrabar_conflict' && s.exitReason !== 'data_gap');
  const points = (s: Signal) => s.pnlPoints ?? (s.direction === 'long' ? s.exit - s.entry : s.entry - s.exit);
  const sorted = [...closed].sort((a, b) => a.exitIndex - b.exitIndex);
  const gross = sorted.map(s => points(s) * quantity);
  const net = gross.map(p => p - roundTripPoints * quantity);
  const positive = (xs: number[]) => xs.filter(x => x > 1e-8).reduce((a, b) => a + b, 0);
  const negative = (xs: number[]) => -xs.filter(x => x < -1e-8).reduce((a, b) => a + b, 0);
  const pf = (xs: number[]) => negative(xs) > 0 ? positive(xs) / negative(xs) : null;
  const drawdown = (xs: number[]) => {
    let equity = 0, peak = 0, max = 0;
    for (const x of xs) { equity += x; peak = Math.max(peak, equity); max = Math.max(max, peak - equity); }
    return max;
  };
  const wins = gross.filter(p => p > 1e-8).length;
  const losses = gross.filter(p => p < -1e-8).length;
  const netWins = net.filter(p => p > 1e-8).length;
  const stressed = signals.filter(s => s.outcome !== 'open').sort((a, b) => a.exitIndex - b.exitIndex).map(s =>
    ((s.exitReason === 'intrabar_conflict' || s.exitReason === 'data_gap') ? -Math.abs(s.entry - s.stop) : points(s)) * quantity - roundTripPoints * quantity);
  return {
    signals: signals.length, closed: closed.length, unknown: unknown.length, open: open.length,
    wins, losses, flats: closed.length - wins - losses,
    grossWinRate: wins + losses ? wins / (wins + losses) * 100 : 0,
    grossWinRateAllClosed: closed.length ? wins / closed.length * 100 : 0,
    netWinRate: closed.length ? netWins / closed.length * 100 : 0,
    grossPnl: gross.reduce((a, b) => a + b, 0), netPnl: net.reduce((a, b) => a + b, 0),
    grossProfitFactor: pf(gross), netProfitFactor: pf(net),
    maxClosedDrawdown: drawdown(net),
    stressNetPnl: stressed.reduce((a, b) => a + b, 0), stressMaxClosedDrawdown: drawdown(stressed),
    stressWinRate: stressed.length ? stressed.filter(p => p > 1e-8).length / stressed.length * 100 : 0,
    averageNet: net.length ? net.reduce((a, b) => a + b, 0) / net.length : 0,
    breakEvenRoundTripPoints: closed.length && quantity ? gross.reduce((a, b) => a + b, 0) / closed.length / quantity : 0,
    long: { count: closed.filter(s => s.direction === 'long').length, grossPnl: closed.filter(s => s.direction === 'long').reduce((sum, s) => sum + points(s) * quantity, 0) },
    short: { count: closed.filter(s => s.direction === 'short').length, grossPnl: closed.filter(s => s.direction === 'short').reduce((sum, s) => sum + points(s) * quantity, 0) },
  };
}
