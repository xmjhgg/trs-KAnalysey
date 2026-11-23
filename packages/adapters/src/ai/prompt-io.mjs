// 提示词任务包的序列化与结果解析（无外部依赖）

export function renderPromptMarkdown(prompt) {
  const lines = [];
  lines.push(`# 行情趋势分析任务（提示词版本：${prompt.promptVersion}）`);
  lines.push('');
  lines.push('你是量化行情分析助手。请**只依据下面提供的结构化数据**给出判断，禁止编造任何未提供的数据或价格。');
  lines.push('严格输出一个 JSON 对象，不要输出 JSON 之外的文字。');
  lines.push('');
  lines.push('## 一、数据与口径');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.market, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 二、规则引擎的结构化判断（权威数值，请以此为准）');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.judgment, null, 2));
  lines.push('```');
  if (prompt.userJudgment) {
    lines.push('');
    lines.push('## 三、用户的技术指标判断');
    lines.push('```json');
    lines.push(JSON.stringify(prompt.userJudgment, null, 2));
    lines.push('```');
  }
  lines.push('');
  lines.push('## 四、最近 K 线摘要（末尾为 T0，仅已收盘 M5）');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.recentCandles, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 五、输出要求（严格 JSON，符合以下 Schema）');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.outputSchema, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('说明：keyLevels / supports / risks / invalidation 中的价格与指标必须来自上文“规则引擎的结构化判断”或“K 线摘要”，不得自造。');
  return lines.join('\n');
}

export function renderResonanceMarkdown(prompt) {
  const lines = [];
  lines.push(`# 多点共振分析任务（提示词版本：${prompt.promptVersion}）`);
  lines.push('');
  lines.push('你是量化行情分析助手。下面给出**多个历史 K 线点位（T0）**附近的行情与指标走势，以及已计算的跨点位共性统计。');
  lines.push('请判断这些点位之间是否存在可复用的共性（共振），并**只依据提供的数据**给出结论，禁止编造数值。');
  lines.push('严格输出一个 JSON 对象，不要输出 JSON 之外的文字。');
  lines.push('');
  lines.push('## 一、数据与口径');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.market, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 二、点位与每个点位的判断/特征');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.points, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 三、跨点位共性统计（值、支持数/总数、比例）');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.commonalities, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('## 四、汇总');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.consensus, null, 2));
  lines.push('```');
  if (prompt.userNote) { lines.push(''); lines.push('## 五、用户备注'); lines.push(prompt.userNote); }
  lines.push('');
  lines.push('## 六、输出要求（严格 JSON，符合以下 Schema）');
  lines.push('```json');
  lines.push(JSON.stringify(prompt.outputSchema, null, 2));
  lines.push('```');
  lines.push('');
  lines.push('说明：supports 里逐条列出你判断成立的“共性”（引用上文统计中的特征与比例）；risks 列出点位间的不一致/分歧；keyLevels 引用点位里出现过的价格；全部数值必须来自上文。');
  return lines.join('\n');
}

export function parseAiResult(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('AI 结果为空');
  let s = text.trim();
  // 去掉 ```json ... ``` 代码块围栏
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  // 退化：截取第一个 { 到最后一个 }
  if (!s.startsWith('{')) {
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) s = s.slice(a, b + 1);
  }
  let obj;
  try { obj = JSON.parse(s); } catch (e) { throw new Error('AI 结果不是合法 JSON：' + e.message); }
  return obj;
}

export function validateAiConclusion(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object') return { valid: false, errors: ['结果为空'] };
  if (!['bullish', 'bearish', 'neutral'].includes(obj.bias)) errors.push('bias 必须为 bullish/bearish/neutral');
  if (typeof obj.confidence !== 'number' || obj.confidence < 0 || obj.confidence > 1) errors.push('confidence 必须为 0-1');
  if (typeof obj.trendSummary !== 'string' || !obj.trendSummary) errors.push('trendSummary 不能为空');
  for (const key of ['keyLevels', 'supports', 'risks']) if (!Array.isArray(obj[key])) errors.push(`${key} 必须为数组`);
  if (typeof obj.invalidation !== 'string') errors.push('invalidation 必须为字符串');
  return { valid: errors.length === 0, errors };
}
