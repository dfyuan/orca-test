# 02 设计 — `src/ringbuf.mjs` 纯 JS 环形缓冲区

- 上游: `work/docs/01-req.md`(FR-01..FR-09, NFR-01..NFR-05, AC-01..AC-09, A-01..A-09, Q-01..Q-03, R-01..R-03)
- 标注约定: **[事实]** 已确认 / **[假设]** 见 01-req 假设表 / **[设计]** 本设计决策
- 硬件接口: 无。纯宿主侧 JS, 不涉及寄存器、时钟、引脚、DMA、中断、启动链
- 设计评审清单(`embedded-design-review`): **不触发** — 不涉及 boot/clock/power/reset、ISR/并发、DMA/cache、DTS/pinmux、flash/OTA、时序关键路径; 仅保留通用风险 R-01..R-05

## 1. 架构与数据流

单文件单类, 无子模块:

```
调用方 ──push(item)──▶ RingBuffer ──(未满)写入 #buf[(#head+#count)%#capacity], #count++
                          │
                          ├──(已满) 不写入, #overflow++, 返回 false
调用方 ◀──shift()───── RingBuffer ──(非空)取 #buf[#head], 该槽清为 undefined,
                          │            #head=(#head+1)%#capacity, #count--
                          └──(空) 返回 undefined, 状态不变
状态读取: size / overflow / capacity (只读 getter)
```

### 内部状态 [设计]

| 字段 | 类型 | 含义 | 初值 |
| --- | --- | --- | --- |
| `#capacity` | number | 固定容量, 构造后不变 | 构造参数 |
| `#buf` | Array | 定长 `capacity` 的槽位数组, 只按下标读写 | `new Array(capacity)`(全部 `undefined`) |
| `#head` | number | 最早存活元素的下标(仅 `#count > 0` 时有意义) | `0` |
| `#count` | number | 当前存活元素个数 | `0` |
| `#overflow` | number | 被拒绝的 `push` 累计次数 | `0` |

### 关键算法 [设计]

```
push(item):
  if #count === #capacity:  #overflow += 1; return false
  #buf[(#head + #count) % #capacity] = item
  #count += 1
  return true

shift():
  if #count === 0: return undefined
  item = #buf[#head]
  #buf[#head] = undefined            // 清槽, 避免长生命周期缓冲持有大对象引用 (D-05)
  #head = (#head + 1) % #capacity
  #count -= 1
  return item
```

`(#head + #count) % #capacity` 的两个操作数均非负, 不涉及 JS 负数取模陷阱。

### 备选方案与决策 (ADR)

| ID | 决策 | 备选 | 理由 | 状态 |
| --- | --- | --- | --- | --- |
| D-01 | 定长数组 + `#head` + `#count` 环绕 | (b) 普通数组 + 内置 `Array.prototype.shift()`; (c) 单链表 | (b) 每次 `shift` 为 O(n) 搬移, 违反 NFR-01; (c) O(1) 但每元素一次节点分配, 与 NFR-01 "无每操作分配" 冲突, 且无容量环绕概念, 更复杂 | 采纳 |
| D-02 | 只读属性用**原型 getter、无 setter**; 状态用 `#private` 字段 | (a) 实例上 `Object.freeze` + 公有属性; (b) 实例上 `Object.defineProperty` | getter 无 setter + `#private` 同时挡住外部改写与属性注入; ESM 严格模式下赋值直接抛 `TypeError`(AC-05)。(b) 每实例重复定义属性, 无收益 | 采纳 |
| D-03 | 构造校验: `typeof c !== 'number'` → `TypeError`; `!Number.isInteger(c) || c <= 0` → `RangeError` | 统一抛 `RangeError`; 或静默截断/接受字符串 | 与 JS 内建(如 TypedArray 长度)的分类一致; `Number.isInteger` 天然拒收 `"3"`、`null`、`NaN`、`Infinity`、`1.5`、`true`; `3.0 === 3` 合法 (R-02, A-01) | 采纳 |
| D-04 | 包含 `get capacity()` | 不暴露容量 | 原需求标注 "maybe"; 成本 3 行, 便于调用方/测试自省边界 (A-03) | 采纳 |
| D-05 | `shift` 时把腾出的槽位写回 `undefined` | 保留旧引用 | 否则缓冲长期存活时会持有已出队的大对象, 造成内存滞留 | 采纳 |
| D-06 | 只提供 ESM **命名导出** `RingBuffer`; 不提供迭代器/`toArray`/`peek`/`clear` | 加迭代器或默认导出 | 范围外(01-req §1); 缺省不添加未要求 API | 采纳 |
| D-07 | 满时拒绝写入(不覆盖最旧元素) | 覆盖最旧元素并返回 true | 用户明确 "push 满时返回 false 并累加 overflow 计数" (A-02) | 采纳 |

