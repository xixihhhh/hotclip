import { useRef, useState } from "react";
import { LuDownload, LuUpload } from "react-icons/lu";
import { BRAND_LIMIT, BRAND_PRESETS, brandLayout, brandPreset, parseBrandStyle, type BrandLine, type PortableBrand } from "../../../shared/portable-brand";
import { getApi } from "../api/provider";
import { useT } from "../i18n/store";

export function BrandTitlePreview({ design, fallback }: { design: PortableBrand; fallback: string }) {
  return (
    <svg viewBox="0 0 1080 1920" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
      {brandLayout(design, fallback).map(({ line, x, y, boxWidth, boxHeight, radius, size, lineHeight, lines }, i) => (
        <g key={i}>
          <rect x={x} y={y} width={boxWidth} height={boxHeight} rx={radius}
            fill={line.backgroundColor} fillOpacity={line.backgroundOpacity} />
          {lines.map((text, j) => (
            <text key={j} x={x + boxWidth / 2} y={y + boxHeight / 2 + (j - (lines.length - 1) / 2) * lineHeight}
              fill={line.color} fontSize={size * 0.84} fontWeight="bold" textAnchor="middle" dominantBaseline="central"
              stroke={line.strokeColor} strokeWidth={line.strokeWidth} paintOrder="stroke fill"
              style={{ filter: line.shadow ? "drop-shadow(" + line.shadow + "px " + line.shadow + "px 0 " + line.shadowColor + ")" : undefined }}>
              {text}
            </text>
          ))}
        </g>
      ))}
    </svg>
  );
}

const button = "inline-flex items-center justify-center gap-1 rounded-lg border border-line px-2 py-1.5 text-xs font-semibold text-mut hover:text-fg aria-pressed:border-ember aria-pressed:text-fg";
const field = "w-full min-w-0 rounded-md border border-line bg-panel-2 px-2 py-1 text-xs text-fg";

export function BrandTitleEditor({ design, onChange }: {
  design?: PortableBrand; onChange: (next: PortableBrand, imported?: boolean) => void;
}) {
  const t = useT("brand");
  const [track, setTrack] = useState<"title" | "subtitle">("title");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const line = design?.[track];
  function patch(change: Partial<BrandLine>) {
    if (design && line) onChange({ ...design, [track]: { ...line, ...change } });
  }
  async function importStyle(file?: File) {
    if (!file) return;
    try {
      if (file.size > BRAND_LIMIT) throw new Error();
      const parsed = parseBrandStyle(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      onChange(parsed, true);
      setError("");
      setTrack("title");
    } catch { setError("badTitle"); }
  }
  async function download() {
    if (!design) return;
    setError("");
    const save = getApi().saveBrandStyle;
    if (save) {
      try { await save(design); } catch { setError("saveTitleFailed"); }
      return;
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(design, null, 2) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = design.preset + ".brand-style.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function slider(key: "x" | "y" | "fontSize" | "strokeWidth" | "shadow" | "radius" | "backgroundOpacity" | "paddingX" | "paddingY" | "safeMargin",
    min: number, max: number) {
    if (!design || !line) return null;
    const value = key === "safeMargin" ? design.safeMargin : line[key];
    const percent = max === 1;
    return (
      <label className="flex min-w-0 flex-col gap-0.5 text-[11px] text-mut">
        <span className="flex justify-between gap-2">{t("design_" + key)}
          <span className="tabular-nums text-fg">{percent ? Math.round(value * 1000) / 10 + "%" : value}</span>
        </span>
        <input className="min-w-0 accent-(--color-ember)" type="range" aria-label={t("design_" + key)}
          min={min} max={max} step={percent ? 0.001 : 1} value={value}
          onChange={e => key === "safeMargin" ? onChange({ ...design, safeMargin: Number(e.target.value) })
            : patch({ [key]: Number(e.target.value) })} />
      </label>
    );
  }
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-xs font-bold text-mut">{t("portable")}</h3>
        <input hidden type="file" ref={input} accept=".json,application/json" onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ""; void importStyle(file);
        }} />
        <button type="button" className={button} onClick={() => input.current?.click()}>
          <LuUpload aria-hidden="true" />{t("importTitle")}
        </button>
        {design && <button type="button" className={button} onClick={download} title={t("shareTitleHint")}>
          <LuDownload aria-hidden="true" />{t("exportTitle")}
        </button>}
      </div>
      {error && <p role="alert" className="text-xs text-amber-400">{t(error)}</p>}
      <div className="grid grid-cols-2 gap-2">
        {BRAND_PRESETS.map(preset => (
          <button type="button" key={preset.preset} aria-pressed={design?.preset === preset.preset}
            className={button + " min-h-11 bg-panel-2"}
            onClick={() => { setTrack("title"); setError(""); onChange(brandPreset(preset.preset)); }}>
            <span style={{ background: preset.title.backgroundColor, color: preset.title.color, borderRadius: preset.title.radius / 4 }}
              className="px-3 py-1 font-bold">{t(preset.preset)}</span>
          </button>
        ))}
      </div>
      {design && line && <div className="space-y-3 pt-1">
        <div className="flex flex-wrap gap-2">
          {(["title", "subtitle"] as const).map(key => (
            <button key={key} className={button} type="button" onClick={() => setTrack(key)}
              aria-pressed={track === key}>{t("design_" + key)}</button>
          ))}
          <input className={field + " min-w-28 flex-1"} aria-label={t("design_text")} value={line.text}
            placeholder={t(track === "title" ? "fallbackTitle" : "hideSubtitle")}
            onChange={e => patch({ text: Array.from(e.target.value.replace(/[\p{Cc}\u2028\u2029]/gu, "")).slice(0, 120).join("") })} />
        </div>
        <div className="grid grid-cols-3 items-end gap-3">
          <label className="text-[11px] text-mut">{t("design_align")}
            <select className={field} value={line.align} onChange={e => patch({ align: e.target.value as BrandLine["align"] })}>
              {(["left", "center", "right"] as const).map(value =>
                <option key={value} value={value}>{t("design_" + value)}</option>)}
            </select>
          </label>
          {slider("x", 0, 1)}{slider("y", 0, 1)}
          {slider("fontSize", 16, 160)}{slider("strokeWidth", 0, 12)}{slider("shadow", 0, 16)}
          {slider("radius", 0, 100)}{slider("backgroundOpacity", 0, 1)}{slider("safeMargin", 0, 200)}
        </div>
        <div className="flex flex-wrap gap-3">
          {(["color", "backgroundColor", "strokeColor", "shadowColor"] as const).map(key =>
            <label key={key} className="inline-flex items-center gap-1 text-[11px] text-mut">
              <input type="color" className="h-6 w-7 cursor-pointer" value={line[key]}
                onChange={e => patch({ [key]: e.target.value.toUpperCase() })} />
              {t("design_" + key)}
            </label>)}
        </div>
        <details className="text-[11px] text-mut"><summary className="cursor-pointer">{t("design_padding")}</summary>
          <div className="mt-2 grid grid-cols-2 gap-3">{slider("paddingX", 0, 80)}{slider("paddingY", 0, 80)}</div>
        </details>
        <p className="text-[11px] text-mut">{t("shareTitleHint")}</p>
      </div>}
    </section>
  );
}
