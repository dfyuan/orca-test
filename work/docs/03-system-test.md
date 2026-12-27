# 03 系统测试计划 — `src/ringbuf.mjs` 纯 JS 环形缓冲区

- 上游: `work/docs/01-req.md`(AC-01..AC-09, NFR-01..NFR-05), `work/docs/02-design.md`(§2 API、§3 语义表、§13 ST 清单)
- 被测: `src/ringbuf.mjs` → `test/ringbuf.test.mjs`; 执行者: `test-engineer`; 环境: 宿主 Node v24.16.0 Windows [事实], 纯 CPU/同步/无 I/O
- 说明: 模块无测试专用 API, 系统测试复用 `node:test` 用例, 本文按端到端验收视角做映射, 不新增测试代码

## 1. 规范命令与通过判据

- **命令**: `node --test test/*.test.mjs`(cwd=仓库根)。字面 `node --test test/` 在 Node v24.16.0 Windows 上把目录当模块解析 → `MODULE_NOT_FOUND`, exit 1, 已废弃(证据 `evidence/unit-test-2026-12-27.log:1-36` [事实])
- **通过判据**: exit 0; `tests 14 / pass 14 / fail 0 / skipped 0 / cancelled 0 / todo 0`(当前用例数 14, 随用例增删同步本文); 原始输出完整存 `evidence/sys-test-<YYYY-MM-DD>.log`(含 `# cmd:` 与 `# exit_code:`)
- **证据纪律**: 未运行/无输出 → `NOT-RUN`; 禁止把未运行写成 `PASS`; 禁止手改输出

## 2. 系统测试用例 (SYS)

"证据" = 规范命令原始输出中对应 `✔ <测试名>` 行, 落盘于 `evidence/sys-test-<date>.log`。

| SYS | 映射 | 输入 / 步骤 | 期望 | 通过判据 | 证据(ST) | 执行者 |
| --- | --- | --- | --- | --- | --- | --- |
| SYS-01 | AC-09, FR-08, NFR-02 | 动态 `import('../src/ringbuf.mjs')`, 查导出与原型 | 仅导出 `RingBuffer`; 原型上 `push`/`shift` 为函数, `size`/`overflow`/`capacity` 为 getter 无 setter; 无第三方导入 | ST-00 通过 | ST-00 | test-engineer |
| SYS-02 | AC-04, FR-07 | `cap=3`: push 1,2,3 → shift→1 → push 4 → shift→2 → push 5 → shift×3 | 总 shift 序列 `1..5`; `overflow===0`(0 次误拒收); `capacity===3`; 末态 `size===0`, 再 shift 为 `undefined` | ST-04 通过 | ST-04 | test-engineer |
| SYS-03 | AC-04, AC-02, FR-07, FR-02 | `cap=2`, 100 轮 push×2 → 每 10 轮插一次满拒收 → shift → push → shift×2 | 每轮 push 返回 `true`; 拒收恰 10 次且 `overflow===10`; 每轮末 `size===0`; 跨环绕 FIFO 保持 | ST-10 通过 | ST-10 | test-engineer |
| SYS-04 | AC-02, FR-02, FR-05 | `cap=3`, push 1,2,3 → push 4(满) | push 4 返回 `false`; `overflow===1`; `size===3`; 随后 shift 仍为 `1,2,3`; 清空后 `overflow===1` | ST-02 通过 | ST-02 | test-engineer |
| SYS-05 | AC-03, FR-03 | `cap=3` 空缓冲连续 3 次 `shift()` | 均返回 `undefined` 不抛错; `size===0`; `overflow===0`; `capacity===3` | ST-03 通过 | ST-03 | test-engineer |
| SYS-06 | AC-06, FR-01, FR-06 | `cap=1`: push a → push b → shift×2 | `capacity===1`; push a `true`; push b `false` 且 `overflow===1`; shift→`a`; 再 shift→`undefined`; `size===0` | ST-01 通过 | ST-01 | test-engineer |
| SYS-07 | AC-02, FR-05 | `cap=2`: 满后拒收 3 次 → shift 清空 → push 两次成功 → 再拒收 1 次 | `overflow` 3 → 清空后仍 3 → 成功 push 不变 → 4; 单调不减、不复位 | ST-08 通过 | ST-08 | test-engineer |
| SYS-08 | AC-01, FR-01 | 构造: `"3"`,`null`,`undefined`,`{}`,`true`; `0`,`-1`,`-0`,`1.5`,`NaN`,`Infinity`,`-Infinity`; 合法 `1`,`3`,`3.0`,`1e3` | 首组 `TypeError`; 次组 `RangeError`; 合法不抛且 `capacity` 等于该值, `size===0`,`overflow===0` | ST-05 通过 | ST-05 | test-engineer |
| SYS-09 | AC-05, FR-04..06 | 满/溢出状态下写 `size`/`overflow`/`capacity`(箭头函数内) | 三次均 `TypeError`; 三值不变; 实例无同名自有属性; 原型描述符 `set===undefined` | ST-06 通过 | ST-06 | test-engineer |
| SYS-10 | AC-07, FR-09 | push `undefined` → shift; 再 push `undefined,null,0,'',false` → 逐次 shift | 首轮 push `true`、`size===1`、shift `undefined`、`size===0`; 二轮 5 值按原值与顺序取回 | ST-07 通过 | ST-07 | test-engineer |
| SYS-11 | AC-08, FR-09 | push 对象/数组/函数后依次 shift | `Object.is` 同一引用; 键值/元素/函数结果未改; 末态 `size===0` | ST-09 通过 | ST-09 | test-engineer |
| SYS-12 | NFR-03, AC-02/04 | 两个不同容量实例(`2`/`3`)交替 push/shift/拒收 | 各自 `size`/`overflow`/顺序互不影响 | ST-11 通过 | ST-11 | test-engineer |
| SYS-13 | NFR-04, AC-02/03/04/07 | 差分: `cap=4`, 固定种子 LCG 生成 500 步 push/shift(池含 `undefined`/`NaN`/对象等 13 值), 逐步比对数组参考模型 | 每步 `push`/`shift` 返回值、`size`、`overflow` 与模型一致; 排空后 `size===0` 且再 shift `undefined` | ST-12 通过 | ST-12 | test-engineer |
| SYS-14 | NFR-01, NFR-03 | 稳定性 soak(纯 CPU): SYS-03(约 600 次操作) + SYS-13(500 步), 合计 ≥1000 次确定性操作, 无随机库/定时器 | 全部断言通过; 重复执行结果一致; 总耗时在百毫秒量级(不承诺基准数值) | ST-10 与 ST-12 均通过, 重复运行 exit 0 | ST-10 + ST-12 | test-engineer |
| SYS-15 | AC-02, AC-04, FR-02, FR-07 | `cap=2`: push `a`,`b` → shift→`a` → push `c` → shift×2 | push c `true`; 期间 `size===2`,`overflow===0`; shift 序列 `b,c`; 末态 `size===0`(设计 §3 S-10 槽位复用) | `S-10 ...` 测试通过 | S-10 | test-engineer |