## 2. 公共 API(冻结契约)

`driver-engineer` 与 `test-engineer` 均以本块为准; 任何偏差须先改本文件。

```js
// src/ringbuf.mjs

export class RingBuffer {
  /**
   * @param {number} capacity 正整数(>0 的整数), 固定不变
   * @throws {TypeError}  capacity 不是 number 类型
   * @throws {RangeError} capacity 是 number 但不是正整数(NaN/Infinity/小数/0/负数)
   */
  constructor(capacity);

  /**
   * @param {*} item 任意 JS 值(含 undefined/null/对象), 按原样保存, 不比较不克隆
   * @returns {boolean} true = 已存入; false = 已满, 未存入且 overflow 加 1
   */
  push(item);

  /**
   * @returns {*} 最早写入且仍存活的元素; 空缓冲返回 undefined(不抛错, overflow 不变)
   */
  shift();

  /** @returns {number} 当前元素个数; 0 <= size <= capacity; 只读 getter(无 setter) */
  get size();

  /** @returns {number} 自构造以来被拒绝的 push 累计次数; 只增不减; 只读 getter(无 setter) */
  get overflow();

  /** @returns {number} 构造时确定的固定容量; 只读 getter(无 setter) */
  get capacity();
}
```

- 无默认导出, 无其他导出符号 [设计]
- `push`/`shift` 是 `RingBuffer.prototype` 上的普通方法(依赖 `this`), 不要求支持解构后独立调用 [设计]

## 3. 语义表(边界用例)

| # | 操作 | 操作前状态 | 返回 | 操作后状态 |
| --- | --- | --- | --- | --- |
| S-01 | `new RingBuffer(3)` | — | 实例 | `size=0, overflow=0, capacity=3` |
| S-02 | `push(a)` | 未满 | `true` | 元素写入 `(#head+#count)%cap`, `size+1` |
| S-03 | `push(d)` | 已满(`size === capacity`) | `false` | `overflow+1`, `size` 不变, 原有元素及顺序不变, `#head` 不变 |
| S-04 | `shift()` | 非空 | 最早写入的存活元素 | 该槽清为 `undefined`, `head=(head+1)%cap`, `size-1`, `overflow` 不变 |
| S-05 | `shift()` | 空(`size === 0`) | `undefined` | 无变化(不抛错, `overflow` 不变) |
| S-06 | `push(x)` | 刚 `shift` 腾出至少 1 个位置 | `true` | 写入腾出的位置(下标 `(#head+#count)%cap`), 不影响仍存活元素 |
| S-07 | `push(undefined)` | 未满 | `true` | `size+1`; 随后 `shift()` 返回 `undefined` 且 `size` 减 1 — 调用方须用 `size` 区分"存了 undefined"与"空"(R-01) |
| S-08 | `capacity = 1` | 空 | — | `push(a)` → `true`; `push(b)` → `false`, `overflow=1`; `shift()` → `a`; `shift()` → `undefined` |
| S-09 | 多次环绕 | `capacity = 3`: `push 1,2,3` → `shift→1` → `push 4` → `shift→2` → `push 5`(满) | — | `shift` 依次返回 `3,4,5`(总序列 `1..5`); `overflow=0`; `capacity` 恒为 3; 全程 0 次误拒收(FIFO 跨环绕保持) |
| S-10 | `push(a)` 后 `push(b)` 满, `shift` 取 `a`, 再 `push(c)` | 满 → 腾 1 格 | — | `shift` 顺序为 `b, c`(不因覆盖错位) |
| S-11 | 读 `size`/`overflow`/`capacity` | 任意 | 对应数值 | 无副作用 |
| S-12 | 赋值 `rb.size = 9` / `rb.overflow = 0` / `rb.capacity = 9` | 任意, 严格模式(ESM 恒严格) | 抛 `TypeError` | 内部值不变 |
| S-13 | 两个独立实例交替操作 | — | — | 状态互不影响(NFR-03) |

