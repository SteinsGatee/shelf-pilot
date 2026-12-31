// The spend lab: a fictional shop, one budget, and the evidence behind every tier.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Box,
  Boxes,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Database,
  Download,
  FileJson2,
  FileSpreadsheet,
  FlaskConical,
  History,
  LineChart,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react';
import { L, count as many, inLanguage, spoken } from './lang.mjs';
import { LanguageButton, keepLanguage, setLanguage } from './page-language.jsx';
import { Popup, Whole, save } from './desk.jsx';
import { shopIn } from './shop.mjs';
import { plan, frontier, validateShop } from './planner.mjs';
import { audit, asCsv, codeName, opportunity, qty, yuan } from './tools.mjs';
import { shortcuts } from './agent.mjs';
import { labelName } from './language.mjs';

const gguf = document.querySelector('[name=pilot-engine]').content === 'gguf';
const repository = 'https://github.com/SteinsGatee/shelf-pilot';
const initial = { budget: 1200, reserve: 0, risk: 0 };
const ceiling = 50000;
const compact = (n) => yuan(n, 0);
const pct = (n) => qty(n * 100) + '%';
const plural = (n, one) => L(qty(n), many(n, one));
const exampleName = () => L('栖野户外', 'Qiye Outdoor');
const riskName = (risk) =>
  [
    L('按日均值', 'Daily average'),
    L('稳健 · 减 1 个标准误', 'Careful · 1 SE lower'),
    L('保守 · 减 2 个标准误', 'Very careful · 2 SE lower'),
  ][risk] ?? L('稳健 · 减 ' + risk + ' 个标准误', 'Careful · ' + risk + ' SE lower');
const riskInside = (risk) => riskName(risk).replace(/^[A-Z]/, (c) => c.toLowerCase());
const keep = (name, data, type = 'application/json') =>
  save(name, typeof data === 'string' ? data : JSON.stringify(data, null, 2), type);
const duration = (ms) =>
  ms < 1 ? '<1 ms' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s';

// The example shop exists in both languages. Changed figures stay, words follow the page.
const wordsOf = (item, lang) => {
  const { name, category, facts, aliases } = shopIn(lang).find((x) => x.id === item.id);
  return { name, category, facts, aliases };
};
const inWords = (store, lang) =>
  store === shopIn('zh') || store === shopIn('en')
    ? shopIn(lang)
    : store.map((item) => ({ ...item, ...wordsOf(item, lang) }));
// A question typed in one language can name a product in the other.
const knownByBoth = (store) =>
  store.map((item) => {
    const other = wordsOf(item, spoken() === 'en' ? 'zh' : 'en');
    return { ...item, aliases: [...(item.aliases || []), other.name, ...(other.aliases || [])].slice(0, 16) };
  });

// Every prepared question exists in both languages, so that it can be asked again.
const both = (build) => [inLanguage('zh', build), inLanguage('en', build)];
const presets = {
  first: ['明天有 1200 元预算，怎么分配？', 'Tomorrow I have 1200 to spend. How should I split it?'],
  again: ['全店的广告费怎么分？', 'How should I split the ad spend across the shop?'],
  holdout: ['用留出样本检验当前方案', 'Test this plan on held-out days'],
};
const allocateWith = ({ budget, reserve, risk }) => [
  `预算 ${budget} 元，每款预留 ${reserve} 件，稳健系数 ${risk}，分配广告费。`,
  `Budget ${budget}, keep ${reserve} units of each product, caution factor ${risk}: split the ad spend.`,
];

function run(payload) {
  const message = { ...payload, lang: spoken() };
  if (gguf)
    return fetch('./run', {
      method: 'POST',
      body: JSON.stringify(message),
      headers: { 'Content-Type': 'application/json' },
    }).then((r) => r.json());
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pilot.worker.mjs', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(
        Error(
          L(
            '分析线程无法加载，请从部署网址或本地服务器打开。',
            'The analysis thread could not start. Open the page from its web address or a local server.',
          ),
        ),
      );
    };
    worker.postMessage(message);
  });
}

function useSmall() {
  const match = useMemo(() => window.matchMedia('(max-width: 1080px)'), []);
  const [small, setSmall] = useState(match.matches);
  useEffect(() => {
    const change = () => setSmall(match.matches);
    match.addEventListener('change', change);
    return () => match.removeEventListener('change', change);
  }, [match]);
  return small;
}

function Product({ item, example }) {
  return (
    <span className="lab-product">
      {example ? (
        <svg aria-hidden="true" viewBox="0 0 48 48">
          <use href={'./products.svg#' + item.id} />
        </svg>
      ) : (
        <Box size={20} />
      )}
    </span>
  );
}

function headline(p) {
  const paid = p.rows.filter((r) => r.spend > 0).length;
  if (!paid)
    return [
      L('先不投广告，', p.budget ? 'With this budget,' : 'Without ads,'),
      p.budget
        ? L('利润反而更高', 'spending nothing pays best')
        : L('每天赚 ' + yuan(p.profit), 'the shop earns ' + yuan(p.profit) + ' a day'),
    ];
  return [
    L(`${compact(p.spend)} 投给 ${paid} 款商品，`, `Spend ${compact(p.spend)} on ${many(paid, 'product')}`),
    L('每天多赚 ' + yuan(p.lift), 'and earn ' + yuan(p.lift) + ' more a day'),
  ];
}