**当前状态(2026-12-27)**: 14 个用例全部实际运行通过(`tests 14 / pass 14 / fail 0`, exit 0), 原始输出 `evidence/unit-test-2026-12-27-r2.log:1-25`; 因此 SYS-01..SYS-15 状态 = `PASS(证据见 r2 日志)`。本文命名的 `evidence/sys-test-<date>.log` 尚未落盘 → 该文件 = `NOT-RUN(待 test-engineer 以规范名重跑落盘)`。

## 3. 回归矩阵(SYS → 测试文件名 → 命令)

统一命令 `node --test test/*.test.mjs`, 文件 `test/ringbuf.test.mjs`:

| SYS | 测试名(精确) |
| --- | --- |
| SYS-01 | `ST-00 module shape: named export RingBuffer, methods and getters on prototype` |
| SYS-02 | `ST-04 wrap-around keeps FIFO order` |
| SYS-03, SYS-14 | `ST-10 100 rounds of wrap-around FIFO with full-state rejections` |
| SYS-04 | `ST-02 full push returns false, increments overflow, keeps existing elements` |
| SYS-05 | `ST-03 empty shift returns undefined and changes no state` |
| SYS-06 | `ST-01 capacity=1 boundary` |
| SYS-07 | `ST-08 overflow accumulates and never resets` |
| SYS-08 | `ST-05 invalid capacity: non-number throws TypeError, non-positive-integer number throws RangeError` |
| SYS-09 | `ST-06 size/overflow/capacity are read-only getters without setters` |
| SYS-10 | `ST-07 stores undefined and falsy values; size distinguishes stored undefined from empty` |
| SYS-11 | `ST-09 object/array/function stored and returned by reference, unmodified` |
| SYS-12 | `ST-11 two RingBuffer instances are independent` |
| SYS-13, SYS-14 | `ST-12 differential against array reference model with deterministic sequence` |
| SYS-15 | `S-10 capacity=2: reuse slot freed by shift, FIFO order preserved` |

## 4. 不适用 / 无硬件

宿主侧纯 JS 数据结构, 下列项一律 **N/A, 不产证据、不得写成 PASS**: 板级 bring-up/烧录/adb/串口; 时钟/电源/复位/启动链/看门狗; ISR/并发/锁, DMA/cache, Worker/SharedArrayBuffer 共享; DTS/pinmux; flash/OTA; 时序与性能实测数值(NFR-01 仅代码审查); 浏览器打包/TS 类型/npm 发布/原生 addon; 依赖安装与编译步骤(NFR-02/05)。无寄存器、引脚、时序事实可引用, 不引入任何硬件数值。

## 5. 已知偏差与后续

- `01-req.md` NFR-04 与 `opencode.jsonc` `/unit-test` 模板仍写旧命令 `node --test test/`; 以本文 §1 为准, 待对应 owner 同步(本阶段未改)
- 用例数从 13 增至 14: 新增 `S-10` 用例(命名沿用设计 §3 语义表 ID, 非 `ST-` 前缀); 回归/自动化过滤若按名称前缀匹配需注意
- 可选后续(均 `NOT-RUN`, 不在本次范围): 大容量(1e5)与长 soak(1e6 步)、`structuredClone` 行为记录
