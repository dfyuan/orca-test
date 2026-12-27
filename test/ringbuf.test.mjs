// RingBuffer 单元测试: 对照 work/docs/02-design.md §2 公共 API、§3 语义 S-01..S-13 与 §13 ST-00..ST-12。
// 只断言公共可观测面 (push/shift 返回值 + size/overflow/capacity getter), 不依赖 #private 字段名。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RingBuffer } from '../src/ringbuf.mjs';

test('ST-00 module shape: named export RingBuffer, methods and getters on prototype', async () => {
  const mod = await import('../src/ringbuf.mjs');
  assert.deepEqual(Object.keys(mod), ['RingBuffer']);
  assert.equal(typeof mod.RingBuffer, 'function');
  assert.equal(typeof RingBuffer.prototype.push, 'function');
  assert.equal(typeof RingBuffer.prototype.shift, 'function');

  for (const name of ['size', 'overflow', 'capacity']) {
    const desc = Object.getOwnPropertyDescriptor(RingBuffer.prototype, name);
    assert.ok(desc, `${name} must be defined on RingBuffer.prototype`);
    assert.equal(typeof desc.get, 'function', `${name} must have a getter`);
    assert.equal(desc.set, undefined, `${name} must not have a setter`);
  }
});

test('ST-01 capacity=1 boundary', () => {
  const rb = new RingBuffer(1);
  assert.equal(rb.capacity, 1);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 0);

  assert.equal(rb.push('a'), true);
  assert.equal(rb.size, 1);
  assert.equal(rb.push('b'), false);
  assert.equal(rb.overflow, 1);
  assert.equal(rb.size, 1);

  assert.equal(rb.shift(), 'a');
  assert.equal(rb.size, 0);
  // head 已前移后复用同一槽位
  assert.equal(rb.push('c'), true);
  assert.equal(rb.size, 1);
  assert.equal(rb.shift(), 'c');
  assert.equal(rb.size, 0);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
});

test('ST-02 full push returns false, increments overflow, keeps existing elements', () => {
  const rb = new RingBuffer(3);
  assert.equal(rb.push(1), true);
  assert.equal(rb.push(2), true);
  assert.equal(rb.push(3), true);
  assert.equal(rb.size, 3);

  assert.equal(rb.push(4), false);
  assert.equal(rb.overflow, 1);
  assert.equal(rb.size, 3);

  assert.equal(rb.shift(), 1);
  assert.equal(rb.shift(), 2);
  assert.equal(rb.shift(), 3);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 1);
});

test('ST-03 empty shift returns undefined and changes no state', () => {
  const rb = new RingBuffer(3);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 0);

  assert.equal(rb.shift(), undefined);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 0);
  assert.equal(rb.capacity, 3);
});

test('ST-04 wrap-around keeps FIFO order', () => {
  const rb = new RingBuffer(3);
  assert.equal(rb.push(1), true);
  assert.equal(rb.push(2), true);
  assert.equal(rb.push(3), true);
  assert.equal(rb.shift(), 1);
  // 容量 3 下要保住 2,3,4,5 的 FIFO 序列, 必须先 shift 取走 2 再 push 5, 否则 push 5 会因满被拒; capacity 保持 3。
  assert.equal(rb.push(4), true);
  assert.equal(rb.shift(), 2);
  assert.equal(rb.push(5), true);
  assert.equal(rb.overflow, 0);

  assert.equal(rb.shift(), 3);
  assert.equal(rb.shift(), 4);
  assert.equal(rb.shift(), 5);
  assert.equal(rb.size, 0);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
});

test('ST-05 invalid capacity: non-number throws TypeError, non-positive-integer number throws RangeError', () => {
  const label = (v) => (Object.is(v, -0) ? '-0' : String(v));
  for (const value of ['3', null, undefined, {}, true, Symbol('s'), 1n, () => 1]) {
    assert.throws(() => new RingBuffer(value), TypeError, `capacity=${label(value)}`);
  }
  for (const value of [0, -1, -0, 1.5, NaN, Infinity, -Infinity]) {
    assert.throws(() => new RingBuffer(value), RangeError, `capacity=${label(value)}`);
  }
  for (const value of [1, 3, 3.0, 1e3]) {
    let rb;
    assert.doesNotThrow(() => {
      rb = new RingBuffer(value);
    });
    assert.equal(rb.capacity, value);
    assert.equal(rb.size, 0);
    assert.equal(rb.overflow, 0);
  }
});

