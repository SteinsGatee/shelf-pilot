[![Shelf Pilot](banner.svg)](https://steinsgatee.github.io/shelf-pilot/?lang=en)

# Shelf Pilot · Retail operations assistant

看清净额为什么变了，追到每一行单据，再把要核查的事排进待办。**[中文说明](README.md)**

How much more did we sell this week? Which products pulled net sales down? Which two belong side by side? Shelf Pilot states the result and its main cause, and every figure leads back to a day, a product and its order lines. What needs checking becomes a task, and the week ends in a briefing you can export.

**[Open the desk](https://steinsgatee.github.io/shelf-pilot/?lang=en)** · [Spend lab](https://steinsgatee.github.io/shelf-pilot/?mode=lab&lang=en) · [Methods](OPERATIONS.md), [data](DATA.md) and [local models](LOCAL.md) (in Chinese)

[![The desk: net sales £361,712.98, up £67,487.35 on the period before, with four figures, a daily chart and the assistant's checks](preview-en.png)](https://steinsgatee.github.io/shelf-pilot/?lang=en)

It opens with the real sales of a British gift retailer from 2010–2011. You can import your own order lines instead. The page speaks Chinese and English. All figures are worked out in your browser, nothing is uploaded, and it never changes a price or buys an ad.

## Three questions you can check yourself

**1. Why did net sales change?** The default view is 2–8 December 2011. Net sales are £67,487.35 higher than in the 7 days before. The page splits that into three steps that add up exactly:

| Where it comes from | Change | Effect on net sales |
| --- | --- | ---: |
| More orders | 617 → 651 | +£16,382.73 |
| Larger orders | £481.84 → £563.01 | +£52,836.69 |
| More reversals | £3,072.69 → £4,804.76 | −£1,732.07 |
| **Total** | £294,225.63 → £361,712.98 | **+£67,487.35** |

This splits the amount. It does not claim a cause. Both periods have records on 6 days, and a day without records is never read as a day without sales.

**2. Which products sell well together?** Ask “How often were 22086 and 22910 bought together?” They share 48 of 651 orders. Half of the orders with 22086 also contain 22910, which is 4.65 times what chance would give. That is worth a controlled test, not proof that a bundle would work.

**3. “Reversals of 23843 on 9 December 2011.”** One day holds +80,995 units and −80,995 units, £168,469.60 each way. Sales look huge while net sales are zero. The source does not link the two documents, so someone still has to confirm it. Records for that day stop at 12:50, which is why the desk ends on 8 December by default.

## A day with it

1. **Read the result.** Pick 1, 7, 14 or 28 days and a market. The headline says what net sales are, how they moved and mainly why.
2. **Follow it down.** Select a day in the chart or a product in the table, or ask “Which products fell the most?” Every answer lists the checks behind it, and you can open that list in [Trace Lens](https://steinsgatee.github.io/trace-lens/?lang=en).
3. **Plan the follow-up.** Add a signal or an answer to your tasks, with a date and what you found. “Open the original period” brings back the dates and market you saw. “Export open tasks” writes a file for [Daymark](https://steinsgatee.github.io/agent-learning/daymark-agent/), which schedules it once you agree.
4. **Hand it over.** “Export briefing” gives a Markdown briefing, daily and product CSV files and a JSON summary. There is also a review pack, in Chinese, for [Crew Lab](https://steinsgatee.github.io/agent-learning/crew-lab/).

## Spend lab: a small budget, which products?

[![The spend lab: spend ¥1,200 on 4 products and earn ¥1,501.26 more a day, above a chart of budget and profit](lab-preview-en.png)](https://steinsgatee.github.io/shelf-pilot/?mode=lab&lang=en)

The [spend lab](https://steinsgatee.github.io/shelf-pilot/?mode=lab&lang=en) uses a fictional outdoor shop. Splitting ¥1,200 across 4 products lifts contribution profit from ¥2,733.69 to ¥4,234.95 a day. Change the budget, the stock or the ad tier of one product and the plan is worked out again, together with what the change costs.

The real sales data has no cost, stock or ad spend, so no profit can be read from it. That is why the two stay apart. The algorithm and its held-out test are in [LAB.md](LAB.md) (in Chinese).

## Import your own sales

Choose “Import data” and download the template first if you like. CSV, TSV and XLSX work, up to 48 MB per file. You need a date, a document number, a SKU, units, and a line amount or unit price.

```csv
Date,Invoice,SKU,Product name,Quantity,Line amount,Market,Type
2026-10-01,10001,ABC01,Demo tea cup,2,80.00,Leeds,Sale
2026-10-01,10001,ABC02,Demo coaster,1,12.00,Leeds,Sale
2026-10-02,R10002,ABC01,Demo tea cup,1,40.00,Leeds,Reversal
```

That is one sale and one reversal, 52.00 net.

| Case | How to record it |
| --- | --- |
| Several products in one order | One row each, with the amount of that row, never the order total repeated |
| A refund | Its own row once it is paid out: a negative amount, negative units, or the type “Reversal” |
| A refund that is only requested | The sale still counts, the request does not |
| Unpaid, not completed or zero | Skipped |
| Several date columns | Business date first, then payment time, then order time. You can choose |
| The same day again | The whole day is replaced, so nothing doubles. Always give complete days. The last import can be undone |

- Store long document numbers, SKUs and leading zeros as text. If markets reuse document numbers, add a market prefix.
- “Share of reversals” is reversals divided by sales of the same period, not the return rate of the same orders.
- Remove names, phone numbers and addresses first. On the public page your data lasts only as long as the page is open. On your own computer you can choose to keep it.

## Run it on your computer

Node.js 22 or later, nothing to install. Then open <http://127.0.0.1:6433/>.

```sh
git clone https://github.com/SteinsGatee/shelf-pilot.git
cd shelf-pilot
node serve.mjs
```

The terminal works too. `--lang en` gives English output:

```sh
node daily.mjs --lang en --end 2011-12-08 --span 7 > weekly.md
node daily.mjs --lang en --market France --span 14 --export sku > france.csv
node daily.mjs --lang en --ask "Which products fell the most?"
node daily.mjs --lang en --file orders.xlsx --currency GBP --span 1
```

A GGUF model on your computer can read the questions instead of the built-in rules, and 6 read-only tools can be connected to Claude Code:

```sh
npm ci
claude mcp add --transport stdio --scope local shelf-pilot -- node "$PWD/mcp.mjs" --lang en
```

Amounts are always computed by the program, never by a model.

## Tests

```sh
node --test *.test.mjs
```

82 tests cover the split of net sales, reversals, merging by day, over 100 English questions and the exports in both languages. `npm ci` and `npm run test:mcp` check the MCP server. After changing a `.jsx` file or the Excel reader, run `npm run build` and commit `workspace.js` and `xlsx-reader.js`.

To see how small models get this wrong, try the [exercise with four local models](https://steinsgatee.github.io/agent-learning/agent-dojo/clinic.html) (in Chinese). Asked which region’s net sales fell the most, all four picked the wrong tool. The answer is Norway, down £4,433.06.

## Data

Chen, D. (2015). [Online Retail](https://doi.org/10.24432/C5BW33). UCI Machine Learning Repository. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 536,362 of 541,909 rows are kept, without customer numbers, original document numbers or times of day. Third-party notices are in [NOTICE.txt](NOTICE.txt).