function Inputs({ p, update, busy }) {
  const [budget, setBudget] = useState(String(p.budget));
  const [reserve, setReserve] = useState(String(p.reserve));
  const [risk, setRisk] = useState(p.risk);
  useEffect(() => {
    setBudget(String(p.budget));
    setReserve(String(p.reserve));
    setRisk(p.risk);
  }, [p.budget, p.reserve, p.risk]);
  const changed = Number(budget) !== p.budget || Number(reserve) !== p.reserve || risk !== p.risk;
  return (
    <form
      className="lab-inputs"
      onSubmit={(e) => {
        e.preventDefault();
        update({ budget: Number(budget), reserve: Number(reserve), risk });
      }}
    >
      <label>
        {L('单日预算（元）', 'Budget per day (¥)')}
        <input
          required
          type="number"
          min={0}
          max={ceiling}
          step={1}
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
      </label>
      <label>
        {L('每款预留（件）', 'Units kept back')}
        <input
          required
          type="number"
          min={0}
          max={100000}
          step={1}
          value={reserve}
          onChange={(e) => setReserve(e.target.value)}
        />
      </label>
      <label>
        {L('需求怎么估', 'Demand estimate')}
        <select value={risk} onChange={(e) => setRisk(Number(e.target.value))}>
          {[0, 1, 2].map((i) => (
            <option key={i} value={i}>
              {riskName(i)}
            </option>
          ))}
          {![0, 1, 2].includes(risk) && <option value={risk}>{riskName(risk)}</option>}
        </select>
      </label>
      <button disabled={busy} className={changed ? 'op-main' : 'op-border'}>
        <RefreshCw />
        {changed ? L('更新方案', 'Update the plan') : L('重新计算', 'Recalculate')}
      </button>
    </form>
  );
}

function Figures({ p }) {
  const paid = p.rows.filter((r) => r.spend > 0).length;
  return (
    <div className="lab-figures">
      {[
        [
          L('预计贡献利润 / 天', 'Contribution a day'),
          yuan(p.profit),
          L('不投时 ' + yuan(p.baseline), yuan(p.baseline) + ' without ads'),
        ],
        [
          L('广告支出', 'Ad spend'),
          compact(p.spend),
          p.remaining
            ? L('预算还剩 ' + compact(p.remaining), compact(p.remaining) + ' left over')
            : L('预算刚好用完', 'Budget fully used'),
        ],
        [
          L('预计支付单量', 'Expected orders'),
          qty(p.orders),
          L('不投时 ' + qty(p.baselineOrders), qty(p.baselineOrders) + ' without ads'),
        ],
        [
          L('获投商品', 'Products with ads'),
          String(paid),
          L('共 ' + p.rows.length + ' 款', 'of ' + p.rows.length),
        ],
      ].map(([name, value, note]) => (
        <div key={name}>
          <span>{name}</span>
          <b>{value}</b>
          <small>{note}</small>
        </div>
      ))}
    </div>
  );
}

