[![Shelf Pilot](banner.svg)](https://steinsgatee.github.io/shelf-pilot/)

# Shelf Pilot · 电商经营助手

A retail desk that explains why net sales changed, down to the order lines, and turns the open questions into tasks. **[English README](README.en.md)**

这周多卖了多少？哪些商品拖累了净额？哪两款值得放在一起卖？Shelf Pilot 直接说出结果和主要原因，每个数字都能点回具体日期、商品和单据。需要确认的事加进待办，周会前导出一份简报。

**[打开经营台](https://steinsgatee.github.io/shelf-pilot/)** · [投放实验](https://steinsgatee.github.io/shelf-pilot/?mode=lab) · [分析方法](OPERATIONS.md) · [数据与清洗](DATA.md) · [本机模型与 MCP](LOCAL.md)

[![经营台：标题写着商品净额 £361,712.98，比上期多 £67,487.35；下面是四个指标、每日对比和助手的核查](preview.png)](https://steinsgatee.github.io/shelf-pilot/)

默认打开的是一家英国零售商 2010–2011 年的真实历史交易。你也可以导入自己的订单明细。页面有中文和英文，数据只在浏览器里计算，不会上传，也不会替你改价或投广告。

## 三个可以自己核对的问题

**1. 为什么和上期不同？** 默认看 2011 年 12 月 2 日到 8 日，净额比前 7 天多 £67,487.35。页面把它拆成三步，加起来正好相等：

| 从哪里来 | 变化 | 影响净额 |
| --- | --- | ---: |
| 订单多了 | 617 → 651 单 | +£16,382.73 |
| 每单买得更多 | £481.84 → £563.01 | +£52,836.69 |
| 冲销多了 | £3,072.69 → £4,804.76 | −£1,732.07 |
| **合计** | £294,225.63 → £361,712.98 | **+£67,487.35** |

这是金额拆分，不推断原因。两期都有 6 天有记录，没有记录的一天不会当成零销售。

**2. 哪些商品适合一起卖？** 问「22086 和 22910 同单几次？」。651 单里两款一起出现了 48 次，有 22086 的订单里，一半也有 22910，是碰巧同时出现的 4.65 倍。值得做一次有对照的搭配试验，但这还不能证明促销有效。

**3. 「2011-12-09 的 23843 冲销明细」。** 同一天记了 +80,995 件和 −80,995 件，金额各 £168,469.60。销售额很大，净额却是零。原表没有写明两张单据的关系，仍要人工确认。那天只记录到 12:50，所以默认截止日是 12 月 8 日。

## 每天怎么用

1. **先看结果。** 选单日、7 天、14 天或 28 天，再选市场。标题会说净额是多少、比上期多还是少、主要因为什么。
2. **往下追。** 点图上的某一天、表里的某款商品，或直接问「哪款拖累最大？」「这款在哪个国家跌得多？」。助手每次回答都列出核查步骤，步骤可以导入 [Trace Lens](https://steinsgatee.github.io/trace-lens/) 查看。
3. **安排核查。** 从信号或回答加入待办，写复查日期和结果。「回看原区间」会恢复当时的日期和市场。「导出未完成项」可以交给 [Daymark](https://steinsgatee.github.io/agent-learning/daymark-agent/) 排进日程，你确认后才生效。
4. **交接。** 「导出简报」有经营简报 Markdown、每日 CSV、商品 CSV 和汇总 JSON。Crew Lab 审校包可以在 [Crew Lab](https://steinsgatee.github.io/agent-learning/crew-lab/) 里让三个角色分别核对账目、异常和行动，最后停在人工审核。

## 投放实验：预算有限，投哪几款？

[![投放实验：¥1,200 投给 4 款商品，每天多赚 ¥1,501.26，下面是预算和利润的曲线](lab-preview.png)](https://steinsgatee.github.io/shelf-pilot/?mode=lab)

[投放实验](https://steinsgatee.github.io/shelf-pilot/?mode=lab)用的是一家虚构的户外用品店。¥1,200 分给 4 款商品，每天的贡献利润从 ¥2,733.69 变成 ¥4,234.95。改预算、改库存、换一档广告费，都会马上重算，并告诉你换一档要少赚多少。

经营台的真实数据里没有成本、库存和广告费，不能拿来推算利润，所以两边的数据是分开的。算法和留出检验见 [LAB.md](LAB.md)。

## 导入自己的流水

点「导入报表」，可以先下载模板。支持 CSV、TSV 和 XLSX，单个文件最大 48 MB。至少要有日期、单据号、货号、件数，以及行金额或单价。

```csv
业务日期,单据号,货号,商品名称,件数,商品行金额,市场,类型
2026-10-01,10001,ABC01,演示茶杯,2,80.00,上海,销售
2026-10-01,10001,ABC02,演示杯垫,1,12.00,上海,销售
2026-10-02,R10002,ABC01,演示茶杯,1,40.00,上海,冲销
```

上面是 1 笔销售和 1 笔冲销，净额 52 元。

| 情况 | 怎么记 |
| --- | --- |
| 一单多款商品 | 每款一行，写这一行的实际金额，不要重复填整单金额 |
| 退款 | 退款成功后另起一行，用负金额、负件数，或把类型写成「冲销」 |
| 正在申请退款 | 原销售仍然算数，申请不入账 |
| 未支付、未成交、零金额 | 自动跳过 |
| 日期有好几列 | 先认业务日期，再认支付时间，最后认下单时间，也可以自己选 |
| 再次导入同一天 | 整天覆盖，不会翻倍，所以每天要给完整的一天。最近一次导入可以撤回 |

- 长单号、货号和前导零请存成文本。不同市场会重复使用单号时，先加上市场前缀。
- 「冲销占比」是同期冲销额除以销售额，不等于同一批订单的退货率。
- 导入前请删掉姓名、电话和地址。在公开网页上导入的数据只留在当前页面，在本机运行时可以选择记住。细节见 [LOCAL.md](LOCAL.md)。

## 在本机运行

需要 Node.js 22 以上，不用装依赖。启动后打开 <http://127.0.0.1:6433/>。

```sh
git clone https://github.com/SteinsGatee/shelf-pilot.git
cd shelf-pilot
node serve.mjs
```

也可以不开网页，直接在终端里问或生成文件，加 `--lang en` 输出英文：

```sh
node daily.mjs --end 2011-12-08 --span 7 > weekly.md
node daily.mjs --market France --span 14 --export sku > france.csv
node daily.mjs --ask "哪款商品拖累最大？"
node daily.mjs --file orders.xlsx --currency CNY --span 1
```

还可以换成本机 GGUF 模型来理解问题，或把 6 个只读工具接到 Claude Code，见 [LOCAL.md](LOCAL.md)。金额始终由程序计算，不交给模型。

## 测试

```sh
node --test *.test.mjs
```

82 项测试，包括拆分对平、冲销、按日合并、100 多个英文问题和两种语言的导出。检查 MCP 服务用 `npm ci` 和 `npm run test:mcp`。改了 `.jsx` 或 Excel 读取部分，要运行 `npm run build` 并提交生成的 `workspace.js` 和 `xlsx-reader.js`。

想看小模型会怎么答错，可以试试[四个本机模型的对照练习](https://steinsgatee.github.io/agent-learning/agent-dojo/clinic.html)：问「哪个销售地区的净额下滑得最多？」，四个模型都选错了工具。正确答案是挪威，比上期少 £4,433.06。

## 数据来源

Chen, D. (2015). [Online Retail](https://doi.org/10.24432/C5BW33). UCI Machine Learning Repository. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。原表 541,909 行，筛选后保留 536,362 行，去掉了客户编号、原始单号和具体时刻。清洗规则见 [DATA.md](DATA.md)，第三方声明见 [NOTICE.txt](NOTICE.txt)。
