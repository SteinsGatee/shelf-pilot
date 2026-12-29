import React, { useEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';
import Lenis from 'lenis';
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
  GitBranch,
  Globe,
  History,
  Info,
  LineChart,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Undo2,
  Upload,
  X,
  RotateCcw,
} from 'lucide-react';
import { fieldLabels, currencies, sampleCsv } from './retail-import.mjs';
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
const count = (n) => (n == null ? '—' : n.toLocaleString('zh-CN'));
const money = (r, n) => formatMoney(n, r.currency);
const diff = (r, n) => (n == null ? '—' : (n > 0 ? '+' : '') + money(r, n));
const scope = (r) => ({ end: r.end, span: r.span, market: r.market });
const dates = { 1: '单日', 7: '7 天', 14: '14 天', 28: '28 天' };
const stateNames = { open: '待处理', working: '进行中', done: '已完成' };
const level = { high: '优先', medium: '关注', low: '机会' };
const textAmount = (r, v, metric) => (metric === 'orders' ? count(v) : money(r, v));
const about = 'https://archive.ics.uci.edu/dataset/352/online%2Bretail';
const save = (name, content, type = 'text/plain') => {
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
    for (const job of queue.values()) job.reject(Error('分析线程不可用，请重新加载页面。'));
    queue.clear();
  };
  return {
    close: () => worker.terminate(),
    call: (type, payload = {}) =>
      new Promise((resolve, reject) => {
        const id = ++n;
        queue.set(id, { resolve, reject });
        worker.postMessage({ id, type, payload }, payload.buffer ? [payload.buffer] : []);
      }),
  };
}

function Popup({ title, wide, close, children, side = false }) {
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
      data-lenis-prevent=""
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="op-dialog-content">
        <header>
          <h2>{title}</h2>
          <button aria-label="关闭弹窗" className="icon" onClick={close}>
            <X />
          </button>
        </header>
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
      <div className="op-tabs">
        {Object.entries(dates).map(([days, label]) => (
          <button aria-pressed={r.span === Number(days)} key={days} onClick={() => change({ span: Number(days) })}>
            {label}
          </button>
        ))}
      </div>
      <div className="op-date">
        <button
          aria-label="上一期"
          disabled={shift(r.end, -r.span) < info.first}
          onClick={() => change({ end: shift(r.end, -r.span) })}
        >
          <ChevronLeft size={16} />
        </button>
        <label>
          截至
          <input
            aria-label="截至日期"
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
          aria-label="下一期"
          disabled={r.end >= info.last}
          onClick={() => change({ end: shift(r.end, r.span) > info.last ? info.last : shift(r.end, r.span) })}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <label className="op-market">
        <Globe size={15} />
        <select
          aria-label="市场"
          value={r.market || ''}
          onChange={(e) => change({ market: e.target.value || null })}
        >
          <option value="">全部市场</option>
          {info.markets.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <ChevronDown size={15} />
      </label>
      {(r.end !== info.latest || r.market !== null) && (
        <button className="op-link" onClick={() => change({ end: info.latest, market: null })}>
          <Undo2 size={14} />
          回到全店
        </button>
      )}
    </fieldset>
  );
}

