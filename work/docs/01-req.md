# 01 需求评估 — `src/ringbuf.mjs` 纯 JS 环形缓冲区

- 状态: G1 已通过(用户明确授权 "走完整闭环", 跳过人工确认直接进入设计)
- 范围: 仅本文件 + `02-design.md`; 不实现代码(由 `driver-engineer`/`test-engineer` 按 Handoff 执行)
- 硬件事实: **无硬件依赖**(纯宿主侧 JS), 故无寄存器/引脚/时序事实, 不引入任何硬件数值

## 1. 目标与边界

**目标**: 提供一个固定容量的 FIFO 环形缓冲区, 支持 `push` / `shift` 与只读状态属性 `size` / `overflow`, 以 ESM 模块 `src/ringbuf.mjs` 交付, 供其他模块导入使用。

**范围内 (In scope)**
- 单一类 `RingBuffer` 的构造、`push`、`shift`、`size`、`overflow`(以及可选的 `capacity` 只读属性)
- 容量合法性校验(必须正整数)
- 满写入拒收并计数、空读取返回 `undefined`、环绕后仍保持 FIFO 顺序
- `node:test` 单元测试(由 `test-engineer` 编写, 非本阶段产物)

**范围外 (Out of scope)**
- 阻塞/等待语义、异步/事件通知、背压回调
- 遍历接口(`forEach`/迭代器/`toArray`)、`peek`、`unshift`、`clear`、`resize`、`overflow` 复位接口
- 持久化、序列化、跨 Worker/SharedArrayBuffer 共享、线程安全
- 浏览器打包、TypeScript 类型声明、npm 包发布、原生 addon
- 性能基准与 profiler 数字(仅给复杂度目标, 不承诺实测值)

## 2. 需求

### 功能需求 (FR)

| ID | 需求 | 验收 |
| --- | --- | --- |
| FR-01 | `new RingBuffer(capacity)` 构造固定容量缓冲区; `capacity` 必须是正整数, 否则抛错 | AC-01, AC-06 |
| FR-02 | `push(item)`: 未满时存入并返回 `true`; **满时返回 `false`**, 不抛出, 不修改已有元素, 且 `overflow` 加 1 | AC-02 |
| FR-03 | `shift()`: 非空时移除并返回最早写入的元素; **空时返回 `undefined`**, 不抛错 | AC-03 |
| FR-04 | `size` 只读属性: 当前元素个数 | AC-05 |
| FR-05 | `overflow` 只读属性: 自构造以来被拒绝的 `push` 累计次数(单调不减, 不因 `shift` 复位) | AC-02, AC-05 |
| FR-06 | `capacity` 只读属性: 构造时确定的固定容量(原需求标注"maybe", 本阶段采纳, 见 A-03) | AC-05, AC-06 |
| FR-07 | 环绕语义: 在多次 push/shift 交替并跨越底层数组末端后, 输出顺序始终为写入顺序的 FIFO | AC-04 |
| FR-08 | 模块以 ESM 命名导出 `RingBuffer`, 文件路径 `src/ringbuf.mjs` | AC-09 |
| FR-09 | 元素可为任意 JS 值(含 `undefined`、`null`、对象), 按引用/原值存取, 不做比较、拷贝或克隆 | AC-07, AC-08 |

### 非功能需求 (NFR)

| ID | 需求 | 标注 |
| --- | --- | --- |
| NFR-01 | `push` / `shift` / `size` / `overflow` 均为 O(1) 时间; 内存 O(capacity), 构造后不再增长 | 目标(proposed), 以代码审查 + 可选微基准核验; 不声称实测值 |
| NFR-02 | 纯 ESM `.mjs`, **零运行时第三方依赖**, 仅用 JS 语言本身(Node 内置无需调用) | 已确认(用户需求) |
| NFR-03 | 无 I/O、无全局可变状态、无定时器; 多个实例互不影响, 相同操作序列结果确定 | 已确认(用户需求"纯宿主侧") |
| NFR-04 | 可被 `node --test test/*.test.mjs` 直接验证 | 已确认(`opencode.jsonc` 已放行 `node --test*`) |
| NFR-05 | 不引入原生编译步骤(环境无 gcc, 与本模块无关) | 环境事实: Node v24.16.0, 无 gcc; ESM 纯 JS 无需编译 |

### 硬约束

- 语言/运行时: JavaScript (ESM), Node v24.16.0(环境事实, 已确认); 建议兼容基线 Node ≥ 18(proposed, A-04)
- 依赖: 无第三方依赖; 测试用 Node 内置 `node:test` + `node:assert/strict`
- 交付文件: `src/ringbuf.mjs`(实现), `test/ringbuf.test.mjs`(测试)
- 错误约定: 非法容量抛 `TypeError`(非 number)或 `RangeError`(非正整数 number), 见 A-01

## 3. 验收标准 (AC)

