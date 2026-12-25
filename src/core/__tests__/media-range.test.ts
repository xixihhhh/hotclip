import { describe, it, expect, vi } from "vitest";
import { Readable } from "stream";
import { mkdtempSync, writeFileSync, rmSync, createReadStream } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { resolveByteRange, readableToWebStream } from "../media-range";

describe("resolveByteRange", () => {
  const SIZE = 1000;

  it("无 Range 头 → 整文件 200", () => {
    expect(resolveByteRange(null, SIZE)).toEqual({ start: 0, end: 999, status: 200 });
    expect(resolveByteRange("", SIZE)).toEqual({ start: 0, end: 999, status: 200 });
  });

  it("bytes=a-b → 闭区间分段;终点越界截到文件尾", () => {
    expect(resolveByteRange("bytes=0-499", SIZE)).toEqual({ start: 0, end: 499, status: 206 });
    expect(resolveByteRange("bytes=500-99999", SIZE)).toEqual({ start: 500, end: 999, status: 206 });
  });

  it("bytes=a- → 从 a 到文件尾(拖进度条的主形态)", () => {
    expect(resolveByteRange("bytes=200-", SIZE)).toEqual({ start: 200, end: 999, status: 206 });
  });

  it("bytes=-n → 末尾 n 字节(mp4 找 moov atom 用)", () => {
    expect(resolveByteRange("bytes=-100", SIZE)).toEqual({ start: 900, end: 999, status: 206 });
    // n 超过文件大小 → 整文件但仍是 206
    expect(resolveByteRange("bytes=-5000", SIZE)).toEqual({ start: 0, end: 999, status: 206 });
  });

  it("不可满足的范围 → null(调用方回 416)", () => {
    expect(resolveByteRange("bytes=1000-", SIZE)).toBeNull();
    expect(resolveByteRange("bytes=800-200", SIZE)).toBeNull();
  });

  it("不识别的形态按整文件处理(不 5xx)", () => {
    expect(resolveByteRange("bytes=0-499,600-999", SIZE)).toEqual({ start: 0, end: 999, status: 200 });
    expect(resolveByteRange("items=0-1", SIZE)).toEqual({ start: 0, end: 999, status: 200 });
  });

  it("0 字节文件:无 Range 回 200(长度 0),带 Range 回 null(416)", () => {
    expect(resolveByteRange(null, 0)).toEqual({ start: 0, end: -1, status: 200 });
    expect(resolveByteRange("bytes=0-", 0)).toBeNull();
    expect(resolveByteRange("bytes=0-0", 0)).toBeNull();
    expect(resolveByteRange("bytes=-1", 0)).toBeNull();
  });
});

describe("readableToWebStream", () => {
  it("背压暂停:高水位耗尽时暂停磁盘流,消费方读取后再恢复", async () => {
    let produced = 0;
    const totalChunks = 8;
    const nodeStream = new Readable({
      highWaterMark: 16,
      read() {
        if (produced < totalChunks) {
          produced += 1;
          this.push(Buffer.alloc(16, produced));
        } else {
          this.push(null);
        }
      },
    });
    const pauseSpy = vi.spyOn(nodeStream, "pause");
    const resumeSpy = vi.spyOn(nodeStream, "resume");

    const webStream = readableToWebStream(nodeStream, 2);
    // 初始必须 pause(严格 pull-driven)
    expect(pauseSpy).toHaveBeenCalled();

    // 等微任务与一轮事件循环让 pull() 拉满 2 块高水位后触发背压暂停
    await new Promise((r) => setTimeout(r, 25));
    expect(nodeStream.isPaused()).toBe(true);
    expect(pauseSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    // 消费方尚未读取,不应一次性把 8 块全读进 Web Stream 队列
    const pausedProduced = produced;
    expect(pausedProduced).toBeLessThan(totalChunks);

    const reader = webStream.getReader();
    const resumeBeforeRead = resumeSpy.mock.calls.length;
    const received: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      received.push(value);
    }
    expect(resumeSpy.mock.calls.length).toBeGreaterThan(resumeBeforeRead);
    expect(Buffer.concat(received).length).toBe(totalChunks * 16);
  });

  it("cancel() 后残留 data/end/close/error 事件不抛未捕获异常", async () => {
    const nodeStream = new Readable({
      read() {
        // 手动驱动推送
      },
    });
    const webStream = readableToWebStream(nodeStream, 2);
    const reader = webStream.getReader();

    nodeStream.push(Buffer.from("chunk-1"));
    const first = await reader.read();
    expect(Buffer.from(first.value!).toString()).toBe("chunk-1");

    await reader.cancel("user-seek");
    expect(nodeStream.destroyed).toBe(true);

    // 模拟底层在 destroy/cancel 之后异步残留触发各类事件
    expect(() => {
      nodeStream.emit("data", Buffer.from("late-chunk"));
      nodeStream.emit("end");
      nodeStream.emit("close");
      nodeStream.emit("error", new Error("late-ebadf"));
    }).not.toThrow();
  });

  it("错误传播回归:底层 Readable error 显式传播到 Web Stream reader", async () => {
    const boom = new Error("disk-read-failed");
    const nodeStream = new Readable({
      read() {
        process.nextTick(() => this.destroy(boom));
      },
    });
    const webStream = readableToWebStream(nodeStream, 2);
    const reader = webStream.getReader();
    await expect(reader.read()).rejects.toThrow("disk-read-failed");
  });

  it("完整字节一致性 + 0 字节文件安全结束", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hotclip-media-range-"));
    try {
      const payload = Buffer.alloc(131072 + 123, 0);
      for (let i = 0; i < payload.length; i += 1) payload[i] = i & 0xff;
      const binPath = join(dir, "sample.bin");
      const emptyPath = join(dir, "empty.bin");
      writeFileSync(binPath, payload);
      writeFileSync(emptyPath, Buffer.alloc(0));

      const readAll = async (stream: ReadableStream<Uint8Array>): Promise<Buffer> => {
        const reader = stream.getReader();
        const chunks: Uint8Array[] = [];
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
        }
        return Buffer.concat(chunks);
      };

      const got = await readAll(readableToWebStream(createReadStream(binPath, { highWaterMark: 16384 })));
      expect(got.equals(payload)).toBe(true);

      const emptyGot = await readAll(readableToWebStream(createReadStream(emptyPath)));
      expect(emptyGot.length).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
