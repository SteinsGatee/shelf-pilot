// One place decides the language of every text the page, the worker and the
// command line print. Chinese is the default; both versions sit side by side.
let now = 'zh';
export function speak(lang) {
  now = lang === 'en' ? 'en' : 'zh';
  return now;
}
export const spoken = () => now;
export const L = (zh, en) => (now === 'en' ? en : zh);
export const locale = () => L('zh-CN', 'en-GB');
export const count = (n, one, many = one + 's') => n.toLocaleString('en-GB') + ' ' + (Math.abs(n) === 1 ? one : many);

// The label of rows without a market is stored in the ledger. Ledgers written in
// either language still merge.
export const noMarket = ['未标注', 'No market'];

export function inLanguage(lang, run) {
  const before = now;
  speak(lang);
  try {
    return run();
  } finally {
    now = before;
  }
}