function Delta({ a, b, quiet = false }) {
  const s = changeText(a, b);
  if (s === null) return <span className="op-quiet">无可比基数</span>;
  return (
    <span className={'op-delta ' + (quiet ? 'neutral' : a > b ? 'up' : a < b ? 'down' : 'neutral')}>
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
  const local = Math.max(max, Math.abs(min));
  const compact = (n) => {
    const q = metric === 'orders' ? n : n / 100;
    return Math.abs(q) >= 1000
      ? (q / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + 'k'
      : q.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  };
  const value = (d) => (d.observed ? textAmount(r, d[metric], metric) : '无记录');
  const n = r.daily.length;

  const every = n > 14 ? 4 : n > 7 ? 2 : 1;
  return (
    <div className="op-chart">
      <div className="op-legend">
        <span>
          <i />
          本期 {when(r)}
        </span>
        <span>
          <i />
          上期 {r.comparisonStart}
          {n > 1 ? ' 至 ' + r.comparisonEnd : ''}
        </span>
        <small>{metric === 'orders' ? '单' : r.currency}</small>
      </div>
      <div className="op-plot" role="group" aria-label="每日数据，本期与上期对比">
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
              aria-label={d.date + ' ' + value(d) + '，上期 ' + value(prev)}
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
                    className={(j ? 'now' : 'last') + (q < 0 ? ' negative' : '') + (t.partial ? ' partial' : '')}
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
                  <span>{d.date} · 本期</span>
                  <b>{value(d)}</b>
                  <span>上期 {value(prev)}</span>
                  {d.partial && <span>部分日</span>}
                  {n > 1 && d.observed && <span>点按查看单日</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Overview({ r, go, ask, info, disabled }) {
  const [metric, set] = useState('net');
  const ref = useRef(null);
  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      gsap.fromTo(
        ref.current.querySelectorAll('.op-kpi b'),
        { y: 3, opacity: 0.78 },
        { y: 0, opacity: 1, duration: 0.24, stagger: 0.025, overwrite: true },
      );
  }, [r]);
  const cov = r.coverage;
  const label = { net: '商品净额', gross: '商品销售额', orders: '销售单数', credit: '冲销额' };
  return (
    <section className="op-panel op-overview" ref={ref}>
      <div className="op-tiles">
        {Object.entries(label).map(([k, name]) => {
          const value = r.current[k],
            before = r.previous[k];
          return (
            <button key={k} className={'op-kpi ' + k} aria-pressed={metric === k} onClick={() => set(k)}>
              <span>{name}</span>
              <b>{cov.observed ? textAmount(r, value, k) : '—'}</b>
              <div>
                {cov.observed && cov.previous ? (
                  <Delta a={value} b={before} quiet={k === 'credit'} />
                ) : (
                  <span>上期不可比</span>
                )}
                <small>较上期</small>
              </div>
            </button>
          );
        })}
      </div>
      <div className="op-chart-head">
        <h3>{label[metric]}走势</h3>
        <button className="op-link" onClick={() => ask('本期和上期的净额差异怎么拆？')} disabled={disabled}>
          <Sparkles size={14} />
          分析变化
        </button>
      </div>
      <Trend {...{ r, metric, go }} />
      <div className="op-coverage">
        <Info size={14} />
        <span>
          {cov.partialDates.length || cov.previousPartialDates.length
            ? '有部分日记录，' + (info.quality.lastTime ? '末笔 ' + info.quality.lastTime + '。' : '请留意截断。')
            : ''}
          本期 {cov.observed}/{cov.span} 天有记录，上期 {cov.previous}/{cov.span} 天。
          {!cov.full || !cov.previousFull ? '缺日不作零销售判断。' : ''}
        </span>
      </div>
    </section>
  );
}
function Bridge({ r }) {
  const { orderEffect: a, ticketEffect: b, creditEffect: c } = r.breakdown;
  if (!r.coverage.observed || !r.coverage.previous)
    return <section className="op-panel op-pad">两期都需要交易记录才能拆解差异。</section>;
  const parts =
    a === null
      ? [
          ['销售额', r.delta.gross],
          ['冲销影响', c],
        ]
      : [
          ['订单量', a],
          ['客单价', b],
          ['冲销影响', c],
        ];
  const total = r.delta.net;
  const max = Math.max(1, ...parts.map(([, v]) => Math.abs(v)));
  return (
    <section className="op-panel op-pad">
      <header className="op-title">
        <h3>净额变化拆解</h3>
        <strong className={total < 0 ? 'op-neg' : 'op-pos'}>{diff(r, total)}</strong>
      </header>
      <div className="op-bridge">
        {parts.map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <strong>{diff(r, v)}</strong>
            <i>
              <b style={{ width: (Math.abs(v) / max) * 100 + '%' }} className={v < 0 ? 'loss' : ''} />
            </i>
          </div>
        ))}
      </div>
      <p className="op-fine">
        客单价 {money(r, r.previous.aov)} → {money(r, r.current.aov)}
        。冲销增加会抵减净额。这是金额拆分，不推断因果。
      </p>
    </section>
  );
}

function Flag({ level: severity }) {
  return <span className={'op-flag ' + severity}>{level[severity] || '关注'}</span>;
}
function Signals({ r, add, exists, drill, all = false }) {
  const [more, expand] = useState(false);
  const shown = more || all ? r.signals : r.signals.slice(0, 4);
  return (
    <section className="op-panel op-pad">
      <header className="op-title">
        <h3>
          经营信号 <small>{r.signals.length}</small>
        </h3>
        {!all && r.signals.length > 4 && (
          <button className="op-link" onClick={() => expand(!more)}>
            {more ? '收起' : '展开全部'}
            <ChevronDown size={14} />
          </button>
        )}
      </header>
      {!shown.length ? (
        <p className="op-fine">当前范围未检测到可复核信号。</p>
      ) : (
        shown.map((s) => (
          <div key={s.id} className="op-signal">
            <div>
              <button className="op-signal-main" onClick={() => drill(s, r)}>
                <Flag level={s.severity} />
                <b>{s.title}</b>
                <ChevronRight size={14} />
              </button>
              <p>{s.detail}</p>
            </div>
            <button
              className={'op-border mini ' + (exists(s, r) ? 'added' : '')}
              onClick={() => add(s, r)}
              disabled={exists(s, r)}
            >
              {exists(s, r) ? (
                <>
                  <Check />
                  已加入
                </>
              ) : (
                <>
                  <Plus />
                  待办
                </>
              )}
            </button>
          </div>
        ))
      )}
    </section>
  );
}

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
      return r.pairs.filter((x) => [x.a.id, x.a.name, x.b.id, x.b.name].join(' ').toUpperCase().includes(needle));
    const field = (x) =>
      metric === 'decline' ? -x.delta.net : metric === 'increase' ? x.delta.net : x.current[metric];
    return (sku ? r.items : r.markets)
      .filter((x) => [x.id, x.name].join(' ').toUpperCase().includes(needle))
      .sort((a, b) => field(b) - field(a));
  }, [r, tab, metric, find]);
  useEffect(() => page(0), [r, tab, metric, find]);
  return (
    <section className="op-panel op-pad op-explore">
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
              {t}
            </button>
          ))}
        </div>
        <button className="op-link" onClick={() => save('商品明细-' + r.end + '.csv', exportSkus(r), 'text/csv')}>
          <Download size={14} />
          商品表
        </button>
      </div>
      <div className="op-tools">
        <label className="op-find">
          <Search size={16} />
          <input
            type="search"
            aria-label="查找明细"
            placeholder={tab === '市场' ? '搜索市场' : '商品名或货号'}
            value={find}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {!pairs && (
          <select aria-label="排序方式" value={metric} onChange={(e) => sort(e.target.value)}>
            {Object.entries({
              net: '净额从高到低',
              orders: '销售单最多',
              credit: '冲销最多',
              units: '售出件数最多',
              increase: '净额增长最多',
              decline: '净额减少最多',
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
            同单至少 {r.pairMinCount} 次，按超出独立购买预期的订单数列前 20 组。提升度大于 1 说明有共购倾向。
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
                  <dt>共同销售</dt>
                  <dd>{count(pair.count)} 单</dd>
                </div>
                <div>
                  <dt>买前者也买后者</dt>
                  <dd>{percent(pair.confidence)}</dd>
                </div>
                <div>
                  <dt>提升度</dt>
                  <dd>{pair.lift.toFixed(2)}×</dd>
                </div>
              </dl>
              <button
                disabled={disabled}
                className="op-link"
                onClick={() => ask(pair.a.id + ' 和 ' + pair.b.id + ' 同单几次？')}
              >
                <Sparkles size={14} />
                查看双向搭配
              </button>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="op-table-wrap" data-lenis-prevent="">
            <table className="op-table">
              <thead>
                <tr>
                  <th>{tab}</th>
                  <th>销售单</th>
                  <th>售出件数</th>
                  <th>冲销额</th>
                  <th>商品净额</th>
                  <th>较上期</th>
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
                              {x.isNew ? ' · 记录内首售' : ''}
                            </small>
                          </>
                        ) : (
                          x.name
                        )}
                      </button>
                    </td>
                    <td>{r.coverage.observed ? count(x.current.orders) : '—'}</td>
                    <td>{r.coverage.observed ? count(x.current.units) : '—'}</td>
                    <td>{r.coverage.observed ? money(r, x.current.credit) : '—'}</td>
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
              共 {count(rows.length)} 项 · 两期有交易的{tab}
            </span>
            <button aria-label="上一页" onClick={() => page(index - 1)} disabled={!index}>
              <ChevronLeft size={16} />
            </button>
            <b>
              {index + 1} / {Math.max(1, Math.ceil(rows.length / 12))}
            </b>
            <button aria-label="下一页" onClick={() => page(index + 1)} disabled={(index + 1) * 12 >= rows.length}>
              <ChevronRight size={16} />
            </button>
          </div>
        </>
      )}
      {!rows.length && <p className="op-empty">没有匹配的记录。可以换个时间窗口或关键词。</p>}
    </section>
  );
}

