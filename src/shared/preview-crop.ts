/**
 * 预览画布裁切与绘制纯函数:单 <video> + <canvas> 方案的几何真源。
 * 非分屏模式复现 CSS object-cover 的中心裁切逻辑;
 * 主播分屏模式复用 shared/game-camera.ts 的摄像头区域计算。
 */
import { CAMERA_PANEL, cameraRect, type CameraRegion } from "./game-camera";

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SplitCameraDrawPlan {
  cameraSrc: CropRect;
  cameraDst: CropRect;
  gameDst: CropRect;
}

export interface CanvasBufferSize {
  width: number;
  height: number;
}

const DEFAULT_VERTICAL_WIDTH = 270;
const DEFAULT_VERTICAL_HEIGHT = 480;
const MAX_PREVIEW_DPR = 2;

function isPositiveFinite(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/**
 * 计算 object-cover 中心裁切在源画面上的取景矩形。
 * 源画面宽于目标比例时按高度铺满并水平居中裁切;反之按宽度铺满并垂直居中裁切。
 */
export function computeCoverCropRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): CropRect | null {
  if (
    !isPositiveFinite(sourceWidth) ||
    !isPositiveFinite(sourceHeight) ||
    !isPositiveFinite(targetWidth) ||
    !isPositiveFinite(targetHeight)
  ) {
    return null;
  }
  const sourceAspect = sourceWidth / sourceHeight;
  const targetAspect = targetWidth / targetHeight;

  if (sourceAspect > targetAspect) {
    const width = sourceHeight * targetAspect;
    return {
      x: (sourceWidth - width) / 2,
      y: 0,
      width,
      height: sourceHeight,
    };
  }
  const height = sourceWidth / targetAspect;
  return {
    x: 0,
    y: (sourceHeight - height) / 2,
    width: sourceWidth,
    height,
  };
}

/**
 * 计算主播分屏(上半区摄像头特写 + 下半区游戏全画面)的画布绘制坐标。
 */
export function computeSplitCameraDrawPlan(
  region: CameraRegion,
  sourceWidth: number,
  sourceHeight: number,
  canvasWidth: number,
  canvasHeight: number
): SplitCameraDrawPlan | null {
  if (
    !isPositiveFinite(sourceWidth) ||
    !isPositiveFinite(sourceHeight) ||
    !isPositiveFinite(canvasWidth) ||
    !isPositiveFinite(canvasHeight)
  ) {
    return null;
  }
  const cameraSrc = cameraRect(region, sourceWidth, sourceHeight);
  const topHeight = (canvasWidth * CAMERA_PANEL.height) / CAMERA_PANEL.width;
  const bottomHeight = Math.max(1, canvasHeight - topHeight);
  const scale = Math.min(canvasWidth / sourceWidth, bottomHeight / sourceHeight);
  const gameW = sourceWidth * scale;
  const gameH = sourceHeight * scale;
  return {
    cameraSrc,
    cameraDst: { x: 0, y: 0, width: canvasWidth, height: topHeight },
    gameDst: {
      x: (canvasWidth - gameW) / 2,
      y: topHeight + (bottomHeight - gameH) / 2,
      width: gameW,
      height: gameH,
    },
  };
}

/**
 * 根据预览容器实际 CSS 尺寸计算 <canvas> 像素缓冲区尺寸。
 * - 分屏模式固定 9:16 比例(基准 270×480),保持 object-contain 语义与导出比例一致;
 * - 非分屏模式跟随容器宽高 × dpr(封顶 2×),确保 compact / 窗口 resize 均无拉伸模糊。
 */
export function resolvePreviewCanvasSize(
  containerWidth: number,
  containerHeight: number,
  dpr = 1,
  splitCamera = false
): CanvasBufferSize {
  if (splitCamera) {
    return { width: DEFAULT_VERTICAL_WIDTH, height: DEFAULT_VERTICAL_HEIGHT };
  }
  if (!isPositiveFinite(containerWidth) || !isPositiveFinite(containerHeight)) {
    return { width: DEFAULT_VERTICAL_WIDTH, height: DEFAULT_VERTICAL_HEIGHT };
  }
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(MAX_PREVIEW_DPR, dpr) : 1;
  return {
    width: Math.max(1, Math.round(containerWidth * safeDpr)),
    height: Math.max(1, Math.round(containerHeight * safeDpr)),
  };
}

export interface PreviewCanvasContext2D<TSource = unknown> {
  fillStyle: string | object;
  fillRect: (x: number, y: number, w: number, h: number) => void;
  drawImage: {
    (
      image: TSource,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number
    ): void;
    (image: TSource, dx: number, dy: number, dw: number, dh: number): void;
  };
}

export interface PreviewVideoLike {
  videoWidth: number;
  videoHeight: number;
  readyState: number;
}

/**
 * 将当前主 <video> 的解码帧绘制到右侧竖屏预览 <canvas>。
 * 返回 true 表示本帧已绘制;video 未就绪或尺寸无效时返回 false。
 */
export function drawPreviewFrame<TSource extends PreviewVideoLike>(
  ctx: PreviewCanvasContext2D<TSource>,
  video: TSource,
  canvasWidth: number,
  canvasHeight: number,
  opts: { splitCamera: boolean; camera: CameraRegion }
): boolean {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!isPositiveFinite(w) || !isPositiveFinite(h) || video.readyState < 2) return false;
  if (!isPositiveFinite(canvasWidth) || !isPositiveFinite(canvasHeight)) return false;

  if (opts.splitCamera) {
    const plan = computeSplitCameraDrawPlan(opts.camera, w, h, canvasWidth, canvasHeight);
    if (!plan) return false;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    ctx.drawImage(
      video,
      plan.cameraSrc.x,
      plan.cameraSrc.y,
      plan.cameraSrc.width,
      plan.cameraSrc.height,
      plan.cameraDst.x,
      plan.cameraDst.y,
      plan.cameraDst.width,
      plan.cameraDst.height
    );
    ctx.drawImage(
      video,
      plan.gameDst.x,
      plan.gameDst.y,
      plan.gameDst.width,
      plan.gameDst.height
    );
    return true;
  }

  const crop = computeCoverCropRect(w, h, canvasWidth, canvasHeight);
  if (!crop) return false;
  ctx.drawImage(
    video,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    canvasWidth,
    canvasHeight
  );
  return true;
}