| AC | 内容 | 关联 |
| --- | --- | --- |
| AC-01 | 非法容量(`0`, `-1`, `1.5`, `NaN`, `Infinity`, `"3"`, `null`, `undefined`, `{}`)构造时抛错 | FR-01 |
| AC-02 | 满容量下 `push` 返回 `false`、`overflow` 递增、`size` 不变、已有元素顺序不变 | FR-02, FR-05 |
| AC-03 | 空缓冲 `shift()` 返回 `undefined`, `size` 保持 0, `overflow` 不变 | FR-03 |
| AC-04 | 环绕后 `shift()` 序列等于 `push` 序列(跨过底层数组末尾) | FR-07 |
| AC-05 | `size` / `overflow` / `capacity` 赋值无效(严格模式下抛 `TypeError`), 且值不变 | FR-04, FR-05, FR-06 |
| AC-06 | `capacity = 1` 边界正确: 一次 `push` 成功, 第二次被拒, `shift` 取回唯一元素 | FR-01, FR-06 |
| AC-07 | `push(undefined)` 成功且 `size` 变为 1; `shift()` 返回 `undefined` 后 `size` 归 0(用 `size` 区分"存了 undefined"与"空") | FR-09 |
| AC-08 | 存入对象后 `shift()` 返回同一引用(`===`) | FR-09 |
| AC-09 | `import { RingBuffer } from '../src/ringbuf.mjs'` 可用; 实例方法/属性齐全 | FR-08 |

## 4. 假设 (显式, 全部按默认值采纳)

| ID | 假设 | 默认取值 | 若被否决的验证/回退方式 |
| --- | --- | --- | --- |
| A-01 | 非法容量错误类型原需求未指�� | 非 `number` → `TypeError`; `number` 但非正整数(`!Number.isInteger(c)` 或 `c <= 0`, 含 `NaN`/`Infinity`/`1.5`/`0`/`-1`) → `RangeError`; `3.0` 视为合法整数 3 | 如需统一为单一错误类型, 只改构造函数一处并同步 ST-05 |
| A-02 | 满时策略为"拒收并计数", 非覆盖最旧元素 | 不覆盖, `push` 返回 `false`, `overflow++` | 若改为覆盖策略, 需新增 FR 并重写 ST-02/ST-04, 超出当前目标 |
| A-03 | `capacity` 只读属性原需求标注"maybe" | **纳入**(`get capacity()`), 只读 getter, 无 setter | 删除该 getter 及 ST 中对应断言即可, 不影响其余语义 |
| A-04 | 运行时基线 | Node ≥ 18(ESM + `node:test` 稳定 API); 实测环境 Node v24.16.0 | 若需更低版本, 测试运行器需替换 |
| A-05 | "只读属性"实现方式 | 原型上的 getter(无 setter), 内部状态用 `#private` 字段; ESM 严格模式下赋值抛 `TypeError` | 如改用 `Object.freeze` 实例, 需改变实现结构但不改 API 行为 |
| A-06 | 并发模型 | JS 单线程同步调用; 不考虑 Worker 共享(模块不跨线程共享实例) | 若需跨线程, 另立需求 |
| A-07 | 元素语义 | 任意 JS 值按原样保存(`===` 语义), 不比较、不克隆、不校验 | — |
| A-08 | `overflow` 数值范围 | JS `Number`, 单调递增; 超过 `2^53` 的精度问题不在范围内 | — |
| A-09 | 构造后容量固定 | 无 `resize`; `size` 永不超过 `capacity` | — |

## 5. 未决问题 / 风险

| ID | 类型 | 内容 | 处理 |
| --- | --- | --- | --- |
| Q-01 | 开放问题 | 非法容量错误类型是否需统一为 `RangeError`? | 已按 A-01 默认采纳, 设计文档 D-03 固化 |
| Q-02 | 开放问题 | `capacity` 属性是否需要? | 已按 A-03 默认纳入 |
| Q-03 | 开放问题 | 是否需要 `overflow` 复位 / `clear()`? | 默认**不纳入**(范围外); 如有需要另提需求 |
| R-01 | 风险 | 存 `undefined` 与"空"返回值同为 `undefined`, 调用方可能误判 | 文档明确用 `size` 区分; 新增 ST-07 覆盖 |
| R-02 | 风险 | `capacity` 校验若用 `parseInt`/`> 0` 会误收 `"3"`、`1.5`、`Infinity` | 设计强制 `typeof === 'number' && Number.isInteger(c) && c > 0`; ST-05 逐项覆盖 |
| R-03 | 风险 | 环绕下标计算错误导致顺序错乱或越界写 | 设计给出不变量 + 取模公式; ST-04/ST-10 覆盖 |

## 6. 可行性

纯 JS、无硬件、无外部依赖、无构建步骤。可行性: **确定可行**, 无未知前置条件。工作量: 实现 < 0.5 人日, 测试 < 0.5 人日。

## 7. 结论与 G1

- 结论: 需求清晰, 存在 3 个开放问题(Q-01..Q-03), 均已给出默认采纳值并写入假设表。
- **G1: 已通过** — 用户明确指示 "走完整闭环", 授权本阶段直接产出并进入设计; 开放问题按 A-01/A-03/Q-03 默认值执行, 后续如有异议可单点回退。
- 交付物: `work/docs/01-req.md`(本文件) → 下游 `work/docs/02-design.md` 保持 `FR/AC/A/Q/R` 编号不变。
