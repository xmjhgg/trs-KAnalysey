import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from '@trs3/adapters/persistence/store.mjs';
import { createMarketRepository } from '@trs3/adapters/market-data/repository.mjs';
import { createMarketService } from '@trs3/application/market/service.mjs';
import { createTrendService } from '@trs3/application/trend/service.mjs';
import { createAiService } from '@trs3/application/ai/service.mjs';
import { createStrategyService } from '@trs3/application/strategies/service.mjs';
import { createBacktestService } from '@trs3/application/backtests/service.mjs';
import { createRoundService } from '@trs3/application/rounds/service.mjs';
import { createResonanceService } from '@trs3/application/resonance/service.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

export function services(runtime = process.env.TRS3_RUNTIME ?? path.join(root, 'runtime')) {
  const store = createStore(runtime);
  const repository = createMarketRepository(store);
  const market = createMarketService(store, repository);
  const trend = createTrendService(store, market);
  const ai = createAiService(store, market, trend);
  const strategies = createStrategyService(store);
  const backtests = createBacktestService(store, market, strategies);
  const rounds = createRoundService(store);
  const resonance = createResonanceService(store, market);
  return { store, market, trend, ai, strategies, backtests, rounds, resonance, runtime, close() { store.close(); } };
}
