/**
 * HyperFrames-style HTML/CSS/WAAPI web caption template catalog.
 *
 * Pure shared registry (zero Node/Electron dependencies) consumed by:
 * - Electron offscreen overlay renderer (`src/main/overlay-renderer.ts`)
 * - Export payload builder (`src/core/caption-overlay/payload.ts`)
 * - Renderer UI pickers (`SettingsView.tsx`, `ExportPanel.tsx`, `render-prefs-store.ts`)
 * - CLI & MCP schema validation (`src/cli/index.ts`, `src/mcp/protocol.ts`)
 */

export const WEB_CAPTION_STYLE_IDS = [
  "bubble",
  "hormozi-kinetic",
  "news-lower-third",
  "podcast-split-seam",
  "minimal-glass",
  "quote-card",
  "headline-progress",
  "step-counter",
  "gaming-gg-pop",
  "editorial-serif",
  "neon-pulse",
  "bilingual-cinema",
] as const;

/** Caption styles rendered by the Chromium offscreen overlay engine (id = template basename). */
export type WebCaptionStyle = (typeof WEB_CAPTION_STYLE_IDS)[number];

/** Classic libass-burned caption styles. */
export const ASS_CAPTION_STYLE_IDS = [
  "karaoke",
  "keyword",
  "pop",
  "hormozi",
  "minimal",
] as const;

export type AssCaptionStyleId = (typeof ASS_CAPTION_STYLE_IDS)[number];

export const ALL_CAPTION_STYLE_CHOICES = [
  "none",
  ...ASS_CAPTION_STYLE_IDS,
  ...WEB_CAPTION_STYLE_IDS,
] as const;

export type CaptionTemplateCategory =
  | "viral"
  | "broadcast"
  | "podcast"
  | "editorial"
  | "gaming"
  | "bilingual";

export interface WebCaptionTemplateMeta {
  id: WebCaptionStyle;
  /** File name inside `resources/caption-templates/`. */
  file: `${WebCaptionStyle}.html`;
  /** Translation key in `settings` i18n namespace. */
  i18nKey: string;
  category: CaptionTemplateCategory;
  name: { zh: string; en: string };
  description: { zh: string; en: string };
  /** True when the template renders a dedicated top/headline title banner. */
  supportsTitle?: boolean;
  /** True when the template renders a dedicated secondary translation track. */
  supportsTranslation?: boolean;
}

