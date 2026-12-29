import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Desk } from './desk.jsx';
import { createRoot } from 'react-dom/client';
import { gsap } from 'gsap';
import Lenis from 'lenis';
import {
  Activity,
  ArrowDownToLine,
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
  FlaskConical,
  FileJson2,
  FileSpreadsheet,
  History,
  Info,
  Menu,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Upload,
  WandSparkles,
  X,
  ChartNoAxesCombined,
  GitBranch,
  ExternalLink,
  LoaderCircle,
} from 'lucide-react';
import { shop as fixture } from './shop.mjs';
import { plan, frontier, validateShop } from './planner.mjs';
import { audit, asCsv, opportunity, qty, yuan } from './tools.mjs';
import { shortcuts } from './agent.mjs';
import { labels } from './language.mjs';

const local = document.querySelector('[name=pilot-engine]').content === 'gguf';
const repository = 'https://github.com/SteinsGatee/shelf-pilot';
const initial = { budget: 1200, reserve: 0, risk: 0 };
const riskLabels = ['按日均值', '稳健 · 1 SE', '保守 · 2 SE'];
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
const cn = (...args) => args.filter(Boolean).join(' ');
const compact = (n) => yuan(n, 0);
const pct = (n) => qty(n * 100) + '%';
const download = (name, data, type = 'application/json') => {
  const body = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const duration = (ms) => (ms < 1 ? '<1 ms' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s');
const traceTime = (r) => r.trace.at(-1).start_ms + r.trace.at(-1).duration_ms;
const useSmall = () => {
  const match = useMemo(() => window.matchMedia('(max-width: 940px)'), []);
  const [small, setSmall] = useState(match.matches);
  useEffect(() => {
    const change = () => setSmall(match.matches);
    match.addEventListener('change', change);
    return () => match.removeEventListener('change', change);
  }, [match]);
  return small;
};

function run(payload) {
  if (local)
    return fetch('./run', {
      method: 'POST',
      body: JSON.stringify(payload),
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
      reject(Error('分析线程无法加载，请从部署网址或本地服务器打开。'));
    };
    worker.postMessage(payload);
  });
}

function Product({ item, example }) {
  return (
    <span className="product">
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

function Modal({ title, close, children, wide = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      d.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      data-lenis-prevent=""
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function BudgetGraph({ store, p, onSelect, busy }) {
  const [cursor, move] = useState(null);
  const [plateau, showPlateau] = useState(false);
  const maxPossible = store.reduce((s, r) => s + r.arms.at(-1).spend, 0);
  const max = Math.max(
    1,
    p.budget,
    Math.min(maxPossible, 50000, Math.max(500, Math.ceil((p.budget * 1.6) / 100) * 100)),
  );
  const future = () =>
    line.find((t) => t.spend > p.budget)?.spend ??
    (max < Math.min(maxPossible, 50000)
      ? frontier(store, { ...p, budget: Math.min(maxPossible, 50000) }).find((t) => t.spend > p.budget)?.spend
      : undefined);
  const line = useMemo(() => frontier(store, { ...p, budget: max }), [store, max, p.risk, p.reserve]);
  const width = 360,
    end = line.at(-1),
    height = 95;
  const span = end.profit - line[0].profit;
  const x = (b) => (b / max) * width;
  const y = (profit) => (span === 0 ? 50 : height - ((profit - line[0].profit) / span) * 85);
  const image =
    'M0 ' +
    y(line[0].profit) +
    ' ' +
    line
      .slice(1)
      .map((t) => 'H' + x(t.spend) + ' V' + y(t.profit))
      .join(' ') +
    ' H' +
    width;
  const selected = cursor ?? p.budget;
  const value = line.findLast((t) => t.spend <= selected) ?? line[0];
  const dot = { left: (x(selected) / width) * 100 + '%', top: (y(value.profit) / 110) * 100 + '%' };
  function locate(e) {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(max, Math.round(((e.clientX - box.left) / box.width) * max)));
  }
  return (
    <div className="graph">
      <div className="graph-caption">
        <span>
          <i />
          预算与贡献利润
        </span>
        <span role="status">
          {plateau
            ? '当前已达测算上限'
            : cursor === null
              ? '试选预算 ↗'
              : compact(selected) + '  →  ' + yuan(value.profit)}
        </span>
      </div>
      <button
        className="plot"
        disabled={busy}
        aria-label="尝试下一个能提升利润的预算"
        onPointerMove={(e) => {
          showPlateau(false);
          move(locate(e));
        }}
        onPointerLeave={() => move(null)}
        onBlur={() => showPlateau(false)}
        onClick={(e) => {
          const b = e.detail ? locate(e) : future();
          move(null);
          if (b == null) {
            showPlateau(true);
            return;
          }
          showPlateau(false);
          onSelect(b);
        }}
      >
        <svg viewBox="0 0 360 110" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="chartFill" x2="0" y2="1">
              <stop stopColor="#b5e99d" stopOpacity=".35" />
              <stop offset="1" stopColor="#b5e99d" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[10, 39, 68, 97].map((k) => (
            <path key={k} d={'M0 ' + k + 'H360'} stroke="#ffffff29" strokeDasharray="3 4" />
          ))}
          <path d={image + ' V110H0Z'} fill="url(#chartFill)" />
          <path
            d={image}
            fill="none"
            stroke="#c6f6ad"
            vectorEffect="non-scaling-stroke"
            strokeWidth="2.25"
            strokeLinejoin="round"
          />
          <path d={'M' + x(selected) + ' 0 V110'} stroke="#efffe4" strokeDasharray="4 4" opacity=".8" />
        </svg>
        <span className="focus-dot" style={dot} />
      </button>
      <div className="axis">
        <span>¥0</span>
        <span>{compact(Math.round(max / 2))}</span>
        <span>{compact(max)}</span>
      </div>
    </div>
  );
}

// A restrained, pointer-local glow inspired by the React Bits Spotlight Card pattern.
function Summary({ p, store, onSelect, busy }) {
  const panel = useRef(null);
  const count = p.rows.filter((r) => r.spend > 0).length;
  useEffect(() => {
    if (!reduce.matches)
      gsap.fromTo(
        panel.current.querySelectorAll('.metric-value'),
        { y: 5, opacity: 0.68 },
        { y: 0, opacity: 1, duration: 0.32, stagger: 0.035, overwrite: true },
      );
  }, [p]);
  const parts = yuan(p.profit).split('.');
  return (
    <section
      className="hero"
      ref={panel}
      aria-label="利润试算结果"
      onPointerMove={(e) => {
        if (reduce.matches || e.pointerType === 'touch') return;
        const node = panel.current,
          box = node.getBoundingClientRect();
        node.style.setProperty('--glowX', e.clientX - box.left + 'px');
        node.style.setProperty('--glowY', e.clientY - box.top + 'px');
      }}
    >
      <div className="hero-head">
        <div className="primary-number">
          <div className="hero-title">
            预计贡献利润 <span> / 天</span>
          </div>
          <strong className="metric-value">
            {parts[0]}
            <small>.{parts[1]}</small>
          </strong>
          <div className="increase">
            <span>
              <ArrowUpRight size={15} />
              {yuan(p.lift)}
            </span>{' '}
            较零投放
          </div>
        </div>
        <BudgetGraph {...{ p, store, onSelect, busy }} />
      </div>
      <div className="metrics">
        {[
          ['广告支出', compact(p.spend), p.remaining ? '余 ' + compact(p.remaining) : ''],
          ['预计支付单量', qty(p.orders), '单'],
          ['获投商品', count, '/ ' + p.rows.length + ' 款'],
        ].map(([label, n, unit]) => (
          <div key={label}>
            <span>{label}</span>
            <strong className="metric-value">
              {n}
              <small>{unit}</small>
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function Inputs({ p, update, busy }) {
  const [budget, setBudget] = useState(String(p.budget)),
    [reserve, setReserve] = useState(String(p.reserve)),
    [risk, setRisk] = useState(p.risk);
  useEffect(() => {
    setBudget(String(p.budget));
    setReserve(String(p.reserve));
    setRisk(p.risk);
  }, [p]);
  const changed = Number(budget) !== p.budget || Number(reserve) !== p.reserve || risk !== p.risk;
  return (
    <form
      className="inputs"
      onSubmit={(e) => {
        e.preventDefault();
        update({ budget: Number(budget), reserve: Number(reserve), risk });
      }}
    >
      <label>
        <span>单日预算</span>
        <div>
          <i>¥</i>
          <input
            required
            type="number"
            min={0}
            max={50000}
            step={1}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        </div>
      </label>
      <label>
        <span>每款预留</span>
        <div>
          <input
            required
            type="number"
            min={0}
            max={100000}
            step={1}
            value={reserve}
            onChange={(e) => setReserve(e.target.value)}
          />
          <i>件</i>
        </div>
      </label>
      <label className="risk">
        <span>需求口径</span>
        <div>
          <select value={risk} onChange={(e) => setRisk(Number(e.target.value))}>
            {riskLabels.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
            {!Number.isInteger(risk) && <option value={risk}>稳健 · {risk} SE</option>}
          </select>
          <ChevronDown size={14} />
        </div>
      </label>
      <button disabled={busy} className={'action ' + (changed ? 'apply' : '')}>
        <RefreshCw size={15} />
        {changed ? '更新方案' : '重新计算'}
      </button>
    </form>
  );
}

function Allocation({ p, store, example, show }) {
  const [filter, setFilter] = useState('全部');
  const [search, setSearch] = useState('');
  const flags = useMemo(() => audit(store, p), [store, p]);
  const counts = {
    全部: p.rows.length,
    获投: p.rows.filter((r) => r.spend).length,
    需复核: new Set(flags.map((f) => f.id)).size,
  };
  const rows = p.rows
    .filter((row) => {
      if (filter === '获投' && !row.spend) return false;
      if (filter === '需复核' && !flags.some((f) => f.id === row.id)) return false;
      return (row.name + ' ' + row.id + ' ' + row.category).toLowerCase().includes(search.trim().toLowerCase());
    })
    .sort((a, b) => b.spend - a.spend);
  return (
    <section className="board">
      <div className="board-head">
        <h2>商品分配</h2>
        <div className="segments">
          {Object.entries(counts).map(([name, n]) => (
            <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>
              {name} <small>{n}</small>
            </button>
          ))}
        </div>
        <label className="search" aria-label="搜索商品">
          <Search size={16} />
          <input
            type="search"
            placeholder="商品或货号"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="scroll">
        <table className="allocation">
          <thead>
            <tr>
              <th>商品</th>
              <th>建议投放</th>
              <th className="available">可售</th>
              <th>预计单量</th>
              <th>利润增量</th>
              <th aria-label="明细" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const flag = flags.find((f) => f.id === r.id);
              return (
                <tr key={r.id} onClick={() => show(r.id)}>
                  <td>
                    <button className="inspect" aria-label={'查看' + r.name + '的明细'}>
                      <Product item={r} example={example} />
                      <div>
                        <b>{r.name}</b>
                        <small>
                          {r.id}
                          {flag && <em title={flag.detail}>{flag.code}</em>}
                        </small>
                      </div>
                    </button>
                  </td>
                  <td>
                    <b>{compact(r.spend)}</b>
                    <span className="track">
                      <i style={{ width: (r.spend / Math.max(1, p.spend)) * 100 + '%' }} />
                    </span>
                  </td>
                  <td className="available">{r.available}</td>
                  <td>{qty(r.orders)}</td>
                  <td className={r.lift > 0 ? 'gain' : 'dim'}>{r.lift > 0 ? '+' + yuan(r.lift) : '—'}</td>
                  <td>
                    <ChevronRight size={15} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="empty">没有匹配的商品。</p>}
      <div className="board-foot">
        <Info size={14} />
        选中一行，查看试验数据和改投其他档位的机会成本。
      </div>
    </section>
  );
}

function Trace({ r }) {
  return (
    <details className="trace">
      <summary>
        <Activity size={14} />
        {r.trace.length} 步分析 · {duration(traceTime(r))}
        <ChevronDown size={13} />
      </summary>
      <ol>
        {r.trace.map((t, i) => (
          <li key={i}>
            <b>
              {t.name}
              <small>{duration(t.duration_ms)}</small>
            </b>
            <div>
              {t.summary} {t.tokens ? '· ' + t.tokens + ' tokens' : ''}
            </div>
          </li>
        ))}
      </ol>
      <button
        className="text"
        onClick={() =>
          download('shelf-trace.jsonl', r.trace.map((t) => JSON.stringify(t)).join('\n'), 'application/x-ndjson')
        }
      >
        <Download size={14} />
        导出到 Trace Lens
      </button>
    </details>
  );
}
function Validation({ result: v }) {
  const max = Math.max(1, ...v.trials.map((t) => Math.abs(t.observedLift)));
  return (
    <div className="holdout">
      <div className="distribution" aria-label="各轮留出利润增量">
        {v.trials.map((t) => (
          <i
            key={t.seed}
            className={t.observedLift < 0 ? 'negative' : ''}
            title={yuan(t.observedLift)}
            style={{ height: Math.max(2, (Math.abs(t.observedLift) / max) * 100) + '%' }}
          />
        ))}
      </div>
      <div className="pcts">
        {[
          [10, v.p10],
          [50, v.p50],
          [90, v.p90],
        ].map(([q, value]) => (
          <div key={q}>
            <small>P{q}</small>
            <b>{yuan(value)}</b>
          </div>
        ))}
      </div>
      <button className="text" onClick={() => download('holdout.json', v)}>
        <Download size={14} />
        导出逐轮记录
      </button>
    </div>
  );
}
function Answer({ r, show }) {
  return (
    <>
      <h3>{r.title}</h3>
      <p>{r.summary}</p>
      {r.validation && <Validation result={r.validation} />}
      {!!r.lines.length && (
        <div className="points">
          {r.lines.map(({ text, id }, i) => (
            <button key={i} className="point" onClick={() => id && show(id, r.settings)}>
              <span>{text}</span>
              <ChevronRight size={13} />
            </button>
          ))}
        </div>
      )}
      {r.note && <p className="note">{r.note}</p>}
      {r.copy && (
        <button className="text" onClick={() => download('shelf-titles.json', [r.copy])}>
          <Download size={14} />
          导出到 Blind Pair
        </button>
      )}
      <Trace r={r} />
    </>
  );
}
function Assistant({ store, p, turns, ask, show, focus, openHistory, busy, close }) {
  const [text, setText] = useState('');
  const [group, setGroup] = useState(0);
  const log = useRef();
  const box = useRef();
  const presets = shortcuts(store, p, focus);
  const suggestions = group % 2 ? presets.slice(3) : presets.slice(0, 3);
  useEffect(() => {
    const list = log.current;
    if (list?.lastElementChild) {
      // Keep the first sentence of the new answer in view, even on a short laptop.
      const last = list.lastElementChild;
      list.scrollTop = list.scrollHeight - last.offsetHeight - 30;
    }
  }, [turns, busy]);
  function send() {
    if (text.trim() && !busy) {
      ask(text.trim());
      setText('');
    }
  }
  return (
    <aside className="assistant">
      <header>
        <span className="bot-mark">
          <Sparkles size={19} />
        </span>
        <div>
          <h2>经营助手</h2>
          <small className="engine">
            <i />
            {local ? '本机 GGUF' : '本地轻量模型'}
          </small>
        </div>
        <button onClick={openHistory} aria-label="分析记录" className="icon history">
          <History size={19} />
        </button>
        {close && (
          <button className="icon" aria-label="关闭助手" onClick={close}>
            <X />
          </button>
        )}
      </header>
      <div className="conversation" role="log" data-lenis-prevent="" ref={log}>
        {turns.map((r, i) => (
          <article key={i}>
            <div className="question">{r.question}</div>
            {r.error ? <p className="err">{r.error}</p> : <Answer r={r} show={show} />}
          </article>
        ))}
        {busy && (
          <article>
            <div className="question">{busy}</div>
            <span className="wait">
              <LoaderCircle size={15} />
              正在核对商品和预算…
            </span>
          </article>
        )}
      </div>
      <div className="ask">
        <div className="suggestions">
          <div>
            <span>继续追问</span>
            <button className="text" onClick={() => setGroup((g) => g + 1)}>
              <RefreshCw size={12} />
              换一组
            </button>
          </div>
          {suggestions.map((s) => (
            <button key={s} className="shortcut" disabled={!!busy} onClick={() => ask(s)}>
              {s}
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={box}
            rows="2"
            placeholder="问预算、补货、标题或某个商品…"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="输入经营问题"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div>
            <span>
              <ShieldCheck size={14} />
              仅试算，不执行投放
            </span>
            <button type="submit" className="send" disabled={!!busy || !text.trim()} aria-label="发送问题">
              <ArrowUp size={17} />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}

function Detail({ p, store, id, example, ask, close, edit, busy, historical }) {
  const r = p.rows.find((x) => x.id === id),
    s = store.find((x) => x.id === id);
  const losses = useMemo(() => opportunity(store, p, id), [store, p, id]);
  const keys = r.options.findIndex((o) => o.spend === r.spend);
  const [k, sel] = useState(keys);
  const option = r.options[k];
  const samples = s.arms[k].orders;
  const highest = Math.max(...samples, 1);
  return (
    <Modal title="单品决策依据" wide close={close}>
      <div className="sheet">
        {historical && (
          <p className="note">
            历史方案 · 预算 {compact(p.budget)} · 每款预留 {p.reserve} 件 · 稳健系数 {p.risk}
          </p>
        )}
        <div className="detail-top">
          <Product item={s} example={example} />
          <div>
            <h3>{s.name}</h3>
            <p>
              {s.category} · {s.id} · {s.stock} 件库存
            </p>
          </div>
          {!historical && (
            <button className="action secondary small" onClick={() => edit(id)} disabled={busy}>
              <SlidersHorizontal size={15} />
              修改参数
            </button>
          )}
        </div>
        <div className="facts">
          {s.facts.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
        <div className="economics">
          {[
            ['实付售价', yuan(s.price)],
            ['进货成本', yuan(s.cost)],
            ['退货率', pct(s.returnRate)],
            ['单件贡献', yuan(r.unit)],
          ].map(([key, v]) => (
            <div key={key}>
              <label>{key}</label>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <p className="formula">
          （售价 × {pct(1 - s.feeRate)} − 成本）× {pct(1 - s.returnRate)} − 发货费 {yuan(s.shipping)} − 退货运费{' '}
          {yuan(s.returnShipping)} × {pct(s.returnRate)}
        </p>
        <h3>锁定一档后的全店结果</h3>
        <p>固定这款的投放，剩下的钱重新分配。最后一列显示相比当前最优方案少赚多少。</p>
        <div className="scroll">
          <table className="evidence">
            <thead>
              <tr>
                <th>日广告费</th>
                <th>日均需求</th>
                <th>预计单量</th>
                <th>单品贡献</th>
                <th>机会成本</th>
              </tr>
            </thead>
            <tbody>
              {r.options.map((o, i) => (
                <tr key={o.spend} className={cn(k === i && 'selected')} onClick={() => sel(i)}>
                  <td>
                    <button aria-pressed={k === i} onClick={() => sel(i)}>
                      {compact(o.spend)} {keys === i && <span>建议</span>}
                    </button>
                  </td>
                  <td>{qty(o.mean)}</td>
                  <td>{qty(o.orders)}</td>
                  <td>{yuan(o.profit)}</td>
                  <td>{losses[i].blocked ? '不可用' : yuan(losses[i].loss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="samples">
          <div>
            <strong>
              {compact(option.spend)} 档 · {samples.length} 个试验日
            </strong>
            <span>标准误 {qty(option.se)} 单</span>
          </div>
          <div className="bars" aria-label="逐日单量">
            {samples.map((n, i) => (
              <i
                key={i}
                style={{ height: Math.max(2, (n / highest) * 75) + '%' }}
                title={'第 ' + (i + 1) + ' 日 ' + n + ' 单'}
              >
                {samples.length <= 12 && <span>{n}</span>}
              </i>
            ))}
          </div>
          <p>
            {option.reason || losses[k].blocked || '可选'}。
            {option.limited ? '可售 ' + r.available + ' 件，库存限制了预期销量。' : ''}
          </p>
        </div>
        <div className="btn-group">
          <button className="action secondary" disabled={busy} onClick={() => ask('给 ' + s.id + ' 写两版标题')}>
            <WandSparkles size={15} />
            拟两版标题
          </button>
          {!historical && (
            <button className="action" disabled={busy} onClick={() => ask(s.id + ' 多备 5 件有什么变化？')}>
              <Boxes size={16} />
              试算补货
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function EditProduct({ item, close, commit }) {
  const [draft, change] = useState({
    ...item,
    returnRate: Number((item.returnRate * 100).toFixed(6)),
    feeRate: Number((item.feeRate * 100).toFixed(6)),
  });
  const [error, warn] = useState('');
  const keys = {
    price: '售价（元）',
    cost: '商品成本（元）',
    stock: '期初库存（件）',
    shipping: '发货费（元）',
    returnShipping: '退货运费（元）',
    feeRate: '平台费率（%）',
    returnRate: '退货率（%）',
  };
  return (
    <Modal title={'修改 · ' + item.name} close={close}>
      <form
        className="sheet"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            const next = { ...item };
            for (const k of Object.keys(keys))
              next[k] = Number(draft[k]) / (['feeRate', 'returnRate'].includes(k) ? 100 : 1);
            validateShop([next]);
            commit(next);
          } catch (ex) {
            warn(ex.message);
          }
        }}
      >
        <p>只调整当前会话的试算数据。改价后仍使用相同的需求观测，不推断价格弹性。</p>
        <div className="edit-grid">
          {Object.entries(keys).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                required
                min={key === 'price' ? 0.01 : 0}
                max={key.endsWith('Rate') ? 100 : 100000}
                step={key === 'stock' ? 1 : key.endsWith('Rate') ? 'any' : 0.01}
                value={draft[key]}
                onChange={(e) => change({ ...draft, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="btn-group">
          <button type="button" className="action secondary" onClick={close}>
            取消
          </button>
          <button className="action">
            <Check size={16} />
            应用并重算
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Records({ turns, close, show }) {
  return (
    <Modal title="分析记录" close={close}>
      <div className="sheet">
        <p>只在当前商品表的会话内保留。展开记录查看当时的参数和实际工具耗时。</p>
        {[...turns].reverse().map((r, i) => (
          <details className="record" key={i}>
            <summary>
              <span>{r.question}</span>
              <small>{r.error ? '未完成' : labels[r.intent]}</small>
            </summary>
            {r.error ? (
              <p>{r.error}</p>
            ) : (
              <>
                <p>
                  {r.source}
                  {r.settings
                    ? ' · 预算 ' +
                      compact(r.settings.budget) +
                      ' · 预留 ' +
                      r.settings.reserve +
                      ' · 稳健系数 ' +
                      r.settings.risk
                    : ''}
                </p>
                <Answer r={r} show={show} />
                <button className="action secondary small" onClick={() => download('analysis.json', r)}>
                  <FileJson2 size={16} />
                  导出记录
                </button>
              </>
            )}
          </details>
        ))}
      </div>
    </Modal>
  );
}
function Guide({ close }) {
  return (
    <Modal title="这份建议是怎么算的？" close={close}>
      <div className="sheet help">
        <h3>先从一个问题开始</h3>
        <p>
          试试“预算从 1170 加到 1200 怎么调？”再点商品行，看单一商品换档时全店要放弃多少利润。还可以问“哪款先补 5
          件？”或“帮我给背包写两个标题”。
        </p>
        <h3>每个档位都能查到依据</h3>
        <p>
          一天内每款商品选一个广告档位。试验日均单量减去 0、1 或 2
          个标准误（SE），再以预留后的可售件数为上限。稳健系数用于压力测试，不代表置信概率。
        </p>
        <h3>优化的是贡献利润</h3>
        <p>
          每单一件，退货退回平台费和商品成本，当天不能再次销售。每个档位扣除广告费后按分结算，算法用动态规划枚举可达支出。利润相同选更省钱的方案。单件贡献非正或无货的商品不投。
        </p>
        <p>
          基线保留自然销量。模型不推测未观测的档位，也未计算固定开支、税费、跨商品抢量或多日效应。不同试验日应当可比。
        </p>
        <h3>留出检验</h3>
        <p>
          从每个档位随机保留至少两天，用其他天计算最优分配。同一分配在留出数据上按实际均值重新计价，和同期的零投放比较。重复
          32 次，展示利润增量的第 10、50、90 百分位数。各轮不是独立新实验。
        </p>
        <h3>数据的去向</h3>
        <p>
          {local
            ? '当前使用随应用启动的本机 GGUF，问题和商品表仅发送给本机进程。'
            : '公开网页使用本地中文意图分类器和数值工具。商品数据留在浏览器，可在本机运行 GGUF 模式。'}
          没有账户连接或广告写入功能。
        </p>
        <a className="text" target="_blank" rel="noreferrer" href={repository + '#readme'}>
          查看算法、评测和接入文档 <ExternalLink size={14} />
        </a>
      </div>
    </Modal>
  );
}

function DataManager({ store, example, label, close, replace }) {
  const picker = useRef();
  const [pending, preview] = useState(null);
  const [error, warn] = useState('');
  const read = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    e.target.value = '';
    warn('');
    preview(null);
    try {
      if (f.size > 4 * 1024 * 1024) throw Error('请选择不超过 4 MB 的商品表。');
      const data = validateShop(JSON.parse((await f.text()).replace(/^\uFEFF/, '')));
      preview({ data, label: f.name });
    } catch (ex) {
      warn(ex instanceof SyntaxError ? 'JSON 格式有误，请参照示例文件。' : ex.message);
    }
  };
  return (
    <Modal title="商品数据" close={close}>
      <div className="sheet">
        <div className="source">
          <Database size={20} />
          <div>
            <h3>{label}</h3>
            <p>
              {store.length} 款商品 · {store.flatMap((r) => r.arms).length} 个档位 ·{' '}
              {store.flatMap((r) => r.arms).reduce((n, t) => n + t.orders.length, 0)} 条单日观测
            </p>
          </div>
        </div>
        <p>每行商品需包含成本、费率、期初库存、卖点和每档广告费的单日支付单量。可以下载示例修改后导入。</p>
        <button className="choice" onClick={() => download('shop-example.json', fixture)}>
          <Download />
          下载完整示例 <ChevronRight />
        </button>
        <button className="choice" onClick={() => download('shop.json', store)}>
          <Save />
          保存当前商品表 <ChevronRight />
        </button>
        <button className="choice" onClick={() => picker.current.click()}>
          <Upload />
          导入 JSON 商品表 <ChevronRight />
        </button>
        <input hidden type="file" ref={picker} onChange={read} accept=".json,application/json" />
        {(!example || store !== fixture) && (
          <button
            className="choice"
            onClick={() => {
              warn('');
              preview({ data: fixture, label: '栖野户外' });
            }}
          >
            <RotateCcw />
            恢复示例 <ChevronRight />
          </button>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {pending && (
          <div className="confirm">
            <h3>
              {pending.label} · {pending.data.length} 款商品
            </h3>
            <p>导入将更新当前商品表并清空此页的分析记录。需要保留旧表时，请先保存。</p>
            <button
              className="action"
              onClick={() => replace(pending.data, pending.label, pending.data === fixture)}
            >
              确认使用
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Exports({ close, p, store, latest }) {
  return (
    <Modal title="导出方案" close={close}>
      <div className="sheet">
        <p>
          按每日预算 {compact(p.budget)}、每款预留 {p.reserve} 件、稳健系数 {p.risk} 导出。商品明细只涉及当前方案。
        </p>
        <button className="choice" onClick={() => download('allocation.csv', asCsv(p), 'text/csv')}>
          <FileSpreadsheet />
          商品分配表 · CSV <Download />
        </button>
        <button
          className="choice"
          onClick={() => download('plan.json', { shop: store, plan: p, risks: audit(store, p) })}
        >
          <FileJson2 />
          试验数据与完整结果 · JSON <Download />
        </button>
        {latest && (
          <button className="choice" onClick={() => download('analysis.json', latest)}>
            <Braces />
            最近一次助手分析 · JSON <Download />
          </button>
        )}
      </div>
    </Modal>
  );
}

function App() {
  const [store, setStore] = useState(fixture);
  const [label, setLabel] = useState('栖野户外');
  const [example, setExample] = useState(true);
  const [settings, configure] = useState(initial);
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState('');
  const [focus, select] = useState(null);
  const [inspecting, inspect] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [modal, open] = useState(null);
  const [chatOpen, chat] = useState(false);
  const [alert, notify] = useState('');
  const small = useSmall();
  const p = useMemo(() => plan(store, settings), [store, settings]);
  const show = (id, context) => {
    setSnapshot(context || null);
    inspect(id);
    select(id);
    open('detail');
  };
  const historical = snapshot && ['budget', 'reserve', 'risk'].some((k) => snapshot[k] !== settings[k]);
  const detailPlan = useMemo(() => (historical ? plan(store, snapshot) : p), [historical, p, store, snapshot]);
  const close = () => open(null);
  const update = (cfg) => {
    const q =
      '预算 ' + cfg.budget + ' 元，每款预留 ' + cfg.reserve + ' 件，稳健系数 ' + cfg.risk + '，分配广告费。';
    ask(q, store, cfg);
  };
  async function ask(text, data = store, cfg = settings, reset = false) {
    if (busy) return;
    setBusy(text);
    const payload = { question: text, shop: data, settings: cfg, focus: reset ? null : focus };
    try {
      const r = await run(payload);
      if (r.error) throw new Error(r.error);
      if (r.settings) configure(r.settings);
      if (r.focus) select(r.focus);
      setTurns((previous) => [...previous, r]);
      if (small && !chatOpen && !reset) notify('预算试算已更新 · 点经营助手查看明细');
    } catch (e) {
      setTurns((previous) => [...previous, { question: text, error: e.message }]);
      notify(e.message);
    } finally {
      setBusy('');
    }
  }
  const replace = (data, name, demo) => {
    setStore(data);
    setLabel(name);
    setExample(demo);
    setTurns([]);
    select(null);
    close();
    ask('全店的广告费怎么分？', data, settings, true);
  };
  function commit(next) {
    replace(
      store.map((r) => (r.id === next.id ? next : r)),
      label,
      example,
    );
  }
  useEffect(() => {
    ask('明天有 1200 元预算，怎么分配？', fixture, initial, true);
  }, []);
  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => notify(''), 4000);
    return () => clearTimeout(timer);
  }, [alert]);
  useEffect(() => {
    if (small || reduce.matches) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.22, anchors: true });
    if (modal) lenis.stop();
    return () => lenis.destroy();
  }, [small, modal]);
  useEffect(() => {
    if (!small) chat(false);
  }, [small]);
  function questionFromDetail(q) {
    close();
    if (small) chat(true);
    ask(q);
  }
  const panel = (
    <Assistant
      {...{ store, p, turns, ask, show, focus, busy }}
      close={small ? () => chat(false) : null}
      openHistory={() => open('history')}
    />
  );
  return (
    <>
      <a href="#work" className="skip">
        跳至经营台
      </a>
      <nav className="top">
        <div className="wrap">
          <a className="logo" href="./">
            <img src="./mark.svg" alt="" width="34" height="34" />
            Shelf Pilot
          </a>
          <div className="nav-links">
            <a href="./">
              <ArrowUpRight size={14} />
              真实经营台
            </a>
            <a href="#work" className="nav-active">
              <ChartNoAxesCombined />
              模拟投放
            </a>
            <button onClick={() => open('data')} disabled={!!busy}>
              <Database />
              商品数据
            </button>
            <button onClick={() => open('history')}>
              <History />
              分析记录
            </button>
          </div>
          <div className="head-actions">
            {small && (
              <button className="mobile-assistant" onClick={() => chat(true)}>
                <Sparkles size={16} />
                经营助手
              </button>
            )}
            <button className="icon" onClick={() => open('guide')} aria-label="计算说明">
              <CircleHelp size={19} />
            </button>
            <a href={repository} target="_blank" rel="noreferrer" className="repo">
              <GitBranch size={16} /> GitHub <ArrowUpRight size={14} />
            </a>
            <button className="icon mobile-only" onClick={() => open('menu')} aria-label="菜单">
              <Menu />
            </button>
          </div>
        </div>
      </nav>
      <main className="wrap" id="work">
        <div className="workspace">
          <div className="left">
            <div className="intro">
              <div>
                <div className="kicker">
                  <ShoppingBag size={14} />
                  <span>{label}</span>
                  {example && <small>{store === fixture ? '示例数据' : '已调整示例'}</small>}
                </div>
                <h1>明日投放方案</h1>
              </div>
              <div className="intro-actions">
                <button
                  className="action secondary validate"
                  onClick={() => questionFromDetail('用留出样本检验当前方案')}
                  disabled={!!busy}
                >
                  <FlaskConical size={16} />
                  留出检验
                </button>
                <button className="action secondary" onClick={() => open('export')} disabled={!!busy}>
                  <ArrowDownToLine size={16} />
                  <span>导出方案</span>
                </button>
              </div>
            </div>
            <Inputs {...{ p, update, busy: !!busy }} />
            <Summary {...{ p, store, busy: !!busy }} onSelect={(budget) => update({ ...settings, budget })} />
            <Allocation key={label} {...{ p, store, example, show }} />
            <footer>
              <span>按试验数据估算 · 单日模型 · 不含固定支出与税费</span>
              <button className="text" onClick={() => open('guide')}>
                计算口径 <ArrowUpRight size={14} />
              </button>
            </footer>
          </div>
          {!small && panel}
        </div>
      </main>
      {small && chatOpen && <MobileChat close={() => chat(false)}>{panel}</MobileChat>}
      {modal === 'menu' && (
        <Modal title="菜单" close={close}>
          <div className="sheet">
            <button className="choice" onClick={() => open('data')} disabled={!!busy}>
              <Database />
              商品数据
              <ChevronRight />
            </button>
            <button className="choice" onClick={() => open('history')}>
              <History />
              分析记录
              <ChevronRight />
            </button>
            <button className="choice" onClick={() => open('guide')}>
              <CircleHelp />
              计算口径
              <ChevronRight />
            </button>
            <a className="choice" href={repository} target="_blank" rel="noreferrer">
              <GitBranch />
              GitHub 项目
              <ArrowUpRight />
            </a>
          </div>
        </Modal>
      )}
      {modal === 'guide' && <Guide close={close} />}
      {modal === 'data' && <DataManager {...{ close, store, example, replace, label }} />}
      {modal === 'history' && <Records {...{ turns, close, show }} />}
      {modal === 'detail' && (
        <Detail
          id={inspecting}
          {...{ close, store, p: detailPlan, historical, example, busy: !!busy }}
          ask={questionFromDetail}
          edit={(id) => {
            select(id);
            open('edit');
          }}
        />
      )}
      {modal === 'edit' && (
        <EditProduct item={store.find((r) => r.id === inspecting)} close={() => open('detail')} commit={commit} />
      )}
      {modal === 'export' && <Exports {...{ close, store, p }} latest={turns.findLast((t) => !t.error)} />}
      {alert && (
        <div role="status" className="toast">
          {alert}
        </div>
      )}
    </>
  );
}
function MobileChat({ close, children }) {
  const ref = useRef();
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      d.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      data-lenis-prevent=""
      ref={ref}
      className="mobile-chat"
      aria-label="经营助手"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      {children}
    </dialog>
  );
}
const lab = new URLSearchParams(location.search).get('mode') === 'lab';
if (lab) document.title = 'Shelf Pilot · 投放实验室';
createRoot(document.getElementById('root')).render(lab ? <App /> : <Desk />);