test('ST-06 size/overflow/capacity are read-only getters without setters', () => {
  const rb = new RingBuffer(3);
  rb.push(1);
  rb.push(2);
  rb.push(3);
  rb.push(4);
  assert.equal(rb.size, 3);
  assert.equal(rb.overflow, 1);
  assert.equal(rb.capacity, 3);

  // 赋值必须包在箭头函数内: ESM 为严格模式, 直接赋值会在模块加载阶段抛错。
  assert.throws(() => {
    rb.size = 9;
  }, TypeError);
  assert.throws(() => {
    rb.overflow = 0;
  }, TypeError);
  assert.throws(() => {
    rb.capacity = 9;
  }, TypeError);

  assert.equal(rb.size, 3);
  assert.equal(rb.overflow, 1);
  assert.equal(rb.capacity, 3);
  assert.equal(Object.hasOwn(rb, 'size'), false);
  assert.equal(Object.hasOwn(rb, 'overflow'), false);
  assert.equal(Object.hasOwn(rb, 'capacity'), false);

  for (const name of ['size', 'overflow', 'capacity']) {
    const desc = Object.getOwnPropertyDescriptor(RingBuffer.prototype, name);
    assert.ok(desc);
    assert.equal(typeof desc.get, 'function');
    assert.equal(desc.set, undefined);
  }
});

test('ST-07 stores undefined and falsy values; size distinguishes stored undefined from empty', () => {
  const rb = new RingBuffer(5);
  assert.equal(rb.push(undefined), true);
  assert.equal(rb.size, 1);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 0);

  assert.equal(rb.push(undefined), true);
  assert.equal(rb.push(null), true);
  assert.equal(rb.push(0), true);
  assert.equal(rb.push(''), true);
  assert.equal(rb.push(false), true);
  assert.equal(rb.size, 5);

  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 4);
  assert.equal(rb.shift(), null);
  assert.equal(rb.shift(), 0);
  assert.equal(rb.shift(), '');
  assert.equal(rb.shift(), false);
  assert.equal(rb.size, 0);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.size, 0);
});

test('ST-08 overflow accumulates and never resets', () => {
  const rb = new RingBuffer(2);
  assert.equal(rb.push(1), true);
  assert.equal(rb.push(2), true);
  assert.equal(rb.push(3), false);
  assert.equal(rb.push(4), false);
  assert.equal(rb.push(5), false);
  assert.equal(rb.overflow, 3);
  assert.equal(rb.size, 2);

  assert.equal(rb.shift(), 1);
  assert.equal(rb.shift(), 2);
  assert.equal(rb.size, 0);
  assert.equal(rb.overflow, 3);

  assert.equal(rb.push(6), true);
  assert.equal(rb.overflow, 3);
  assert.equal(rb.push(7), true);
  assert.equal(rb.overflow, 3);
  assert.equal(rb.push(8), false);
  assert.equal(rb.overflow, 4);
  assert.equal(rb.size, 2);
});

test('ST-09 object/array/function stored and returned by reference, unmodified', () => {
  const obj = { a: 1, nested: { b: 2 } };
  const arr = [1, 2, 3];
  const fn = () => 42;
  const rb = new RingBuffer(3);

  assert.equal(rb.push(obj), true);
  assert.equal(rb.push(arr), true);
  assert.equal(rb.push(fn), true);

  const gotObj = rb.shift();
  assert.equal(Object.is(gotObj, obj), true);
  const gotArr = rb.shift();
  assert.equal(Object.is(gotArr, arr), true);
  const gotFn = rb.shift();
  assert.equal(Object.is(gotFn, fn), true);

  assert.deepEqual(obj, { a: 1, nested: { b: 2 } });
  assert.deepEqual(arr, [1, 2, 3]);
  assert.equal(fn(), 42);
  assert.equal(rb.size, 0);
});

