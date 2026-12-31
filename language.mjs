import { L } from './lang.mjs';

// Small, editable Chinese routing corpus. No catalogue data or conversation is persisted.
// Each intent gets its own centroid plus nearest-example support in a shared TF–IDF space.
export const examples = {
  allocate: [
    '给我明天的广告投放方案',
    '怎么分广告预算',
    '分配元给各个商品',
    '安排投放计划',
    '一千元怎么花最划算',
    '分配广告费',
    '预算该怎么用',
    '需要投放建议',
    '给每款留件库存再试算',
    '按保守策略重算一遍',
    '明天推哪几款商品',
    '营销费要怎么投',
    '做一份全店盈利方案',
    '获客成本和利润最大化',
    '日限额改成',
    '调整到元重新算',
    '预算多少能赚多少',
    '用稳健模式算一下',
  ],
  compare: [
    '预算从元加到元多赚多少',
    '加预算值得吗',
    '比较两个方案的利润',
    '多花块广告费合适吗',
    '对比不同日限额',
    '如果多给元会怎样',
    '砍掉元有什么变化',
    '减少元的投放会少赚多少',
    '追加投放有用吗',
    '再多投的边际收益',
    '万元和元怎么选',
    '跟原方案比哪个更好',
  ],
  explain: [
    '为什么这款没有入选',
    '为何不投这个商品',
    '怎么没给钱',
    '哪一档更划算',
    '这个产品值得投吗',
    '帮我看下这款的贡献利润',
    '这个货号做推广合算吗',
    '给我单品的成本明细',
    '为何给它这么多广告',
    '换个档位机会成本是多少',
    '介绍一下这个商品',
    '这件能赚多少',
    '分析一下单品',
  ],
  audit: [
    '排查亏损商品',
    '哪几款应该停投',
    '看看退货率偏高的产品',
    '谁有经营风险',
    '找出投放隐患',
    '哪些货赚不到钱',
    '亏本的有哪些',
    '做个风险体检',
    '有问题的货号列出来',
    '什么品不适合花钱',
    '有什么雷区',
    '诊断全店健康',
    '哪款退货最严重',
    '筛查异常数据',
  ],
  stock: [
    '明天优先补什么货',
    '什么值得进货',
    '库存不够怎么办',
    '缺货损失是多少',
    '哪个快卖光',
    '把库存加件会怎样',
    '多备件能多卖多少',
    '先采购哪款',
    '断货风险分析',
    '库存够吗',
    '库存应该先补哪里',
    '仓库先补哪一个',
    '多拿几件能不能提升利润',
    '补货款式推荐',
    '缺哪种货',
    '补充库存建议',
  ],
  copy: [
    '起两个上架标题',
    '给这款写文案',
    '草拟两个版本的商品名',
    '写卖点介绍',
    '生成一段详情页描述',
    '商品主图宣传语',
    '整理他的特点',
    '帮忙想广告词',
    '写个短标题',
    '商品有哪些卖点',
    '突出它的特点做个文案',
    '详情页应该怎么写',
    '两版带货文案',
    '做标题盲评',
  ],
  unknown: [
    '你好',
    '今天天气怎么样',
    '你是谁',
    '今天几号',
    '帮我订机票',
    '给我写代码',
    '发个邮件',
    '下个月营收预测',
    '去年总成交额',
    '能做什么',
    '随便聊聊',
    '股市行情',
    '周末去哪里玩',
    '今天卖了几件',
  ],
};

export const labels = {
  allocate: '预算分配',
  compare: '增减预算',
  explain: '单品分析',
  audit: '风险检查',
  stock: '补货试算',
  copy: '商品标题',
  unknown: '需要补充',
};

const englishLabels = {
  allocate: 'Split the budget',
  compare: 'Change the budget',
  explain: 'Explain a product',
  audit: 'Check risks',
  stock: 'Restock',
  copy: 'Product titles',
  unknown: 'More detail',
};
export const labelName = (id) => L(labels[id], englishLabels[id]);

