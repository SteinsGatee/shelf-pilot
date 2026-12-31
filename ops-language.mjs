// Parse date, scope and identifiers before any optional language-model decision.
import { L } from './lang.mjs';
const day = (d) => Date.parse(d + 'T00:00:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const shiftDay = (d, n) => iso(day(d) + 86400000 * n);
const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(day(d)) && iso(day(d)) === d;
const norm = (s) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toUpperCase();
const spans = [1, 7, 14, 28];
const months = 'JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC';
const monthName = '(' + months + ')(?:UARY|RUARY|CH|IL|E|Y|UST|T|TEMBER|OBER|EMBER)?\\.?';
const monthNumber = (name) => months.split('|').indexOf(name) + 1;
// "9 December 2011" and "Dec 9" become 2011-12-09 and 12/9, which the date
// parser reads. A small "us" is a pronoun; the country is written "US".
const plain = (raw) => {
  const dated = (y, m, d) => (y ? y + '-' + monthNumber(m) + '-' + d : monthNumber(m) + '/' + d);
  return norm(raw.replace(/\bus\b/g, ' '))
    .replaceAll('’', "'")
    .replace(
      RegExp('\\b(\\d{1,2})(?:ST|ND|RD|TH)?\\s+(?:OF\\s+)?' + monthName + '(?:,?\\s+(\\d{4}))?\\b', 'g'),
      (all, d, m, y) => dated(y, m, d),
    )
    .replace(
      RegExp('\\b' + monthName + '\\s+(\\d{1,2})(?:ST|ND|RD|TH)?(?!\\d)(?:,?\\s+(\\d{4}))?', 'g'),
      (all, m, d, y) => dated(y, m, d),
    );
};

export const choices = {
  经营简报: '全店或某日期的销售额、净额、客单、订单、日常表现',
  差异拆解: '上期对比，分析净额增减、订单和客单的贡献',
  异常诊断: '异常日期、异常波动、经营风险和归因线索',
  冲销核查: '取消、退款、退货、冲销占比和来源',
  单品分析: '查看指定货号或产品的表现',
  市场分析: '不同国家或市场的排名、变化，单品在各地的表现',
  同单搭配: '共同购买、组合、同单关联和提升度',
  待办建议: '优先行动、跟进任务、核查清单',
  商品排行: '商品排名、增长或拖累、新品、畅销商品和销量榜',
  需要补充: '超出交易数据范围，或无法判断问题',
};
export const labels = Object.fromEntries(
  [
    'overview',
    'compare',
    'anomaly',
    'credit',
    'product',
    'market',
    'pair',
    'actions',
    'ranking',
    'clarify',
  ].map((id, i) => [id, Object.keys(choices)[i]]),
);
const englishNames = {
  overview: 'Briefing',
  compare: 'What changed',
  anomaly: 'Unusual days',
  credit: 'Reversals',
  product: 'Product',
  market: 'Markets',
  pair: 'Bought together',
  actions: 'To do',
  ranking: 'Product ranking',
  clarify: 'More detail',
};
export const intentName = (id) => L(labels[id], englishNames[id]);
export function defaults(book, settings = {}) {
  return {
    end: settings.end || book.quality?.lastCompleteDate || book.days.at(-1)?.date,
    span: settings.span ?? 7,
    market: settings.market || null,
  };
}

const aliases = [
  'UNITED KINGDOM|英国|英区|英格兰|UK|GB|U.K.',
  'EIRE|爱尔兰|IRELAND|IE',
  'FRANCE|法国|法区|FR',
  'GERMANY|德国|德区|DE',
  'NETHERLANDS|荷兰|NL',
  'SPAIN|西班牙|ES',
  'ITALY|意大利',
  'PORTUGAL|葡萄牙|PT',
  'AUSTRALIA|澳大利亚|澳洲|AU',
  'USA|美国|美区|US|UNITED STATES',
  'CANADA|加拿大|CA',
  'JAPAN|日本|JP',
  'CHINA|中国|CN',
  'HONG KONG|香港',
  'SINGAPORE|新加坡|SG',
  'SWITZERLAND|瑞士',
  'SWEDEN|瑞典',
  'BELGIUM|比利时',
  'NORWAY|挪威',
  'FINLAND|芬兰',
  'DENMARK|丹麦',
  'AUSTRIA|奥地利',
  'POLAND|波兰',
  'CYPRUS|塞浦路斯',
  'ISRAEL|以色列',
  'ICELAND|冰岛',
  'GREECE|希腊',
  'BRAZIL|巴西',
  'CHANNEL ISLANDS|海峡群岛',
  'MALTA|马耳他',
  'CZECH REPUBLIC|捷克',
  'BAHRAIN|巴林',
  'LEBANON|黎巴嫩',
  'UNITED ARAB EMIRATES|阿联酋|UAE',
  'RSA|南非|SOUTH AFRICA',
  'EUROPEAN COMMUNITY|欧共体',
  'SAUDI ARABIA|沙特阿拉伯|沙特',
  'LITHUANIA|立陶宛',
  'INDIA|印度',
  'RUSSIA|俄罗斯',
  'SOUTH KOREA|韩国',
  'MEXICO|墨西哥',
  'NEW ZEALAND|新西兰',
  'UNSPECIFIED|未指定',
].map((s) => s.split('|'));

const titled = (name) =>
  name.length < 4 ? name : name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
function marketFor(book, text) {
  const known = new Map(book.markets.map((name) => [norm(name), name]));
  const words = ' ' + text.replace(/[^A-Z0-9.]+/g, ' ') + ' ';
  const found = new Set();
  const has = (k) => (/^[A-Z0-9. ]+$/.test(k) ? words.includes(' ' + k + ' ') : text.includes(k));
  for (const [key, name] of known) if (has(key)) found.add(name);
  for (const group of aliases) {
    const query = group.find(has);
    if (!query) continue;
    const match = group.map((a) => known.get(a)).find(Boolean);
    if (match) found.add(match);
    else if (query.length > 2 || /[\u4e00-\u9fff]/.test(query))
      return {
        error: L(
          '这份账本没有「' + query + '」市场。可以先问“有哪些国家在销售？”',
          `This ledger has no market “${titled(query)}”. Try “Which countries have sales?”`,
        ),
      };
  }
  if (found.size > 1)
    return {
      error: L(
        '一次可以看一个市场，或选择“全部市场”比较各国。',
        'Look at one market at a time, or choose “All markets” to compare countries.',
      ),
    };
  if (found.size) return { name: [...found][0] };
  const reset =
    /全部市场|所有市场|全部国家|所有国家|切回全店|全市场|全店|全球|不限国家|不限市场|ALL MARKETS|ALL COUNTRIES|WHOLE SHOP|STOREWIDE|WORLDWIDE/.test(
      text,
    );
  const across =
    /(?:哪[个些几]?|各个?|所有|不同|按|分)(?:销售|成交|海外)?(?:地区|区域|市场|国家)|各国|分国别|(?:地区|区域|市场|国家)(?:排行|排名|分布)|TOP (COUNTR|MARKET)|(BY|PER|EACH|EVERY|WHICH|WHAT|ACROSS|BETWEEN|COMPARE)( THE| ALL)? (COUNTR|MARKET|REGION)/.test(
      text,
    );
  return { name: reset || across ? null : undefined, across };
}

const han = {
  一: 1,
  七: 7,
  十四: 14,
  二十八: 28,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  八: 8,
  九: 9,
  十: 10,
  三十: 30,
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
  SEVEN: 7,
  TEN: 10,
  FOURTEEN: 14,
};
export const quantity = (raw) => Number(raw) || han[raw];
function datesFor(book, input, q) {
  const earliest = book.days[0]?.date,
    last = book.days.at(-1)?.date;
  let { end, span } = input;
  if (!valid(end) || !spans.includes(span))
    return {
      error: L(
        '请使用有效的结束日期与 1、7、14 或 28 天窗口。',
        'Use a valid end date and a window of 1, 7, 14 or 28 days.',
      ),
    };
  const dates = [];
  let text = q.replace(
    /(?<!\d)(?:(\d{4})\s*[-/.年]\s*)?(\d{1,2})\s*(月|[-/.])\s*(\d{1,2})(?:日|号)?(?!\d)/g,
    (full, y, m, sep, d) => {
      if (!y && sep !== '月' && sep !== '/') return full;
      dates.push((y || end.slice(0, 4)) + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'));
      return ' ';
    },
  );
  if (dates.some((d) => !valid(d)))
    return {
      error: L(
        '日期无效，请按 YYYY-MM-DD 输入一个真实日期。',
        'That date does not exist. Write a real date as YYYY-MM-DD.',
      ),
    };
  if (dates.length > 2)
    return {
      error: L(
        '请给出一个结束日期，或一段连续的起止日期。',
        'Give one end date, or one start and one end date.',
      ),
    };
  const spec = text.match(
    /(?<![A-Z0-9])(\d{1,3}|[一二两三四五六七八九十]{1,3}|(?:ONE|TWO|THREE|FOUR|FIVE|SEVEN|TEN|FOURTEEN)(?=[\s-]))[\s-]*(天|日内|日(?!期)|周|星期|DAYS?\b|D\b|WEEKS?\b)/,
  );
  const requested = spec && quantity(spec[1]) * (/周|星期|WEEK/.test(spec[2]) ? 7 : 1);
  const badSpan = L(
    '支持 1、7、14 或 28 个日历日。请选择其中一个窗口。',
    'The window can be 1, 7, 14 or 28 calendar days. Choose one of these.',
  );
  if (spec && !spans.includes(requested)) return { error: badSpan };
  if (
    /上个月|本月|这个月|近.{0,2}个月|月报|上月|整月|本季度|本年度|(LAST|THIS|PREVIOUS|PER|EACH) (MONTH|QUARTER)|MONTHLY|THIS YEAR/.test(
      text,
    ) ||
    RegExp('\\b' + monthName + '(\\s+\\d{4})?(?![A-Z\\d])').test(text.replace(/\bMAY\b(?!\s+\d{4})/g, ' '))
  )
    return { error: L('当前按固定天数统计。' + badSpan, 'Periods are counted in days here. ' + badSpan) };
  if (/同比|去年同期|YEAR[- ]OVER[- ]YEAR|LAST YEAR|\bYOY\b/.test(text))
    return {
      error: L(
        '当前支持紧邻的等长上期对比。要核对去年某天，请直接写出日期。',
        'Only the period of equal length just before can be compared. To check a day last year, write its date.',
      ),
    };
  if (/明天|下周|下个月|下月|预测|FORECAST|PREDICT|TOMORROW|NEXT (WEEK|MONTH|YEAR)/.test(text))
    return {
      error: L(
        '这里按历史成交和冲销发生日核算。请指定已有日期。',
        'This works with past sales and reversals. Choose a date that has already happened.',
      ),
    };
  if (requested) span = requested;
  if (dates.length === 2) {
    const n = (day(dates[1]) - day(dates[0])) / 86400000 + 1;
    if (!spans.includes(n) || (requested && n !== span))
      return {
        error: L('起止日期按首尾两天都计入。' + badSpan, 'Both the first and the last day count. ' + badSpan),
      };
    end = dates[1];
    span = n;
  } else if (dates.length === 1) {
    end = dates[0];
    if (!requested && !/截止|截至|结束日|AS OF|ENDING|UP TO|UNTIL/.test(q)) span = 1;
  } else if (
    /(比|较|对比|和|与|跟)(昨天|昨日)|YESTERDAY VS TODAY|(VS\.?|VERSUS|COMPARED? (WITH|TO)|THAN|FROM) YESTERDAY/.test(
      text,
    )
  )
    span = 1;
  else if (/昨天|昨日|前天|YESTERDAY/.test(text)) {
    end = shiftDay(end, /前天|DAY BEFORE YESTERDAY/.test(text) ? -2 : -1);
    span = 1;
  } else if (/今天|今日|当天|日报|TODAY|DAILY REPORT/.test(text)) span = 1;
  else if (
    !/本期|差异|对比|相比/.test(text) &&
    /^(改成|换到|切到|看看|看下|只看|回到|回看|查)?(上期|前一期|上一期)(呢|的|简报|数据|表现|怎么样|$|[？?，,])/.test(
      text,
    )
  )
    end = shiftDay(end, -span);
  else if (
    /^((SHOW|GO|LOOK)( BACK)?( ME)?( AT| TO)? |WHAT ABOUT |HOW ABOUT |AND )?(THE )?(PREVIOUS|PRIOR|LAST) PERIOD\s*[?.!]*$/.test(
      text.trim(),
    )
  )
    end = shiftDay(end, -span);
  else if (
    !/本周|这周|差异|对比|相比/.test(text) &&
    /^(改成|换到|切到|看看|看下|只看|回到|回看|查)?(上周|上星期|LAST WEEK)/.test(text)
  ) {
    end = shiftDay(end, -(new Date(day(end)).getUTCDay() || 7));
    span = 7;
  } else if (/本周|这周|周报|一周|LAST WEEK|WEEKLY/.test(text) && !requested) span = 7;
  if (!dates.length && /最新|最近一天|LATEST/.test(text)) end = book.quality?.lastCompleteDate || last;
  if (end < earliest || end > last)
    return {
      error: L(
        '本账本覆盖 ' + earliest + ' 至 ' + last + '。请选择范围内的日期。',
        `This ledger covers ${earliest} to ${last}. Choose a date in between.`,
      ),
    };
  return {
    end,
    span,
    text: spec ? text.replace(spec[0], ' ') : text,
    changed: !!(dates.length || spec || end !== input.end || span !== input.span),
  };
}
function productsFor(book, text) {
  const words = new Set(text.match(/[A-Z0-9][A-Z0-9_.-]*/g) || []);
  const ids = [],
    named = [];
  const explicit = text.match(
    /(?:SKU(?!S\b)|货号|商品编号|产品编号|编码|商品ID|STOCK\s*CODE)\s*(?:是|为|[:#=])?\s*([A-Z0-9][A-Z0-9_.-]*)/,
  );
  if (explicit) words.add(explicit[1]);
  const quoted = text.match(/[“「"《]([^」”"》]{2,80})[”」"》]/)?.[1];
  const catalogToken = text.match(/(?<![A-Z0-9])(?=[A-Z0-9_-]*\d)[A-Z0-9_-]{5,}(?![A-Z0-9])/g) || [];
  for (const p of book.products) {
    const key = norm(p.id);
    if (words.has(key) || (quoted && key === quoted) || (/[\u4e00-\u9fff]/.test(key) && text.includes(key)))
      ids.push(p);
    const name = norm(p.name);
    if (name.length >= 2 && (quoted ? name.includes(quoted) : text.includes(name))) named.push(p);
  }
  if (
    !ids.length &&
    explicit &&
    !/^(TOP|BY|RANK(ED|ING)?|SALES|ORDERS|PERFORMANCE|IN|IS|ARE|WAS|WERE|HAS|HAVE|HAD|DID|DOES|DO|FELL|ROSE|GREW|DROPPED|SOLD|SELLS?|LOST|GAINED|CHANGED|WITH|THAT|THE|FOR|OF|ON|AND|TO|CODE|NUMBER|DETAILS?|ANALYSIS|REVERSALS?|SHOULD)$/.test(
      explicit[1],
    )
  )
    return {
      error: L(
        '没有找到货号 ' + explicit[1] + '，请核对货号或使用商品全名。',
        `SKU ${explicit[1]} was not found. Check the code or use the full product name.`,
      ),
    };
  if (!ids.length && !named.length && catalogToken.length && !/^(?:LAST|PAST|TOP)\d/.test(catalogToken[0]))
    return {
      error: L(
        '账本里没有找到 ' + catalogToken[0] + '。请核对商品货号。',
        `${catalogToken[0]} is not in this ledger. Check the SKU.`,
      ),
    };
  if (!ids.length && quoted && !named.length)
    return { error: L('没有匹配到该商品。可以改用完整货号。', 'No product matches. Try the full SKU.') };
  if (!ids.length && named.length > 1) {
    const exact = named.filter((p) => norm(p.name) === quoted);
    if (exact.length === 1) return { ids: [exact[0].id] };
    return {
      error: L('商品名匹配到多款，请指定货号。', 'Several products match this name. Choose a SKU.'),
      candidates: named.slice(0, 5).map((p) => p.id),
    };
  }
  return {
    ids: (ids.length ? ids : named)
      .map((p) => p.id)
      .sort((a, b) => text.indexOf(norm(a)) - text.indexOf(norm(b))),
  };
}

function unsupported(q) {
  if (/退货率|退款率|退单率|退货比例|订单取消率|(RETURN|REFUND|CANCELLATION)S? RATE/.test(q))
    return L(
      '缺少冲销与原销售单的对应关系，无法计算同批订单的退货率。可以查询冲销额占同期销售额的比例。',
      'Reversals are not linked to their original orders, so a return rate per order cannot be calculated. You can ask for reversals as a share of sales in the same period.',
    );
  if (
    /地址|手机号|电话|收件人|收货人|联系方式|客户名单|买家姓名|邮箱|E-?MAIL|ADDRESS|PHONE NUMBER|WHO BOUGHT|BUYERS?\b/.test(
      q,
    )
  )
    return L(
      '账本只保留交易、商品、日期和市场，不包含买家身份或联系方式。',
      'The ledger only keeps transactions, products, dates and markets. It has no buyer identities or contact details.',
    );
  if (/天气|下雨|气温|WEATHER|TEMPERATURE|RAIN(ING|ED)?\b/.test(q))
    return L(
      '交易流水没有天气记录。可以查询这一天的经营简报。',
      'There is no weather in the transactions. You can ask for the briefing of that day.',
    );
  if (
    /利润|盈利|亏损|亏了|毛利|净利|成本|赚钱|赚了|赚多少|赚的|PROFIT|\bCOSTS?\b|MARGIN|EARN(ED|INGS)?\b/.test(
      q,
    )
  )
    return L(
      '核算利润还缺商品成本、履约费、税费和平台费用。可以先查净销售额。',
      'Profit also needs product cost, fulfilment, tax and platform fees. You can start with net sales.',
    );
  if (/广告|投放|投流|投产|ROAS|\bROI\b|\bADS?\b|ADVERT|CAMPAIGN|CPA\b/.test(q))
    return L(
      '没有广告花费、归因或增量试验记录，无法计算投产。可以按真实销售表现筛选待验证的商品。',
      'There is no ad spend, attribution or test data, so return on ads cannot be calculated. You can pick products to test by how they really sell.',
    );
  if (
    /库存|缺货|补货|采购|断货|备货|INVENTORY|RESTOCK|REORDER|REPLENISH|(IN|OUT OF|ENOUGH|LOW|OVER) ?STOCK|STOCK LEVEL/.test(
      q,
    )
  )
    return L(
      '没有可用库存、在途数量和交期，无法判断缺货或补货数量。可以先查销量排行。',
      'There is no stock, incoming quantity or delivery time, so shortages and reorders cannot be judged. You can start with the units ranking.',
    );
  if (
    /用户数|客户数|复购|回购|留存|转化率|访客|点击率|流量|客群|会员|CUSTOMERS?|RETENTION|CONVERSION|TRAFFIC|VISIT(OR)?S?\b|CLICKS?\b|SHOPPERS?/.test(
      q,
    )
  )
    return L(
      '账本只保留商品、交易、日期和市场。没有客户标识、访问或点击记录，无法计算这项指标。',
      'The ledger only keeps products, transactions, dates and markets. Without customer ids, visits or clicks this cannot be calculated.',
    );
  if (
    /下架|上架|帮我退款|执行退款|直接退款|批量退款|代我退款|修改价格|调整价格|直接改价|发送邮件|联系客户|发货给|(ISSUE|MAKE|GIVE) (A |THE )?REFUND|REFUND (THE|THIS|MY) (ORDER|CUSTOMER|BUYER)|(CHANGE|SET|RAISE|LOWER|CUT) (THE |ITS )?PRICE|DELIST|UNLIST/.test(
      q,
    )
  )
    return L(
      '这里可以定位交易和生成核查建议，不能直接操作店铺。',
      'I can find transactions and suggest checks. I cannot act on the shop itself.',
    );
}

function detect(q, hasProduct, across) {
  if (
    /一起买|一块买|搭配|交叉销售|购买组合|组合购|组合卖|常见组合|一起购|配对|关联规则|常搭|组合销售|关联购买|连带|同单|捆绑|搭售|一起卖|共购|同购|一起下单|同时买|组合推荐|组合展示|组合陈列|打包卖|凑单|关联商品|BUNDLE|\bPAIR|TOGETHER|CROSS[- ]?SELL|CO.PURCHASE|BASKET ANALYSIS|SAME (ORDER|BASKET)|(BOUGHT|SELLS?|GO|GOES|BUY) WITH|USUALLY .*\bWITH\b|\bCOMBO|COMBINATION/.test(
      q,
    )
  )
    return 'pair';
  if (
    /待办|跟进|下一步|行动|先做|先处理|先查什么|最该看|先查哪|优先看|优先关注|先盯|先关注|先排查|先解决|整改|接下来|优先处理|优先排查|优先做|该做|怎么做|怎么办|处理建议|运营建议|任务|建议做|工作清单|TODO|\bTO.DOS?\b|\bACTIONS?\b|NEXT STEP|PRIORIT(Y|IES|ISE|IZE)|FOLLOW.?UPS?|\b(DO|CHECK|LOOK AT|FIX|HANDLE|REVIEW) (IT |THIS |THEM )?(FIRST|NEXT|NOW)|SHOULD (I|WE)\b|SUGGEST|RECOMMEND|\bTASKS?\b/.test(
      q,
    )
  )
    return 'actions';
  if (
    /冲销|退货|退款|退单|取消|撤单|红冲|退回|REVERS(AL|ED)|REFUND|CREDIT|CANCELL?ATION|CANCEL|\bRETURN/.test(
      q,
    )
  )
    return 'credit';
  if (
    across ||
    /各地|分地区|地区排行|地区表现|区域排名|哪个地区|在哪卖|哪里卖|哪些地方|国家表现|市场贡献|国家贡献|哪些区域|各地销售|国家净额|市场变化|地区净额|卖到哪里|哪个地方|哪些国家|哪些地区|COUNTR(Y|IES)|MARKET(S| RANKING)|REGION|^WHERE\b/.test(
      q,
    )
  )
    return 'market';
  if (
    /异常|哪里有问题|诊断|大单|大额订单|大的订单|大订单|最大订单|最大一单|最大单|集中度|异动|波动大|预警|出问题|有问题|哪天|哪一天|风险|反常|ANOMAL|UNUSUAL|SPIKE|OUTLIER|\bRISK|ABNORMAL|\bODD\b|STRANGE|WEIRD|WRONG|PROBLEM|\bISSUES?\b|(LARGEST|BIGGEST|BIG|LARGE) (SINGLE )?ORDER|(WHICH|WHAT) DAYS?\b|WARNING|\bALERTS?/.test(
      q,
    )
  )
    return 'anomaly';
  if (hasProduct) return 'product';
  if (
    /(?:最[高低多少好差]|最[畅滞]销|最[热好]卖)的?(?:[一二两三四五六七八九十\d]+\s*[件个款种]?)?(?:商品|货号|单品|SKU|产品|款)|哪[个款些种几].{0,4}(商品|货号|款|单品|SKU|产品)|哪款|哪件|商品排行|畅销|爆款|滞销|卖得最|卖的最|最热销|热卖|卖得好|卖的好|爆品|增长最快|最大增量|最好卖|好卖|单品贡献|卖最多|新品|首售|新款|排行|排名|前[一二两三四五六七八九十\d]+|TOP\s*\d*|BEST SELL|RANK|WINNERS|LOSERS|BEST[- ]?SELL|\bBOTTOM\b|(WHICH|WHAT) (\w+ )?(PRODUCT|SKU|ITEM|ARTICLE)|(BEST|WORST|SLOW|MOST|LEAST|NEW|LARGEST|BIGGEST) (\w+ )?(PRODUCT|SKU|ITEM)|(SOLD|SELLS?|SELLING) (THE )?(MOST|BEST|LEAST|WORST)|(WORST|TOP|SLOWEST)[- ]SELL/.test(
      q,
    )
  )
    return 'ranking';
  if (
    /上期|上周比|上周相比|环比|差异|对比|相比|比上周|较上周|和上周|比之前|比昨天|有何不同|原因|拆解|拆分|归因|增长|下降|下滑|下跌|涨了|跌了|变动|变化|增加|减少|拖累|拉动|为什么|怎么掉|少了|多了|掉了|跌幅|降幅|涨幅|差多少|较前|CHANGE|\bVS\b|VERSUS|COMPAR|\bDOWN\b|DECLIN|DROP|DRIVER|GROW|GREW|\bFELL\b|\bFALL|\bROSE\b|\bRISE|LOWER|HIGHER|INCREAS|DECREAS|DIFFER|\bWHY\b/.test(
      q,
    )
  )
    return 'compare';
  if (
    /简报|交易额|交易情况|日报|整体表现|经营快报|盘点|周报|这周怎么样|最近怎么样|数据怎么样|生意如何|卖了多少钱|简要汇总|经营|概况|概要|概览|总览|报告|汇报|总结|复盘|店铺|营收|销售|成交|订单|单量|客单|实收|交易明细|卖了|卖得|卖的|几单|多少单|生意|流水|业绩|净额|毛额|销售额|销量|GMV|AOV|KPI|REPORT|BRIEF|SUMMARY|OVERVIEW|REVENUE|\bSALES\b|\bORDERS?\b|DASHBOARD|\bSOLD\b|\bSELL|TURNOVER|PERFORM|BUSINESS|TRANSACTIONS?|HOW (IS|ARE|WAS|WERE|DID|MUCH|MANY)\b/.test(
      q,
    )
  )
    return 'overview';
  return null;
}

export function interpretOps(book, settings, question, previous) {
  const q = plain(question),
    base = defaults(book, settings);
  const focus = typeof previous === 'string' ? { sku: previous } : previous || {};
  const missing = unsupported(q);
  if (missing) return { error: missing, intent: 'unsupported', settings: base };
  const time = datesFor(book, base, q);
  if (time.error) return { error: time.error, settings: base };
  const products = productsFor(book, time.text);
  if (products.error) return { ...products, settings: base };
  const { ids } = products;
  // A catalog code such as UK-001 is evidence for a product, not a country.
  let marketText = time.text;
  for (const id of ids) marketText = marketText.replaceAll(norm(id), ' ');
  const region = marketFor(book, marketText);
  if (region.error) return { error: region.error, settings: base };
  const next = {
    end: time.end,
    span: time.span,
    market: region.name === undefined ? base.market : region.name,
  };
  if (next.market && !book.markets.includes(next.market))
    return { error: L('请选择账本中已有的市场。', 'Choose a market that is in the ledger.'), settings: base };
  const ref =
    /这款|那个商品|该款|这个商品|这件|这支|这个货号|该商品|本款|此款|它|该货号|这件货|这款SKU|THIS (PRODUCT|SKU|ITEM|ONE)/.test(
      q,
    ) || !!(focus.sku && /\bITS?\b/.test(q));
  const follow =
    /^(那|再|改|换|只看|然后)|呢[?？]?$|^为什么[?？]?$|追问|继续|怎么办|下一步|WHAT ABOUT|^(AND|NOW|ONLY|THEN|HOW ABOUT)\b|^WHY\??$/.test(
      q,
    );
  const broad =
    /全店|整店|全部商品|所有商品|所有产品|所有货号|店铺整体|STOREWIDE|ALL PRODUCTS|WHOLE SHOP/.test(q);
  const contextual =
    !broad &&
    (ref ||
      (follow &&
        focus.intent === 'product' &&
        !/排行|全部|所有|哪[个款些]|简报|WHICH|BRIEFING|\bTOP\b|\bALL\b/.test(q)));
  if (!ids.length && contextual && focus.sku) ids.push(focus.sku);
  if (!ids.length && ref)
    return {
      error: L(
        '想看哪款商品？请给出货号，或先查看商品排行。',
        'Which product do you mean? Give its SKU, or look at the product ranking first.',
      ),
      settings: base,
    };
  // Words inside a product name are not part of the question.
  let asked = q.replace(/\b(IN |FOR |ACROSS )?ALL (MARKETS|COUNTRIES|REGIONS)\b/g, ' ');
  for (const id of ids)
    asked = asked.replaceAll(norm(book.products.find((p) => p.id === id)?.name || id), ' ');
  let intent = detect(asked, ids.length > 0, region.across);
  const carry = !intent && (time.changed || region.name !== undefined || (follow && focus.intent));
  if (carry) {
    intent =
      focus.intent && Object.hasOwn(labels, focus.intent) && focus.intent !== 'clarify'
        ? focus.intent
        : 'overview';
    if (!broad && focus.sku && intent === 'product') ids.push(focus.sku);
  }
  if (
    !ids.length &&
    /^(单品|商品详情|查看商品|单品分析|查看单品|查货号|查SKU|分析商品|SKU|货号|PRODUCT|(ANALYSE|ANALYZE|SHOW) (A |THE )?(PRODUCT|SKU))[?？]?$/.test(
      q,
    )
  )
    return {
      error: L('请输入待分析的商品货号或完整名称。', 'Enter the SKU or full name of the product.'),
      settings: base,
    };
  if (ids.length > 1 && (intent !== 'pair' || ids.length > 2))
    return {
      error: L(
        '单品分析一次查看一个货号。要看两款共同销售，请指定两个货号并问同单次数。',
        'One product at a time. To see two products together, name both SKUs and ask how often they were bought together.',
      ),
      settings: base,
      candidates: ids,
    };
  return {
    q,
    intent,
    ids,
    filter: carry ? focus.filter : undefined,
    settings: next,
    across: !!region.across,
    follow,
    signalId: !broad && (follow || ref) ? focus.signalId : undefined,
  };
}
