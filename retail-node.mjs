import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { makeBook, openTables, headersFor, currencies } from './retail-import.mjs';
import { L } from './lang.mjs';

// The input path is chosen by the local operator at startup, never by a remote caller.
export async function readBook(input, currency) {
  if (!input || input === '-')
    return JSON.parse(gunzipSync(await readFile(new URL('./retail.pack', import.meta.url))));
  if (!currencies.includes(currency))
    throw Error(
      L(
        '本地文件需要指定币种 CNY / GBP / USD / EUR。',
        'A local file needs a currency: CNY, GBP, USD or EUR.',
      ),
    );
  const sheets = await openTables(await readFile(input), input);
  if (sheets.length !== 1)
    throw Error(
      L(
        '命令行只接受一个有数据的工作表，请在网页选择工作表。',
        'The command line takes a workbook with one filled sheet. Choose between sheets on the page.',
      ),
    );
  const { data } = sheets[0];
  const result = makeBook(data, { ...headersFor(data), currency });
  if (result.problems.length)
    throw Error(
      L(
        '发现无效行，请核对后重试。' +
          result.problems.map((x) => '第 ' + x.row + ' 行 · ' + x.reason).join('，'),
        'There are invalid rows. Fix them and try again. ' +
          result.problems.map((x) => `Row ${x.row}: ${x.reason}`).join('; '),
      ),
    );
  if (!result.stats.rows) throw Error(L('没有找到有效的商品流水。', 'No valid sales lines were found.'));
  return result.book;
}