// The classifier and the rules read Chinese. English questions are reworded
// phrase by phrase, longest meaning first, and then take the same path.
const amount = '[¥￥]?\\s*(\\d[\\d,.]*k?)\\s*(?:yuan|rmb|cny)?';
const phrases = [
  [`from\\s+${amount}\\s+(?:up |down )?to\\s+${amount}`, '预算从 $1 元到 $2 元'],
  [`(?:compare|between)\\s+${amount}\\s+(?:and|with|to|vs\\.?|versus|or)\\s+${amount}`, '对比 $1 元和 $2 元'],
  [`${amount}\\s+(?:vs\\.?|versus|or)\\s+${amount}`, '对比 $1 元和 $2 元'],
  ['risk factor|caution factor|caution', '稳健系数'],
  [
    '(?:keep|reserve|hold back|set aside|leave)\\s+(\\d+)(?:\\s*(?:units?|pieces?|pcs|items?))?',
    '预留 $1 件',
  ],
  ['(\\d+)\\s*(?:more |extra |additional )?(?:units?|pieces?|pcs)', '补 $1 件'],
  ['(\\d+)\\s*(?:more |extra )?(?:of each|each)', '每款补 $1 件'],
  [
    `(?:spend|spending|add|adding|invest)\\s+(?:another |an extra |an additional )?${amount}\\s+(?:more|extra)`,
    '多投 $1 元',
  ],
  [`(?:spend|spending)\\s+${amount}\\s+(?:less|fewer)`, '少投 $1 元'],
  [
    `(?:raise|increase|lift|add)(?:\\s+(?:the|my|our))?(?:\\s+(?:ad )?(?:budget|spend))?\\s+(?:by|another|an extra)\\s+${amount}`,
    '预算增加 $1 元',
  ],
  [
    `(?:cut|lower|reduce|decrease|trim)(?:\\s+(?:the|my|our))?(?:\\s+(?:ad )?(?:budget|spend))?\\s+by\\s+${amount}`,
    '预算减少 $1 元',
  ],
  [`${amount}\\s+(?:more|extra)`, '多投 $1 元'],
  [`${amount}\\s+less`, '少投 $1 元'],
  [`[¥￥]\\s*(\\d[\\d,.]*k?)`, '$1 元'],
  ['hold[- ]?out|held[- ]out|out[- ]of[- ]sample|over ?fit(?:ting)?|unseen data', '留出检验'],
  ['(?:highest|largest|worst|most) (?:return rates?|returns)', '退货率最高'],
  ['return rates?', '退货率'],
  ['highest|largest|most', '最高'],
  ['(?:organic|natural) (?:orders|demand).*(?:stock|available)', '自然订单超过库存'],
  ['out of stock|sold out|no stock|nothing (?:left )?to sell|zero stock', '断货'],
  ['re-?stock(?:ing)?|re-?order(?:ing)?|replenish(?:ing)?|stock up', '补货'],
  ['stock|inventory', '库存'],
  ['loses? money|losing money|unprofitable|at a loss|negative contribution', '亏本'],
  ['returned|returns?|refunds?', '退货'],
  [
    'what (?:are|is) the (?:main |biggest )?(?:risks?|problems?|issues?)|(?:any|which) (?:risks?|problems?|issues?)|risks?|problems?',
    '哪些经营风险',
  ],
  ['why .{0,30}(?:not|no ads|nothing|n.t)\\b', '为什么不投'],
  ['why', '为什么这样投'],
  ['titles?|copy|headlines?|taglines?|descriptions?|slogans?', '标题'],
  ['write|draft|suggest', '写'],
  ['two versions', '两版'],
  ['shipping|postage|delivery', '运费'],
  ['fees?', '平台费'],
  ['costs?', '成本'],
  ['cautious(?:ly)?|conservative(?:ly)?|careful(?:ly)?|play it safe', '保守'],
  ['halve|half', '减半'],
  ['double', '翻倍'],
  ['worth', '值得'],
  ['stop|pause|drop', '停投'],
  ['allocate|split|spread|divide|distribute|share out', '分配'],
  ['budgets?|daily limit', '预算'],
  ['spend(?:ing)?|invest(?:ing|ment)?|advertis(?:e|ing)|promot(?:e|ing|ion)|ads?', '投放广告'],
  ['profits?|contribution|earn(?:ings)?|gains?', '利润'],
  ['compare|versus|vs', '对比'],
  ['tiers?|levels?', '档'],
  ['this (?:product|one|item|sku)|it', '这款'],
  ['each product|per product|every product|of each|each', '每款'],
  ['which (?:products?|items?|skus?|ones?)', '哪些商品'],
  ['(?:whole |entire |all the )?(?:shop|store)|overall', '全店'],
  ['tomorrow', '明天'],
  ['weather', '天气'],
  ['customers?|coupons?|e-?mails?', '顾客'],
].map(([from, to]) => [RegExp('(?<![A-Za-z0-9_])(?:' + from + ')(?![A-Za-z0-9_])', 'gi'), to]);
export function gloss(question) {
  if (/\p{Script=Han}/u.test(question) || !/[a-z]{2}/i.test(question)) return question;
  let text = question.replaceAll('’', "'");
  for (const [from, to] of phrases)
    text = text.replace(from, (all, ...parts) => ' ' + to.replace(/\$(\d)/g, (_, n) => parts[n - 1]) + ' ');
  // Whatever is left carries no rule. Codes and units keep their digits.
  return (
    text
      .replace(/(?<![A-Za-z0-9_.-])[A-Za-z][A-Za-z']*(?![A-Za-z0-9_-]*\d)(?![A-Za-z0-9_-])/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || '你好'
  );
}

function tokens(text) {
  const units = Array.from(text.toLowerCase().replace(/[^\p{Script=Han}a-z]+/gu, ''));
  const terms = new Set(units);
  for (let i = 0; i < units.length - 1; i++) terms.add(units[i] + units[i + 1]);
  return terms;
}
function normalize(v) {
  let l = 0;
  for (const x of v.values()) l += x * x;
  if (l > 0) for (const [k, x] of v) v.set(k, x / Math.sqrt(l));
  return v;
}
function dot(a, b) {
  let s = 0;
  for (const [term, x] of a) s += x * (b.get(term) || 0);
  return s;
}

export function train(corpus) {
  const all = Object.values(corpus).flat();
  const counts = new Map();
  for (const phrase of all) {
    for (const term of tokens(phrase)) counts.set(term, (counts.get(term) || 0) + 1);
  }
  function vector(s) {
    const v = new Map();
    for (const term of tokens(s)) {
      if (counts.has(term))
        v.set(term, Math.log(1 + all.length / counts.get(term)) * (term.length > 1 ? 1.65 : 1));
    }
    return normalize(v);
  }
  const model = Object.entries(corpus).map(([intent, phrases]) => {
    const docs = phrases.map(vector);
    const center = new Map();
    for (const d of docs) for (const [k, x] of d) center.set(k, (center.get(k) || 0) + x);
    return { intent, docs, center: normalize(center) };
  });
  return (text) => {
    const q = vector(text);
    const ranking = model
      .map(({ intent, docs, center }) => {
        const best = Math.max(...docs.map((d) => dot(q, d)));
        return { intent, score: 0.55 * dot(q, center) + 0.45 * best };
      })
      .sort((a, b) => b.score - a.score);
    const [first, second] = ranking;
    // Scores are cosine mixtures, not calibrated probabilities.
    return {
      intent: first.score >= 0.155 && first.score - second.score >= 0.022 ? first.intent : 'unknown',
      score: first.score,
      ranking,
    };
  };
}
export const classify = train(examples);

const hanDigits = '零一二三四五六七八九';
function hanNumber(s) {
  let value = 0,
    digit = 0;
  for (const c of s.replaceAll('两', '二')) {
    const place = { 十: 10, 百: 100, 千: 1000, 万: 10000 }[c];
    if (place === 10000) value = (value + digit || 1) * place;
    else if (place) value += (digit || 1) * place;
    else {
      digit = digit * 10 + hanDigits.indexOf(c);
      continue;
    }
    digit = 0;
  }
  // Colloquial 一千二 means 1200. 一千零二 is 1002.
  const tail = s.slice(-2);
  if (/^[百千万][一二三四五六七八九两]$/.test(tail)) digit *= { 百: 10, 千: 100, 万: 1000 }[tail[0]];
  return value + digit;
}
function cleanNumbers(text) {
  // Expand digits with scale suffixes first so that "2千" cannot become "21000".
  return text
    .normalize('NFKC')
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, '')
    .replace(/(\d+(?:\.\d+)?)\s*(千|万|[kK])(?![a-zA-Z])/g, (_, n, u) =>
      String(Number(n) * (u === '万' ? 10000 : 1000)),
    )
    .replace(/[零一二三四五六七八九十百千万两]*[百千万][零一二三四五六七八九十百千万两]*/g, (s) =>
      hanNumber(s),
    )
    .replace(
      /[零一二三四五六七八九十百千万两]+(?=\s*(?:元|块|件|个|把|台|份|套|只|双|张|顶|本|到|[加减提降]到|和|与|的预算|预算|能多|$))/g,
      (s) => hanNumber(s),
    );
}

// Latin names match as whole words, so that "tent" is not found in "attention".
const latin = (s) => !/\p{Script=Han}/u.test(s);
function names(text, key) {
  if (!latin(key)) return text.includes(key);
  const at = text.indexOf(key);
  if (at < 0) return false;
  const next = text.slice(at + key.length).replace(/^E?S(?![A-Z0-9])/, '')[0] || ' ';
  return !/[A-Z0-9]/.test(text[at - 1] || ' ') && !/[A-Z0-9]/.test(next);
}
const common = new Set(['WITH', 'FROM', 'THIS', 'THAT', 'MORE', 'EACH', 'WHAT', 'LIGHT', 'PLUS', 'BEST']);

// Longest unambiguous match. Product ids beat display names; no hardcoded sample SKU.
export function matchProducts(question, shop) {
  const upper = question.toUpperCase();
  return shop
    .map((item) => {
      const name = item.name.trim().toUpperCase();
      const id = item.id.toUpperCase();
      const start = upper.indexOf(id);
      const numericOnly = /^\d+$/.test(id);
      if (
        (!numericOnly || /货号|SKU/.test(upper)) &&
        start >= 0 &&
        !/[A-Z0-9_.-]/.test(upper[start - 1] || '') &&
        !/[A-Z0-9_.-]/.test(upper[start + id.length] || '')
      ) {
        return { item, match: id, score: 200 + id.length };
      }
      if (names(upper, name)) return { item, match: name, score: 100 + name.length };
      const alias = (item.aliases || [])
        .map((a) => a.toUpperCase())
        .filter((a) => names(upper, a))
        .sort((a, b) => b.length - a.length)[0];
      if (alias) return { item, match: alias, score: 70 + alias.length };
      if (latin(name)) {
        const word = name
          .split(/[^A-Z0-9]+/)
          .filter((w) => w.length > 3 && !/^\d+$/.test(w) && !common.has(w) && names(upper, w))
          .sort((a, b) => b.length - a.length)[0];
        return word ? { item, match: word, score: Math.min(12, word.length) } : null;
      }
      for (let n = Math.min(12, name.length - 1); n >= 2; n--) {
        for (let i = name.length - n; i >= 0; i--) {
          const part = name.slice(i, i + n);
          if (upper.includes(part) && !/^\d+$/.test(part)) return { item, match: part, score: n };
        }
      }
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}

export function parseSlots(question) {
  let text = cleanNumbers(question);
  const slots = { numbers: [] };
  text = text.replace(
    /(?:预留|保留|留出|留|安全库存)(?:库存)?\s*(?:每款|各)?\s*(-?\d+(?:\.\d+)?)\s*(?:件|个|份|把|台|只|套|双|张|顶|本)?/g,
    (_, n) => {
      slots.reserve = Number(n);
      return '预留';
    },
  );
  text = text.replace(
    /(?:再补|进货|补货|补|额外|采购|多备|多拿|多进|增加|加|库存增加|库存加)?\s*(-?\d+(?:\.\d+)?)\s*(?:件|个|份|把|台|只|套|双|张|顶|本)/g,
    (_, n) => {
      slots.qty = Number(n);
      return '件';
    },
  );
  text = text.replace(/(?:风险|稳健)(?:系数)?\s*[:=]?\s*(-?\d+(?:\.\d+)?)/g, (_, n) => {
    slots.risk = Number(n);
    return '稳健';
  });
  if (slots.risk == null) {
    if (
      /(?:不按|不用|取消|关闭|解除|不想用|别用)(?:再)?(?:稳健|保守)|按日均|按均值|按平均|均值模式|常规|正常模式/.test(
        text,
      )
    )
      slots.risk = 0;
    else if (/最保守|非常保守|极稳/.test(text)) slots.risk = 2;
    else if (/稳健|保守|稳一[些点]|求稳/.test(text)) slots.risk = 1;
  }
  // Ignore dates, product capacities, word counts, percentages and digits in unrecognized ids.
  text = text.replace(
    /(?<![A-Za-z0-9_])-?\d+(?:\.\d+)?\s*(?:%|字|天|日|号|版|款|年|月|次|[a-zA-Z]+|公斤|克|折)/g,
    '',
  );
  slots.numbers = [...text.matchAll(/(?<![A-Za-z0-9_.])-?\d+(?:\.\d+)?(?![A-Za-z0-9_.])/g)].map((m) =>
    Number(m[0]),
  );
  if (
    /(?<!最)(?:多投|多花|多给|增加|加投|再投|加|追加|提高|增加预算|预算提高|上调|调高|加大|追加投放|追加广告费)\s*(?:预算)?\s*[¥￥]?\d/.test(
      text,
    )
  )
    slots.delta = 1;
  if (
    /(?<!最)(?:少投|减少|少花|砍掉|减|降低|缩减|削减|节省|省下|扣掉|下调|调低|减少投放|砍掉广告费)\s*(?:预算)?\s*[¥￥]?\d/.test(
      text,
    )
  )
    slots.delta = -1;
  if (slots.numbers.length === 2 && /(?:[加降压换提减改调]到|改为|调至|增至|减至|降至)/.test(text))
    delete slots.delta;
  slots.relative = /(?:预算|限额|广告费|投放).{0,10}(?:%|减半|翻倍|打[一二三四五六七八九\d]+折)/.test(
    question.normalize('NFKC'),
  );
  return slots;
}

export function interpret(question, shop, memory = {}) {
  const hits = matchProducts(question, shop);
  let prompt = question.toUpperCase();
  for (const { match } of hits) prompt = prompt.replaceAll(match, ' ');
  prompt = gloss(prompt);
  const slots = parseSlots(prompt);
  const tie = hits.filter((x) => x.score === hits[0]?.score);
  const direct = hits[0]?.item;
  const uniqueMatches = hits.filter(
    (x, i) =>
      !hits.slice(0, i).some((y) => y.match.includes(x.match)) &&
      (x.score >= 70 || x.match.length >= 3 || hits[0]?.score < 70),
  );
  const previous = /这款|那个|它|这个|同款|刚才|该商品|这件|上一款/.test(prompt)
    ? shop.find((s) => s.id === memory.id)
    : null;
  const product = tie.length > 1 ? null : direct || previous;
  const guess = classify(prompt);
  let intent = guess.intent;
  // Explicit slots disambiguate short questions. Reuse the last item only on anaphora.
  if (
    product &&
    slots.numbers.length &&
    !/全店预算|整店预算/.test(prompt) &&
    (slots.numbers.length === 2 || /档|投|广告|费用|推广|比|还是|相差|加到|减到|升至|降至/.test(prompt)) &&
    !/补货|进货|标题|文案/.test(prompt)
  )
    intent = 'explain';
  else if (slots.numbers.length === 2 && /[元块投比预钱到和与]/.test(prompt)) intent = 'compare';
  else if (slots.delta && slots.numbers.length === 1 && !/补货|进货/.test(prompt)) intent = 'compare';
  else if (/标题|文案|广告词|宣传语|商品名|卖点|详情页|销售话术|推荐语/.test(prompt)) intent = 'copy';
  else if (
    (slots.qty !== undefined && /补|进|追加|拿|再到|到货|备/.test(prompt)) ||
    /补货|多备|进货|补几件|缺货损失|库存增加|补件|补哪|采购|库存.{0,4}(够|加|补)/.test(prompt)
  )
    intent = 'stock';
  else if (
    !product &&
    /断货|没有库存|零库存|库存为零|没货|没有货|无货|不赚钱|负贡献|负毛利|风险清单|风险报告|风险点/.test(
      prompt,
    ) &&
    !slots.numbers.length
  )
    intent = 'audit';
  else if (
    !product &&
    /全店|哪些|哪几|排查|盘点|风险|诊断|找出/.test(prompt) &&
    /退货|库存|缺货|亏|异常|毛利|健康|问题|停投/.test(prompt) &&
    !slots.numbers.length &&
    slots.reserve == null
  )
    intent = 'audit';
  else if (/退货率最高|亏本|风险排查|踩雷|停投/.test(prompt) && !product) intent = 'audit';
  else if (product && (!['stock', 'copy'].includes(intent) || /为什么|为何/.test(prompt))) intent = 'explain';
  else if (
    slots.numbers.length === 1 &&
    /预算|元|限额|块钱|最多|至多|投放/.test(prompt) &&
    !/对比|比较.{0,6}预算|相比|加到|提高到|减到|换成|降到|改成|多赚|少赚|差多少/.test(prompt)
  )
    intent = 'allocate';
  else if ((slots.reserve != null || slots.risk != null) && intent === 'unknown') intent = 'allocate';
  if (
    !product &&
    !slots.numbers.length &&
    !/[投钱限额销推货亏赚商店仓退广费利算收补险风营品促守库价单文案备支出标题健拟花挑选多给留采购异常]/.test(
      prompt,
    )
  )
    intent = 'unknown';
  if (!product && !slots.numbers.length && intent === 'explain') intent = 'unknown';
  if (
    /排班|早晚班|天气|机票|快递|快件|顺丰|直播间|营业时间|用户画像|客户名单|顾客|差评|好评|优惠券|签收|快递单|发邮件/.test(
      prompt,
    )
  )
    intent = 'unknown';
  if (
    uniqueMatches.length > 1 &&
    /还是|对比|相比|比较|哪个|谁|两款|和|\b(OR|AND|VS|VERSUS|BETTER)\b/i.test(question)
  ) {
    return { intent: 'explain', product: null, slots, guess, candidates: uniqueMatches.map((t) => t.item) };
  }
  return { intent, product, slots, guess, candidates: tie.map((t) => t.item) };
}

// A model may propose an intent, but explicit amounts and item arguments constrain the tools.
// The caller records both the suggestion and the executed action.
export function reconcile(parse, suggested) {
  if (!Object.hasOwn(labels, suggested))
    throw Error(L('本地模型返回未知工具。', 'The local model returned an unknown tool.'));
  const { intent, product, slots, guess } = parse;
  if (intent === suggested || intent === 'unknown') return intent;
  if (
    slots.numbers.length === 2 ||
    slots.delta ||
    slots.reserve != null ||
    slots.risk != null ||
    product ||
    slots.qty != null
  )
    return intent;
  if (suggested === 'explain' && !product) return intent;
  if (suggested === 'compare' && !slots.numbers.length) return intent;
  if (suggested === 'copy' && !product && intent !== 'copy') return intent;
  if (intent !== guess.intent || guess.score >= 0.28 || (intent === 'allocate' && slots.numbers.length))
    return intent;
  return suggested;
}
