export type Direction = 'long' | 'short';
export type SideFilter = 'both' | Direction;
export type Outcome = 'win' | 'loss' | 'flat' | 'open';
export type ExitReason =
  | 'initial_stop' | 'protected_stop' | 'breakeven' | 'take_profit' | 'trailing_stop'
  | 'time_limit' | 'intrabar_conflict' | 'data_gap' | 'mark';

export type TradeEventKind = 'protection' | 'tp1' | 'trailing_stop';
export type TradeEvent = {
  kind: TradeEventKind;
  index: number;
  time: number;
  price: number;
  fraction: number;
  label: string;
  stopAfter?: number;
  effectiveIndex?: number;
  effectiveTime?: number;
};

export type Signal = {
  id: string;
  strategyId: string;
  strategyName: string;
  strategyColor: string;
  index: number;
  entryIndex: number;
  exitIndex: number;
  direction: Direction;
  entry: number;
  target: number | null;
  stop: number;
  exit: number;
  rsi: number | null;
  outcome: Outcome;
  bars: number;
  time: number;
  exitTime?: number;
  protection?: number;
  events?: TradeEvent[];
  exitReason?: ExitReason;
  pnlPoints?: number;
};

export type Side = Direction;