## 4. 不变量(实现与测试须保持)

- **I-1** `#capacity` 为整数且 `>= 1`, 构造后不变
- **I-2** `0 <= #count <= #capacity`; `size === #count`
- **I-3** `0 <= #head < #capacity`
- **I-4** `#buf.length === #capacity`
- **I-5**(FIFO 顺序) 对任意 `k ∈ [0, #count)`, 第 `k` 早写入且仍存活的元素位于 `#buf[(#head + k) % #capacity]`
- **I-6** `#overflow` 为非负整数; 仅当已满时的 `push` 使其 `+1`, 其余操作(含 `shift` 清空)不复位
- **I-7**(清槽) `#buf` 中不在存活窗口 `{ (#head + k) % #capacity | 0 <= k < #count }` 内的槽位全为 `undefined`
- **I-8** `overflow`、`capacity`、`size` 外部不可写(原型 getter 无 setter, 状态在 `#private` 字段)

## 5. 复杂度与资源预算

- `push` / `shift` / 三个 getter: **O(1)** 时间, 每次操作不分配对象(仅构造时 `new Array(capacity)` 一次) [设计目标, 未实测 — NFR-01]
- 内存: O(capacity) 槽位数组, 不随操作次数增长 [设计目标]
- 无定时器、无 I/O、无异步、无全局状态 [事实: 纯同步函数]

## 6. 并发与缓冲归属

- 单线程同步使用; 无锁、无原子性需求 [假设 A-06]
- 实例不跨 Worker 共享(结构化克隆不会保留类实例与方法), 不在需求范围内
- 缓冲区所有权归调用方; 模块不保留任何全局引用

## 7. 错误处理与恢复

| 场景 | 行为 | 依据 |
| --- | --- | --- |
| `capacity` 非 number(`"3"`, `null`, `undefined`, `{}`, `true`) | 构造抛 `TypeError` | D-03, AC-01 |
| `capacity` 为 number 但非正整数(`0`, `-1`, `1.5`, `NaN`, `Infinity`, `-Infinity`) | 构造抛 `RangeError` | D-03, AC-01 |
| `capacity` 为 `3.0` / `1e3` 等整数值 number | 合法 | D-03 |
| 满时 `push` | 返回 `false` 并累加 `overflow`, 不抛错 | FR-02 |
| 空时 `shift` | 返回 `undefined`, 不抛错 | FR-03 |
| 写只读属性 | 严格模式(ESM)抛 `TypeError`; 属性值不变 | D-02, AC-05 |
| 无其他可恢复/降级路径 | 无 | 纯数据结构 |

无重试、无看门狗、无回滚需求(NFR-03)。

## 8. 构建、配置与集成

- **无构建步骤**: 纯 ESM, Node 直接执行; 无 `package.json` 依赖, 无 native addon, 无需 gcc [事实]
- 集成点: `import { RingBuffer } from '../src/ringbuf.mjs'`(相对测试目录 `test/`); 调用方无需任何配置
- `opencode.jsonc` 已放行 `node --test*` 与 `node test/*` 权限, 测试可直接运行 [事实]

## 9. 可观测性与可测试性

