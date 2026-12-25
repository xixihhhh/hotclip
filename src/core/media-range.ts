/**
 * HTTP Range 头解析与本地媒体流背压适配——本地媒体预览协议(hotclip-media://)核心。
 * <video> 拖进度条完全依赖 206 分段与可控背压;解析或流状态机错一个边界就是黑屏、
 * 无限缓冲或主进程 OOM,所以抽成纯函数单测覆盖。
 */

import type { Readable } from "stream";

export interface ByteRange {
  start: number;
  end: number;
  /** 200 = 整文件;206 = 分段。 */
  status: 200 | 206;
}

/**
 * 解析 Range 头(bytes=a-b / bytes=a- / bytes=-n 三种形态)。
 * 返回 null 表示范围不可满足(应回 416);无 Range 头或形态不识别时回整文件。
 */
export function resolveByteRange(rangeHeader: string | null, size: number): ByteRange | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader ?? "");
  if (!m || (!m[1] && !m[2])) return { start: 0, end: size - 1, status: 200 };
  let start = 0;
  let end = size - 1;
  if (m[1]) {
    start = Number(m[1]);
    if (m[2]) end = Math.min(Number(m[2]), size - 1);
  } else {
    // bytes=-n:取末尾 n 字节
    start = Math.max(0, size - Number(m[2]));
  }
  if (start >= size || start > end) return null;
  return { start, end, status: 206 };
}

/**
 * 将 Node Readable 适配为带显式背压与竞态守卫的 Web ReadableStream。
 *
 * - 初始 `pause()`,严格 pull-driven:只有消费方真正拉取时才 resume 读盘。
 * - 背压:消费方(Chromium 的 <video>)读得慢时(`desiredSize <= 0`)暂停磁盘流,
 *   否则流动式读盘会把整个开放式 Range(`bytes=0-`,即整个 GB 级源文件)全部堆进
 *   ReadableStream 内部队列,导致主进程内存暴涨或卡死。
 * - 显式传播 Node Readable 的 error 到 controller.error()(避免 Readable.toWeb
 *   静默截断引发 PIPELINE_ERROR_READ),并用 `settled` 守卫防止 cancel/destroy 后
 *   的残留回调再次操作已关闭的 controller 或触发 `Unhandled 'error' event`。
 */
export function readableToWebStream(
  nodeStream: Readable,
  highWaterMarkChunks = 2,
): ReadableStream<Uint8Array> {
  let settled = false;
  let onData: ((chunk: Buffer | Uint8Array | string) => void) | null = null;
  let onEnd: (() => void) | null = null;
  let onClose: (() => void) | null = null;

  const cleanup = (): void => {
    if (onData) nodeStream.off("data", onData);
    if (onEnd) nodeStream.off("end", onEnd);
    if (onClose) nodeStream.off("close", onClose);
    onData = null;
    onEnd = null;
    onClose = null;
  };

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        // 先 pause 再挂 data 监听:保证初始处于严格 pull-driven 状态,
        // 避免挂 data 监听器时 Node 自动切到 flowing 模式提前读盘。
        nodeStream.pause();

        onData = (chunk: Buffer | Uint8Array | string) => {
          if (settled) return;
          const bytes =
            typeof chunk === "string"
              ? new TextEncoder().encode(chunk)
              : chunk instanceof Uint8Array
                ? chunk
                : new Uint8Array(chunk);
          try {
            controller.enqueue(bytes);
          } catch {
            settled = true;
            cleanup();
            if (!nodeStream.destroyed) nodeStream.destroy();
            return;
          }
          if (controller.desiredSize !== null && controller.desiredSize <= 0) {
            nodeStream.pause();
          }
        };

        onEnd = () => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            controller.close();
          } catch {
            // 流已关闭或已取消,安全忽略
          }
        };

        onClose = () => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            controller.close();
          } catch {
            // 流已关闭或已取消,安全忽略
          }
        };

        const onError = (err: unknown) => {
          if (settled) return;
          settled = true;
          cleanup();
          try {
            controller.error(err);
          } catch {
            // 流已关闭或已取消,安全忽略
          }
        };

        nodeStream.on("data", onData);
        nodeStream.on("end", onEnd);
        nodeStream.on("close", onClose);
        // 保留受 settled 保护的 error 监听,不随 cleanup() 移除,
        // 防止 cancel()/destroy() 期间异步 emit 'error' 触发 Unhandled 'error' event。
        nodeStream.on("error", onError);
      },
      pull() {
        if (!settled && !nodeStream.destroyed) {
          nodeStream.resume();
        }
      },
      cancel() {
        settled = true;
        cleanup();
        if (!nodeStream.destroyed) {
          nodeStream.destroy();
        }
      },
    },
    new CountQueuingStrategy({ highWaterMark: highWaterMarkChunks }),
  );
}
