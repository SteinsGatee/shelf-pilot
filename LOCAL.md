# 本机运行与 Claude Code 接入

[返回经营台说明](README.md) · [模型适配器](model.mjs) · [只读 MCP 服务](mcp.mjs) · [协议检查](check-mcp.mjs)

## 三种使用方式

- **浏览器模式**在页面内识别查询条件，由 Web Worker 运行统计工具。可以导入本地报表，不依赖登录、API 密钥或模型下载。
- **本机 GGUF 模式**由本机模型选择工具和核查优先级。分析交易时，只有问题和有限的工具选项经回环地址送到本机模型。全表、原始客户列和订单号不发送给模型。切到投放实验时，试验商品表和问题由本机 Node 运行。两套引擎都不把金额交给模型生成。
- **MCP 模式**让支持 MCP 的客户端读取汇总、排行和证据。只读服务不联网，客户端及其模型提供方可能接收工具返回的内容。首次试用建议保留默认公开账本。确认数据使用范围后再指定自己的文件。

## 启动网页

Node.js 22 或更新版本。无需安装前端依赖即可打开已构建页面。浏览器访问 [http://127.0.0.1:6433/](http://127.0.0.1:6433/)，按 Control+C 退出服务。若要更换模型，先停止当前服务。

```sh
node serve.mjs
```

本机模式可以主动选择记住去标识明细和待办，账本在 IndexedDB，任务在同一浏览器的本地存储。使用同一浏览器、同一地址和同一端口打开。清除站点数据会丢失保存的内容。开启保存前请确认是自己的电脑，并保留原报表。公开站点共享托管域名，公开回放的待办仅适合填写非敏感信息。

## 选择本机模型

从下方模型仓库选一份 GGUF 放在 `models/`，无需全部下载。推理使用 [node-llama-cpp 的 JSON 约束](https://node-llama-cpp.withcat.ai/guide/grammar)。示例使用其 3.22.5 预构建版，需平台支持。模型权重、导入的文件和本机路径不随仓库分发。

```sh
npm ci
npm install --no-save --ignore-scripts node-llama-cpp@3.22.5
MODEL=models/Qwen3-0.6B-Q8_0.gguf
node model-bench.mjs "$MODEL"
node daily.mjs --ask "先复核哪些异常？" --model "$MODEL"
node serve.mjs "$MODEL"
```

### 中文选工具的实测

同一台 Apple M3、16 GB 内存、Node 24.24.0，使用 Metal。预热一次后依次完成 [32 个固定中文问题](model-bench.mjs)，用候选名称进行约束解码。最后还实际调用了一次简报和一次待办分析。每个模型各自运行一个进程，表中是一次本机运行的记录。

| 模型和量化 | 原始选择命中 | 选择耗时中位数 | 进程峰值 RSS |
| --- | ---: | ---: | ---: |
| [Qwen3 0.6B Q8_0](https://huggingface.co/Qwen/Qwen3-0.6B-GGUF) | 23 / 32 | 489 ms | 1,481 MiB |
| [Qwen2.5 1.5B Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) | 25 / 32 | 616.5 ms | 1,410 MiB |
| [IBM Granite 3.3 2B Q4_K_M](https://huggingface.co/ibm-granite/granite-3.3-2b-instruct-GGUF) | 27 / 32 | 2,047 ms | 2,504 MiB |
| [SmolLM2 360M Q8_0](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct-GGUF) | 3 / 32 | 681 ms | 920 MiB |

[逐题回放与练习](https://steinsgatee.github.io/agent-learning/agent-dojo/clinic.html) · [128 次原始选择](https://github.com/SteinsGatee/agent-learning/blob/main/docs/agent-dojo/route-data.mjs)

这组题只比较中文工具选择。计时从单次 `model.choose` 调用开始，包含创建输出约束和本机推理，不包括权重载入与交易核算。四个模型独立回答相同的 32 条问题，不能把 128 次选择当成 128 道独立试题。题目用于开发与回归，不代表未见问题上的正确率。

例如询问「哪个销售地区的净额下滑得最多？」时，三个模型选了差异拆解，另一个选了经营简报。浏览器现在会识别销售地区并按净额变化排序。对照练习中修订前后的无模型规则分别命中 25 道和 32 道，只检查工具分类。对于退款占比等问题，还需独立核实分母、时间区间与可比较市场。

机器当时还在进行构建和浏览器测试，延时受负载影响，进程 RSS 不等于整机或统一显存用量。实际助手还会校验日期、货号、市场和适用范围，模型选择与明确条件冲突时会在轨迹中标出。四次运行的默认周报净额均为 £361,712.98。

## 把六个工具交给 Claude Code

使用 [Model Context Protocol 官方 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x)，通过标准输入输出通信。实现参考 [McpServer 的工具注册和返回约定](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/docs/server.md)。相较通用样例，这里固定一个只读账本，为每项查询附上来源、覆盖期、币种和单位，原始单据不作为工具结果。

在项目根目录运行以下命令。检查程序实际启动子进程、发现六个工具、逐项调用并断言返回值，还会检查无效天数和文件路径参数会被拒绝。

```sh
npm ci
npm run test:mcp
```

已安装 Claude Code 的用户可以参考[官方本机 MCP 连接说明](https://code.claude.com/docs/en/mcp)注册到当前项目。以下命令只在用户主动执行时修改客户端配置。

```sh
claude mcp add --transport stdio --scope local shelf-pilot -- node "$PWD/mcp.mjs"
```

在末尾加 `--lang en`，工具就用英文回答。`daily.mjs` 和 `run.mjs` 也支持这个参数。

| 工具 | 用途 |
| --- | --- |
| `store_summary` | 本期、上期、订单量和客单价拆解、每日覆盖情况 |
| `rank_items` | 商品或市场按净额、冲销、增减等排序 |
| `inspect_sku` | 一款商品的逐日变化、市场和搭配 |
| `basket_pairs` | 同单次数、支持度、置信度、提升度 |
| `review_signals` | 异常、核对依据和建议行动 |
| `ask_store` | 用中文或英文提问，返回结论、核查路径和待办建议 |

可以问「请先读 store_summary，再用 rank_items 找出本期下滑最多的商品。核对它的冲销，明确说明哪个指标缺失」。结构化结果的金额字段使用分或便士，除以 100 转回主货币。无记录日看 `coverage` 和 `observed`，没有可比较的来源时不能把差异解读为真实增长。

服务默认读取随仓库发布的公开历史交易包。要改用自己的完整文件，在服务启动参数里明确传入路径和币种，例如 `node mcp.mjs /path/to/orders.xlsx CNY`。重启服务读取新版本，不会自动跟踪文件。工具调用参数不能改变数据源。此项目与 Anthropic 的 Claude Code 产品相互独立。