export const WEB_CAPTION_TEMPLATES: readonly WebCaptionTemplateMeta[] = [
  {
    id: "bubble",
    file: "bubble.html",
    i18nKey: "captionBubble",
    category: "viral",
    name: { zh: "气泡底框", en: "Bubble" },
    description: { zh: "圆角半透明胶囊底框 + 关键词渐变弹跳", en: "Rounded dark pills with springy gradient keyword pop" },
  },
  {
    id: "hormozi-kinetic",
    file: "hormozi-kinetic.html",
    i18nKey: "captionHormoziKinetic",
    category: "viral",
    name: { zh: "动感爆字", en: "Hormozi Kinetic" },
    description: { zh: "粗体全大写逐词炸裂缩放 + 高对比高亮色", en: "Bold uppercase active-word pop with high-contrast accent highlight" },
  },
  {
    id: "news-lower-third",
    file: "news-lower-third.html",
    i18nKey: "captionNewsLowerThird",
    category: "broadcast",
    name: { zh: "新闻底栏", en: "News Lower Third" },
    description: { zh: "广电新闻下三分之一饰条 + LIVE 角标与标题带", en: "Editorial broadcast lower-third bar with live tag and ticker" },
    supportsTitle: true,
  },
  {
    id: "podcast-split-seam",
    file: "podcast-split-seam.html",
    i18nKey: "captionPodcastSplitSeam",
    category: "podcast",
    name: { zh: "播客中缝", en: "Podcast Split Seam" },
    description: { zh: "专为双人上下分屏设计的中缝字幕，绝不遮挡人物面部", en: "Centered seam caption for 2-up vertical split screens — never covers faces" },
  },
  {
    id: "minimal-glass",
    file: "minimal-glass.html",
    i18nKey: "captionMinimalGlass",
    category: "editorial",
    name: { zh: "磨砂极简", en: "Minimal Glass" },
    description: { zh: "磨砂半透明玻璃胶囊 + 克制现代排版", en: "Frosted translucent glass pill with refined typography" },
  },
  {
    id: "quote-card",
    file: "quote-card.html",
    i18nKey: "captionQuoteCard",
    category: "editorial",
    name: { zh: "金句衬线框", en: "Quote Card" },
    description: { zh: "衬线金句卡片 + 动态高光线", en: "Serif editorial quote frame with animated accent rule" },
    supportsTitle: true,
  },
  {
    id: "headline-progress",
    file: "headline-progress.html",
    i18nKey: "captionHeadlineProgress",
    category: "viral",
    name: { zh: "顶栏进度条", en: "Headline + Progress" },
    description: { zh: "顶部爆款钩子横幅 + 底部进度条与清晰字幕", en: "Top viral hook banner, bottom progress bar, and crisp captions" },
    supportsTitle: true,
  },
  {
    id: "step-counter",
    file: "step-counter.html",
    i18nKey: "captionStepCounter",
    category: "viral",
    name: { zh: "清单步数标", en: "Step Counter" },
    description: { zh: "干货清单序号徽章 + 结构化当前词高亮", en: "Numbered listicle/tip badge paired with structured active caption" },
  },
  {
    id: "gaming-gg-pop",
    file: "gaming-gg-pop.html",
    i18nKey: "captionGamingGgPop",
    category: "gaming",
    name: { zh: "电竞弹幕爆", en: "Gaming GG Pop" },
    description: { zh: "斜切电竞高能角标 + 粗黑描边强可读性", en: "Skewed esports pop tag with bold high-legibility stroke" },
  },
  {
    id: "editorial-serif",
    file: "editorial-serif.html",
    i18nKey: "captionEditorialSerif",
    category: "editorial",
    name: { zh: "杂志衬线", en: "Editorial Serif" },
    description: { zh: "杂志级衬线排版 + 斜体重点词点亮", en: "Magazine-grade serif typography with italic emphasis word pop" },
  },
  {
    id: "neon-pulse",
    file: "neon-pulse.html",
    i18nKey: "captionNeonPulse",
    category: "gaming",
    name: { zh: "霓虹脉冲", en: "Neon Pulse" },
    description: { zh: "暗场发光描边 + 电光当前词脉冲", en: "Dark-room glow outline with electric active-word pulse" },
  },
  {
    id: "bilingual-cinema",
    file: "bilingual-cinema.html",
    i18nKey: "captionBilingualCinema",
    category: "bilingual",
    name: { zh: "双语影院", en: "Bilingual Cinema" },
    description: { zh: "主字幕 + 译文双层叠排，适合跨境与双语切片", en: "Clean primary + secondary translation stack for cross-border clips" },
    supportsTranslation: true,
  },
] as const;

const WEB_STYLE_SET = new Set<string>(WEB_CAPTION_STYLE_IDS);
const ALL_STYLE_SET = new Set<string>(ALL_CAPTION_STYLE_CHOICES);

export function isWebCaptionStyle(style: string | undefined): style is WebCaptionStyle {
  return typeof style === "string" && WEB_STYLE_SET.has(style);
}

export function isCaptionStyleChoice(style: string | undefined): style is (typeof ALL_CAPTION_STYLE_CHOICES)[number] {
  return typeof style === "string" && ALL_STYLE_SET.has(style);
}

export function getWebCaptionTemplate(id: WebCaptionStyle): WebCaptionTemplateMeta {
  return WEB_CAPTION_TEMPLATES.find((tpl) => tpl.id === id) ?? WEB_CAPTION_TEMPLATES[0];
}