function TaskList({ tasks, edit, remove, review, create, info }) {
  const [filter, select] = useState('未完成');
  const [custom, set] = useState('');
  const rows = tasks.filter((t) => filter === '全部' || (t.state === 'done') === (filter === '已完成'));
  const finished = tasks.filter((t) => t.state === 'done').length;
  return (
    <section className="op-panel op-pad op-jobs">
      <header className="op-title">
        <h3>
          跟进清单{' '}
          <small>
            {finished} / {tasks.length} 完成
          </small>
        </h3>
        <button
          className="op-link"
          disabled={!tasks.length}
          onClick={() =>
            save(
              '运营待办-' + now() + '.csv',
              csv([
                [
                  '数据源',
                  '截至日',
                  '窗口天数',
                  '市场',
                  '状态',
                  '优先级',
                  '标题',
                  '依据',
                  '建议',
                  '复查日期',
                  '结果',
                  '完成日期',
                ],
                ...tasks.map((t) => [
                  info.label,
                  t.settings.end,
                  t.settings.span,
                  t.settings.market || '全部',
                  stateNames[t.state],
                  level[t.severity],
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
          导出待办
        </button>
      </header>
      <div className="op-row op-transfer">
        <button
          className="op-border mini"
          disabled={finished === tasks.length}
          onClick={() => save('daymark-' + now() + '.md', toDaymark(tasks), 'text/markdown')}
        >
          <CalendarDays />
          导出未完成项
        </button>
        <a
          className="op-link"
          target="_blank"
          rel="noreferrer"
          href="https://steinsgatee.github.io/agent-learning/daymark-agent/"
        >
          在 Daymark 排程 <ArrowUpRight size={13} />
        </a>
      </div>
      <form
        className="op-custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (!custom.trim()) return;
          create({ title: custom.trim(), action: '记录核查结果', severity: 'medium' });
          set('');
        }}
      >
        <input
          value={custom}
          onChange={(e) => set(e.target.value)}
          maxLength={120}
          placeholder="记一件需要跟进的事"
          aria-label="新增待办"
        />
        <button className="op-main" disabled={!custom.trim()}>
          <Plus size={15} />
          添加
        </button>
      </form>
      <div className="op-tabs">
        {['未完成', '已完成', '全部'].map((t) => (
          <button key={t} aria-pressed={t === filter} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </div>
      {rows.map((t) => (
        <article className="op-job" key={t.key}>
          <div className="op-title">
            <span className="op-row">
              <Flag level={t.severity} />
              <small>
                {t.settings.end} · {t.settings.span} 天 · {t.settings.market || '全店'}
              </small>
            </span>
            <button className="icon" aria-label={'移除 ' + t.title} onClick={() => remove(t)}>
              <Trash2 size={15} />
            </button>
          </div>
          <h3>{t.title}</h3>
          <p>{t.detail}</p>
          <div className="op-action-text">{t.action}</div>
          <div className="op-fields">
            <label>
              处理进度
              <select
                value={t.state}
                onChange={(e) =>
                  edit(t, { state: e.target.value, completed: e.target.value === 'done' ? now() : null })
                }
              >
                {Object.entries(stateNames).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              复查日期
              <input type="date" value={t.due} onChange={(e) => edit(t, { due: e.target.value })} />
            </label>
          </div>
          <textarea
            aria-label="核查结果"
            placeholder="记录查到了什么、做了什么、下次看什么"
            value={t.note}
            rows={2}
            maxLength={1000}
            onChange={(e) => edit(t, { note: e.target.value })}
          />
          <div className="op-title">
            <button className="op-link" onClick={() => review(t)}>
              <History size={14} />
              回看原区间
            </button>
            {t.state === 'done' ? (
              <span className="op-pos">完成于 {t.completed}</span>
            ) : (
              <button className="op-border mini" onClick={() => edit(t, { state: 'done', completed: now() })}>
                <Check />
                完成核查
              </button>
            )}
          </div>
        </article>
      ))}
      {!rows.length && (
        <div className="op-empty">
          <ClipboardCheck />
          暂无{filter === '全部' ? '' : filter}待办
          <br />
          从经营信号或助手建议中加入，也可以手动记录。
        </div>
      )}
      <p className="op-fine">
        {info.saved || info.public
          ? '清单存在当前浏览器，按数据源分开。请勿填入买家信息。'
          : '当前清单随页面关闭而清除，可导出留存。'}
        复查日期按本机日历填写，不会自动下单或发消息。
      </p>
    </section>
  );
}

function ItemView({ item, r, ask, create, exists }) {
  const [which, filter] = useState('全部'),
    [limit, set] = useState(25);
  const records = item.entries.filter((x) => which === '全部' || x.amount < 0 === (which === '冲销'));
  const task = {
    sku: item.id,
    title: '复核 ' + item.id + ' · ' + item.name,
    detail: '净额 ' + money(r, item.current.net) + '，冲销 ' + money(r, item.current.credit),
    action: '核对单据与商品结构，记录处理结果。',
    severity: 'medium',
  };
  return (
    <div className="op-sheet">
      <div className="op-meta">
        {item.id} · {r.market || '全部市场'} · {when(r)}
      </div>
      <h2>{item.name}</h2>
      <div className="op-statline">
        {[
          ['商品净额', r.coverage.observed ? money(r, item.current.net) : '—'],
          ['销售单', r.coverage.observed ? count(item.current.orders) : '—'],
          ['冲销额', r.coverage.observed ? money(r, item.current.credit) : '—'],
          ['较上期', r.coverage.observed && r.coverage.previous ? diff(r, item.delta.net) : '—'],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="op-row">
        <button className="op-border" onClick={() => ask('分析 SKU ' + item.id, r)}>
          <Sparkles />
          追问商品
        </button>
        <button className="op-border" onClick={() => create(task, r)} disabled={exists(task, r)}>
          {exists(task, r) ? (
            '已在待办'
          ) : (
            <>
              <Plus />
              加入待办
            </>
          )}
        </button>
      </div>
      <h3>重点市场</h3>
      {item.markets.slice(0, 4).map((m) => (
        <div className="op-kv" key={m.name}>
          <span>{m.name}</span>
          <b>{money(r, m.current.net)}</b>
        </div>
      ))}
      {item.pairs.length > 0 && (
        <>
          <h3>常见共购</h3>
          {item.pairs.slice(0, 3).map((pair) => (
            <button
              key={pair.b.id}
              className="op-kv"
              onClick={() => ask(item.id + ' 和 ' + pair.b.id + ' 同单几次？', r)}
            >
              <span>
                {pair.b.id} · {pair.b.name}
              </span>
              <b>
                {pair.count} 单 <ChevronRight size={15} />
              </b>
            </button>
          ))}
        </>
      )}
      <div className="op-title">
        <h3>成交与冲销记录</h3>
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
              {k}
            </button>
          ))}
        </div>
      </div>
      <p className="op-fine">共 {count(records.length)} 行。单据用日内编号表示，非原始单号。</p>
      <div className="op-table-wrap">
        <table className="op-table">
          <thead>
            <tr>
              <th>日期</th>
              <th>日内单据</th>
              <th>市场</th>
              <th>件数</th>
              <th>金额</th>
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
          显示更多
        </button>
      )}
    </div>
  );
}

const topQuestions = ['为什么和上期不同？', '哪些商品适合一起卖？', '本期最该跟进哪些事？'];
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
  const chips = expanded ? last?.suggestions || topQuestions : topQuestions;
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
        <span className="op-orb">
          <Sparkles size={19} />
        </span>
        <div>
          <h2>经营助手</h2>
          <small title={info.model || '按交易明细调用本地工具'}>
            <i />
            {info.model ? info.model.split('-').slice(0, 2).join('-') : '浏览器本地分析'}
          </small>
        </div>
        <button aria-label="查看对话记录" className="icon" onClick={openLog}>
          <History size={18} />
        </button>
        {close && (
          <button className="icon" aria-label="关闭助手" onClick={close}>
            <X />
          </button>
        )}
      </header>
      <div ref={ref} className="op-messages" role="log" data-lenis-prevent="">
        {!results.length && !busy && <p>从本期简报、商品或冲销记录开始。</p>}
        {results.map((a, i) => (
          <div key={i} className="op-msg">
            {!a.auto && <p className="op-query">{a.question}</p>}
            <div className="op-meta">
              {a.settings.end} · {a.settings.span} 天 · {a.settings.market || '全部市场'}
            </div>
            <h3>{a.title.split(' · 全部市场 · ')[0].split(' · ' + a.settings.market + ' · ')[0]}</h3>
            <p>{a.summary}</p>
            {a.lines.map((l, j) =>
              l.id || l.date || l.market || l.signalId ? (
                <button key={j} className="op-line" onClick={() => drill({ ...l, sku: l.id }, a.settings)}>
                  {l.text}
                  <ChevronRight size={14} />
                </button>
              ) : (
                <div className="op-line" key={j}>
                  {l.text}
                </div>
              ),
            )}
            {a.note && <p className="op-hint">{a.note}</p>}
            {a.tasks?.length > 0 && (
              <div className="op-do">
                {a.tasks.map((task, j) => (
                  <button key={j} onClick={() => add(task, a.settings)} disabled={exists(task, a.settings)}>
                    {exists(task, a.settings) ? <Check size={14} /> : <Plus size={14} />}
                    <span>
                      {exists(task, a.settings) ? '已加入' : '待办'} · {task.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {a.trace?.length > 0 && (
              <details className="op-trace">
                <summary>
                  <Activity size={14} />
                  {a.trace.length} 步核查 · {Math.ceil(a.trace.at(-1).start_ms + a.trace.at(-1).duration_ms)} ms{' '}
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
                  导出 Trace Lens 记录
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
              核对交易记录…
            </span>
          </div>
        )}
      </div>
      <div className="op-send">
        <div className="op-title">
          <span>继续分析</span>
          <button className="op-link" onClick={() => toggle(!expanded)}>
            <RefreshCw size={12} />
            换一组
          </button>
        </div>
        {chips.slice(0, 3).map((s, i) => (
          <button
            key={i}
            className="op-prompt"
            onClick={() => {
              ask(s);
              toggle(true);
            }}
            disabled={!!busy}
          >
            {s}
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
            placeholder="问销售、冲销、货号或市场…"
            aria-label="向经营助手提问"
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
              日期相对当前选区
            </small>
            <button className="op-main" disabled={!!busy || !text.trim()} aria-label="发送问题">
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
    [label, setLabel] = useState('我的店铺'),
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
      if (f.size > 48 * 1024 * 1024) throw Error('每个文件最多 48 MB，请按完整交易日分批处理。');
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
        <span className="op-meta">1 选择文件　 / 　2 对应字段　 / 　3 核对入账</span>
        <button className="op-link" onClick={() => save('流水模板.csv', '\uFEFF' + sampleCsv, 'text/csv')}>
          <Download size={14} />
          模板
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
          <strong>{loading ? '读取文件中…' : '选择或拖入订单明细'}</strong>
          <span>CSV / TSV / XLSX · 每个文件最多 48 MB</span>
        </button>
      ) : (
        <div className="op-file">
          <FileSpreadsheet size={18} />
          <b>{file}</b>
          <button className="op-link" onClick={() => picker.current.click()} disabled={loading}>
            重选文件
          </button>
        </div>
      )}
      {!spec && (
        <div className="op-explain">
          <h3>需要什么样的数据？</h3>
          <p>
            每行是一笔商品销售或冲销，包含日期、单据号、货号、件数，以及行金额或单价。多商品订单要填每行实际金额，不能在每行重复整单金额。
          </p>
          <p>
            退款请作为独立的冲销行，日期填写实际冲销日期。使用负金额、负件数或明确的「冲销」类型。取消未支付的订单应跳过。
          </p>
          <p>
            请先移除姓名、手机和地址。工作台按日期重编号单据，只保留商品、金额、件数和市场等分析字段。
            {localhost ? '可以明确选择在本机记住。' : '公开网页仅在本页处理，刷新即清除导入表。'}
          </p>
        </div>
      )}
      {spec && !stage && (
        <>
          <div className="op-fields">
            <label>
              工作表
              <select
                value={spec.index}
                onChange={(e) => attempt(async () => setSpec(await call('sheet', { index: +e.target.value })))}
              >
                {spec.sheets.map((s, i) => (
                  <option key={i} value={i}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label>
              金额币种
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <h3>对应字段</h3>
          <p>表头在第 {spec.offset + 1} 行。金额与单价同时存在时，优先使用行金额。</p>
          <div className="op-fields">
            {Object.entries(fieldLabels).map(([field, caption]) => (
              <label key={field}>
                {caption}
                {['date', 'invoice', 'sku', 'qty'].includes(field) && ' *'}
                <select
                  value={spec.mapping[field]}
                  onChange={(e) => setSpec({ ...spec, mapping: { ...spec.mapping, [field]: +e.target.value } })}
                >
                  <option value={-1}>未选择</option>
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
            末日只包含部分时段
          </label>
          <button className="op-main" disabled={loading} onClick={() => attempt(inspect)}>
            核对数据 <ArrowRight size={16} />
          </button>
        </>
      )}
      {stage && (
        <>
          <div className="op-statline">
            {[
              ['有效行', count(stage.stats.rows)],
              ['销售单', count(stage.stats.orders)],
              ['冲销额', formatMoney(stage.stats.credit, currency)],
              ['净额', formatMoney(stage.stats.net, currency)],
            ].map(([key, val]) => (
              <div key={key}>
                <span>{key}</span>
                <b>{val}</b>
              </div>
            ))}
          </div>
          <p>
            {inspected.firstDate ? inspected.firstDate + ' 至 ' + inspected.lastDate + ' · ' : ''}共{' '}
            {stage.stats.days} 个有记录日，{stage.stats.products} 款商品。跳过未成交或零金额{' '}
            {inspected.excluded.skipped} 行，格式问题 {rejected} 行。
          </p>
          {inspected.repeat > 0 && (
            <p className="op-warn">
              {inspected.repeat} 条与同日同单商品行相同，可能是分行记录，已全部保留。请核对后再使用。
            </p>
          )}
          {stage.examples.length > 0 && (
            <div className="op-table-wrap">
              <table className="op-table">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>货号</th>
                    <th>商品</th>
                    <th>市场</th>
                    <th>件数</th>
                    <th>行金额</th>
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
                  第 {e.row} 行 · {e.reason}
                </div>
              ))}
              <label className="op-check">
                <input type="checkbox" checked={skip} onChange={(e) => omit(e.target.checked)} />
                跳过全部 {rejected} 条无效行，仅新建账本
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
              更新「{info.label}」，保留表中未覆盖的日期
            </label>
          )}
          {!merge && (
            <label className="op-field">
              账本名称
              <input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
            </label>
          )}
          {merge && emptyOverlap.length > 0 && (
            <div className="op-warn">
              以下日期仅含未成交、取消或零金额记录，旧账本有对应明细。请确认是整日导出再移除。
              <br />
              {emptyOverlap.join('、')}
              <label className="op-check">
                <input
                  type="radio"
                  name="empty-policy"
                  checked={emptyPolicy === 'keep'}
                  onChange={() => chooseEmpty('keep')}
                />
                只补充有效交易日，保留这些日期的旧记录
              </label>
              <label className="op-check">
                <input
                  type="radio"
                  name="empty-policy"
                  checked={emptyPolicy === 'clear'}
                  onChange={() => chooseEmpty('clear')}
                />
                已确认这几天全部取消，移除这些日期的旧明细
              </label>
            </div>
          )}
          {merge && stage.partialOverlap.length > 0 && (
            <p className="op-warn">
              部分日 {stage.partialOverlap.join('、')}{' '}
              将替代原完整记录，未覆盖的时段会丢失。建议补齐当天文件再导入。
            </p>
          )}
          {caution && (
            <label className="op-check">
              <input type="checkbox" checked={confirm} onChange={(e) => ok(e.target.checked)} />
              {merge
                ? '完整替换 ' +
                  overlap +
                  ' 个重叠日（' +
                  stage.overlap.slice(0, 4).join('、') +
                  (overlap > 4 ? ' 等' : '') +
                  '），不累加旧记录'
                : '另建账本替换当前数据，开始新的跟进清单'}
              。本次会话内可撤回上一次导入。
            </label>
          )}
          {localhost && (
            <label className="op-check">
              <input type="checkbox" checked={remember} onChange={(e) => keep(e.target.checked)} />
              记住这份去标识明细及待办，保存在此浏览器的本机站点
            </label>
          )}
          {info.saved && !remember && <p className="op-warn">确认后会移除原先记住的账本，只在本次页面使用。</p>}
          <div className="op-row">
            <button
              className="op-border"
              disabled={loading}
              onClick={() => {
                review(null);
                errorSet('');
              }}
            >
              返回调整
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
              {merge ? '确认更新' : '切换到本机报表'}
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
            {info.first} 至 {info.last} · {info.currency}
          </div>
        </div>
      </div>
      <div className="op-statline">
        {[
          ['有效行', count(info.quality.keptRows)],
          ['商品数', count(info.count)],
          ['市场', info.markets.length],
          ['有记录日', info.days],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <h3>指标口径</h3>
      <p>
        商品净额 = 销售额 −
        冲销额。按发生日入账，订单按日内单据去重。冲销可能对应其他时期的销售，冲销占比不是订单退货率。客单价取销售额除以销售单数。
      </p>
      {info.public ? (
        <>
          <h3>英国礼品零售商 · 真实历史回放</h3>
          <p>
            原始 541,909 行。筛除 {count(info.quality.excludedRows)}{' '}
            条费用、调账、零价等记录，移除客户与原始单号。末日只到 {info.quality.lastTime}，默认截至 {info.latest}
            。没有库存、成本或广告消耗，因此不推算实际利润。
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
            查看清洗口径与原始数据核对 <ArrowUpRight size={14} />
          </a>
        </>
      ) : (
        <p>
          {info.saved
            ? '此账本及清单已保存在当前浏览器的本机站点。'
            : '仅本次会话持有数据。关闭或刷新后需要重新导入。'}
        </p>
      )}
      <div className="op-source-actions">
        <button className="op-main" onClick={() => open('import')}>
          <Upload size={16} />
          导入 CSV / Excel
        </button>
        {info.canUndo && (
          <button className="op-border" onClick={async () => accept(await call('undo'))}>
            <Undo2 />
            撤回上次导入
          </button>
        )}
        {!info.public && (
          <button className="op-border" onClick={() => set(!sure)}>
            <RotateCcw />
            切回公开样例
          </button>
        )}
      </div>
      {sure && (
        <div className="op-warn">
          这将移除当前导入数据和对应清单，重新打开 UCI 历史数据。
          <button className="op-border" onClick={async () => accept(await call('public'))}>
            确认移除并切换
          </button>
        </div>
      )}
    </div>
  );
}

function ExportMenu({ info, r, tasks, close }) {
  const period = when(r) + ' · ' + (r.market || '全部市场');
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
      {[
        [
          'Crew Lab 审校包 · JSON',
          FileJson,
          () =>
            save(
              '经营审校-' + r.end + '.json',
              JSON.stringify(toCrew(r, info.label, selected), null, 2),
              'application/json',
            ),
        ],
        ['经营简报 · Markdown', FileText, () => save('经营简报-' + r.end + '.md', content, 'text/markdown')],
        [
          '每日成交与冲销 · CSV',
          CalendarDays,
          () => save('每日成交-' + r.end + '.csv', exportDays(r), 'text/csv'),
        ],
        [
          '全量商品表现 · CSV',
          FileSpreadsheet,
          () => save('商品明细-' + r.end + '.csv', exportSkus(r), 'text/csv'),
        ],
        [
          '当前汇总 · JSON',
          FileJson,
          () =>
            save(
              '汇总-' + r.end + '.json',
              JSON.stringify({ source: info.label, ...r, tasks: selected }),
              'application/json',
            ),
        ],
      ].map(([name, Icon, fn]) => (
        <button key={name} className="choice" onClick={fn}>
          <Icon />
          {name}
          <Download />
        </button>
      ))}
      <button
        className="choice"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            set('已复制当前简报。');
          } catch {
            set('复制未完成，可直接下载简报。');
          }
        }}
      >
        <Copy />
        复制简报
        <ChevronRight />
      </button>
      <p className="op-fine">
        在{' '}
        <a target="_blank" rel="noreferrer" href="https://steinsgatee.github.io/agent-learning/crew-lab/">
          Crew Lab ↗
        </a>{' '}
        点「打开工作包」，选择审校包。只包含汇总、复核信号和行动建议，不包含原单或跟进笔记。
      </p>
      <p className="op-fine" aria-live="polite">
        {feedback || '简报含同一区间的跟进记录。CSV 表格以账户币种计，JSON 金额为整数分。'}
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
            重新加载公开数据
          </button>
        </>
      ) : (
        <p>
          <LoaderCircle className="op-spin" size={16} />
          准备交易账本…
        </p>
      )}
    </main>
  );
}

function ScopeLink({ s, r, add, exists, go, drill, ask }) {
  return (
    <div className="op-sheet">
      <div className="op-meta">
        {r.end} · {r.span} 天 · {r.market || '全部市场'}
      </div>
      <h2>{s.title}</h2>
      <p>{s.detail}</p>
      <div className="op-action-text">{s.action}</div>
      <div className="op-source-actions">
        {s.sku && (
          <button className="op-border" onClick={() => drill({ sku: s.sku }, r)}>
            <Box />
            查看商品
          </button>
        )}
        {s.market && (
          <button className="op-border" onClick={() => go({ ...scope(r), market: s.market })}>
            查看市场
          </button>
        )}
        {s.date && (
          <button className="op-border" onClick={() => go({ ...scope(r), end: s.date, span: 1 })}>
            切至 {s.date}
          </button>
        )}
        <button className="op-main" disabled={exists(s, r)} onClick={() => add(s, r)}>
          {exists(s, r) ? '已在待办' : '加入待办'}
        </button>
        <button
          className="op-border"
          onClick={() =>
            ask(
              s.sku
                ? '分析 SKU ' + s.sku
                : s.date
                  ? s.date + ' 的经营简报'
                  : s.market
                    ? s.market + ' 市场净额变化'
                    : '本期和上期的差异',
              r,
            )
          }
        >
          <Sparkles />
          继续核查
        </button>
      </div>
    </div>
  );
}
const sections = [
  ['desk', '经营台', LineChart],
  ['items', '商品与市场', Boxes],
  ['tasks', '待办', ClipboardCheck],
];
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
  const [small, compact] = useState(window.innerWidth <= 990);
  const [signal, showSignal] = useState(null),
    [removing, confirmRemove] = useState();
  const status = useRef(false);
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
        notify('浏览器保存失败，可先导出待办。');
      }
    }
  }
  function add(s, range = r) {
    const next = addAction(tasks, s, scope(range), now());
    if (next === tasks) {
      notify('已在待办清单。');
      return;
    }
    storeTasks(next);
    notify('已加入待办，打开「待办」可记录进度。');
  }
  const exists = (s, range = r) => tasks.some((t) => t.key === taskIdentity(s, range));
  async function request(text, settings, focus, auto = false) {
    if (status.current) return;
    status.current = true;
    pending(auto ? true : text);
    try {
      const { result, report: fresh } = await call('ask', { question: text, settings, focus });
      if (fresh) report(fresh);
      turns((rows) => [...rows, { ...result, question: text, auto }].slice(-30));
    } catch (error) {
      turns((rows) => [
        ...rows,
        { question: text, auto, title: '分析未完成', settings, lines: [], summary: error.message },
      ]);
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
      if (info && !info.public && (!next.saved || next.id !== info.id)) localStorage.removeItem(localKey(info.id));
      if (next.saved) localStorage.setItem(localKey(next.id), JSON.stringify(updated));
    } catch {
      notify('清单目前只保留在本次会话。');
    }
    setInfo(next);
    report(nextReport);
    turns([]);
    open(null);
    talk(false);
    setTasks(updated);
    setSection('desk');
    request('生成经营简报', scope(nextReport), null, true);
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
      compact(window.innerWidth <= 990);
      if (window.innerWidth > 990) talk(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => notify(''), 3700);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (small || !info || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const scroll = new Lenis({ autoRaf: true, lerp: 0.24 });
    if (modal) scroll.stop();
    return () => scroll.destroy();
  }, [small, !!info, modal]);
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
    await request('生成经营简报', scope(next), null, true);
  }
  function ask(text, range = r) {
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
    request(text.trim(), scope(range), context);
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
      <Icon size={17} />
      {name}
      {id === 'tasks' && remaining > 0 && <em>{remaining}</em>}
    </button>
  ));
  return (
    <div className="ops">
      <a className="skip" href="#opmain">
        跳至经营内容
      </a>
      <header className="op-header">
        <div className="op-wrap">
          <a href="./" className="logo">
            <img src="./mark.svg" width="34" height="34" alt="" />
            Shelf Pilot
          </a>
          <nav>
            {nav}
            <a href="?mode=lab" target="_blank" rel="noreferrer">
              <FlaskConical size={16} />
              投放实验
              <ArrowUpRight size={12} />
            </a>
          </nav>
          <div className="op-header-right">
            {small && (
              <button className="op-main" onClick={() => talk(true)}>
                <Sparkles size={15} />
                助手
              </button>
            )}
            <button
              className="op-icon"
              aria-label="数据来源与口径"
              title="数据来源与口径"
              onClick={() => open('source')}
            >
              <Database size={18} />
            </button>
            <a className="op-gh" href={repo} target="_blank" rel="noreferrer">
              <GitBranch size={15} />
              GitHub
              <ArrowUpRight size={13} />
            </a>
          </div>
        </div>
      </header>
      <main className="op-wrap op-columns" id="opmain">
        <div className="op-primary">
          <div className="op-intro">
            <div>
              <button className="op-id" onClick={() => open('source')}>
                <Store size={15} />
                <span>{info.label}</span>
                <small>{info.public ? '真实历史回放' : info.saved ? '已存本机' : '仅本次'}</small>
                <ChevronDown size={14} />
              </button>
              <h1>{section === 'desk' ? '经营概览' : section === 'items' ? '商品与市场' : '待办与复盘'}</h1>
            </div>
            <div className="op-row">
              <button className="op-border" disabled={!!busy} onClick={() => open('import')}>
                <Upload />
                导入报表
              </button>
              <button className="op-main" disabled={!!busy} onClick={() => open('export')}>
                <ArrowDownToLine size={15} />
                导出简报
              </button>
            </div>
          </div>
          {section !== 'tasks' && <Scope {...{ r, info, go, pending: !!busy }} />}
          {section === 'desk' && (
            <>
              <Overview {...{ r, info, go, ask, disabled: !!busy }} />
              <Signals {...{ r, add, exists, drill }} />
              <Bridge r={r} />
            </>
          )}
          {section === 'items' && <Explorer {...{ r, ask, drill, disabled: !!busy }} />}
          {section === 'tasks' && (
            <TaskList
              {...{
                info,
                tasks,
                create: add,
                review: (t) => go(t.settings, true),
                edit: (t, change) => storeTasks(tasks.map((x) => (x.key === t.key ? { ...x, ...change } : x))),
                remove: (t) => {
                  confirmRemove(t);
                  open('remove');
                },
              }}
            />
          )}
          <div className="op-bottom">
            {info.public ? (
              <span>
                Chen, D. (2015) ·{' '}
                <a href={about} target="_blank" rel="noreferrer">
                  UCI Online Retail
                </a>{' '}
                ·{' '}
                <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
                  CC BY 4.0
                </a>{' '}
                · 已筛选并去标识
              </span>
            ) : (
              <span>仅本机处理 · {info.currency}</span>
            )}
            <button className="op-link" onClick={() => open('source')}>
              数据口径 <Info size={13} />
            </button>
            <a href="?mode=lab" target="_blank" rel="noreferrer">
              模拟投放实验 ↗
            </a>
          </div>
        </div>
        {!small && assistant}
      </main>
      {small && <nav className="op-bottom-nav">{nav}</nav>}
      {small && chat && (
        <Popup side title="助手" close={() => talk(false)}>
          {assistant}
        </Popup>
      )}
      {modal === 'import' && (
        <Popup title="导入商品流水" wide close={close}>
          <Importer {...{ info, call, accept, close }} />
        </Popup>
      )}
      {modal === 'source' && (
        <Popup title="账本与数据来源" close={close}>
          <Source {...{ info, call, accept, open }} />
        </Popup>
      )}
      {modal === 'export' && (
        <Popup title="导出经营简报" close={close}>
          <ExportMenu {...{ info, r, tasks, close }} />
        </Popup>
      )}
      {modal === 'product' && (
        <Popup title="商品明细" wide close={close}>
          <ItemView {...detail} {...{ ask, create: add, exists }} />
        </Popup>
      )}
      {modal === 'signal' && (
        <Popup title="信号与依据" close={close}>
          <ScopeLink {...signal} {...{ ask, add, exists, drill, go: (s) => go(s, true) }} />
        </Popup>
      )}
      {modal === 'remove' && (
        <Popup title="移除这项待办？" close={close}>
          <div className="op-sheet">
            <p>{removing.title}</p>
            <div className="op-row">
              <button className="op-border" onClick={close}>
                保留
              </button>
              <button
                className="op-main"
                onClick={() => {
                  storeTasks(tasks.filter((t) => t.key !== removing.key));
                  close();
                }}
              >
                确认移除
              </button>
            </div>
          </div>
        </Popup>
      )}
      {modal === 'log' && (
        <Popup title="最近对话" close={close}>
          <div className="op-sheet">
            <p>仅保留本次会话最近 30 条回答。可以切回当时的日期与市场。</p>
            {[...results].reverse().map((a, i) => (
              <details key={i} className="op-logline">
                <summary>
                  {a.auto ? a.title : a.question}
                  <small>
                    {a.settings.end} · {a.settings.span} 天
                  </small>
                </summary>
                <p>{a.summary}</p>
                <button className="op-link" disabled={!!busy} onClick={() => go(a.settings, true)}>
                  回到该期间 <ArrowRight size={14} />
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