test('ST-10 100 rounds of wrap-around FIFO with full-state rejections', () => {
  const rb = new RingBuffer(2);
  let rejections = 0;

  for (let i = 0; i < 100; i++) {
    assert.equal(rb.push(i), true);
    assert.equal(rb.push(-i - 1), true);
    assert.equal(rb.size, 2);

    if (i % 10 === 0) {
      assert.equal(rb.push(i + 500), false);
      rejections += 1;
      assert.equal(rb.size, 2);
      assert.equal(rb.overflow, rejections);
    }

    assert.equal(rb.shift(), i);
    // 腾出 1 格后写入, 跨越底层数组末端后 head/count 仍须保持顺序
    assert.equal(rb.push(i + 1000), true);
    assert.equal(rb.shift(), -i - 1);
    assert.equal(rb.shift(), i + 1000);
    assert.equal(rb.size, 0);
  }

  assert.equal(rb.overflow, rejections);
  assert.equal(rejections, 10);
});

test('S-10 capacity=2: reuse slot freed by shift, FIFO order preserved', () => {
  const rb = new RingBuffer(2);
  assert.equal(rb.push('a'), true);
  assert.equal(rb.push('b'), true);
  assert.equal(rb.shift(), 'a');
  assert.equal(rb.push('c'), true);
  assert.equal(rb.size, 2);
  assert.equal(rb.overflow, 0);
  assert.equal(rb.shift(), 'b');
  assert.equal(rb.shift(), 'c');
  assert.equal(rb.size, 0);
});

test('ST-11 two RingBuffer instances are independent', () => {
  const a = new RingBuffer(2);
  const b = new RingBuffer(3);

  assert.equal(a.push('a1'), true);
  assert.equal(a.push('a2'), true);
  assert.equal(a.push('a3'), false);
  assert.equal(a.overflow, 1);
  assert.equal(b.overflow, 0);
  assert.equal(b.size, 0);

  assert.equal(b.push('b1'), true);
  assert.equal(b.push('b2'), true);
  assert.equal(b.push('b3'), true);
  assert.equal(b.push('b4'), false);
  assert.equal(b.overflow, 1);
  assert.equal(a.overflow, 1);

  assert.equal(a.shift(), 'a1');
  assert.equal(b.shift(), 'b1');
  assert.equal(a.shift(), 'a2');
  assert.equal(a.size, 0);
  assert.equal(b.size, 2);
  assert.equal(a.shift(), undefined);
  assert.equal(b.shift(), 'b2');
  assert.equal(b.shift(), 'b3');
  assert.equal(b.size, 0);
  assert.equal(b.overflow, 1);
});

test('ST-12 differential against array reference model with deterministic sequence', () => {
  const capacity = 4;
  const rb = new RingBuffer(capacity);
  const model = { items: [], overflow: 0 };

  // 固定种子的 LCG, 不依赖随机库; 序列完全确定。
  let seed = 0x5eed1234;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };

  const pool = [
    0, 1, -1, undefined, null, '', 'x', false, true, NaN,
    { id: 1 }, [1, 2], () => 7,
  ];

  for (let step = 0; step < 500; step++) {
    const value = pool[nextRand() % pool.length];
    const isPush = nextRand() % 3 !== 0;

    if (isPush) {
      let expected;
      if (model.items.length === capacity) {
        model.overflow += 1;
        expected = false;
      } else {
        model.items.push(value);
        expected = true;
      }
      assert.equal(rb.push(value), expected);
    } else {
      const expected = model.items.length === 0 ? undefined : model.items.shift();
      assert.equal(rb.shift(), expected);
    }

    assert.equal(rb.size, model.items.length);
    assert.equal(rb.overflow, model.overflow);
  }

  while (model.items.length > 0) {
    assert.equal(rb.shift(), model.items.shift());
  }
  assert.equal(rb.size, 0);
  assert.equal(rb.shift(), undefined);
  assert.equal(rb.overflow, model.overflow);
});
