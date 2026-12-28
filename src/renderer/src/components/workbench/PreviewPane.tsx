/**
 * 预览区:源画面 16:9 + 竖屏 9:16 实时预览(海报同款发光描边卡)。
 * 视频工具终于能看到视频了——点候选/点时间轴都会把画面 seek 过去。
 * 左右双监视器统一共享唯一主 <video> 解码帧,右侧竖屏卡通过 <canvas>
 * 实时绘制中心裁切或主播分屏画面,避免双 <video> 重复拉流与解码开销。
 */
import { useEffect, useRef, useState } from "react";
import { LuPlay, LuPause, LuSkipBack, LuSkipForward } from "react-icons/lu";
import { getApi } from "../../api/provider";
import { useT } from "../../i18n/store";

import { CAMERA_WIDTH_MIN } from "../../../../shared/game-camera";
import { drawPreviewFrame, resolvePreviewCanvasSize } from "../../../../shared/preview-crop";
import { useRenderPrefs } from "../../stores/render-prefs-store";

export interface PreviewTransportCommand {
  id: number;
  action: "toggle" | "back5" | "forward5" | "audition";
  startSec?: number;
  endSec?: number;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const mm = String(m).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function PreviewPane({
  filePath,
  sampleTitle,
  hasVideo,
  durationSec,
  seekSec,
  onTime,
  onPrevCandidate,
  onNextCandidate,
  transportCommand,
  compact = false,
}: {
  filePath: string | null;
  sampleTitle?: string;
  hasVideo: boolean;
  durationSec: number;
  /** 外部请求跳播的时刻(时间轴/候选点击驱动;NaN = 无请求)。 */
  seekSec: number;
  onTime: (sec: number) => void;
  onPrevCandidate: () => void;
  onNextCandidate: () => void;
  transportCommand?: PreviewTransportCommand | null;
  compact?: boolean;
}): React.JSX.Element {
  const t = useT("workbench");
  const mainRef = useRef<HTMLVideoElement>(null);
  const auditionEnd = useRef<number | null>(null);
  const { prefs, setPref } = useRenderPrefs();
  const splitCamera = hasVideo && prefs.vertical && prefs.gameCameraEnabled;
  const camera = prefs.cameraRegion;
  const outputBoxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  // 唯一主视频源(view 编进 pathname,与审阅台弹窗互相隔离媒体缓冲)
  const src = filePath ? getApi().mediaUrl(filePath, "main") : "";
  // [FIX] 主画面读流失败时把 MediaError.code 记下来,占位文案如实说明是"读取中断"
  // 而不是笼统的"此环境无法预览"——后者会让用户以为是环境/格式不支持。
  // 2 = MEDIA_ERR_NETWORK(流读取中断,协议层),4 = MEDIA_ERR_SRC_NOT_SUPPORTED。
  const [mainErrCode, setMainErrCode] = useState(0);

  // 切换素材时重置错误码与播放态
  useEffect(() => {
    setMainErrCode(0);
    setPlaying(false);
  }, [src]);

  // 单 <video> + <canvas> 统一驱动右侧竖屏预览(支持非分屏中心裁切与主播分屏)。
  // 优先使用 requestVideoFrameCallback,不支持时回退 requestAnimationFrame(仅播放时循环),
  // 同时监听关键媒体事件和容器 resize 保证切候选/拖动/暂停静帧/模式切换零黑屏。
  useEffect(() => {
    const video = mainRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!src || mainErrCode !== 0 || !hasVideo || !video || !canvas || !ctx) return;

    let disposed = false;
    let vfcHandle: number | null = null;
    let rafHandle: number | null = null;
    const hasRVFC = typeof video.requestVideoFrameCallback === "function";

    const syncCanvasSize = (): void => {
      const box = outputBoxRef.current;
      const rect = box?.getBoundingClientRect();
      const target = resolvePreviewCanvasSize(
        rect?.width ?? 0,
        rect?.height ?? 0,
        typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
        splitCamera
      );
      if (canvas.width !== target.width || canvas.height !== target.height) {
        canvas.width = target.width;
        canvas.height = target.height;
      }
    };

    const draw = (): void => {
      if (disposed) return;
      drawPreviewFrame(ctx, video, canvas.width, canvas.height, { splitCamera, camera });
    };

    const scheduleVfc = (): void => {
      if (disposed || !hasRVFC) return;
      vfcHandle = video.requestVideoFrameCallback(() => {
        vfcHandle = null;
        if (disposed) return;
        draw();
        scheduleVfc();
      });
    };

    const stopRaf = (): void => {
      if (rafHandle !== null) {
        cancelAnimationFrame(rafHandle);
        rafHandle = null;
      }
    };

    const tickRaf = (): void => {
      rafHandle = null;
      if (disposed) return;
      draw();
      if (!video.paused && !video.ended) {
        rafHandle = requestAnimationFrame(tickRaf);
      }
    };

    const startRafIfPlaying = (): void => {
      if (disposed || hasRVFC || video.paused || video.ended || rafHandle !== null) return;
      rafHandle = requestAnimationFrame(tickRaf);
    };

    const onFrameEvent = (): void => {
      draw();
    };

    const onPlayEvent = (): void => {
      draw();
      startRafIfPlaying();
    };

    const onPauseEvent = (): void => {
      stopRaf();
      draw();
    };

    syncCanvasSize();
    draw();
    if (hasRVFC) {
      scheduleVfc();
    } else {
      startRafIfPlaying();
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && outputBoxRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (disposed) return;
        syncCanvasSize();
        draw();
      });
      resizeObserver.observe(outputBoxRef.current);
    }

