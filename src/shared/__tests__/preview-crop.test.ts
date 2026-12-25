import { describe, expect, it, vi } from "vitest";
import {
  computeCoverCropRect,
  computeSplitCameraDrawPlan,
  drawPreviewFrame,
  resolvePreviewCanvasSize,
  type PreviewCanvasContext2D,
  type PreviewVideoLike,
} from "../preview-crop";
import { CAMERA_PANEL, DEFAULT_CAMERA } from "../game-camera";

describe("computeCoverCropRect", () => {
  it("水平居中裁切 16:9 横屏到 9:16 竖屏", () => {
    const rect = computeCoverCropRect(1920, 1080, 270, 480);
    expect(rect).not.toBeNull();
    expect(rect!.y).toBe(0);
    expect(rect!.height).toBe(1080);
    expect(rect!.width).toBeCloseTo(607.5, 4);
    expect(rect!.x).toBeCloseTo((1920 - 607.5) / 2, 4);
  });

  it("竖屏 9:16 源直通 9:16 目标时不裁掉任何边缘", () => {
    const rect = computeCoverCropRect(1080, 1920, 270, 480);
    expect(rect).toEqual({ x: 0, y: 0, width: 1080, height: 1920 });
  });

  it("源画面更瘦时按宽度铺满并垂直居中裁切", () => {
    const rect = computeCoverCropRect(1080, 1920, 133, 132);
    expect(rect).not.toBeNull();
    expect(rect!.x).toBe(0);
    expect(rect!.width).toBe(1080);
    const expectedHeight = 1080 / (133 / 132);
    expect(rect!.height).toBeCloseTo(expectedHeight, 4);
    expect(rect!.y).toBeCloseTo((1920 - expectedHeight) / 2, 4);
  });

  it("非法尺寸返回 null", () => {
    expect(computeCoverCropRect(0, 1080, 270, 480)).toBeNull();
    expect(computeCoverCropRect(1920, -1, 270, 480)).toBeNull();
    expect(computeCoverCropRect(1920, 1080, Number.NaN, 480)).toBeNull();
  });
});

describe("computeSplitCameraDrawPlan", () => {
  it("按 CAMERA_PANEL 比例计算上半摄像头与下半游戏画面位置且完全落在画布内", () => {
    const plan = computeSplitCameraDrawPlan(DEFAULT_CAMERA, 1920, 1080, 270, 480);
    expect(plan).not.toBeNull();
    const expectedTop = (270 * CAMERA_PANEL.height) / CAMERA_PANEL.width;
    expect(plan!.cameraDst).toEqual({ x: 0, y: 0, width: 270, height: expectedTop });
    expect(plan!.gameDst.y).toBeGreaterThanOrEqual(expectedTop);
    expect(plan!.gameDst.y + plan!.gameDst.height).toBeLessThanOrEqual(480 + 1e-6);
    expect(plan!.gameDst.x).toBeGreaterThanOrEqual(0);
    expect(plan!.gameDst.x + plan!.gameDst.width).toBeLessThanOrEqual(270 + 1e-6);
  });

  it("摄像头靠近边缘时源裁切框仍钳制在源帧内", () => {
    const plan = computeSplitCameraDrawPlan({ x: 1, y: 1, width: 0.35 }, 1920, 1080, 270, 480);
    expect(plan).not.toBeNull();
    expect(plan!.cameraSrc.x).toBeGreaterThanOrEqual(0);
    expect(plan!.cameraSrc.y).toBeGreaterThanOrEqual(0);
    expect(plan!.cameraSrc.x + plan!.cameraSrc.width).toBeLessThanOrEqual(1920 + 1e-6);
    expect(plan!.cameraSrc.y + plan!.cameraSrc.height).toBeLessThanOrEqual(1080 + 1e-6);
  });
});

describe("resolvePreviewCanvasSize", () => {
  it("分屏模式保持 270×480 基准画布,非分屏模式按容器 × dpr 封顶 2×", () => {
    expect(resolvePreviewCanvasSize(74, 132, 2, true)).toEqual({ width: 270, height: 480 });
    expect(resolvePreviewCanvasSize(133, 236, 2, false)).toEqual({ width: 266, height: 472 });
    expect(resolvePreviewCanvasSize(133, 132, 3, false)).toEqual({ width: 266, height: 264 });
    expect(resolvePreviewCanvasSize(0, 0, 2, false)).toEqual({ width: 270, height: 480 });
  });
});

describe("drawPreviewFrame", () => {
  function mockCtx(): { ctx: PreviewCanvasContext2D<PreviewVideoLike>; fillRect: ReturnType<typeof vi.fn>; drawImage: ReturnType<typeof vi.fn> } {
    const fillRect = vi.fn();
    const drawImage = vi.fn();
    return {
      ctx: { fillStyle: "", fillRect, drawImage },
      fillRect,
      drawImage,
    };
  }

  it("video 未就绪(readyState < 2)时不绘制并返回 false", () => {
    const { ctx, drawImage } = mockCtx();
    const video: PreviewVideoLike = { videoWidth: 1920, videoHeight: 1080, readyState: 1 };
    expect(drawPreviewFrame(ctx, video, 270, 480, { splitCamera: false, camera: DEFAULT_CAMERA })).toBe(false);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it("非分屏模式只执行一次居中裁切 drawImage,复用主视频解码帧", () => {
    const { ctx, fillRect, drawImage } = mockCtx();
    const video: PreviewVideoLike = { videoWidth: 1920, videoHeight: 1080, readyState: 4 };
    expect(drawPreviewFrame(ctx, video, 270, 480, { splitCamera: false, camera: DEFAULT_CAMERA })).toBe(true);
    expect(fillRect).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledTimes(1);
    const args = drawImage.mock.calls[0];
    expect(args[0]).toBe(video);
    expect(args[1]).toBeCloseTo(656.25, 3);
    expect(args[2]).toBe(0);
    expect(args[3]).toBeCloseTo(607.5, 3);
    expect(args[4]).toBe(1080);
    expect(args.slice(5)).toEqual([0, 0, 270, 480]);
  });

  it("分屏模式先铺黑底再分别绘制摄像头区域与完整游戏画面", () => {
    const { ctx, fillRect, drawImage } = mockCtx();
    const video: PreviewVideoLike = { videoWidth: 1920, videoHeight: 1080, readyState: 4 };
    expect(drawPreviewFrame(ctx, video, 270, 480, { splitCamera: true, camera: DEFAULT_CAMERA })).toBe(true);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 270, 480);
    expect(drawImage).toHaveBeenCalledTimes(2);
  });
});
