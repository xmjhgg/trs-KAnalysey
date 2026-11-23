import type { Candle } from '../market/types.ts';
import type { Signal } from '../trading/types.ts';

// Realized equity only. Unknown exits and open positions never enter this curve.
export function closedEquity(trades: Signal[], candles: Candle[], { quantity, costPoints }: { quantity: number; costPoints: number }) {
  const closed = trades.filter(t => t.outcome !== 'open' && !['data_gap', 'intrabar_conflict'].includes(t.exitReason ?? ''));
  const sorted = [...closed].sort((a, b) => a.exitIndex - b.exitIndex);
  let gross = 0, net = 0, peak = 0;
  return sorted.map(t => {
    const points = t.pnlPoints ?? (t.exit - t.entry) * (t.direction === 'long' ? 1 : -1);
    const time = t.exitTime ?? ((candles[t.exitIndex]?.time ?? NaN) + 300000);
    if (!Number.isFinite(points) || !Number.isFinite(time)) throw new Error('已平仓交易缺少曲线所需的盈亏或退出时间');
    gross += points * quantity; net += points * quantity - quantity * costPoints; peak = Math.max(peak, net);
    return { tradeId: t.id, time, grossPnl: gross, netPnl: net, drawdown: peak - net };
  });
}
