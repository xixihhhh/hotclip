# HotClip × ClipForge · brand-style.v1

把标题从一个项目带到下一个项目。[JSON Schema](brand-style.v1.schema.json) · [ClipForge 导出样例](clipforge.brand-style.json) · [HotClip 配方样例](editorial.hotclip.json) · [实测有声示例](../offline-demo.md)

![同一选段的钩子横幅、下三分之一条、播客双人标签与要点胶囊](frames.png)

桌面端打开「设置 → 品牌样式 → 品牌样式模板」，或在有声示例下方选择「标题样式」。选一套样式，分别编辑主、副标题。选择「导出样式」得到包含文案的 `.brand-style.json`。在另一台电脑或 ClipForge 中选择导入样式。文件不绑定字体、视频、Logo、音乐和账号。请先检查文案是否可以公开。

| 标题预设 | 内置 ID 和独立文件 | 用途 |
|---|---|---|
| Hook Banner | [hook-banner](../../resources/brand-styles/hook-banner.brand-style.json) | 顶部黄底黑字，突出开场观点 |
| Editorial Lower-Third | [editorial-lower-third](../../resources/brand-styles/editorial-lower-third.brand-style.json) | 左对齐标题，副标题单独放在浅色窄条上 |
| Podcast Speaker Tag | [podcast-speaker-tag](../../resources/brand-styles/podcast-speaker-tag.brand-style.json) | 同一高度的左右标签，手动填写人名，不自动识别说话人 |
| Promo Highlight Pill | [promo-highlight-pill](../../resources/brand-styles/promo-highlight-pill.brand-style.json) | 高对比圆角重点，适合一句卖点或数字 |

## Try it locally

The four panels above are frames from FFmpeg exports. Choose a built-in ID or a UTF-8 file. HotClip validates the entire object before applying it. The CLI refuses to overwrite an existing style file.

```sh
hotclip brand-style hook-banner --out studio.brand-style.json
hotclip demo-export --brand-style studio.brand-style.json --out studio-demo
hotclip demo-export --recipe docs/brand-style/editorial.hotclip.json --out interview-demo
hotclip clip source.mp4 --clips selected.json --subtitles source.srt --brand-style studio.brand-style.json --no-jump-cut --out ready
```

Recipes accept a preset ID or a complete v1 object under `brand.titleDesign`. They never load a filename from inside JSON. A separate `--brand-style` overrides the recipe design. Set `settings.titleCard` to true for a visible title. The CLI respects an explicit `--no-title-card` for regular clips. The same recipe works with MCP `clip_video` and the desktop recipe importer. Legacy `titleStyle` values stay valid. A portable design takes precedence when both are present.

The desktop keeps custom copy locally. Sharing or sanitizing an episode recipe removes custom title text, names and local bindings. Send a standalone style file deliberately to share the exact copy as well. A review MP4 shows the burned text. Reviewers do not need HotClip or the style file.

## File contract

All fields are required. Extra fields are rejected. HotClip accepts UTF-8 JSON up to 16 KiB. The root contains `schema` set to `brand-style.v1`, a nonblank `name` up to 80 Unicode code points, a `preset` ID from the table, `safeMargin` from 0 to 200, and two line objects named `title` and `subtitle`. The preset identifies the starting design. Explicit values define the final style.

| Line field | Type and meaning |
|---|---|
| `text` | Single line, 0–120 Unicode code points. An empty title uses the clip title. An empty subtitle hides the second line. |
| `align` | `left`, `center` or `right` sets the horizontal anchor of the block. |
| `x`, `y` | Fractions from 0 to 1 of frame width and height. Y is the block center. |
| `fontSize` | Integer 16–160 |
| `color`, `strokeColor`, `shadowColor`, `backgroundColor` | Six-digit RGB such as `#20AA66` |
| `strokeWidth` | Integer 0–12. A centered stroke of 4 has a visible outer radius of 2 in ASS. |
| `shadow` | Integer 0–16, diagonal offset down and right |
| `backgroundOpacity` | Fraction from 0 to 1. Zero hides the plate. |
| `radius` | Integer 0–100, limited to half the shorter plate edge |
| `paddingX`, `paddingY` | Integer 0–80 per edge |

All integer lengths use a 1080-pixel-wide reference. HotClip wraps long labels, scales them down to fit and moves the blocks into the safe area. At equal Y, a left and right pair gets half the usable width each. A lower third can shift normal captions away from the title. Preview the chosen copy on your actual footage. Differences in fonts, text shaping and line breaks can change pixels between renderers. The desktop and FFmpeg use the same layout calculations. Editable timeline formats may simplify the effects.
