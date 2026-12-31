import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Box,
  Boxes,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  History,
  Info,
  LineChart,
  LoaderCircle,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { L, count as many, locale, spoken } from './lang.mjs';
import { LanguageButton, keepLanguage, setLanguage } from './page-language.jsx';
import { fieldLabels, currencies, sampleCsv, sampleCsvEnglish } from './retail-import.mjs';
import {
  formatMoney,
  percent,
  changeText,
  brief,
  csv,
  exportDays,
  exportSkus,
  toCrew,
  when,
  addAction,
  taskIdentity,
  toDaymark,
} from './report.mjs';
const repo = 'https://github.com/SteinsGatee/shelf-pilot';
const localhost = ['127.0.0.1', 'localhost'].includes(location.hostname);
const gguf = document.querySelector('[name=pilot-engine]').content === 'gguf';
const now = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const shift = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const count = (n) => (n == null ? '—' : n.toLocaleString(locale()));
const money = (r, n) => formatMoney(n, r.currency);
const diff = (r, n) => (n == null ? '—' : (n > 0 ? '+' : '') + money(r, n));
const scope = (r) => ({ end: r.end, span: r.span, market: r.market });
const spans = [1, 7, 14, 28];
const spanName = (n) => (n === 1 ? L('单日', '1 day') : L(n + ' 天', n + ' days'));
const stateNames = {
  open: ['待处理', 'To do'],
  working: ['进行中', 'In progress'],
  done: ['已完成', 'Done'],
};
const levels = { high: ['优先', 'First'], medium: ['关注', 'Check'], low: ['机会', 'Idea'] };
const levelName = (severity) => L(...(levels[severity] || levels.medium));
const textAmount = (r, v, metric) => (metric === 'orders' ? count(v) : money(r, v));
const about = 'https://archive.ics.uci.edu/dataset/352/online%2Bretail';
// The same question in both languages, so that a preset follows the page.
const presets = {
  why: ['为什么和上期不同？', 'Why did net sales change?'],
  pairs: ['哪些商品适合一起卖？', 'Which products sell well together?'],
  next: ['本期最该跟进哪些事？', 'What should I follow up first?'],
  split: ['本期和上期的净额差异怎么拆？', 'Break down the change in net sales'],
  brief: ['生成经营简报', 'Briefing for this period'],
};
const topQuestions = () => [presets.why, presets.pairs, presets.next];
// How a question reads in the language of the page. Prepared ones are [zh, en].
const inWords = (question) => (Array.isArray(question) ? L(...question) : question);
export const save = (name, content, type = 'text/plain') => {
  const href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
const localKey = (id) => 'shelf-pilot:tasks:v1:' + id;
const readTasks = (info) => {
  if (!(info.public || info.saved)) return [];
  try {
    return JSON.parse(localStorage.getItem(localKey(info.id)) || '[]');
  } catch {
    return [];
  }
};
function channel() {
  const worker = new Worker(new URL('./ops.worker.mjs', import.meta.url), { type: 'module' });
  let n = 0;
  const queue = new Map();
  worker.onmessage = ({ data }) => {
    const job = queue.get(data.id);
    if (!job) return;
    queue.delete(data.id);
    data.error ? job.reject(new Error(data.error)) : job.resolve(data.value);
  };
  worker.onerror = () => {
    for (const job of queue.values())
      job.reject(
        Error(
          L('分析线程不可用，请重新加载页面。', 'The analysis thread is not available. Reload the page.'),
        ),
      );
    queue.clear();
  };
  return {
    close: () => worker.terminate(),
    call: (type, payload = {}) =>
      new Promise((resolve, reject) => {
        const id = ++n;
        queue.set(id, { resolve, reject });
        worker.postMessage({ id, type, payload, lang: spoken() }, payload.buffer ? [payload.buffer] : []);
      }),
  };
}

// Amounts and dates are not split across lines.
export function Whole({ children }) {
  return String(children)
    .split(/([+-]?[£¥$€]?\d[\d.,:%-]*\d%?|[+-][£¥$€]?\d%?)/)
    .map((part, i) =>
      i % 2 ? (
        <span key={i} className="whole">
          {part}
        </span>
      ) : (
        part
      ),
    );
}

export function Popup({ title, wide, close, children, side = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      d.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'op-dialog' + (wide ? ' op-wide' : '') + (side ? ' op-side' : '')}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="op-dialog-content">
        {!side && (
          <header>
            <h2>{title}</h2>
            <button aria-label={L('关闭弹窗', 'Close dialog')} className="icon" onClick={close}>
              <X />
            </button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  );
}

function Scope({ r, info, go, pending }) {
  const [d, set] = useState(r.end);
  useEffect(() => set(r.end), [r.end]);
  const change = (o) => go({ ...scope(r), ...o });
  const commit = () => {
    if (d >= info.first && d <= info.last && d !== r.end && d.length === 10) change({ end: d });
    else set(r.end);
  };
  return (
    <fieldset className="op-scope" disabled={pending}>
      <legend>{L('选择时间和市场', 'Choose period and market')}</legend>
      <div className="op-tabs">
        {spans.map((days) => (
          <button aria-pressed={r.span === days} key={days} onClick={() => change({ span: days })}>
            {spanName(days)}
          </button>
        ))}
      </div>
      <div className="op-date">
        <button
          aria-label={L('上一期', 'Previous period')}
          disabled={shift(r.end, -r.span) < info.first}
          onClick={() => change({ end: shift(r.end, -r.span) })}
        >
          <ChevronLeft size={17} />
        </button>
        <label>
          {L('截至', 'Up to')}
          <input
            aria-label={L('截至日期', 'End date')}
            min={info.first}
            max={info.last}
            type="date"
            value={d}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.target.blur();
            }}
            onChange={(e) => {
              const value = e.target.value;
              set(value);
              if (
                value >= info.first &&
                value <= info.last &&
                value.length === 10 &&
                e.nativeEvent.type === 'change' &&
                value !== r.end
              )
                change({ end: value });
            }}
            onBlur={commit}
          />
        </label>
        <button
          aria-label={L('下一期', 'Next period')}
          disabled={r.end >= info.last}
          onClick={() => change({ end: shift(r.end, r.span) > info.last ? info.last : shift(r.end, r.span) })}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <label className="op-market">
        <select
          aria-label={L('市场', 'Market')}
          value={r.market || ''}
          onChange={(e) => change({ market: e.target.value || null })}
        >
          <option value="">{L('全部市场', 'All markets')}</option>
          {info.markets.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <ChevronDown size={16} />
      </label>
      {(r.end !== info.latest || r.market !== null) && (
        <button className="op-link" onClick={() => change({ end: info.latest, market: null })}>
          <Undo2 size={15} />
          {L('回到全店', 'Back to all')}
        </button>
      )}
    </fieldset>
  );
}

// The headline says what happened. The line below names the largest cause,
// read from the same breakdown as the steps further down.
function headline(r) {
  const net = money(r, r.current.net);
  const start = (end) => L('商品净额 ' + net + end, 'Net sales ' + net + end);
  if (!r.coverage.observed) return [L('这段时间没有交易记录', 'No transactions on record in this period')];
  if (!r.coverage.previous) return [start('')];
  if (!r.delta.net) return [start(L('，', ',')), L('和上期持平', 'the same as the period before')];
  const by = money(r, Math.abs(r.delta.net));
  return r.delta.net > 0
    ? [start(L('，', ',')), L('比上期多 ' + by, 'up ' + by), L('', 'on the period before')]
    : [start(L('，', ',')), L('比上期少 ' + by, 'down ' + by), L('', 'on the period before')];
}
function cause(r) {
  const { current: c, previous: p, delta: d, breakdown: b, coverage: v } = r;
  if (!v.observed) return L('换一个日期或市场再看。', 'Try another date or market.');
  if (!v.previous)
    return L('上期没有交易记录，暂不判断增减。', 'The period before has no records, so no change is judged.');
  const parts = [
    b.orderEffect !== null && {
      value: b.orderEffect,
      main: L(
        `销售单从 ${count(p.orders)} 单变为 ${count(c.orders)} 单`,
        `orders went from ${count(p.orders)} to ${count(c.orders)}`,
      ),
    },
    b.orderEffect !== null && {
      value: b.ticketEffect,
      main: L(
        `客单价从 ${money(r, p.aov)} 变为 ${money(r, c.aov)}`,
        `average order value went from ${money(r, p.aov)} to ${money(r, c.aov)}`,
      ),
    },
    b.orderEffect === null && {
      value: d.gross,
      main: L(`销售额变化 ${diff(r, d.gross)}`, `sales changed by ${diff(r, d.gross)}`),
    },
    {
      value: b.creditEffect,
      main: L(
        `冲销额从 ${money(r, p.credit)} 变为 ${money(r, c.credit)}`,
        `reversals went from ${money(r, p.credit)} to ${money(r, c.credit)}`,
      ),
    },
  ].filter((x) => x && Math.sign(x.value) === Math.sign(d.net) && x.value);
  if (!parts.length) return L('两期之间没有明显变化。', 'There is no clear change between the two periods.');
  const top = parts.reduce((a, b) => (Math.abs(b.value) > Math.abs(a.value) ? b : a));
  return L(
    `主要是${top.main}，影响净额 ${diff(r, top.value)}。`,
    `Mainly because ${top.main}, which moved net sales by ${diff(r, top.value)}.`,
  );
}

function Delta({ a, b, quiet = false }) {
  const s = changeText(a, b);
  if (s === null) return <span className="op-delta">{L('上期为零', 'none before')}</span>;
  return (
    <span className={'op-delta ' + (quiet || a === b ? '' : a > b ? 'up' : 'down')}>
      {a > b ? <ArrowUp /> : a < b ? <ArrowDown /> : null}
      {s.replace(/^[+-]/, '')}
    </span>
  );
}

function Trend({ r, metric, go }) {
  const [point, pick] = useState(null);
  useEffect(() => pick(null), [r, metric]);
  const signed = [...r.daily, ...r.previousDaily].filter((x) => x.observed).map((x) => x[metric]);
  const min = Math.min(0, ...signed),
    max = Math.max(0, ...signed) || (!min ? 1 : 0);
  const y = (n) => 100 - ((n - min) / (max - min)) * 100;
  const compact = (n) => {
    const q = metric === 'orders' ? n : n / 100;
    return Math.abs(q) >= 1000
      ? (q / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 }) + 'k'
      : q.toLocaleString(locale(), { maximumFractionDigits: 2 });
  };
  const value = (d) => (d.observed ? textAmount(r, d[metric], metric) : L('无记录', 'no records'));
  const n = r.daily.length;
  const every = n > 14 ? 4 : n > 7 ? 2 : 1;
  return (
    <div className="op-chart">
      <div
        className="op-plot"
        role="group"
        aria-label={L('每日数据，本期与上期对比', 'Daily figures of both periods')}
      >
        {Array.from(new Set([max, Math.round((max + min) / 2), min, 0]))
          .filter((a) => a === max || a === min || a === 0 || Math.abs(y(a) - y(0)) > 13)
          .map((v) => (
            <div key={v} className={'op-gridline ' + (v === 0 ? 'axis' : '')} style={{ top: y(v) + '%' }}>
              <small>{compact(v)}</small>
            </div>
          ))}
        {r.daily.map((d, i) => {
          const prev = r.previousDaily[i];
          const tip = point === i;
          return (
            <button
              key={d.date}
              className={'op-bars ' + (tip ? 'hot' : '')}
              aria-label={L(
                d.date + ' ' + value(d) + '，上期 ' + value(prev),
                d.date + ': ' + value(d) + ', before: ' + value(prev),
              )}
              onMouseEnter={() => pick(i)}
              onMouseLeave={() => pick(null)}
              onFocus={() => pick(i)}
              onBlur={() => pick(null)}
              onClick={() => {
                if (n > 1 && d.observed) go({ ...scope(r), span: 1, end: d.date });
                else pick(i);
              }}
            >
              {[prev, d].map((t, j) => {
                const q = t[metric],
                  top = q > 0 ? y(q) : y(0);
                return t.observed ? (
                  <i
                    key={j}
                    className={
                      (j ? 'now' : 'last') + (q < 0 ? ' negative' : '') + (t.partial ? ' partial' : '')
                    }
                    style={{
                      top: top + '%',
                      height: Math.abs(y(q) - y(0)) + '%',
                      minHeight: q ? '2px' : '0px',
                    }}
                  />
                ) : (
                  <i key={j} className="missing" style={{ top: 'calc(' + y(0) + '% - 7px)' }} />
                );
              })}
              {(i % every === 0 || (i === n - 1 && n < 10)) && (
                <span className="op-x">{d.date.slice(5).replace('-', '/')}</span>
              )}
              {tip && (
                <span className={'op-tip ' + (i < n * 0.34 ? 'start' : i > n * 0.66 ? 'end' : '')}>
                  <span>{d.date}</span>
                  <b>{value(d)}</b>
                  <span>
                    {L('上期 ', 'Before: ')}
                    {value(prev)}
                  </span>
                  {d.partial && <span>{L('只记录了部分时段', 'Only partly recorded')}</span>}
                  {n > 1 && d.observed && <span>{L('点按查看这一天', 'Select to open this day')}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="op-legend">
        <span>
          <i />
          {L('本期 ', 'This period ')}
          {when(r)}
        </span>
        <span>
          <i />
          {L('上期 ', 'Before ')}
          {r.comparisonStart}
          {n > 1 ? L(' 至 ', ' to ') + r.comparisonEnd : ''}
        </span>
      </div>
    </div>
  );
}

const metricNames = {
  net: ['商品净额', 'Net sales'],
  gross: ['商品销售额', 'Sales'],
  orders: ['销售单数', 'Orders'],
  credit: ['冲销额', 'Reversals'],
};
function Overview({ r, go, ask, info, disabled }) {
  const [metric, set] = useState('net');
  const cov = r.coverage;
  return (
    <section className="op-overview">
      <div className="op-tiles">
        {Object.entries(metricNames).map(([k, name]) => (
          <button key={k} className={'op-kpi ' + k} aria-pressed={metric === k} onClick={() => set(k)}>
            <span>{L(...name)}</span>
            <b className={textAmount(r, r.current[k], k).length > 11 ? 'long' : ''}>
              {cov.observed ? textAmount(r, r.current[k], k) : '—'}
            </b>
            {cov.observed && cov.previous ? (
              <small>
                <Delta a={r.current[k]} b={r.previous[k]} quiet={k === 'credit'} />
              </small>
            ) : (
              <small>{L('上期不可比', 'nothing to compare')}</small>
            )}
          </button>
        ))}
      </div>
      <div className="op-chart-head">
        <h2>{L(metricNames[metric][0] + '，每天多少', metricNames[metric][1] + ' day by day')}</h2>
        <button className="op-link" onClick={() => ask(presets.split)} disabled={disabled}>
          <MessageCircle size={16} />
          {L('分析变化', 'Explain the change')}
        </button>
      </div>
      <Trend {...{ r, metric, go }} />
      <p className="op-fine op-coverage">
        {(cov.partialDates.length > 0 || cov.previousPartialDates.length > 0) &&
          (info.quality.lastTime
            ? L(
                `末日只记录到 ${info.quality.lastTime}。`,
                `The last day only runs to ${info.quality.lastTime}. `,
              )
            : L('有一天只记录了部分时段。', 'One day is only partly recorded. '))}
        {L(
          `本期 ${cov.observed}/${cov.span} 天有记录，上期 ${cov.previous}/${cov.span} 天。`,
          `Days with records: ${cov.observed} of ${cov.span} in this period, ${cov.previous} of ${cov.span} before. `,
        )}
        {(!cov.full || !cov.previousFull) &&
          L('没有记录不代表零销售。', 'A day without records is not a day without sales.')}
      </p>
    </section>
  );
}

// From the previous net to the current one, step by step on one shared scale.
function Bridge({ r }) {
  const { orderEffect: a, ticketEffect: b, creditEffect: c } = r.breakdown;
  if (!r.coverage.observed || !r.coverage.previous)
    return (
      <section className="op-block">
        <h2>{L('从上期到本期，差在哪里', 'From the period before to this one')}</h2>
        <p className="op-fine">
          {L(
            '两期都有交易记录时，才能拆解差异。',
            'Both periods need records before the change can be split.',
          )}
        </p>
      </section>
    );
  const steps =
    a === null
      ? [
          [L('销售额', 'Sales'), r.delta.gross],
          [L('冲销', 'Reversals'), c],
        ]
      : [
          [L('订单多少', 'Number of orders'), a, `${count(r.previous.orders)} → ${count(r.current.orders)}`],
          [L('客单价', 'Average order value'), b, `${money(r, r.previous.aov)} → ${money(r, r.current.aov)}`],
          [L('冲销', 'Reversals'), c, `${money(r, r.previous.credit)} → ${money(r, r.current.credit)}`],
        ];
  let level = r.previous.net;
  const rows = [
    { name: L('上期净额', 'Net sales before'), from: 0, to: level, text: money(r, level), total: true },
    ...steps.map(([name, value, note]) => {
      const from = level;
      level += value;
      return { name, note, from, to: level, text: diff(r, value), value };
    }),
    {
      name: L('本期净额', 'Net sales now'),
      from: 0,
      to: r.current.net,
      text: money(r, r.current.net),
      total: true,
    },
  ];
  // Zoom in on the steps when they are small against the totals, and say so.
  const ends = rows.flatMap((x) => (x.total ? [x.to] : [x.from, x.to]));
  const high = Math.max(...ends, 0),
    lowest = Math.min(...ends);
  const spread = Math.max(high - lowest, 1);
  const cut = lowest > 0 && spread < high * 0.45 ? lowest - spread * 0.6 : Math.min(0, lowest);
  const at = (n) => ((Math.max(n, cut) - cut) / (high - cut || 1)) * 100;
  return (
    <section className="op-block">
      <header className="op-title">
        <h2>{L('从上期到本期，差在哪里', 'From the period before to this one')}</h2>
        <strong className={r.delta.net < 0 ? 'op-neg' : 'op-pos'}>{diff(r, r.delta.net)}</strong>
      </header>
      <ol className="op-steps">
        {rows.map((x) => (
          <li key={x.name} className={x.total ? 'total' : x.value < 0 ? 'loss' : 'gain'}>
            <span>
              {x.name}
              {x.note && <small>{x.note}</small>}
            </span>
            <i>
              <b
                style={{
                  left: Math.min(at(x.from), at(x.to)) + '%',
                  width: Math.max(Math.abs(at(x.to) - at(x.from)), 0.4) + '%',
                }}
              />
            </i>
            <strong>{x.text}</strong>
          </li>
        ))}
      </ol>
      <p className="op-fine">
        {L(
          '三步相加正好等于净额变化。这是金额拆分，不推断因果。',
          'The steps add up exactly to the change in net sales. They split the amount and do not prove a cause.',
        )}
        {cut > 0 &&
          L('为看清差别，横条不从零开始。', ' To show the differences, the bars do not start at zero.')}
      </p>
    </section>
  );
}

function Flag({ level: severity }) {
  return <span className={'op-flag ' + severity}>{levelName(severity)}</span>;
}
function Signals({ r, add, exists, drill }) {
  const [more, expand] = useState(false);
  const shown = more ? r.signals : r.signals.slice(0, 4);
  return (
    <section className="op-block">
      <header className="op-title">
        <h2>
          {r.signals.length
            ? L(`有 ${r.signals.length} 处值得核对`, many(r.signals.length, 'thing') + ' worth checking')
            : L('没有需要核对的地方', 'Nothing needs checking')}
        </h2>
        {r.signals.length > 4 && (
          <button className="op-link" aria-expanded={more} onClick={() => expand(!more)}>
            {more ? L('收起', 'Show fewer') : L('展开全部', 'Show all')}
            <ChevronDown size={16} />
          </button>
        )}
      </header>
      {shown.map((s) => (
        <div key={s.id} className="op-signal">
          <Flag level={s.severity} />
          <div>
            <button className="op-signal-main" onClick={() => drill(s, r)}>
              {s.title}
              <ChevronRight size={16} />
            </button>
            <p>
              <Whole>{s.detail}</Whole>
            </p>
          </div>
          <button className="op-border mini" onClick={() => add(s, r)} disabled={exists(s, r)}>
            {exists(s, r) ? <Check /> : <Plus />}
            {exists(s, r) ? L('已加入', 'Added') : L('待办', 'Add')}
            <span className="hidden">{s.title}</span>
          </button>
        </div>
      ))}
    </section>
  );
}

const tabNames = {
  商品: ['商品', 'Products'],
  市场: ['市场', 'Markets'],
  同单搭配: ['同单搭配', 'Bought together'],
};
function Explorer({ r, drill, ask, disabled }) {
  const [tab, select] = useState('商品'),
    [find, search] = useState(''),
    [metric, sort] = useState('net'),
    [index, page] = useState(0);
  const pairs = tab === '同单搭配',
    sku = tab === '商品';
  const rows = useMemo(() => {
    const needle = find.trim().toUpperCase();
    if (pairs)
      return r.pairs.filter((x) =>
        [x.a.id, x.a.name, x.b.id, x.b.name].join(' ').toUpperCase().includes(needle),
      );
    const field = (x) =>
      metric === 'decline' ? -x.delta.net : metric === 'increase' ? x.delta.net : x.current[metric];
    return (sku ? r.items : r.markets)
      .filter((x) => [x.id, x.name].join(' ').toUpperCase().includes(needle))
      .sort((a, b) => field(b) - field(a));
  }, [r, tab, metric, find]);
  useEffect(() => page(0), [r, tab, metric, find]);
  return (
    <section className="op-explore">
      <div className="op-title">
        <div className="op-tabs">
          {['商品', '市场', '同单搭配'].map((t) => (
            <button
              key={t}
              aria-pressed={t === tab}
              onClick={() => {
                select(t);
                search('');
              }}
            >
              {L(...tabNames[t])}
            </button>
          ))}
        </div>
        <button
          className="op-link"
          onClick={() =>
            save(L('商品明细-' + r.end + '.csv', 'products-' + r.end + '.csv'), exportSkus(r), 'text/csv')
          }
        >
          <Download size={14} />
          {L('商品表', 'Product table')}
        </button>
      </div>
      <div className="op-tools">
        <label className="op-find">
          <Search size={16} />
          <input
            type="search"
            aria-label={L('查找明细', 'Search the table')}
            placeholder={
              tab === '市场' ? L('搜索市场', 'Search markets') : L('商品名或货号', 'Product name or SKU')
            }
            value={find}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {!pairs && (
          <select aria-label={L('排序方式', 'Sort by')} value={metric} onChange={(e) => sort(e.target.value)}>
            {Object.entries({
              net: L('净额从高到低', 'Highest net sales'),
              orders: L('销售单最多', 'Most orders'),
              credit: L('冲销最多', 'Most reversals'),
              units: L('售出件数最多', 'Most units sold'),
              increase: L('净额增长最多', 'Largest gain in net sales'),
              decline: L('净额减少最多', 'Largest drop in net sales'),
            }).map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        )}
      </div>
      {pairs ? (
        <div>
          <p className="op-fine">
            {L('同单至少 ', 'Bought together at least ')}
            {r.pairMinCount}
            {L(
              ' 次，按超出独立购买预期的订单数列前 20 组。提升度大于 1 说明有共购倾向。',
              ' times. The 20 pairs that exceed chance by the most orders are listed. A lift above 1 means they tend to sell together.',
            )}
          </p>
          {rows.map((pair) => (
            <div key={JSON.stringify([pair.a.id, pair.b.id])} className="op-combo">
              <div>
                {[pair.a, pair.b].map((x) => (
                  <button key={x.id} onClick={() => drill({ sku: x.id }, r)}>
                    <b>{x.id}</b>
                    <span>{x.name}</span>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
              <dl>
                <div>
                  <dt>{L('共同销售', 'Together')}</dt>
                  <dd>
                    {count(pair.count)}
                    {L(' 单', ' orders')}
                  </dd>
                </div>
                <div>
                  <dt>{L('买前者也买后者', 'Also buy the second')}</dt>
                  <dd>{percent(pair.confidence)}</dd>
                </div>
                <div>
                  <dt>{L('提升度', 'Lift')}</dt>
                  <dd>{pair.lift.toFixed(2)}×</dd>
                </div>
              </dl>
              <button
                disabled={disabled}
                className="op-link"
                onClick={() =>
                  ask([
                    pair.a.id + ' 和 ' + pair.b.id + ' 同单几次？',
                    'How often were ' + pair.a.id + ' and ' + pair.b.id + ' bought together?',
                  ])
                }
              >
                <MessageCircle size={14} />
                {L('查看双向搭配', 'See both directions')}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="op-table-wrap">
            <table
              className={'op-table op-' + (['units', 'credit'].includes(metric) && sku ? metric : 'orders')}
            >
              <thead>
                <tr>
                  <th>{L(tab, sku ? 'Product' : 'Market')}</th>
                  <th className="col-orders">{L('销售单', 'Orders')}</th>
                  <th className="col-units">{L('售出件数', 'Units sold')}</th>
                  <th className="col-credit">{L('冲销额', 'Reversals')}</th>
                  <th>{L('商品净额', 'Net sales')}</th>
                  <th>{L('较上期', 'Change')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(index * 12, index * 12 + 12).map((x) => (
                  <tr key={x.id || x.name} onClick={() => drill(sku ? { sku: x.id } : { market: x.name }, r)}>
                    <td>
                      <button title={x.name} className="op-name">
                        {sku ? (
                          <>
                            <b>{x.name}</b>
                            <small>
                              {x.id}
                              {x.isNew ? L(' · 记录内首售', ' · first sale on record') : ''}
                            </small>
                          </>
                        ) : (
                          x.name
                        )}
                      </button>
                    </td>
                    <td className="col-orders">{r.coverage.observed ? count(x.current.orders) : '—'}</td>
                    <td className="col-units">{r.coverage.observed ? count(x.current.units) : '—'}</td>
                    <td className="col-credit">{r.coverage.observed ? money(r, x.current.credit) : '—'}</td>
                    <td>
                      <b>{r.coverage.observed ? money(r, x.current.net) : '—'}</b>
                    </td>
                    <td className={x.delta.net < 0 ? 'op-neg' : 'op-pos'}>
                      {r.coverage.previous && r.coverage.observed ? diff(r, x.delta.net) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="op-pagination">
            <span>
              {L(
                '共 ' + count(rows.length) + ' 项 · 两期有交易的' + tab,
                many(rows.length, sku ? 'product' : 'market') + ' with transactions in either period',
              )}
            </span>
            <button
              aria-label={L('上一页', 'Previous page')}
              onClick={() => page(index - 1)}
              disabled={!index}
            >
              <ChevronLeft size={16} />
            </button>
            <b>
              {index + 1} / {Math.max(1, Math.ceil(rows.length / 12))}
            </b>
            <button
              aria-label={L('下一页', 'Next page')}
              onClick={() => page(index + 1)}
              disabled={(index + 1) * 12 >= rows.length}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </>
      )}
      {!rows.length && (
        <p className="op-empty">
          {L(
            '没有匹配的记录。可以换个时间窗口或关键词。',
            'No matching records. Try another period or search word.',
          )}
        </p>
      )}
    </section>
  );
}

function TaskList({ tasks, edit, remove, review, create, info }) {
  const [filter, select] = useState('未完成');
  const names = { 未完成: ['未完成', 'Open'], 已完成: ['已完成', 'Done'], 全部: ['全部', 'All'] };
  const [custom, set] = useState('');
  const rows = tasks.filter((t) => filter === '全部' || (t.state === 'done') === (filter === '已完成'));
  const finished = tasks.filter((t) => t.state === 'done').length;
  return (
    <section className="op-jobs">
      <header className="op-title">
        <h3>
          {L('跟进清单', 'Tasks')}{' '}
          <small>
            {finished} / {tasks.length}
            {L(' 完成', ' done')}
          </small>
        </h3>
        <button
          className="op-link"
          disabled={!tasks.length}
          onClick={() =>
            save(
              L('运营待办-' + now() + '.csv', 'tasks-' + now() + '.csv'),
              csv([
                [
                  L('数据源', 'Source'),
                  L('截至日', 'End date'),
                  L('窗口天数', 'Days'),
                  L('市场', 'Market'),
                  L('状态', 'Status'),
                  L('优先级', 'Priority'),
                  L('标题', 'Title'),
                  L('依据', 'Evidence'),
                  L('建议', 'Suggested step'),
                  L('复查日期', 'Check again'),
                  L('结果', 'Result'),
                  L('完成日期', 'Done on'),
                ],
                ...tasks.map((t) => [
                  info.label,
                  t.settings.end,
                  t.settings.span,
                  t.settings.market || L('全部', 'All'),
                  L(...stateNames[t.state]),
                  levelName(t.severity),
                  t.title,
                  t.detail,
                  t.action,
                  t.due,
                  t.note,
                  t.completed,
                ]),
              ]),
              'text/csv',
            )
          }
        >
          <Download size={15} />
          {L('导出待办', 'Export all')}
        </button>
      </header>
      <div className="op-row op-transfer">
        <button
          className="op-border mini"
          disabled={finished === tasks.length}
          onClick={() => save('daymark-' + now() + '.md', toDaymark(tasks), 'text/markdown')}
        >
          <CalendarDays />
          {L('导出未完成项', 'Export open tasks')}
        </button>
        <a
          className="op-link"
          target="_blank"
          rel="noreferrer"
          href="https://steinsgatee.github.io/agent-learning/daymark-agent/"
        >
          {L('在 Daymark 排程 ', 'Schedule in Daymark ')}
          <ArrowUpRight size={13} />
        </a>
      </div>
      <form
        className="op-custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (!custom.trim()) return;
          create({
            title: custom.trim(),
            action: L('记录核查结果', 'Write down what you found.'),
            severity: 'medium',
          });
          set('');
        }}
      >
        <input
          value={custom}
          onChange={(e) => set(e.target.value)}
          maxLength={120}
          placeholder={L('记一件需要跟进的事', 'Write down something to follow up')}
          aria-label={L('新增待办', 'New task')}
        />
        <button className="op-main" disabled={!custom.trim()}>
          <Plus size={15} />
          {L('添加', 'Add')}
        </button>
      </form>
      <div className="op-tabs">
        {['未完成', '已完成', '全部'].map((t) => (
          <button key={t} aria-pressed={t === filter} onClick={() => select(t)}>
            {L(...names[t])}
          </button>
        ))}
      </div>
      {rows.map((t) => (
        <article className="op-job" key={t.key}>
          <div className="op-title">
            <span className="op-row">
              <Flag level={t.severity} />
              <small>
                {t.settings.end} · {spanName(t.settings.span)} ·{' '}
                {t.settings.market || L('全店', 'all markets')}
              </small>
            </span>
            <button
              className="icon"
              aria-label={L('移除 ' + t.title, 'Remove ' + t.title)}
              onClick={() => remove(t)}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <h3>
            <Whole>{t.title}</Whole>
          </h3>
          <p>{t.detail}</p>
          <div className="op-action-text">{t.action}</div>
          <div className="op-fields">
            <label>
              {L('处理进度', 'Progress')}
              <select
                value={t.state}
                onChange={(e) =>
                  edit(t, { state: e.target.value, completed: e.target.value === 'done' ? now() : null })
                }
              >
                {Object.entries(stateNames).map(([k, label]) => (
                  <option key={k} value={k}>
                    {L(...label)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {L('复查日期', 'Check again')}
              <input type="date" value={t.due} onChange={(e) => edit(t, { due: e.target.value })} />
            </label>
          </div>
          <textarea
            aria-label={L('核查结果', 'What you found')}
            placeholder={L(
              '记录查到了什么、做了什么、下次看什么',
              'What did you find, what did you do, what is next?',
            )}
            value={t.note}
            rows={2}
            maxLength={1000}
            onChange={(e) => edit(t, { note: e.target.value })}
          />
          <div className="op-title">
            <button className="op-link" onClick={() => review(t)}>
              <History size={14} />
              {L('回看原区间', 'Open the original period')}
            </button>
            {t.state === 'done' ? (
              <span className="op-pos">
                {L('完成于 ', 'Done on ')}
                {t.completed}
              </span>
            ) : (
              <button className="op-border mini" onClick={() => edit(t, { state: 'done', completed: now() })}>
                <Check />
                {L('完成核查', 'Mark as done')}
              </button>
            )}
          </div>
        </article>
      ))}
      {!rows.length && (
        <div className="op-empty">
          <ClipboardCheck />
          {filter === '全部'
            ? L('暂无待办', 'No tasks yet')
            : filter === '已完成'
              ? L('暂无已完成待办', 'No finished tasks yet')
              : L('暂无未完成待办', 'No open tasks')}
          <br />
          {L(
            '从经营信号或助手建议中加入，也可以手动记录。',
            'Add one from the signals or the assistant, or write your own.',
          )}
        </div>
      )}
      <p className="op-fine">
        {info.saved || info.public
          ? L(
              '清单存在当前浏览器，按数据源分开。请勿填入买家信息。',
              'Tasks are kept in this browser, separately for each ledger. Do not enter buyer details. ',
            )
          : L(
              '当前清单随页面关闭而清除，可导出留存。',
              'These tasks disappear when the page closes. Export them to keep them. ',
            )}
        {L(
          '复查日期按本机日历填写，不会自动下单或发消息。',
          'Dates follow your own calendar. Nothing is ordered or sent.',
        )}
      </p>
    </section>
  );
}

function ItemView({ item, r, ask, create, exists }) {
  const names = { 全部: ['全部', 'All'], 销售: ['销售', 'Sales'], 冲销: ['冲销', 'Reversals'] };
  const [which, filter] = useState('全部'),
    [limit, set] = useState(25);
  const records = item.entries.filter((x) => which === '全部' || x.amount < 0 === (which === '冲销'));
  const task = {
    sku: item.id,
    title: L('复核 ' + item.id + ' · ' + item.name, 'Check ' + item.id + ' · ' + item.name),
    detail: L(
      '净额 ' + money(r, item.current.net) + '，冲销 ' + money(r, item.current.credit),
      'Net sales ' + money(r, item.current.net) + ', reversals ' + money(r, item.current.credit),
    ),
    action: L(
      '核对单据与商品结构，记录处理结果。',
      'Compare the documents and the product mix, and write down the result.',
    ),
    severity: 'medium',
  };
  return (
    <div className="op-sheet">
      <div className="op-meta">
        {item.id} · {r.market || L('全部市场', 'All markets')} · {when(r)}
      </div>
      <h2>{item.name}</h2>
      <div className="op-statline">
        {[
          [L('商品净额', 'Net sales'), r.coverage.observed ? money(r, item.current.net) : '—'],
          [L('销售单', 'Orders'), r.coverage.observed ? count(item.current.orders) : '—'],
          [L('冲销额', 'Reversals'), r.coverage.observed ? money(r, item.current.credit) : '—'],
          [L('较上期', 'Change'), r.coverage.observed && r.coverage.previous ? diff(r, item.delta.net) : '—'],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="op-row">
        <button
          className="op-border"
          onClick={() => ask(['分析 SKU ' + item.id, 'Analyse SKU ' + item.id], r)}
        >
          <MessageCircle />
          {L('追问商品', 'Ask about it')}
        </button>
        <button className="op-border" onClick={() => create(task, r)} disabled={exists(task, r)}>
          {exists(task, r) ? (
            L('已在待办', 'In your tasks')
          ) : (
            <>
              <Plus />
              {L('加入待办', 'Add to tasks')}
            </>
          )}
        </button>
      </div>
      <h3>{L('重点市场', 'Main markets')}</h3>
      {item.markets.slice(0, 4).map((m) => (
        <div className="op-kv" key={m.name}>
          <span>{m.name}</span>
          <b>{money(r, m.current.net)}</b>
        </div>
      ))}
      {item.pairs.length > 0 && (
        <>
          <h3>{L('常见共购', 'Often bought with')}</h3>
          {item.pairs.slice(0, 3).map((pair) => (
            <button
              key={pair.b.id}
              className="op-kv"
              onClick={() =>
                ask(
                  [
                    item.id + ' 和 ' + pair.b.id + ' 同单几次？',
                    'How often were ' + item.id + ' and ' + pair.b.id + ' bought together?',
                  ],
                  r,
                )
              }
            >
              <span>
                {pair.b.id} · {pair.b.name}
              </span>
              <b>
                {pair.count}
                {L(' 单 ', ' orders ')}
                <ChevronRight size={15} />
              </b>
            </button>
          ))}
        </>
      )}
      <div className="op-title">
        <h3>{L('成交与冲销记录', 'Sales and reversals')}</h3>
        <div className="op-tabs">
          {['全部', '销售', '冲销'].map((k) => (
            <button
              key={k}
              onClick={() => {
                filter(k);
                set(25);
              }}
              aria-pressed={which === k}
            >
              {L(...names[k])}
            </button>
          ))}
        </div>
      </div>
      <p className="op-fine">
        {L('共 ', '')}
        {count(records.length)}
        {L(
          ' 行。单据用日内编号表示，非原始单号。',
          ' lines. Documents are numbered within each day. These are not the original numbers.',
        )}
      </p>
      <div className="op-table-wrap">
        <table className="op-table">
          <thead>
            <tr>
              <th>{L('日期', 'Date')}</th>
              <th>{L('日内单据', 'Document')}</th>
              <th>{L('市场', 'Market')}</th>
              <th>{L('件数', 'Units')}</th>
              <th>{L('金额', 'Amount')}</th>
            </tr>
          </thead>
          <tbody>
            {records.slice(0, limit).map((e, i) => (
              <tr key={i}>
                <td>{e.day}</td>
                <td>#{e.receipt}</td>
                <td>{e.market}</td>
                <td>{count(e.units)}</td>
                <td className={e.amount < 0 ? 'op-neg' : ''}>{money(r, e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {records.length > limit && (
        <button className="op-link" onClick={() => set(limit + 50)}>
          {L('显示更多', 'Show more')}
        </button>
      )}
    </div>
  );
}

function Copilot({ info, results, r, ask, busy, drill, add, exists, openLog, close }) {
  const [text, set] = useState(''),
    [expanded, toggle] = useState(false);
  const last = results.at(-1);
  const ref = useRef();
  useEffect(() => {
    const wrap = ref.current,
      lastNode = wrap?.lastElementChild;
    if (lastNode) wrap.scrollTop = wrap.scrollHeight - lastNode.offsetHeight - 25;
  }, [busy, results]);
  const chips = ((expanded && last?.suggestions) || topQuestions()).slice(0, 3);
  function submit() {
    if (!busy && text.trim()) {
      ask(text);
      set('');
      toggle(true);
    }
  }
  return (
    <aside className="op-copilot">
      <header>
        <div>
          <h2>{L('经营助手', 'Assistant')}</h2>
          <small title={info.model || L('按交易明细调用本地工具', 'Calls local tools on the transactions')}>
            <i />
            {info.model
              ? info.model.split('-').slice(0, 2).join('-')
              : L('浏览器本地分析', 'Runs in this browser')}
          </small>
        </div>
        <button aria-label={L('查看对话记录', 'Earlier questions')} className="icon" onClick={openLog}>
          <History size={18} />
        </button>
        {close && (
          <button className="icon" aria-label={L('关闭助手', 'Close the assistant')} onClick={close}>
            <X />
          </button>
        )}
      </header>
      <div ref={ref} className="op-messages" role="log">
        {!results.length && !busy && (
          <p>
            {L(
              '从本期简报、商品或冲销记录开始。',
              'Start with this period’s briefing, a product or a reversal.',
            )}
          </p>
        )}
        {results.map((a, i) => (
          <div key={i} className="op-msg">
            {!a.auto && <p className="op-query">{a.question}</p>}
            <div className="op-meta">
              {a.settings.end} · {spanName(a.settings.span)} ·{' '}
              {a.settings.market || L('全部市场', 'All markets')}
            </div>
            <h3>
              {
                a.title
                  .split(L(' · 全部市场 · ', ' · All markets · '))[0]
                  .split(' · ' + a.settings.market + ' · ')[0]
              }
            </h3>
            <p>
              <Whole>{a.summary}</Whole>
            </p>
            {a.lines.map((l, j) =>
              l.id || l.date || l.market || l.signalId ? (
                <button key={j} className="op-line" onClick={() => drill({ ...l, sku: l.id }, a.settings)}>
                  <span>
                    <Whole>{l.text}</Whole>
                  </span>
                  <ChevronRight size={14} />
                </button>
              ) : (
                <div className="op-line" key={j}>
                  <span>
                    <Whole>{l.text}</Whole>
                  </span>
                </div>
              ),
            )}
            {a.note && (
              <p className="op-hint">
                <Whole>{a.note}</Whole>
              </p>
            )}
            {a.tasks?.length > 0 && (
              <div className="op-do">
                {a.tasks.map((task, j) => (
                  <button key={j} onClick={() => add(task, a.settings)} disabled={exists(task, a.settings)}>
                    {exists(task, a.settings) ? <Check size={14} /> : <Plus size={14} />}
                    <span>
                      {exists(task, a.settings) ? L('已加入', 'Added') : L('待办', 'Add')} · {task.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {a.trace?.length > 0 && (
              <details className="op-trace">
                <summary>
                  <Activity size={14} />
                  {a.trace.length}
                  {L(' 步核查 · ', ' checks · ')}
                  {Math.ceil(a.trace.at(-1).start_ms + a.trace.at(-1).duration_ms)} ms{' '}
                  <ChevronDown size={14} />
                </summary>
                {a.trace.map((t, j) => (
                  <div key={j}>
                    <b>
                      {t.name} · {t.duration_ms.toFixed(1)} ms{t.tokens ? ' · ' + t.tokens + ' tokens' : ''}
                    </b>
                    <p>{t.summary}</p>
                  </div>
                ))}
                <button
                  className="op-link"
                  onClick={() =>
                    save(
                      'operations.jsonl',
                      a.trace.map((t) => JSON.stringify(t)).join('\n'),
                      'application/x-ndjson',
                    )
                  }
                >
                  <Download size={14} />
                  {L('导出 Trace Lens 记录', 'Export for Trace Lens')}
                </button>
              </details>
            )}
          </div>
        ))}
        {busy && (
          <div className="op-msg">
            {typeof busy === 'string' && <p className="op-query">{busy}</p>}
            <span className="op-row">
              <LoaderCircle size={15} className="op-spin" />
              {L('核对交易记录…', 'Checking the transactions…')}
            </span>
          </div>
        )}
      </div>
      <div className="op-send">
        <div className="op-title">
          <span>{L('继续分析', 'Go on')}</span>
          <button className="op-link" onClick={() => toggle(!expanded)}>
            <RefreshCw size={12} />
            {L('换一组', 'Other questions')}
          </button>
        </div>
        {chips.map((s, i) => (
          <button
            key={i}
            className="op-prompt"
            onClick={() => {
              ask(s, r, Array.isArray(s) ? null : { turn: last.key, index: i });
              toggle(true);
            }}
            disabled={!!busy}
          >
            {inWords(s)}
            <ArrowUpRight size={14} />
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            placeholder={L('问销售、冲销、货号或市场…', 'Ask about sales, reversals, a SKU or a market…')}
            aria-label={L('向经营助手提问', 'Ask the assistant')}
            maxLength={500}
            rows={2}
            value={text}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div>
            <small>
              <ShieldCheck size={13} />
              {L('日期相对当前选区', 'Dates count from the period shown')}
            </small>
            <button
              className="op-main"
              disabled={!!busy || !text.trim()}
              aria-label={L('发送问题', 'Send question')}
            >
              <ArrowUp size={17} />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}

function Importer({ info, call, accept, close, discard }) {
  const picker = useRef(null);
  const [spec, setSpec] = useState(null),
    [stage, review] = useState(null),
    [loading, setLoading] = useState(false);
  const [error, errorSet] = useState(''),
    [currency, setCurrency] = useState(info.public ? 'CNY' : info.currency);
  const [partial, part] = useState(false),
    [label, setLabel] = useState(L('我的店铺', 'My shop')),
    [remember, keep] = useState(!info.public && info.saved);
  const [merge, update] = useState(false),
    [skip, omit] = useState(false),
    [confirm, ok] = useState(false);
  const [file, setFile] = useState('');
  const [emptyPolicy, chooseEmpty] = useState('');
  const emptyOverlap = stage?.emptyOverlap || [];
  const inspected = stage?.quality;
  const rejected = inspected?.excluded.invalid || 0;
  const overlap = stage?.overlap.length || 0;
  const caution = !info.public && (!merge || overlap);
  async function attempt(fn) {
    setLoading(true);
    errorSet('');
    try {
      await fn();
    } catch (e) {
      errorSet(e.message);
    } finally {
      setLoading(false);
    }
  }
  function start(f) {
    if (!f || loading) return;
    attempt(async () => {
      if (f.size > 48 * 1024 * 1024)
        throw Error(
          L(
            '每个文件最多 48 MB，请按完整交易日分批处理。',
            'A file can be up to 48 MB. Import it in parts made of whole days.',
          ),
        );
      setSpec(null);
      review(null);
      setFile(f.name);
      const res = await call('file', { name: f.name, buffer: await f.arrayBuffer() });
      setSpec(res);
    });
  }
  async function inspect() {
    const result = await call('inspect', {
      index: spec.index,
      offset: spec.offset,
      mapping: spec.mapping,
      partial,
      currency,
    });
    review(result);
    chooseEmpty('');
    omit(false);
    update(result.allowMerge && !result.quality.excluded.invalid);
    ok(false);
  }
  return (
    <div className="op-sheet">
      <div className="op-title">
        <ol className="op-stages">
          {[
            L('选择文件', 'Choose a file'),
            L('对应字段', 'Match the columns'),
            L('核对入账', 'Check and import'),
          ].map((name, i) => (
            <li key={name} aria-current={i === (stage ? 2 : spec ? 1 : 0) ? 'step' : undefined}>
              {name}
            </li>
          ))}
        </ol>
        <button
          className="op-link"
          onClick={() =>
            save(
              L('流水模板.csv', 'sales-template.csv'),
              '\uFEFF' + L(sampleCsv, sampleCsvEnglish),
              'text/csv',
            )
          }
        >
          <Download size={14} />
          {L('模板', 'Template')}
        </button>
      </div>
      <input
        type="file"
        ref={picker}
        accept=".csv,.tsv,.xlsx"
        hidden
        onChange={(e) => {
          start(e.target.files[0]);
          e.target.value = '';
        }}
      />
      {!spec ? (
        <button
          className="op-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            start(e.dataTransfer.files[0]);
          }}
          disabled={loading}
          onClick={() => picker.current.click()}
        >
          <Upload />
          <strong>
            {loading
              ? L('读取文件中…', 'Reading the file…')
              : L('选择或拖入订单明细', 'Choose or drop a list of order lines')}
          </strong>
          <span>{L('CSV / TSV / XLSX · 每个文件最多 48 MB', 'CSV / TSV / XLSX · up to 48 MB per file')}</span>
        </button>
      ) : (
        <div className="op-file">
          <FileSpreadsheet size={18} />
          <b>{file}</b>
          <button className="op-link" onClick={() => picker.current.click()} disabled={loading}>
            {L('重选文件', 'Choose another file')}
          </button>
        </div>
      )}
      {!spec && (
        <div className="op-explain">
          <h3>{L('需要什么样的数据？', 'What does the data need?')}</h3>
          <p>
            {L(
              '每行是一笔商品销售或冲销，包含日期、单据号、货号、件数，以及行金额或单价。多商品订单要填每行实际金额，不能在每行重复整单金额。',
              'Each row is one product line of a sale or a reversal, with date, document number, SKU, units, and a line amount or unit price. For orders with several products, give each line its own amount. Do not repeat the order total.',
            )}
          </p>
          <p>
            {L(
              '退款请作为独立的冲销行，日期填写实际冲销日期。使用负金额、负件数或明确的「冲销」类型。取消未支付的订单应跳过。',
              'Record refunds as separate reversal lines, dated on the day they happened. Use a negative amount, negative units or the type “Reversal”. Leave out unpaid orders that were cancelled.',
            )}
          </p>
          <p>
            {L(
              '请先移除姓名、手机和地址。工作台按日期重编号单据，只保留商品、金额、件数和市场等分析字段。',
              'Remove names, phone numbers and addresses first. Documents are numbered again for each day. Only fields for analysis are kept, such as product, amount, units and market.',
            )}
            {localhost
              ? L('可以明确选择在本机记住。', ' You can choose to keep it on this computer.')
              : L(
                  '公开网页仅在本页处理，刷新即清除导入表。',
                  ' The public page works only in this tab. Reloading clears the imported table.',
                )}
          </p>
        </div>
      )}
      {spec && !stage && (
        <>
          <div className="op-fields">
            <label>
              {L('工作表', 'Sheet')}
              <select
                value={spec.index}
                onChange={(e) =>
                  attempt(async () => setSpec(await call('sheet', { index: +e.target.value })))
                }
              >
                {spec.sheets.map((s, i) => (
                  <option key={i} value={i}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {L('金额币种', 'Currency')}
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <h3>{L('对应字段', 'Match the columns')}</h3>
          <p>
            {L('表头在第 ', 'The header is in row ')}
            {spec.offset + 1}
            {L(
              ' 行。金额与单价同时存在时，优先使用行金额。',
              '. If there is both an amount and a unit price, the amount is used.',
            )}
          </p>
          <div className="op-fields">
            {Object.entries(fieldLabels).map(([field, caption]) => (
              <label key={field}>
                {caption}
                {['date', 'invoice', 'sku', 'qty'].includes(field) && ' *'}
                <select
                  value={spec.mapping[field]}
                  onChange={(e) =>
                    setSpec({ ...spec, mapping: { ...spec.mapping, [field]: +e.target.value } })
                  }
                >
                  <option value={-1}>{L('未选择', 'Not chosen')}</option>
                  {spec.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className="op-check">
            <input type="checkbox" checked={partial} onChange={(e) => part(e.target.checked)} />
            {L('末日只包含部分时段', 'The last day is only partly covered')}
          </label>
          <button className="op-main" disabled={loading} onClick={() => attempt(inspect)}>
            {L('核对数据 ', 'Check the data ')}
            <ArrowRight size={16} />
          </button>
        </>
      )}
      {stage && (
        <>
          <div className="op-statline">
            {[
              [L('有效行', 'Valid rows'), count(stage.stats.rows)],
              [L('销售单', 'Orders'), count(stage.stats.orders)],
              [L('冲销额', 'Reversals'), formatMoney(stage.stats.credit, currency)],
              [L('净额', 'Net sales'), formatMoney(stage.stats.net, currency)],
            ].map(([key, val]) => (
              <div key={key}>
                <span>{key}</span>
                <b>{val}</b>
              </div>
            ))}
          </div>
          <p>
            {inspected.firstDate
              ? L(
                  inspected.firstDate + ' 至 ' + inspected.lastDate + ' · ',
                  inspected.firstDate + ' to ' + inspected.lastDate + ' · ',
                )
              : ''}
            {L('共', '')} {stage.stats.days}
            {L(' 个有记录日，', ' days with records, ')}
            {stage.stats.products}
            {L(' 款商品。跳过未成交或零金额', ' products. Skipped as unpaid or zero: ')}{' '}
            {inspected.excluded.skipped}
            {L(' 行，格式问题 ', ' rows. Rows with format problems: ')}
            {rejected}
            {L(' 行。', '.')}
          </p>
          {inspected.repeat > 0 && (
            <p className="op-warn">
              {inspected.repeat}
              {L(
                ' 条与同日同单商品行相同，可能是分行记录，已全部保留。请核对后再使用。',
                ' rows equal another line of the same document that day. They may be split lines, so all are kept. Check them before use.',
              )}
            </p>
          )}
          {stage.examples.length > 0 && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead>
                  <tr>
                    <th>{L('日期', 'Date')}</th>
                    <th>{L('货号', 'SKU')}</th>
                    <th>{L('商品', 'Product')}</th>
                    <th>{L('市场', 'Market')}</th>
                    <th>{L('件数', 'Units')}</th>
                    <th>{L('行金额', 'Line amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stage.examples.map(([d, id, name, m, n, v], idx) => (
                    <tr key={idx}>
                      <td>{d}</td>
                      <td>{id}</td>
                      <td>{name}</td>
                      <td>{m}</td>
                      <td>{n}</td>
                      <td>{formatMoney(v, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rejected > 0 && (
            <div className="op-warn">
              {stage.problems.map((e) => (
                <div key={e.row}>
                  {L('第 ', 'Row ')}
                  {e.row}
                  {L(' 行 · ', ' · ')}
                  {e.reason}
                </div>
              ))}
              <label className="op-check">
                <input type="checkbox" checked={skip} onChange={(e) => omit(e.target.checked)} />
                {L('跳过全部 ', 'Skip all ')}
                {rejected}
                {L(' 条无效行，仅新建账本', ' invalid rows and only create a new ledger')}
              </label>
            </div>
          )}
          {stage.allowMerge && !rejected && (
            <label className="op-check">
              <input
                type="checkbox"
                checked={merge}
                onChange={(e) => {
                  update(e.target.checked);
                  ok(false);
                }}
              />
              {L('更新「', 'Update “')}
              {info.label}
              {L('」，保留表中未覆盖的日期', '” and keep the days this file does not cover')}
            </label>
          )}
          {!merge && (
            <label className="op-field">
              {L('账本名称', 'Name of the ledger')}
              <input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
            </label>
          )}
          {merge && emptyOverlap.length > 0 && (
            <div className="op-warn">
              {L(
                '以下日期仅含未成交、取消或零金额记录，旧账本有对应明细。请确认是整日导出再移除。',
                'On these days the file only has unpaid, cancelled or zero lines, while the ledger has transactions. Make sure whole days were exported before you remove them.',
              )}
              <br />
              {emptyOverlap.join(L('、', ', '))}
              <label className="op-check">
                <input
                  type="radio"
                  name="empty-policy"
                  checked={emptyPolicy === 'keep'}
                  onChange={() => chooseEmpty('keep')}
                />
                {L(
                  '只补充有效交易日，保留这些日期的旧记录',
                  'Only add days with valid sales and keep the old records of these days',
                )}
              </label>
              <label className="op-check">
                <input
                  type="radio"
                  name="empty-policy"
                  checked={emptyPolicy === 'clear'}
                  onChange={() => chooseEmpty('clear')}
                />
                {L(
                  '已确认这几天全部取消，移除这些日期的旧明细',
                  'Everything on these days was cancelled. Remove their old records',
                )}
              </label>
            </div>
          )}
          {merge && stage.partialOverlap.length > 0 && (
            <p className="op-warn">
              {L('部分日 ', 'Partly covered days ')}
              {stage.partialOverlap.join(L('、', ', '))}{' '}
              {L(
                '将替代原完整记录，未覆盖的时段会丢失。建议补齐当天文件再导入。',
                'will replace full records, and the missing hours are lost. Complete the file for that day first.',
              )}
            </p>
          )}
          {caution && (
            <label className="op-check">
              <input type="checkbox" checked={confirm} onChange={(e) => ok(e.target.checked)} />
              {merge
                ? L(
                    '完整替换 ' +
                      overlap +
                      ' 个重叠日（' +
                      stage.overlap.slice(0, 4).join('、') +
                      (overlap > 4 ? ' 等' : '') +
                      '），不累加旧记录',
                    'Replace ' +
                      many(overlap, 'overlapping day') +
                      ' completely (' +
                      stage.overlap.slice(0, 4).join(', ') +
                      (overlap > 4 ? ' and more' : '') +
                      '), without adding to the old records',
                  )
                : L(
                    '另建账本替换当前数据，开始新的跟进清单',
                    'Replace the current data with a new ledger and start a new task list',
                  )}
              {L('。本次会话内可撤回上一次导入。', '. You can undo the last import during this session.')}
            </label>
          )}
          {localhost && (
            <label className="op-check">
              <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />
              {L(
                '记住这份去标识明细及待办，保存在此浏览器的本机站点',
                'Keep these lines, without identifiers, and the tasks in this browser on this computer',
              )}
            </label>
          )}
          {info.saved && !remember && (
            <p className="op-warn">
              {L(
                '确认后会移除原先记住的账本，只在本次页面使用。',
                'The ledger kept so far is removed when you confirm. This one is only used in this tab.',
              )}
            </p>
          )}
          <div className="op-row">
            <button
              className="op-border"
              disabled={loading}
              onClick={() => {
                review(null);
                errorSet('');
              }}
            >
              {L('返回调整', 'Go back and adjust')}
            </button>
            <button
              className="op-main"
              disabled={
                !!(
                  loading ||
                  (!stage.stats.rows && !(merge && emptyPolicy === 'clear')) ||
                  (merge && emptyOverlap.length && !emptyPolicy) ||
                  (rejected && !skip) ||
                  (caution && !confirm) ||
                  (!merge && !label.trim())
                )
              }
              onClick={() =>
                attempt(async () =>
                  accept(
                    await call('commit', {
                      skip,
                      merge,
                      remember,
                      clearEmpty: emptyPolicy === 'clear',
                      label: label.trim(),
                    }),
                  ),
                )
              }
            >
              <Check size={16} />
              {merge ? L('确认更新', 'Update') : L('切换到本机报表', 'Switch to my data')}
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="op-error">
          {error}
        </p>
      )}
    </div>
  );
}

function Source({ info, call, accept, open }) {
  const [sure, set] = useState(false);
  return (
    <div className="op-sheet">
      <div className="op-source-main">
        <Database size={22} />
        <div>
          <b>{info.label}</b>
          <div className="op-fine">
            {info.first}
            {L(' 至 ', ' to ')}
            {info.last} · {info.currency}
          </div>
        </div>
      </div>
      <div className="op-statline">
        {[
          [L('有效行', 'Valid rows'), count(info.quality.keptRows)],
          [L('商品数', 'Products'), count(info.count)],
          [L('市场', 'Markets'), info.markets.length],
          [L('有记录日', 'Days on record'), info.days],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <h3>{L('指标口径', 'How the figures are defined')}</h3>
      <p>
        {L(
          '商品净额 = 销售额 − 冲销额。按发生日入账，订单按日内单据去重。冲销可能对应其他时期的销售，冲销占比不是订单退货率。客单价取销售额除以销售单数。',
          'Net sales = sales − reversals. Both count on the day they happen, and orders are counted once per document and day. A reversal may belong to a sale from another period, so its share is not a return rate. Average order value is sales divided by orders.',
        )}
      </p>
      {info.public ? (
        <>
          <h3>{L('英国礼品零售商 · 真实历史回放', 'A British gift retailer · real history')}</h3>
          <p>
            {L('原始 541,909 行。筛除 ', 'The original has 541,909 rows. Removed: ')}
            {count(info.quality.excludedRows)}{' '}
            {L(
              '条费用、调账、零价等记录，移除客户与原始单号。末日只到 ',
              ' rows for fees, corrections, zero prices and similar, plus customer and original document numbers. The last day ends at ',
            )}
            {info.quality.lastTime}
            {L('，默认截至 ', ', so the default end date is ')}
            {info.latest}
            {L(
              '。没有库存、成本或广告消耗，因此不推算实际利润。',
              '. There is no stock, cost or ad spend, so no actual profit is estimated.',
            )}
          </p>
          <p>
            Chen, D. (2015).{' '}
            <a href={about} target="_blank" rel="noreferrer">
              Online Retail
            </a>{' '}
            · UCI ·{' '}
            <a href="https://doi.org/10.24432/C5BW33" target="_blank" rel="noreferrer">
              DOI 10.24432/C5BW33
            </a>{' '}
            ·{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
          </p>
          <a className="op-link" href={repo + '/blob/main/DATA.md'} rel="noreferrer" target="_blank">
            {L('查看清洗口径与原始数据核对 ', 'How the data was cleaned and checked ')}
            <ArrowUpRight size={14} />
          </a>
        </>
      ) : (
        <p>
          {info.saved
            ? L(
                '此账本及清单已保存在当前浏览器的本机站点。',
                'This ledger and its tasks are kept in this browser on this computer.',
              )
            : L(
                '仅本次会话持有数据。关闭或刷新后需要重新导入。',
                'The data only exists in this session. Import it again after closing or reloading.',
              )}
        </p>
      )}
      <div className="op-source-actions">
        <button className="op-main" onClick={() => open('import')}>
          <Upload size={16} />
          {L('导入 CSV / Excel', 'Import CSV / Excel')}
        </button>
        {info.canUndo && (
          <button className="op-border" onClick={async () => accept(await call('undo'))}>
            <Undo2 />
            {L('撤回上次导入', 'Undo the last import')}
          </button>
        )}
        {!info.public && (
          <button className="op-border" onClick={() => set(!sure)}>
            <RotateCcw />
            {L('切回公开样例', 'Back to the public sample')}
          </button>
        )}
      </div>
      {sure && (
        <div className="op-warn">
          {L(
            '这将移除当前导入数据和对应清单，重新打开 UCI 历史数据。',
            'This removes the imported data and its tasks, and opens the UCI history again.',
          )}
          <button className="op-border" onClick={async () => accept(await call('public'))}>
            {L('确认移除并切换', 'Remove and switch')}
          </button>
        </div>
      )}
    </div>
  );
}

function ExportMenu({ info, r, tasks, call }) {
  const period = L(when(r) + ' · ' + (r.market || '全部市场'), when(r) + ' · ' + (r.market || 'All markets'));
  const selected = tasks.filter(
    (t) => t.settings.end === r.end && t.settings.span === r.span && t.settings.market === r.market,
  );
  const content = brief(r, info.label, selected);
  const [feedback, set] = useState('');
  return (
    <div className="op-sheet">
      <p>
        {period} · {r.currency}
      </p>
      <div>
        {' '}
        {[
          [
            L('经营简报 · Markdown', 'Business briefing · Markdown'),
            FileText,
            () => save(L('经营简报-' + r.end + '.md', 'briefing-' + r.end + '.md'), content, 'text/markdown'),
          ],
          [
            L('每日成交与冲销 · CSV', 'Sales and reversals by day · CSV'),
            CalendarDays,
            () => save(L('每日成交-' + r.end + '.csv', 'days-' + r.end + '.csv'), exportDays(r), 'text/csv'),
          ],
          [
            L('全量商品表现 · CSV', 'All products · CSV'),
            FileSpreadsheet,
            () =>
              save(L('商品明细-' + r.end + '.csv', 'products-' + r.end + '.csv'), exportSkus(r), 'text/csv'),
          ],
          [
            L('当前汇总 · JSON', 'This view as data · JSON'),
            FileJson,
            () =>
              save(
                L('汇总-' + r.end + '.json', 'summary-' + r.end + '.json'),
                JSON.stringify({ source: info.label, ...r, tasks: selected }),
                'application/json',
              ),
          ],
          [
            L('Crew Lab 审校包 · JSON', 'Review pack for Crew Lab, in Chinese · JSON'),
            FileJson,
            async () =>
              save(
                L('经营审校-' + r.end + '.json', 'review-zh-' + r.end + '.json'),
                JSON.stringify(
                  toCrew(
                    spoken() === 'zh' ? r : await call('crew', { settings: scope(r) }),
                    info.label,
                    selected,
                  ),
                  null,
                  2,
                ),
                'application/json',
              ),
          ],
        ].map(([name, Icon, fn]) => (
          <button key={name} className="lab-choice" onClick={fn}>
            <Icon />
            {name}
          </button>
        ))}
        <button
          className="lab-choice"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(content);
              set(L('已复制当前简报。', 'The briefing is copied.'));
            } catch {
              set(L('复制未完成，可直接下载简报。', 'Copying did not work. Download the briefing instead.'));
            }
          }}
        >
          <Copy />
          {L('复制简报', 'Copy the briefing')}
        </button>
      </div>
      <p className="op-fine">
        {L('在', 'In')}{' '}
        <a target="_blank" rel="noreferrer" href="https://steinsgatee.github.io/agent-learning/crew-lab/">
          Crew Lab ↗
        </a>{' '}
        {L(
          '点「打开工作包」，选择审校包。只包含汇总、复核信号和行动建议，不包含原单或跟进笔记。',
          'choose “打开工作包” (open a work pack) and pick the review pack. It holds totals, signals and suggested steps, without original documents or your notes. Crew Lab itself is in Chinese.',
        )}
      </p>
      <p className="op-fine" aria-live="polite">
        {feedback ||
          L(
            '简报含同一区间的跟进记录。CSV 表格以账户币种计，JSON 金额为整数分。',
            'The briefing includes the tasks of this period. CSV amounts are in the ledger currency, JSON amounts in whole pence or cents.',
          )}
      </p>
    </div>
  );
}

function Processor({ start, err }) {
  return (
    <main className="op-loading">
      <img src="./mark.svg" width="56" alt="" />
      <h1>Shelf Pilot</h1>
      {err ? (
        <>
          <p role="alert">{err}</p>
          <button className="op-main" onClick={start}>
            {L('重新加载公开数据', 'Reload the public data')}
          </button>
        </>
      ) : (
        <p>
          <LoaderCircle className="op-spin" size={16} />
          {L('准备交易账本…', 'Opening the ledger…')}
        </p>
      )}
    </main>
  );
}

function ScopeLink({ s, r, add, exists, go, drill, ask }) {
  return (
    <div className="op-sheet">
      <div className="op-meta">
        {r.end} · {spanName(r.span)} · {r.market || L('全部市场', 'All markets')}
      </div>
      <h2>{s.title}</h2>
      <p>{s.detail}</p>
      <div className="op-action-text">{s.action}</div>
      <div className="op-source-actions">
        {s.sku && (
          <button className="op-border" onClick={() => drill({ sku: s.sku }, r)}>
            <Box />
            {L('查看商品', 'Open the product')}
          </button>
        )}
        {s.market && (
          <button className="op-border" onClick={() => go({ ...scope(r), market: s.market })}>
            {L('查看市场', 'Open the market')}
          </button>
        )}
        {s.date && (
          <button className="op-border" onClick={() => go({ ...scope(r), end: s.date, span: 1 })}>
            {L('切至 ', 'Go to ')}
            {s.date}
          </button>
        )}
        <button className="op-main" disabled={exists(s, r)} onClick={() => add(s, r)}>
          {exists(s, r) ? L('已在待办', 'In your tasks') : L('加入待办', 'Add to tasks')}
        </button>
        <button
          className="op-border"
          onClick={() =>
            ask(
              s.sku
                ? ['分析 SKU ' + s.sku, 'Analyse SKU ' + s.sku]
                : s.date
                  ? [s.date + ' 的经营简报', 'Briefing for ' + s.date]
                  : s.market
                    ? [s.market + ' 市场净额变化', 'How did net sales change in ' + s.market + '?']
                    : ['本期和上期的差异', 'Why did net sales change?'],
              r,
            )
          }
        >
          <MessageCircle />
          {L('继续核查', 'Look into it')}
        </button>
      </div>
    </div>
  );
}
const sections = [
  ['desk', ['经营台', 'Overview'], LineChart],
  ['items', ['商品与市场', 'Products and markets'], Boxes],
  ['tasks', ['待办', 'Tasks'], ClipboardCheck],
];
function Intro({ section, r, tasks }) {
  if (section === 'desk')
    return (
      <>
        <h1>
          {headline(r).map((part, i) => (
            <React.Fragment key={i}>
              <span>{part}</span>
              {L('', ' ')}
            </React.Fragment>
          ))}
        </h1>
        <p>
          <Whole>{cause(r)}</Whole>
        </p>
      </>
    );
  if (section === 'items') {
    const best = r.items.find((x) => x.current.net > 0);
    return (
      <>
        <h1>
          {best
            ? L('卖得最多的是 ' + best.name, best.name + ' sold best')
            : L('商品与市场', 'Products and markets')}
        </h1>
        <p>
          {best
            ? L(
                `净额 ${money(r, best.current.net)}，共 ${count(best.current.orders)} 单。点一行看它的每笔成交和冲销。`,
                `Net sales ${money(r, best.current.net)} from ${many(best.current.orders, 'order')}. Select a row to see every sale and reversal.`,
              )
            : L('这段时间没有净额为正的商品。', 'No product has positive net sales in this period.')}
        </p>
      </>
    );
  }
  const open = tasks.filter((t) => t.state !== 'done').length;
  return (
    <>
      <h1>
        {open
          ? L(`还有 ${open} 件事要跟进`, `${many(open, 'task')} to follow up`)
          : tasks.length
            ? L('待办都处理完了', 'All tasks are done')
            : L('还没有待办', 'No tasks yet')}
      </h1>
      <p>
        {L(
          '每件待办都记着当时的日期、市场和依据，随时能回到那个区间重看。',
          'Every task keeps its period, market and evidence, so you can return to what you saw.',
        )}
      </p>
    </>
  );
}
export function Desk() {
  const transport = useRef();
  const [info, setInfo] = useState(),
    [r, report] = useState(),
    [section, navigate] = useState('desk');
  const [modal, open] = useState(null),
    [busy, pending] = useState(false),
    [err, warn] = useState(''),
    [chat, talk] = useState(false);
  const [detail, setDetail] = useState(),
    [results, turns] = useState([]),
    [tasks, setTasks] = useState([]),
    [toast, notify] = useState('');
  const [small, compact] = useState(window.innerWidth <= 1080);
  const [signal, showSignal] = useState(null),
    [removing, confirmRemove] = useState();
  const [, spoke] = useState(spoken());
  const status = useRef(false);
  const asks = useRef(0);
  const previousTasks = useRef(null);
  const call = (type, payload) => transport.current.call(type, payload);
  function setSection(s) {
    navigate(s);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function close() {
    if (modal === 'import') call('discard').catch((e) => notify(e.message));
    open(null);
  }
  const flash = (e) => {
    notify(e.message || String(e));
  };
  async function refresh(next, statusText = true) {
    pending(statusText);
    try {
      const result = await next();
      return result;
    } catch (error) {
      flash(error);
      return null;
    } finally {
      pending(false);
    }
  }
  function storeTasks(next) {
    setTasks(next);
    if (info.saved || info.public) {
      try {
        localStorage.setItem(localKey(info.id), JSON.stringify(next));
      } catch {
        notify(
          L(
            '浏览器保存失败，可先导出待办。',
            'The browser could not save this. Export your tasks to keep them.',
          ),
        );
      }
    }
  }
  function add(s, range = r) {
    const next = addAction(tasks, s, scope(range), now());
    if (next === tasks) {
      notify(L('已在待办清单。', 'This is already in your tasks.'));
      return;
    }
    storeTasks(next);
    notify(L('已加入待办，打开「待办」可记录进度。', 'Added. Open “Tasks” to record your progress.'));
  }
  const exists = (s, range = r) => tasks.some((t) => t.key === taskIdentity(s, range));
  async function request(question, settings, focus, { auto = false, from = null } = {}) {
    if (status.current) return;
    status.current = true;
    const text = inWords(question);
    pending(auto ? true : text);
    const key = ++asks.current;
    try {
      const { result, report: fresh } = await call('ask', { question: text, settings, focus });
      if (fresh) report(fresh);
      const asked = { question, settings, focus, from };
      turns((rows) => [...rows, { ...result, question: text, key, auto, asked }].slice(-30));
    } catch (error) {
      turns((rows) => [
        ...rows,
        {
          question: text,
          auto,
          title: L('分析未完成', 'The analysis did not finish'),
          settings,
          lines: [],
          summary: error.message,
        },
      ]);
    } finally {
      pending(false);
      status.current = false;
    }
  }
  // Answers are sentences, so another language means asking again. A local model
  // is slow and may answer differently; its answers stay as they were given.
  async function changeLanguage(next) {
    if (status.current) return;
    setLanguage(next);
    spoke(next);
    status.current = true;
    pending(true);
    try {
      if (!info.model) {
        const again = [];
        for (const turn of results) {
          if (!turn.asked) {
            again.push(turn);
            continue;
          }
          const { settings, focus, from } = turn.asked;
          const source = from && again.find((x) => x.key === from.turn);
          const question = source?.suggestions?.[from.index] || inWords(turn.asked.question);
          const { result } = await call('ask', { question, settings, focus });
          again.push({ ...result, question, key: turn.key, auto: turn.auto, asked: turn.asked });
        }
        turns(again);
      }
      report(await call('report', { settings: scope(r) }));
    } catch (error) {
      flash(error);
    } finally {
      pending(false);
      status.current = false;
    }
  }
  function accept(result) {
    const { info: next, report: nextReport } = result;
    const restored =
      result.undone && previousTasks.current?.id === next.id && info.id !== next.id
        ? previousTasks.current.tasks
        : null;
    const updated = restored || (next.id === info?.id ? tasks : readTasks(next));
    previousTasks.current = next.canUndo && info ? { id: info.id, tasks } : null;
    try {
      if (info && !info.public && (!next.saved || next.id !== info.id))
        localStorage.removeItem(localKey(info.id));
      if (next.saved) localStorage.setItem(localKey(next.id), JSON.stringify(updated));
    } catch {
      notify(L('清单目前只保留在本次会话。', 'The tasks are only kept in this session for now.'));
    }
    setInfo(next);
    report(nextReport);
    turns([]);
    open(null);
    talk(false);
    setTasks(updated);
    setSection('desk');
    request(presets.brief, scope(nextReport), null, { auto: true });
  }
  async function start(restore = true) {
    warn('');
    transport.current?.close();
    try {
      transport.current = channel();
      const result = await call('start', { gguf, restore });
      accept(result);
    } catch (error) {
      warn(error.message);
    }
  }
  useEffect(() => {
    start();
    return () => transport.current?.close();
  }, []);
  useEffect(() => {
    const onResize = () => {
      compact(window.innerWidth <= 1080);
      if (window.innerWidth > 1080) talk(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => notify(''), 3700);
    return () => clearTimeout(id);
  }, [toast]);
  if (!r || !info) return <Processor start={() => start(false)} err={err} />;
  async function go(settings, forceDesk = false) {
    if (status.current) return;
    close();
    talk(false);
    status.current = true;
    const next = await refresh(() => call('report', { settings: scope(settings) }));
    status.current = false;
    if (!next) return;
    report(next);
    if (forceDesk) setSection('desk');
    await request(presets.brief, scope(next), null, { auto: true });
  }
  function ask(question, range = r, from = null) {
    if (busy) return;
    close();
    if (small) talk(true);
    const last = results.at(-1);
    const context =
      last &&
      last.settings.end === range.end &&
      last.settings.market === range.market &&
      last.settings.span === range.span
        ? last.focus
        : null;
    request(typeof question === 'string' ? question.trim() : question, scope(range), context, { from });
  }
  async function drill(s, range = r) {
    if (s.action && s.title) {
      showSignal({ s, r: range });
      open('signal');
      return;
    }
    if (s.sku || s.id) {
      const settings = { ...scope(range) };
      if (s.date && s.date >= info.first && s.date <= info.last) {
        settings.end = s.date;
        settings.span = 1;
      }
      if (s.market && info.markets.includes(s.market)) settings.market = s.market;
      const value = await refresh(() => call('product', { sku: s.sku || s.id, settings }));
      if (value) {
        setDetail({
          item: value,
          r: {
            ...settings,
            currency: r.currency,
            coverage: value.coverage,
            start: shift(settings.end, 1 - settings.span),
          },
        });
        open('product');
      }
    } else if (s.date || s.market) {
      go(
        {
          ...scope(range),
          ...(s.date ? { end: s.date, span: 1 } : {}),
          ...(s.market ? { market: s.market } : {}),
        },
        true,
      );
    } else if (s.signalId) {
      const orig = r.signals.find((o) => o.id === s.signalId);
      if (orig) drill(orig, r);
    }
  }
  // A task keeps the words it was saved with. While its signal is on screen, it
  // can follow the language of the page.
  const listed = tasks.map((t) => {
    const s = r.signals.find((x) => taskIdentity(x, r) === t.key);
    return s ? { ...t, title: s.title, detail: s.detail, action: s.action } : t;
  });
  const remaining = tasks.filter((t) => t.state !== 'done').length;
  const assistant = (
    <Copilot
      {...{ info, results, r, ask, busy, drill, add, exists }}
      openLog={() => open('log')}
      close={small ? () => talk(false) : null}
    />
  );
  const nav = sections.map(([id, name, Icon]) => (
    <button
      key={id}
      className={section === id ? 'active' : ''}
      aria-current={section === id ? 'page' : undefined}
      onClick={() => setSection(id)}
    >
      <Icon size={18} />
      {L(...name)}
      {id === 'tasks' && remaining > 0 && <em>{remaining}</em>}
    </button>
  ));
  return (
    <div className="ops">
      <a className="skip" href="#opmain">
        {L('跳至经营内容', 'Skip to the content')}
      </a>
      <header className="op-header">
        <div className="op-wrap">
          <a href={keepLanguage('./')} className="logo">
            <img src="./mark.svg" width="36" height="36" alt="" />
            Shelf Pilot
          </a>
          {!small && (
            <nav>
              {nav}
              <a href={keepLanguage('?mode=lab')}>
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
      <main className="op-wrap op-columns" id="opmain">
        <div className="op-primary">
          <div className="op-intro">
            <div className="op-top">
              <button className="op-id" onClick={() => open('source')}>
                <Database size={16} />
                <span>{info.label}</span>
                <small>
                  {info.public
                    ? L('真实历史数据', 'real past sales')
                    : info.saved
                      ? L('已存本机', 'kept on this computer')
                      : L('仅本次', 'this session only')}
                </small>
                <ChevronDown size={15} />
              </button>
              <div className="op-row">
                <button className="op-border" disabled={!!busy} onClick={() => open('import')}>
                  <Upload />
                  {L('导入报表', 'Import data')}
                </button>
                <button className="op-main" disabled={!!busy} onClick={() => open('export')}>
                  <ArrowDownToLine size={17} />
                  {L('导出简报', 'Export briefing')}
                </button>
              </div>
            </div>
            <Intro {...{ section, r, tasks }} />
          </div>
          {section !== 'tasks' && <Scope {...{ r, info, go, pending: !!busy }} />}
          {section === 'desk' && (
            <>
              <Overview {...{ r, info, go, ask, disabled: !!busy }} />
              <Bridge r={r} />
              <Signals {...{ r, add, exists, drill }} />
            </>
          )}
          {section === 'items' && <Explorer {...{ r, ask, drill, disabled: !!busy }} />}
          {section === 'tasks' && (
            <TaskList
              {...{
                info,
                tasks: listed,
                create: add,
                review: (t) => go(t.settings, true),
                edit: (t, change) =>
                  storeTasks(tasks.map((x) => (x.key === t.key ? { ...x, ...change } : x))),
                remove: (t) => {
                  confirmRemove(t);
                  open('remove');
                },
              }}
            />
          )}
        </div>
        {!small && assistant}
      </main>
      <footer className="op-wrap op-footer">
        <p>
          {info.public ? (
            <>
              {L('数据来自 ', 'Data by ')}Chen, D. (2015),{' '}
              <a href={about} target="_blank" rel="noreferrer">
                Online Retail
              </a>
              , UCI,{' '}
              <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
                CC BY 4.0
              </a>
              {L('。已筛选并去掉标识。', '. Filtered and stripped of identifiers.')}
            </>
          ) : (
            L('你的数据只在这台电脑上处理。', 'Your data is only processed on this computer.')
          )}
        </p>
        <nav>
          <button className="op-link" onClick={() => open('source')}>
            {L('指标口径', 'How figures are defined')}
          </button>
          <a href={keepLanguage('?mode=lab')}>{L('投放实验', 'Spend lab')}</a>
          <a href={repo}>{L('源代码', 'Source code')}</a>
          <a href="https://github.com/SteinsGatee">{L('Akuya 的更多工具', 'More tools by Akuya')}</a>
        </nav>
      </footer>
      {small && <nav className="op-bottom-nav">{nav}</nav>}
      {small && chat && (
        <Popup side title={L('助手', 'Assistant')} close={() => talk(false)}>
          {assistant}
        </Popup>
      )}
      {modal === 'import' && (
        <Popup title={L('导入商品流水', 'Import sales lines')} wide close={close}>
          <Importer {...{ info, call, accept, close }} />
        </Popup>
      )}
      {modal === 'source' && (
        <Popup title={L('账本与数据来源', 'Ledger and data source')} close={close}>
          <Source {...{ info, call, accept, open }} />
        </Popup>
      )}
      {modal === 'export' && (
        <Popup title={L('导出经营简报', 'Export the briefing')} close={close}>
          <ExportMenu {...{ info, r, tasks: listed, call }} />
        </Popup>
      )}
      {modal === 'product' && (
        <Popup title={L('商品明细', 'Product')} wide close={close}>
          <ItemView {...detail} {...{ ask, create: add, exists }} />
        </Popup>
      )}
      {modal === 'signal' && (
        <Popup title={L('信号与依据', 'Signal and evidence')} close={close}>
          <ScopeLink {...signal} {...{ ask, add, exists, drill, go: (s) => go(s, true) }} />
        </Popup>
      )}
      {modal === 'remove' && (
        <Popup title={L('移除这项待办？', 'Remove this task?')} close={close}>
          <div className="op-sheet">
            <p>{removing.title}</p>
            <div className="op-row">
              <button className="op-border" onClick={close}>
                {L('保留', 'Keep it')}
              </button>
              <button
                className="op-main"
                onClick={() => {
                  storeTasks(tasks.filter((t) => t.key !== removing.key));
                  close();
                }}
              >
                {L('确认移除', 'Remove')}
              </button>
            </div>
          </div>
        </Popup>
      )}
      {modal === 'log' && (
        <Popup title={L('最近对话', 'Earlier questions')} close={close}>
          <div className="op-sheet">
            <p>
              {L(
                '仅保留本次会话最近 30 条回答。可以切回当时的日期与市场。',
                'The last 30 answers of this session. You can go back to the period and market of each.',
              )}
            </p>
            {[...results].reverse().map((a, i) => (
              <details key={i} className="op-logline">
                <summary>
                  {a.auto ? a.title : a.question}
                  <small>
                    {a.settings.end} · {spanName(a.settings.span)}
                  </small>
                </summary>
                <p>{a.summary}</p>
                <button className="op-link" disabled={!!busy} onClick={() => go(a.settings, true)}>
                  {L('回到该期间', 'Back to that period')} <ArrowRight size={15} />
                </button>
              </details>
            ))}
          </div>
        </Popup>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