- 唯一可观测面: `size` / `overflow` / `capacity` 三个 getter + `push` / `shift` 返回值; 无日志、无调试钩子、无测试专用 API [设计]
- 纯内存、无 I/O、确定性, 可直接在宿主 Node 上单测, 无需 mock
- 规范验证命令: `node --test test/*.test.mjs`(由 `test-engineer` 执行, 原始输出保存到 `evidence/`, 匹配 `opencode.jsonc` 权限 `node --test*`)。[事实] 字面 `node --test test/` 在 Node v24.16.0 Windows 上以目录为位置参数时被当作模块加载, runner 报 `MODULE_NOT_FOUND` 退出码 1, 故**废弃**该写法

## 10. 安全与生产限制

无凭据、无网络、无文件访问、无执行外部输入。不适用。

## 11. 风险

| ID | 风险 | 缓解 / 覆盖 |
| --- | --- | --- |
| R-01 | 存 `undefined` 与空 `shift` 都返回 `undefined` | 文档要求用 `size` 区分; ST-07 |
| R-02 | 容量校验误收 `"3"`/`1.5`/`Infinity` | D-03 检查式; ST-05 逐项 |
| R-03 | 环绕下标错误 | I-5 不变量; ST-04 / ST-10 / ST-11 |
| R-04 | 测试写只读属性时若未在函数内赋值, 语法上会被 Node 直接拒绝或行为不符预期 | 测试须写成 `assert.throws(() => { rb.size = 9; }, TypeError)`; ST-06 |
| R-05 | 实现用普通字段而非 `#private`, 外部 `rb.size = 1` 不会抛错或会覆盖 | 明令 D-02 用 `#private` + 原型 getter; ST-06 同时检查 `Object.getOwnPropertyDescriptor(RingBuffer.prototype, 'size')` 无 `setter` |

## 12. 决策与 G3

- 关键决策: D-01..D-07(见 §1)
- 上游开放问题处理: Q-01 → D-03, Q-02 → D-04, Q-03 → 不纳入(D-06)
- **G3(人工确认)**: 本玩具闭环由用户一次性授权; 无硬件门。若后续有异议, 回退点: Q-01 改 D-03 一处校验 + ST-05; Q-02 删 `get capacity()` + ST-06 对应断言

## 13. Handoff Plan

写入范围互不重叠, 可并行; 契约以本文 §2 为准。

| # | Agent | 产出文件 | 内容 |
| --- | --- | --- | --- |
| 1 | `driver-engineer` | `src/ringbuf.mjs` | 按 §1 结构与 §2 API 实现 `RingBuffer`, 遵守 §3 语义表、§4 不变量 I-1..I-8、§7 错误行为; 用 `#private` 字段、原型 getter、D-05 清槽; 仅命名导出 |
| 2 | `test-engineer` | `test/ringbuf.test.mjs` | 用 `node:test` + `node:assert/strict` 编写 ST-00..ST-12(见下表); 从 `../src/ringbuf.mjs` 命名导入 |
| 3 | `build-engineer` | (无) | 无构建步骤、无依赖安装、无编译; 不产出文件 |

**验证方法**: `node --test test/*.test.mjs` 退出码 0, ST-00..ST-12 与追加的 `S-10` 用例(见下表后注)全部通过且无跳过; 原始输出存 `evidence/`。禁止宣称未实际运行的用例通过。注: 目录形式 `node --test test/` 在 Node v24.16.0 Windows 上因目录被当作模块解析而 `MODULE_NOT_FOUND` 失败, 不得作为验证命令。

**测试用例清单(用例 ID 沿线到 AC)**