    const onWindowResize = (): void => {
      if (disposed) return;
      syncCanvasSize();
      draw();
    };
    window.addEventListener("resize", onWindowResize);

    video.addEventListener("loadedmetadata", onFrameEvent);
    video.addEventListener("loadeddata", onFrameEvent);
    video.addEventListener("canplay", onFrameEvent);
    video.addEventListener("seeked", onFrameEvent);
    video.addEventListener("timeupdate", onFrameEvent);
    video.addEventListener("play", onPlayEvent);
    video.addEventListener("pause", onPauseEvent);

    return () => {
      disposed = true;
      if (vfcHandle !== null && typeof video.cancelVideoFrameCallback === "function") {
        video.cancelVideoFrameCallback(vfcHandle);
      }
      stopRaf();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", onWindowResize);
      video.removeEventListener("loadedmetadata", onFrameEvent);
      video.removeEventListener("loadeddata", onFrameEvent);
      video.removeEventListener("canplay", onFrameEvent);
      video.removeEventListener("seeked", onFrameEvent);
      video.removeEventListener("timeupdate", onFrameEvent);
      video.removeEventListener("play", onPlayEvent);
      video.removeEventListener("pause", onPauseEvent);
    };
  }, [camera, splitCamera, src, hasVideo, mainErrCode, compact]);

  // 外部 seek 请求(时间轴点击/候选聚焦)
  useEffect(() => {
    const v = mainRef.current;
    if (!v || !Number.isFinite(seekSec)) return;
    auditionEnd.current = null;
    v.currentTime = seekSec;
  }, [seekSec]);

  const togglePlay = (): void => {
    const v = mainRef.current;
    if (!v) return;
    auditionEnd.current = null;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };

  useEffect(() => {
    const video = mainRef.current;
    if (!video || !transportCommand) return;
    auditionEnd.current = null;
    if (transportCommand.action === "audition" && Number.isFinite(transportCommand.startSec) && Number.isFinite(transportCommand.endSec)) {
      video.currentTime = Math.max(0, transportCommand.startSec!);
      auditionEnd.current = Math.min(durationSec, transportCommand.endSec!);
      void video.play().catch(() => { auditionEnd.current = null; });
      return;
    }
    if (transportCommand.action === "toggle") {
      if (video.paused) void video.play().catch(() => {});
      else video.pause();
      return;
    }
    const delta = transportCommand.action === "back5" ? -5 : 5;
    video.currentTime = Math.max(0, Math.min(durationSec, video.currentTime + delta));
  }, [durationSec, transportCommand]);

  if (filePath?.startsWith("sample://")) {
    return (
      <div className="monitor-source flex shrink-0 items-center gap-3 bg-panel p-4">
        <button type="button" aria-label={t("deskPrevCut")} onClick={onPrevCandidate} className="p-2"><LuSkipBack /></button>
        <div className="min-w-0 flex-1 text-center">
          {sampleTitle && <p className="truncate text-[15px] font-semibold text-fg">{sampleTitle}</p>}
          <p className="mt-1 text-[13px] text-mut">{t("samplePreviewHint")}</p>
        </div>
        <button type="button" aria-label={t("deskNextCut")} onClick={onNextCandidate} className="p-2"><LuSkipForward /></button>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <div className={`flex gap-2.5 ${compact ? "h-[132px]" : "h-[236px]"}`}>
        {/* 源画面 */}
        <div className="monitor-source relative min-w-0 flex-1 overflow-hidden bg-black">
          {/* [FIX] 读流失败时不能只是把 <video> 留在原地(它已经黑屏且不会自愈),
              要显式换成占位块,并报出 MediaError.code。 */}
          {src && mainErrCode === 0 ? (
            <video
              ref={mainRef}
              src={src}
              className="h-full w-full object-contain"
              onClick={togglePlay}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => {
                const sec = (e.target as HTMLVideoElement).currentTime;
                if (auditionEnd.current !== null && sec >= auditionEnd.current) {
                  mainRef.current?.pause();
                  auditionEnd.current = null;
                }
                setNow(sec);
                onTime(sec);
              }}
              onCanPlay={() => setMainErrCode(0)}
              onError={(e) => {
                setPlaying(false);
                setMainErrCode(e.currentTarget.error?.code ?? 0);
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-[12px] text-mut">
              {mainErrCode > 0 ? t("previewReadFailed").replace("{code}", String(mainErrCode)) : t("noPreview")}
            </div>
          )}
          <span className="monitor-name pointer-events-none absolute top-2 left-2">
            {t("sourcePreview")}
          </span>
        </div>
        {/* 竖屏 9:16 实时预览:与主画面共用唯一 <video> 解码帧,单 <canvas> 绘制 */}
        <div
          ref={outputBoxRef}
          className={`monitor-output relative shrink-0 overflow-hidden bg-black ${compact && splitCamera ? "w-[74px]" : "w-[133px]"}`}
        >
          {src && hasVideo && mainErrCode === 0 ? (
            <canvas
              ref={canvasRef}
              width={270}
              height={480}
              aria-label={splitCamera ? t("gameCamera") : t("verticalPreview")}
              className={`h-full w-full ${splitCamera ? "object-contain" : "block"}`}
            />
          ) : (
            <div className="h-full bg-gradient-to-b from-panel-2 to-panel" />
          )}
          <span className="monitor-name pointer-events-none absolute bottom-2 left-2">
            {t("verticalPreview")}
          </span>
        </div>
      </div>
      {hasVideo && prefs.vertical && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mut">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={prefs.gameCameraEnabled} onChange={(e) => setPref({ gameCameraEnabled: e.target.checked })} />
            {t("gameCamera")}
          </label>
          {splitCamera && (["x", "y", "width"] as const).map((axis) => (
            <label key={axis} className="inline-flex items-center gap-1">
              {t(`camera_${axis}`)}
              <input className="w-16 accent-[--color-ember]" type="range" min={axis === "width" ? CAMERA_WIDTH_MIN * 100 : 0} max={100}
                value={Math.round(camera[axis] * 100)} onChange={(e) => setPref({ cameraRegion: { ...camera, [axis]: Number(e.target.value) / 100 } })} />
            </label>
          ))}
        </div>
      )}
      {/* 走带 */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={t("deskPrevCut")}
          onClick={onPrevCandidate}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-mut transition-colors hover:border-mut hover:text-fg"
        >
          <LuSkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label={t(playing ? "deskPause" : "deskPlay")}
          onClick={togglePlay}
          disabled={!src}
          className="transport-play"
        >
          {playing ? <LuPause className="h-4 w-4" /> : <LuPlay className="h-4 w-4" />}
        </button>
        <button
          type="button"
          aria-label={t("deskNextCut")}
          onClick={onNextCandidate}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-mut transition-colors hover:border-mut hover:text-fg"
        >
          <LuSkipForward className="h-3.5 w-3.5" />
        </button>
        <span className="font-mono text-[12px] tabular-nums">
          {formatClock(now)} <span className="text-mut/50">/ {formatClock(durationSec)}</span>
        </span>
      </div>
    </div>
  );
}
