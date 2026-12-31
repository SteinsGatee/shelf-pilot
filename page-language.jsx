// Browser half of the language switch: ?lang= wins, then the last choice made
// in any of Akuya's tools, then the browser.
import React from 'react';
import { L, speak, spoken } from './lang.mjs';

const key = 'akuya-lang';
const known = (lang) => (['zh', 'en'].includes(lang) ? lang : null);
function remembered() {
  try {
    return known(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function dress() {
  const lab = new URLSearchParams(location.search).get('mode') === 'lab';
  document.documentElement.lang = L('zh-CN', 'en');
  document.title = lab
    ? L('投放实验 · Shelf Pilot', 'Spend lab · Shelf Pilot')
    : L('Shelf Pilot · 电商经营助手', 'Shelf Pilot · Retail operations assistant');
  document.querySelector('[name=description]').content = L(
    '分析真实电商流水，核对净额变化、冲销和同单搭配，整理可追溯的经营简报与待办。',
    'Reads real sales records, explains changes in net sales, reversals and baskets, and turns them into a briefing and tasks you can trace.',
  );
}
export function startLanguage() {
  const asked = known(new URLSearchParams(location.search).get('lang'));
  const browser = /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
  speak(asked || remembered() || browser);
  dress();
}
export function setLanguage(lang) {
  speak(lang);
  try {
    localStorage.setItem(key, lang);
  } catch {
    // The choice then lasts for this visit only.
  }
  const url = new URL(location.href);
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', lang);
    history.replaceState(null, '', url);
  }
  dress();
}
export function LanguageButton({ change, disabled }) {
  const next = spoken() === 'en' ? 'zh' : 'en';
  return (
    <button
      className="op-lang"
      lang={next === 'zh' ? 'zh-CN' : 'en'}
      disabled={disabled}
      onClick={() => change(next)}
    >
      {next === 'zh' ? '中文' : 'English'}
    </button>
  );
}
// A language asked for in the address also holds on the page it links to.
export function keepLanguage(link) {
  const asked = known(new URLSearchParams(location.search).get('lang'));
  return asked ? link + (link.includes('?') ? '&' : '?') + 'lang=' + spoken() : link;
}