| ST | 覆盖 AC | 用例内容 |
| --- | --- | --- |
| ST-00 | AC-09, FR-08 | 模块形状: 命名导出 `RingBuffer` 为函数; 原型上存在 `push`/`shift` 方法; `size`/`overflow`/`capacity` 为原型 getter(有 `get` 无 `set`) |
| ST-01 | AC-06, FR-01, FR-06 | 容量边界 `capacity=1`: `capacity===1`; `push(a)===true`; `push(b)===false`; `overflow===1`; `size===1`; `shift()===a`; `shift()===undefined`; `size===0` |
| ST-02 | AC-02, FR-02, FR-05 | 满 push + overflow: `capacity=3`, push 1,2,3 后 push 4 → 返回 `false`, `overflow===1`, `size===3`; 随后 `shift` 顺序仍为 `1,2,3`; 第 4 个元素未存入 |
| ST-03 | AC-03, FR-03 | 空缓冲 `shift()` → `undefined`, `size===0`, `overflow===0`; 重复 `shift()` 两次均 `undefined` 且 `overflow` 仍为 0 |
| ST-04 | AC-04, FR-07 | 环绕顺序: `capacity=3`; push 1,2,3; shift→1; push 4; shift→2; push 5; shift 序列为 `3,4,5`(总序列 `1,2,3,4,5`); 全程 `overflow===0`(无错误拒收); `capacity===3`; 末态 `size===0`, 再 `shift()` 为 `undefined` |
| ST-05 | AC-01, FR-01 | 非法容量: `"3"`, `null`, `undefined`, `{}`, `true` → 抛 `TypeError`; `0`, `-1`, `-0`, `1.5`, `NaN`, `Infinity`, `-Infinity` → 抛 `RangeError`; 合法值 `1`, `3`, `3.0`, `1e3` 不抛错且 `capacity` 等于该值 |
| ST-06 | AC-05, FR-04, FR-05, FR-06 | 只读属性: 各自 `assert.throws(() => { rb.size = 9; }, TypeError)` 等三条; 赋值失败后 `size`/`overflow`/`capacity` 原值不变; 原型描述符无 `setter`; 已存在 `size` 时尝试写入失败不新增自有属性(`Object.hasOwn(rb,'size')===false`) |
| ST-07 | AC-07, FR-09 | `push(undefined)` 返回 `true` 且 `size===1`; `push(null)`/`push(0)`/`push('')`/`push(false)` 均 `true`; `shift()` 依次取回原值 |
| ST-08 | AC-02, FR-05 | `overflow` 累计且不复位: `capacity=2`, push 1,2 后连续 3 次被拒 push → `overflow===3`; `shift()`、`shift()` 清空后 `overflow` 仍为 3; 再 push 成功不改变 `overflow`; 再次满拒绝 → 4 |
| ST-09 | AC-08, FR-09 | 引用透传: push 对象/数组/函数后 `shift() === 原引用`(`Object.is`); 缓冲不克隆不改写(比较对象键值不变) |
| ST-10 | AC-04, FR-07 | 反复环绕 FIFO: `capacity=2`, 循环 100 次 `push(i)`/`shift()` 交替并校验每次 `push` 返回 `true`、`shift` 返回 `i`; 中间穿插满态拒绝, 校验 `overflow` 与拒绝次数一致 |
| ST-11 | NFR-03 | 实例独立: 两个 `RingBuffer` 实例交替 `push`/`shift`, 各自 `size`/`overflow`/元素顺序互不影响; 一个实例被拒绝 push 不改变另一个的 `overflow` |
| ST-12 | NFR-04 | 任意序列与参考模型一致(已实现): 用数组参考模型(满拒收 + 计数)对固定种子 LCG 生成的 500 步确定性序列(不用随机库)逐操作比对 `push` 返回值、`shift` 返回值、`size`、`overflow` |

注: 实现时在 `test/ringbuf.test.mjs` 追加用例 `S-10 capacity=2: reuse slot freed by shift, FIFO order preserved`, 覆盖 §3 语义表 S-10(槽位复用); 该用例沿用语义表 ID 而非 `ST-` 前缀。当前测试文件共 14 个用例, 证据 `evidence/unit-test-2026-12-27-r2.log`; 系统测试映射见 `work/docs/03-system-test.md`。

- **Risk**: 只读属性测试必须包在箭头函数里(否则在严格模式下模块加载即抛错, 导致整套用例崩溃, R-04); `push(undefined)` 与空 `shift` 返回值相同, 断言须同时检查 `size`(ST-07); 不要在测试里依赖私有字段名。
- **Test**: `node --test test/*.test.mjs` 退出码 0, 全部 ST 通过, 输出存档 `evidence/`; 实现文件与测试文件都不引入除 `node:` 内置以外的导入。
