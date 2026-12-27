// 定长槽位 + 环绕下标 (#head/#count) 的 FIFO 环形缓冲区: push/shift 均 O(1) 且无每操作分配 (D-01)。
export class RingBuffer {
  // 状态全部放在 #private 字段, 只经原型 getter 暴露, 外部无法写入或注入同名属性 (D-02)。
  #capacity;
  #buf;
  #head;
  #count;
  #overflow;

  /**
   * @param {number} capacity 正整数(>0 的整数), 构造后固定不变
   * @throws {TypeError}  capacity 不是 number 类型
   * @throws {RangeError} capacity 是 number 但不是正整数(NaN/Infinity/小数/0/负数)
   */
  constructor(capacity) {
    if (typeof capacity !== 'number') {
      throw new TypeError('capacity must be a number');
    }
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer');
    }

    this.#capacity = capacity;
    this.#buf = new Array(capacity);
    this.#head = 0;
    this.#count = 0;
    this.#overflow = 0;
  }

  /**
   * @param {*} item 任意 JS 值, 原样保存(不比较、不克隆)
   * @returns {boolean} true = 已存入; false = 已满, 未存入且 overflow 加 1
   */
  push(item) {
    // 满时拒收而非覆盖最旧元素 (D-07)。
    if (this.#count === this.#capacity) {
      this.#overflow += 1;
      return false;
    }

    this.#buf[(this.#head + this.#count) % this.#capacity] = item;
    this.#count += 1;
    return true;
  }

  /**
   * @returns {*} 最早写入且仍存活的元素; 空缓冲返回 undefined(不抛错, overflow 不变)
   */
  shift() {
    if (this.#count === 0) {
      return undefined;
    }

    const item = this.#buf[this.#head];
    // 清空腾出的槽位, 避免长生命周期缓冲继续持有已出队的大对象引用 (D-05)。
    this.#buf[this.#head] = undefined;
    this.#head = (this.#head + 1) % this.#capacity;
    this.#count -= 1;
    return item;
  }

  /** @returns {number} 当前元素个数, 0 <= size <= capacity */
  get size() {
    return this.#count;
  }

  /** @returns {number} 自构造以来被拒绝的 push 累计次数, 单调不减 */
  get overflow() {
    return this.#overflow;
  }

  /** @returns {number} 构造时确定的固定容量 */
  get capacity() {
    return this.#capacity;
  }
}