function BudgetGraph({ store, p, onSelect, busy }) {
  const [cursor, move] = useState(null);
  const most = Math.min(
    ceiling,
    store.reduce((sum, r) => sum + r.arms.at(-1).spend, 0),
  );
  const max = Math.max(1, p.budget, Math.min(most, Math.max(500, Math.ceil((p.budget * 1.6) / 100) * 100)));
  const line = useMemo(() => frontier(store, { ...p, budget: max }), [store, max, p.risk, p.reserve]);
  // The next budget at which the best plan changes, even when it lies beyond the chart.
  const next = useMemo(
    () =>
      line.find((t) => t.spend > p.budget) ??
      (max < most ? frontier(store, { ...p, budget: most }).find((t) => t.spend > p.budget) : null),
    [line, p.budget],
  );
  const low = line[0].profit;
  const span = line.at(-1).profit - low;
  const x = (b) => (b / max) * 100;
  const y = (profit) => (span ? 88 - ((profit - low) / span) * 76 : 50);
  const steps = line
    .slice(1)
    .map((t) => 'H' + x(t.spend) + ' V' + y(t.profit))
    .join(' ');
  const path = 'M0 ' + y(low) + ' ' + steps + ' H100';
  const chosen = cursor ?? p.budget;
  const value = line.findLast((t) => t.spend <= chosen) ?? line[0];
  const locate = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(max, Math.round(((e.clientX - box.left) / box.width) * max)));
  };
  return (
    <section className="op-block lab-graph">
      <div className="op-title">
        <strong>{L('预算加到多少还值得', 'How far more budget still pays')}</strong>
        {next ? (
          <button className="op-link" disabled={busy} onClick={() => onSelect(next.spend)}>
            {L(
              `加到 ${compact(next.spend)}，每天再多 ${yuan(next.profit - p.profit)}`,
              `Go to ${compact(next.spend)} for ${yuan(next.profit - p.profit)} more a day`,
            )}
            <ArrowRight size={15} />
          </button>
        ) : (
          <span className="op-fine">{L('再加预算也不会多赚', 'More budget would not earn more')}</span>
        )}
      </div>
      <div
        className={'lab-plot' + (busy ? ' waiting' : '')}
        onPointerMove={(e) => move(locate(e))}
        onPointerLeave={() => move(null)}
        onClick={(e) => {
          if (busy) return;
          move(null);
          onSelect(locate(e));
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="area" d={path + ' V' + y(low) + ' H0Z'} />
          <path className="zero" d={'M0 ' + y(low) + ' H100'} />
          <path className="step" d={path} />
          <path className="pick" d={`M${x(chosen)} ${y(low)} V${y(value.profit)}`} />
        </svg>
        <span className="lab-zero" style={{ top: y(low) + '%' }}>
          {L('不投广告 ' + yuan(low), 'No ads ' + yuan(low))}
        </span>
        <span className="lab-dot" style={{ left: x(chosen) + '%', top: y(value.profit) + '%' }} />
        <span
          className={'lab-tip' + (x(chosen) < 32 ? ' start' : '')}
          role="status"
          style={{ left: x(chosen) + '%', top: x(chosen) < 32 ? 0 : y(value.profit) + '%' }}
        >
          <b>{yuan(value.profit)}</b>
          {L('预算 ' + compact(chosen), 'budget ' + compact(chosen))}
        </span>
      </div>
      <div className="lab-axis" aria-hidden="true">
        <span>¥0</span>
        <span>{compact(Math.round(max / 2))}</span>
        <span>{compact(max)}</span>
      </div>
      <p className="op-fine">
        {L(
          '竖直方向是每天的贡献利润。点图上任意位置，就按那个预算重算。',
          'The height is contribution profit per day. Click anywhere on the chart to plan for that budget.',
        )}
      </p>
    </section>
  );
}

const views = {
  all: ['全部', 'All'],
  paid: ['获投', 'With ads'],
  check: ['需复核', 'To check'],
};
function Allocation({ p, store, example, show }) {
  const [view, setView] = useState('all');
  const [search, setSearch] = useState('');
  const flags = useMemo(() => audit(store, p), [store, p]);
  const inView = {
    all: () => true,
    paid: (r) => r.spend > 0,
    check: (r) => flags.some((f) => f.id === r.id),
  };
  const words = search.trim().toLowerCase();
  const rows = p.rows
    .filter(inView[view])
    .filter((r) => (r.name + ' ' + r.id + ' ' + r.category).toLowerCase().includes(words))
    .sort((a, b) => b.spend - a.spend);
  return (
    <section className="op-block">
      <div className="op-title">
        <strong>{L('每款商品投多少', 'Spend for each product')}</strong>
        <div className="op-tabs">
          {Object.entries(views).map(([id, name]) => (
            <button key={id} aria-pressed={id === view} onClick={() => setView(id)}>
              {L(...name)} {p.rows.filter(inView[id]).length}
            </button>
          ))}
        </div>
      </div>
      <div className="op-tools">
        <label className="op-find">
          <Search size={17} />
          <input
            type="search"
            aria-label={L('搜索商品', 'Search products')}
            placeholder={L('商品名或货号', 'Product or SKU')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="op-table-wrap">
        <table className="op-table lab-table">
          <thead>
            <tr>
              <th>{L('商品', 'Product')}</th>
              <th>{L('建议投放', 'Spend')}</th>
              <th className="lab-wide">{L('可售', 'Available')}</th>
              <th className="lab-wide">{L('预计单量', 'Orders')}</th>
              <th>{L('每天多赚', 'Extra a day')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const flag = flags.find((f) => f.id === r.id);
              return (
                <tr key={r.id} onClick={() => show(r.id)}>
                  <td>
                    <button
                      className="lab-item"
                      aria-label={L('查看' + r.name + '的明细', 'Details of ' + r.name)}
                    >
                      <Product item={r} example={example} />
                      <span>
                        <b>{r.name}</b>
                        <small>
                          {r.id}
                          {flag && (
                            <span className="op-flag medium" title={flag.detail}>
                              {codeName(flag.code)}
                            </span>
                          )}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>
                    <b className={r.spend ? '' : 'lab-none'}>{compact(r.spend)}</b>
                    <span className="lab-share">
                      <i style={{ width: (r.spend / Math.max(1, p.spend)) * 100 + '%' }} />
                    </span>
                  </td>
                  <td className="lab-wide">{qty(r.available)}</td>
                  <td className="lab-wide">{qty(r.orders)}</td>
                  <td className={r.lift > 0 ? 'op-pos' : 'lab-none'}>
                    {r.lift > 0 ? '+' + yuan(r.lift) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="op-empty">{L('没有匹配的商品。', 'No product matches.')}</p>}
      <p className="op-fine lab-after">
        {L(
          '点一行，看它每一档的试验数据，以及换一档要少赚多少。',
          'Select a row to see the test days behind each tier, and what another tier would cost.',
        )}
      </p>
    </section>
  );
}

function Trace({ r }) {
  const last = r.trace.at(-1);
  return (
    <details className="op-trace">
      <summary>
        <Activity size={14} />
        {r.trace.length}
        {L(' 步核查 · ', ' checks · ')}
        {duration(last.start_ms + last.duration_ms)}
        <ChevronDown size={14} />
      </summary>
      {r.trace.map((t, i) => (
        <div key={i}>
          <b>
            {t.name} · {duration(t.duration_ms)}
            {t.tokens ? ' · ' + t.tokens + ' tokens' : ''}
          </b>
          <p>{t.summary}</p>
        </div>
      ))}
      <button
        className="op-link"
        onClick={() =>
          keep('shelf-trace.jsonl', r.trace.map((t) => JSON.stringify(t)).join('\n'), 'application/x-ndjson')
        }
      >
        <Download size={14} />
        {L('导出 Trace Lens 记录', 'Export for Trace Lens')}
      </button>
    </details>
  );
}

function Holdout({ result: v }) {
  const lifts = v.trials.map((t) => t.observedLift).sort((a, b) => a - b);
  const high = Math.max(0, ...lifts);
  const low = Math.min(0, ...lifts);
  const range = high - low || 1;
  return (
    <div className="lab-holdout">
      <div
        className="lab-rounds"
        role="img"
        aria-label={L(
          `${v.rounds} 轮留出检验，${v.positive} 轮比不投更赚`,
          `${v.rounds} rounds on held-out days, ${v.positive} earned more than no ads`,
        )}
      >
        <span style={{ top: (high / range) * 100 + '%' }} />
        {lifts.map((n, i) => (
          <i
            key={i}
            className={n < 0 ? 'less' : ''}
            title={yuan(n)}
            style={{
              top: ((high - Math.max(n, 0)) / range) * 100 + '%',
              height: Math.max(1.5, (Math.abs(n) / range) * 100) + '%',
              left: (i / lifts.length) * 100 + '%',
              width: 70 / lifts.length + '%',
            }}
          />
        ))}
      </div>
      <div className="op-statline">
        {[
          [L('较差的一成', 'Lowest tenth'), v.p10],
          [L('中间一轮', 'Middle'), v.p50],
          [L('较好的一成', 'Highest tenth'), v.p90],
        ].map(([name, value]) => (
          <div key={name}>
            <span>{name}</span>
            <b>{yuan(value)}</b>
          </div>
        ))}
      </div>
      <button className="op-link" onClick={() => keep('holdout.json', v)}>
        <Download size={14} />
        {L('导出逐轮记录', 'Export every round')}
      </button>
    </div>
  );
}

function Answer({ r, show }) {
  return (
    <>
      {r.settings && (
        <div className="op-meta">
          {L('预算 ', 'Budget ')}
          {compact(r.settings.budget)} · {L('预留 ', 'keep ')}
          {r.settings.reserve} · {riskName(r.settings.risk)}
        </div>
      )}
      <h3>{r.title}</h3>
      <p>
        <Whole>{r.summary}</Whole>
      </p>
      {r.validation && <Holdout result={r.validation} />}
      {r.lines.map(({ text, id }, i) =>
        id ? (
          <button key={i} className="op-line" onClick={() => show(id, r.settings)}>
            <span>
              <Whole>{text}</Whole>
            </span>
            <ChevronRight size={14} />
          </button>
        ) : (
          <div key={i} className="op-line">
            <span>
              <Whole>{text}</Whole>
            </span>
          </div>
        ),
      )}
      {r.note && (
        <p className="op-hint">
          <Whole>{r.note}</Whole>
        </p>
      )}
      {r.copy && (
        <button className="op-link" onClick={() => keep('shelf-titles.json', [r.copy])}>
          <Download size={14} />
          {L('导出到 Blind Pair 盲评', 'Export for Blind Pair')}
        </button>
      )}
      <Trace r={r} />
    </>
  );
}

function Assistant({ questions, turns, ask, show, openHistory, busy, close }) {
  const [text, setText] = useState('');
  const [group, setGroup] = useState(0);
  const log = useRef();
  const offered = group % 2 ? questions.slice(3) : questions.slice(0, 3);
  useEffect(() => {
    // Keep the first sentence of the new answer in view, even on a short laptop.
    const list = log.current;
    const last = list?.lastElementChild;
    if (last) list.scrollTop = list.scrollHeight - last.offsetHeight - 25;
  }, [turns, busy]);
  function send() {
    if (!text.trim() || busy) return;
    ask(text.trim());
    setText('');
  }
  return (
    <aside className="op-copilot">
      <header>
        <div>
          <h2>{L('投放助手', 'Spend assistant')}</h2>
          <small>
            {gguf
              ? L('本机 GGUF 模型', 'GGUF model on this computer')
              : L('浏览器本地分析', 'Runs in this browser')}
          </small>
        </div>
        <button className="icon" aria-label={L('分析记录', 'Earlier analyses')} onClick={openHistory}>
          <History />
        </button>
        {close && (
          <button className="icon" aria-label={L('关闭助手', 'Close the assistant')} onClick={close}>
            <X />
          </button>
        )}
      </header>
      <div className="op-messages" role="log" ref={log}>
        {turns.map((r, i) => (
          <div className="op-msg" key={i}>
            {!r.auto && <p className="op-query">{r.question}</p>}
            {r.error ? <p className="op-error">{r.error}</p> : <Answer r={r} show={show} />}
          </div>
        ))}
        {busy && (
          <div className="op-msg">
            {typeof busy === 'string' && <p className="op-query">{busy}</p>}
            <span className="op-row">
              <LoaderCircle size={15} className="op-spin" />
              {L('正在核对商品和预算…', 'Checking products and budget…')}
            </span>
          </div>
        )}
      </div>
      <div className="op-send">
        <div className="op-title">
          <span>{L('继续追问', 'Go on')}</span>
          <button className="op-link" onClick={() => setGroup(group + 1)}>
            <RefreshCw size={12} />
            {L('换一组', 'Other questions')}
          </button>
        </div>
        {offered.map((pair) => (
          <button key={pair[0]} className="op-prompt" disabled={!!busy} onClick={() => ask(pair)}>
            {L(...pair)}
            <ArrowUpRight size={14} />
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            rows={2}
            maxLength={500}
            placeholder={L('问预算、补货、标题或某款商品…', 'Ask about budget, stock, titles or a product…')}
            aria-label={L('输入投放问题', 'Ask about the plan')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div>
            <small>
              <ShieldCheck size={14} />
              {L('只试算，不会真的投放', 'Simulation only, nothing is spent')}
            </small>
            <button
              className="op-main"
              disabled={!!busy || !text.trim()}
              aria-label={L('发送问题', 'Send question')}
            >
              <ArrowUp />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}

function Detail({ p, store, id, example, ask, edit, busy, historical }) {
  const r = p.rows.find((x) => x.id === id);
  const s = store.find((x) => x.id === id);
  const losses = useMemo(() => opportunity(store, p, id), [store, p, id]);
  const best = r.options.findIndex((o) => o.spend === r.spend);
  const [k, select] = useState(best);
  const option = r.options[k];
  const samples = s.arms[k].orders;
  const highest = Math.max(...samples, 1);
  return (
    <div className="op-sheet">
      {historical && (
        <p className="op-warn">
          {L(
            `这是当时的方案：预算 ${compact(p.budget)}，每款预留 ${p.reserve} 件，${riskName(p.risk)}。`,
            `This is an earlier plan: budget ${compact(p.budget)}, ${p.reserve} units kept back, ${riskInside(p.risk)}.`,
          )}
        </p>
      )}
      <div className="lab-detail">
        <Product item={s} example={example} />
        <div>
          <h3>{s.name}</h3>
          <p className="op-fine">
            {s.category} · {s.id} · {L('库存 ' + s.stock + ' 件', s.stock + ' in stock')}
          </p>
        </div>
        {!historical && (
          <button className="op-border mini" onClick={() => edit(id)} disabled={busy}>
            <SlidersHorizontal />
            {L('修改参数', 'Change figures')}
          </button>
        )}
      </div>
      <p className="op-fine">{s.facts.join(' · ')}</p>
      <div className="op-statline">
        {[
          [L('实付售价', 'Price paid'), yuan(s.price)],
          [L('进货成本', 'Cost'), yuan(s.cost)],
          [L('退货率', 'Return rate'), pct(s.returnRate)],
          [L('每单贡献', 'Contribution per order'), yuan(r.unit)],
        ].map(([name, value]) => (
          <div key={name}>
            <span>{name}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <p className="op-fine">
        {L(
          `每单贡献 =（售价 × ${pct(1 - s.feeRate)} − 成本）× ${pct(1 - s.returnRate)} − 发货费 ${yuan(s.shipping)} − 退货运费 ${yuan(s.returnShipping)} × ${pct(s.returnRate)}`,
          `Contribution per order = (price × ${pct(1 - s.feeRate)} − cost) × ${pct(1 - s.returnRate)} − shipping ${yuan(s.shipping)} − return shipping ${yuan(s.returnShipping)} × ${pct(s.returnRate)}`,
        )}
      </p>
      <h3>{L('换一档会怎样', 'What another tier would do')}</h3>
      <p>
        {L(
          '先固定这一款的广告费，剩下的钱重新分给其他商品。最后一列是全店每天会少赚多少。',
          'The spend on this product is fixed first, then the rest is split again. The last column is what the whole shop would lose per day.',
        )}
      </p>
      <div className="op-table-wrap">
        <table className="op-table lab-tiers">
          <thead>
            <tr>
              <th>{L('每天广告费', 'Spend a day')}</th>
              <th className="lab-wide">{L('日均需求', 'Daily demand')}</th>
              <th>{L('预计单量', 'Orders')}</th>
              <th>{L('单品贡献', 'Contribution')}</th>
              <th>{L('全店少赚', 'Shop loses')}</th>
            </tr>
          </thead>
          <tbody>
            {r.options.map((o, i) => (
              <tr key={o.spend} className={k === i ? 'on' : ''} onClick={() => select(i)}>
                <td>
                  <button aria-pressed={k === i}>
                    {compact(o.spend)}
                    {best === i && <span className="op-flag">{L('建议', 'Best')}</span>}
                  </button>
                </td>
                <td className="lab-wide">{qty(o.mean)}</td>
                <td>{qty(o.orders)}</td>
                <td>{yuan(o.profit)}</td>
                <td>{losses[i].blocked ? L('不可用', 'Ruled out') : yuan(losses[i].loss)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-samples">
        <p>
          <b>
            {L(
              `${compact(option.spend)} 这一档的 ${samples.length} 个试验日`,
              `${samples.length} test days at ${compact(option.spend)}`,
            )}
          </b>
          <span>{L('每根柱子是一天的单量', 'Each bar is one day of orders')}</span>
        </p>
        <div>
          {samples.map((n, i) => (
            <i
              key={i}
              style={{ height: Math.max(2, (n / highest) * 76) + '%' }}
              title={L('第 ' + (i + 1) + ' 天 ' + n + ' 单', 'Day ' + (i + 1) + ': ' + many(n, 'order'))}
            >
              {samples.length <= 12 && <span>{n}</span>}
            </i>
          ))}
        </div>
        <p className="op-fine">
          {option.reason || losses[k].blocked || L('这一档可以选', 'This tier can be chosen')}
          {L('。标准误 ', '. Standard error ')}
          {qty(option.se)}
          {L(' 单。', ' orders.')}
          {option.limited
            ? L(
                ` 只有 ${r.available} 件可售，库存限制了销量。`,
                ` Only ${r.available} units are available, so stock limits the orders.`,
              )
            : ''}
        </p>
      </div>
      <div className="op-row">
        <button
          className="op-border"
          disabled={busy}
          onClick={() => ask(['给 ' + s.id + ' 写两版标题', 'Write two titles for ' + s.id])}
        >
          <WandSparkles />
          {L('拟两版标题', 'Draft two titles')}
        </button>
        {!historical && (
          <button
            className="op-main"
            disabled={busy}
            onClick={() =>
              ask([s.id + ' 多备 5 件有什么变化？', 'What changes with 5 more units of ' + s.id + '?'])
            }
          >
            <Boxes />
            {L('试算多备 5 件', 'Try 5 more units')}
          </button>
        )}
      </div>
    </div>
  );
}

function EditProduct({ item, close, commit }) {
  const rates = ['feeRate', 'returnRate'];
  const [draft, change] = useState({
    ...item,
    returnRate: Number((item.returnRate * 100).toFixed(6)),
    feeRate: Number((item.feeRate * 100).toFixed(6)),
  });
  const [error, warn] = useState('');
  const fields = {
    price: L('售价（元）', 'Price (¥)'),
    cost: L('商品成本（元）', 'Cost (¥)'),
    stock: L('期初库存（件）', 'Stock at the start (units)'),
    shipping: L('发货费（元）', 'Shipping (¥)'),
    returnShipping: L('退货运费（元）', 'Return shipping (¥)'),
    feeRate: L('平台费率（%）', 'Platform fee (%)'),
    returnRate: L('退货率（%）', 'Return rate (%)'),
  };
  return (
    <form
      className="op-sheet"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          const next = { ...item };
          for (const key of Object.keys(fields))
            next[key] = Number(draft[key]) / (rates.includes(key) ? 100 : 1);
          validateShop([next]);
          commit(next);
        } catch (ex) {
          warn(ex.message);
        }
      }}
    >
      <p>
        {L(
          '只改这次试算用的数据。改价后仍按原来的试验单量计算，不推测降价能多卖多少。',
          'This only changes the figures of this simulation. After a price change the test orders stay as they were: no guess is made about demand.',
        )}
      </p>
      <div className="op-fields">
        {Object.entries(fields).map(([key, name]) => (
          <label key={key}>
            {name}
            <input
              type="number"
              required
              min={key === 'price' ? 0.01 : 0}
              max={rates.includes(key) ? 100 : 100000}
              step={key === 'stock' ? 1 : rates.includes(key) ? 'any' : 0.01}
              value={draft[key]}
              onChange={(e) => change({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {error && (
        <p className="op-error" role="alert">
          {error}
        </p>
      )}
      <div className="op-row">
        <button type="button" className="op-border" onClick={close}>
          {L('取消', 'Cancel')}
        </button>
        <button className="op-main">
          <Check />
          {L('应用并重算', 'Apply and recalculate')}
        </button>
      </div>
    </form>
  );
}

function Records({ turns, show }) {
  return (
    <div className="op-sheet">
      <p>
        {L(
          '只保留这次打开页面后的分析，换商品表会清空。展开可以看当时的参数和每步耗时。',
          'Analyses are kept while this page is open and cleared when the product table changes. Open one to see its settings and timings.',
        )}
      </p>
      {[...turns].reverse().map((r, i) => (
        <details className="op-logline" key={i}>
          <summary>
            {r.error ? r.question : r.title}
            <small>{r.error ? L('未完成', 'Not finished') : labelName(r.intent) + ' · ' + r.source}</small>
          </summary>
          {r.error ? (
            <p>{r.error}</p>
          ) : (
            <div className="op-msg">
              <p className="op-query">{r.question}</p>
              <Answer r={r} show={show} />
              <button className="op-link" onClick={() => keep('analysis.json', r)}>
                <FileJson2 size={16} />
                {L('导出这次分析', 'Export this analysis')}
              </button>
            </div>
          )}
        </details>
      ))}
    </div>
  );
}

function Guide() {
  return (
    <div className="op-sheet op-explain">
      <h3>{L('1. 每款商品一天选一档广告费', '1. One ad tier per product and day')}</h3>
      <p>
        {L(
          '每一档都有几个试验日的单量。预计单量取日均值，选“稳健”时再减去 1 或 2 个标准误，最多不超过可售件数。标准误只用来做压力测试，不代表概率。',
          'Every tier comes with orders from several test days. Expected orders are the daily average, lowered by 1 or 2 standard errors when you choose a careful estimate, and never more than the units available. The deduction is a stress test, not a probability.',
        )}
      </p>
      <h3>{L('2. 比的是贡献利润，不是销售额', '2. It compares contribution profit, not sales')}</h3>
      <p>
        {L(
          '每单一件。退货会退回平台费和商品成本，但当天不能再卖。扣掉广告费后按分结算，用动态规划比较所有花得起的组合。利润一样时选更省钱的。卖一单就亏的商品和没货的商品不投。',
          'One unit per order. A return gives back the platform fee and the product cost, but the unit cannot be sold again that day. After ad spend, everything is settled to the cent, and dynamic programming compares every combination the budget allows. Ties go to the cheaper plan. Products that lose money per order, or have no stock, get no ads.',
        )}
      </p>
      <h3>{L('3. 用没见过的日子再检验一次', '3. Tested again on days it has not seen')}</h3>
      <p>
        {L(
          '每档随机留出至少两天，用其余天数选方案，再按留出的日子计算实际多赚多少。重复 32 轮，列出较差的一成、中间和较好的一成。这些轮次共用同一批数据，不是 32 次新实验。',
          'At least two days per tier are held out at random. The plan is chosen on the other days and then priced on the held-out ones. This is repeated for 32 rounds and shown as the lowest tenth, the middle and the highest tenth. The rounds share the same data, so they are not 32 new experiments.',
        )}
      </p>
      <h3>{L('没有算进去的', 'What is left out')}</h3>
      <p>
        {L(
          '固定开支、税费、商品之间互相抢单、跨天的影响，以及没有试过的广告档位。',
          'Fixed costs, tax, products taking orders from each other, effects across days, and ad tiers that were never tested.',
        )}
      </p>
      <h3>{L('数据去了哪里', 'Where the data goes')}</h3>
      <p>
        {gguf
          ? L(
              '现在用的是随应用启动的本机 GGUF 模型，问题和商品表只发给这台电脑上的程序。',
              'This uses the GGUF model started with the app. Questions and the product table only go to the program on this computer.',
            )
          : L(
              '商品数据只在浏览器里计算，不会上传。也可以在本机换成 GGUF 模型。',
              'The product table is processed in this browser and never uploaded. A GGUF model can be used on your own computer.',
            )}
        {L(' 这里不连接广告账户，也不会真的投放。', ' No ad account is connected and nothing is spent.')}
      </p>
      <a
        className="op-link"
        target="_blank"
        rel="noreferrer"
        href={repository + '/blob/main/' + L('LAB.md', 'README.en.md')}
      >
        {L('算法、评测和接入文档', 'Algorithm, evaluation and setup')} <ArrowUpRight size={15} />
      </a>
    </div>
  );
}

function DataManager({ store, example, label, replace }) {
  const picker = useRef();
  const [pending, preview] = useState(null);
  const [error, warn] = useState('');
  const sample = shopIn(spoken());
  const read = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    warn('');
    preview(null);
    try {
      if (file.size > 4 * 1024 * 1024)
        throw Error(L('请选择不超过 4 MB 的商品表。', 'Choose a product table of up to 4 MB.'));
      const data = validateShop(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
      preview({ data, label: file.name });
    } catch (ex) {
      warn(
        ex instanceof SyntaxError
          ? L('JSON 格式有误，请参照示例文件。', 'This is not valid JSON. Compare it with the example file.')
          : ex.message,
      );
    }
  };
  const arms = store.flatMap((r) => r.arms);
  return (
    <div className="op-sheet">
      <div className="op-source-main">
        <Database size={20} />
        <div>
          <h3>{label}</h3>
          <p className="op-fine">
            {L(
              `${store.length} 款商品，${arms.length} 个广告档位，${arms.reduce((n, t) => n + t.orders.length, 0)} 条单日单量`,
              `${many(store.length, 'product')}, ${many(arms.length, 'ad tier')}, ${many(
                arms.reduce((n, t) => n + t.orders.length, 0),
                'day',
              )} of orders`,
            )}
          </p>
        </div>
      </div>
      <p>
        {L(
          '每款商品要有成本、费率、期初库存、卖点，以及每档广告费的单日支付单量。可以下载示例，改好再导入。',
          'Each product needs its cost, fees, stock at the start, facts, and the paid orders per day for every ad tier. Download the example, change it, then import it.',
        )}
      </p>
      <div>
        <button className="lab-choice" onClick={() => keep('shop-example.json', sample)}>
          <Download />
          {L('下载完整示例', 'Download the full example')}
        </button>
        <button className="lab-choice" onClick={() => keep('shop.json', store)}>
          <Save />
          {L('保存当前商品表', 'Save the current table')}
        </button>
        <button className="lab-choice" onClick={() => picker.current.click()}>
          <Upload />
          {L('导入 JSON 商品表', 'Import a JSON product table')}
        </button>
        {(!example || store !== sample) && (
          <button
            className="lab-choice"
            onClick={() => {
              warn('');
              preview({ data: sample, label: exampleName() });
            }}
          >
            <RotateCcw />
            {L('恢复示例', 'Restore the example')}
          </button>
        )}
      </div>
      <input hidden type="file" ref={picker} onChange={read} accept=".json,application/json" />
      {error && (
        <p className="op-error" role="alert">
          {error}
        </p>
      )}
      {pending && (
        <div className="op-warn">
          <b>
            {pending.label} · {L(pending.data.length + ' 款商品', many(pending.data.length, 'product'))}
          </b>
          <span>
            {L(
              '会替换当前商品表，并清空这一页的分析记录。想留着旧表，请先保存。',
              'This replaces the current table and clears the analyses on this page. Save the old table first if you need it.',
            )}
          </span>
          <button
            className="op-main"
            onClick={() => replace(pending.data, pending.label, pending.data === sample)}
          >
            {L('确认使用', 'Use this table')}
          </button>
        </div>
      )}
    </div>
  );
}

function Exports({ p, store, latest }) {
  return (
    <div className="op-sheet">
      <p>
        {L(
          `按当前方案导出：每日预算 ${compact(p.budget)}，每款预留 ${p.reserve} 件，${riskName(p.risk)}。`,
          `Exports the current plan: budget ${compact(p.budget)} a day, ${p.reserve} units of each product kept back, ${riskInside(p.risk)}.`,
        )}
      </p>
      <div>
        <button className="lab-choice" onClick={() => keep('allocation.csv', asCsv(p), 'text/csv')}>
          <FileSpreadsheet />
          {L('商品分配表 · CSV', 'Spend per product · CSV')}
        </button>
        <button
          className="lab-choice"
          onClick={() => keep('plan.json', { shop: store, plan: p, risks: audit(store, p) })}
        >
          <FileJson2 />
          {L('试验数据与完整结果 · JSON', 'Test days and full result · JSON')}
        </button>
        {latest && (
          <button className="lab-choice" onClick={() => keep('analysis.json', latest)}>
            <Braces />
            {L('最近一次助手分析 · JSON', 'Latest assistant answer · JSON')}
          </button>
        )}
      </div>
    </div>
  );
}

export function Lab() {
  const [store, setStore] = useState(() => shopIn(spoken()));
  const [label, setLabel] = useState(null);
  const [example, setExample] = useState(true);
  const [settings, configure] = useState(initial);
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [focus, select] = useState(null);
  const [inspecting, inspect] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [modal, open] = useState(null);
  const [chat, talk] = useState(false);
  const [toast, notify] = useState('');
  const [, spoke] = useState(spoken());
  const small = useSmall();
  const p = useMemo(() => plan(store, settings), [store, settings]);
  const name = example ? exampleName() : label;
  const historical = snapshot && ['budget', 'reserve', 'risk'].some((k) => snapshot[k] !== settings[k]);
  const shown = useMemo(() => (historical ? plan(store, snapshot) : p), [historical, p, store, snapshot]);
  const questions = useMemo(() => {
    const inside = (lang) => (example ? inWords(store, lang) : store);
    const [zh, en] = both(() => shortcuts(inside(spoken()), p, focus));
    return zh.map((text, i) => [text, en[i]]);
  }, [store, p, focus, example]);

  const close = () => open(null);
  const show = (id, context) => {
    setSnapshot(context || null);
    inspect(id);
    select(id);
    open('detail');
  };
  // question: a typed sentence, or a prepared one in both languages.
  async function ask(
    question,
    { data = store, cfg = settings, auto = false, fresh = false, demo = example } = {},
  ) {
    if (busy) return;
    const text = Array.isArray(question) ? L(...question) : question;
    const asked = { question, settings: cfg, focus: fresh ? null : focus };
    setBusy(auto || text);
    try {
      const r = await run({ ...asked, question: text, shop: demo ? knownByBoth(data) : data });
      if (r.error) throw new Error(r.error);
      if (r.settings) configure(r.settings);
      if (r.focus) select(r.focus);
      setTurns((rows) => [...rows, { ...r, auto, asked }]);
      if (small && !chat && !fresh)
        notify(L('方案已更新，点“提问”看说明', 'Plan updated. Tap “Ask” for the explanation'));
    } catch (e) {
      setTurns((rows) => [...rows, { question: text, auto, error: e.message }]);
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  const update = (cfg) => ask(allocateWith(cfg), { cfg, auto: true });
  function replace(data, title, demo) {
    setStore(data);
    setLabel(title);
    setExample(demo);
    setTurns([]);
    select(null);
    close();
    ask(presets.again, { data, demo, auto: true, fresh: true });
  }
  const commit = (next) =>
    replace(
      store.map((r) => (r.id === next.id ? next : r)),
      label,
      example,
    );
  // Answers are sentences, so another language means asking again. A local model
  // is slow and may answer differently; its answers stay as they were given.
  async function changeLanguage(lang) {
    if (busy) return;
    setLanguage(lang);
    const data = example ? inWords(store, lang) : store;
    setStore(data);
    spoke(lang);
    if (gguf) return;
    setBusy(true);
    try {
      const again = [];
      for (const turn of turns) {
        if (!turn.asked) {
          again.push(turn);
          continue;
        }
        const { question } = turn.asked;
        const text = Array.isArray(question) ? L(...question) : question;
        const r = await run({ ...turn.asked, question: text, shop: example ? knownByBoth(data) : data });
        again.push(r.error ? turn : { ...r, auto: turn.auto, asked: turn.asked });
      }
      setTurns(again);
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    ask(presets.first, { auto: true, fresh: true });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(''), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!small) talk(false);
  }, [small]);
  function askAndLook(question) {
    close();
    if (small) talk(true);
    ask(question);
  }
  const assistant = (
    <Assistant
      {...{ questions, turns, ask, show, busy }}
      close={small ? () => talk(false) : null}
      openHistory={() => open('history')}
    />
  );
  return (
    <div className="ops">
      <a href="#work" className="skip">
        {L('跳至投放方案', 'Skip to the plan')}
      </a>
      <header className="op-header">
        <div className="op-wrap">
          <a href={keepLanguage('./')} className="logo">
            <img src="./mark.svg" width="36" height="36" alt="" />
            Shelf Pilot
          </a>
          {!small && (
            <nav>
              <a href={keepLanguage('./')}>
                <LineChart size={18} />
                {L('经营台', 'Operations desk')}
              </a>
              <a href={keepLanguage('?mode=lab')} className="active" aria-current="page">
                <FlaskConical size={18} />
                {L('投放实验', 'Spend lab')}
              </a>
            </nav>
          )}
          <LanguageButton change={changeLanguage} disabled={!!busy} />
          {small && (
            <button className="op-main" onClick={() => talk(true)}>
              <MessageCircle size={17} />
              {L('提问', 'Ask')}
            </button>
          )}
        </div>
      </header>
      <main className="op-wrap op-columns" id="work">
        <div className="op-primary">
          <div className="op-intro">
            <div className="op-top">
              <button className="op-id" onClick={() => open('data')} disabled={!!busy}>
                <Database size={16} />
                <span>{name}</span>
                <small>
                  {example
                    ? store === shopIn(spoken())
                      ? L('虚构的示例店', 'fictional example shop')
                      : L('示例，参数已改', 'example with changed figures')
                    : L('导入的商品表', 'imported table')}
                </small>
                <ChevronDown size={15} />
              </button>
              <div className="op-row">
                <button className="op-border" onClick={() => askAndLook(presets.holdout)} disabled={!!busy}>
                  <FlaskConical />
                  {L('留出检验', 'Held-out test')}
                </button>
                <button className="op-main" onClick={() => open('export')} disabled={!!busy}>
                  <ArrowDownToLine />
                  {L('导出方案', 'Export plan')}
                </button>
              </div>
            </div>
            <h1>
              {headline(p).map((part, i) => (
                <React.Fragment key={i}>
                  <span>{part}</span>
                  {L('', ' ')}
                </React.Fragment>
              ))}
            </h1>
            <p>
              {L(
                '预算有限时，广告费该投给哪几款？这里按每一档的试验单量、退货、运费和库存，算出每天赚得最多的分法。',
                'With a limited budget, which products deserve the ads? This plan weighs test orders, returns, shipping and stock, and keeps the split that earns most per day.',
              )}
            </p>
          </div>
          <Inputs {...{ p, update, busy: !!busy }} />
          <Figures p={p} />
          <BudgetGraph
            {...{ p, store, busy: !!busy }}
            onSelect={(budget) => update({ ...settings, budget })}
          />
          <Allocation key={name} {...{ p, store, example, show }} />
        </div>
        {!small && assistant}
      </main>
      <footer className="op-wrap op-footer">
        <p>
          {L(
            '按试验数据估算一天的结果，不含固定开支和税费。只试算，不会真的投放。',
            'Estimates for one day from test data, without fixed costs or tax. A simulation: nothing is spent.',
          )}
        </p>
        <nav>
          <button className="op-link" onClick={() => open('guide')}>
            <CircleHelp size={16} />
            {L('这是怎么算的', 'How this is calculated')}
          </button>
          <a href={keepLanguage('./')}>{L('经营台', 'Operations desk')}</a>
          <a href={repository}>{L('源代码', 'Source code')}</a>
          <a href="https://github.com/SteinsGatee">{L('Akuya 的更多工具', 'More tools by Akuya')}</a>
        </nav>
      </footer>
      {small && chat && (
        <Popup side title={L('助手', 'Assistant')} close={() => talk(false)}>
          {assistant}
        </Popup>
      )}
      {modal === 'guide' && (
        <Popup title={L('这份建议是怎么算的', 'How this plan is calculated')} close={close}>
          <Guide />
        </Popup>
      )}
      {modal === 'data' && (
        <Popup title={L('商品数据', 'Product data')} close={close}>
          <DataManager {...{ store, example, replace }} label={name} />
        </Popup>
      )}
      {modal === 'history' && (
        <Popup title={L('分析记录', 'Earlier analyses')} close={close}>
          <Records {...{ turns, show }} />
        </Popup>
      )}
      {modal === 'detail' && (
        <Popup title={L('单品决策依据', 'Why this spend')} wide close={close}>
          <Detail
            key={inspecting}
            id={inspecting}
            {...{ store, p: shown, historical, example, busy: !!busy }}
            ask={askAndLook}
            edit={() => open('edit')}
          />
        </Popup>
      )}
      {modal === 'edit' && (
        <Popup
          title={L('修改 · ', 'Change · ') + store.find((r) => r.id === inspecting).name}
          close={() => open('detail')}
        >
          <EditProduct
            item={store.find((r) => r.id === inspecting)}
            close={() => open('detail')}
            commit={commit}
          />
        </Popup>
      )}
      {modal === 'export' && (
        <Popup title={L('导出方案', 'Export the plan')} close={close}>
          <Exports {...{ store, p }} latest={turns.findLast((t) => !t.error)} />
        </Popup>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  );
}
