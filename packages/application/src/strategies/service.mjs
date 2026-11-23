import { composeStrategySpec } from '@trs3/core/strategy-spec/compose.ts';
import { validateStrategySpec } from '@trs3/core/strategy-spec/validate.ts';
import { sha256 } from '@trs3/adapters/persistence/store.mjs';

export function createStrategyService(store) {
  function persist(spec, valid, errors) {
    const specHash = sha256(JSON.stringify(spec));
    const id = specHash.slice(0, 16);
    const record = { id, specHash, spec, valid, errors, createdAt: new Date().toISOString() };
    store.put('strategySpec', id, record);
    return record;
  }
  return {
    compose({ judgment, options }) {
      if (!judgment) throw new Error('缺少判断结果');
      const spec = composeStrategySpec(judgment, options ?? {});
      const v = validateStrategySpec(spec);
      return persist(spec, v.valid, v.errors);
    },
    save({ spec }) {
      const v = validateStrategySpec(spec);
      if (!v.valid) throw new Error('策略规格校验失败：' + v.errors.join('；'));
      return persist(spec, true, []);
    },
    get(id) {
      const r = store.get('strategySpec', id);
      if (!r) throw new Error('策略规格不存在');
      return r;
    },
    list: () => store.list('strategySpec'),
  };
}
