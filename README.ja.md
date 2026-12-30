<!-- Open AI Video Suite · HotClip -->
> For AI Agents: read [install.md](install.md)

<div align="center">

**Open AI Video Suite**: [Hub](https://xixihhhh.github.io/) · **HotClip（切り抜き）** · [Dramake（ショートドラマ監督）](https://github.com/xixihhhh/ai-short-drama-skill) · [ClipForge（EC 動画ファクトリー）](https://github.com/xixihhhh/clipforge)

<a href="https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en">
  <img src="docs/media/review-en.jpg" alt="HotClip · ローカル動画編集とカットを固定した字幕レビュー" width="100%">
</a>

# HotClip · ローカル動画編集とカットを固定した字幕レビュー

**[15 秒のブラウザレビュー体験](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en)** · [ローカル CLI とソースビルド](install.md)

クレジット不要・透かしなし。クラウド機能は任意です。

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

[公式サイト](https://xixihhhh.github.io/hotclip/en.html) | [Agent 導入](install.md) | [プライバシー](PRIVACY.md) | [セキュリティ](SECURITY.md) | [ディスカッション](https://github.com/xixihhhh/hotclip/discussions)

<p>
  <a href="https://github.com/xixihhhh/hotclip/releases/latest"><img src="https://img.shields.io/github/v/release/xixihhhh/hotclip?label=release&color=ff5722" alt="Latest release"></a>
  <a href="https://github.com/xixihhhh/hotclip/releases"><img src="https://img.shields.io/github/downloads/xixihhhh/hotclip/total?label=downloads&color=ff9800" alt="Downloads"></a>
  <a href="skills.sh.json"><img src="https://img.shields.io/badge/skills.sh-hotclip-111827?logo=sparkles&logoColor=ff7043" alt="skills.sh"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xixihhhh/hotclip" alt="License"></a>
  <a href="https://github.com/xixihhhh/hotclip/stargazers"><img src="https://img.shields.io/github/stars/xixihhhh/hotclip?style=social" alt="GitHub stars"></a>
</p>

**10 系統マルチモーダル見どころ検出 · 12 種のモーション字幕テンプレート · FCPXML v1.10 & オフラインレビュー · 複数話者ポッドキャスト自動スイッチング · クローン不要 16 ツール MCP**

ローカル編集 · 透かしなし · クレジット消費なし · 尺制限なし · アカウント不要

<p>
  <a href="docs/media/clip-1.mp4">
    <img src="docs/media/clip-1-preview.gif" width="260" alt="HotClip 自動生成 9:16 縦型ショート & 動的キーワード字幕プレビュー（クリックで原版 MP4 を再生）">
  </a>
</p>
<sub><b>実際の 9:16 書き出しプレビュー</b> — 自動縦型リフレーム＋単語同期ダイナミック字幕 · <a href="docs/media/clip-1.mp4">▶ フル MP4 を見る</a></sub>

</div>

## ⚡ ひと目でわかる：クリエイターと AI エージェントが HotClip を選ぶ理由

| 項目 | **HotClip（AGPL-3.0）** | OpusClip / Klap / Vizard（SaaS） | CapCut スマート切り抜き | 他の OSS（`autoclip` / `FunClip`） |
|---|---|---|---|---|
| **料金と制限** | **永久無料** · 透かし 0 · クレジット 0 · 尺無制限 | 月額 $15–29+、分数課金・[OpusClip Proは未使用分を2か月繰り越し](https://www.opus.pro/pricing)、無料版に透かし | 主要 AI 切り抜き・自動字幕は有料プラン | 無料オープンソース |
| **プライバシー** | ローカル動画・SRT・手動またはレシピでの区間選択なら送信なし。クラウド文字起こしは音声、視覚分析は JPEG 一覧、テキストモデルは文字起こしとメタデータを送信します。 [PRIVACY.md](PRIVACY.md) | クラウドへの動画アップロード必須 | クラウド処理が中心 | ローカル / セルフホスト |
| **マルチモーダル & 結合** | **10 系統シグナル**（ASR + ライブチャット/弾幕 + YouTube 最もリプレイされた部分など）+ **非連続マルチセグメント結合** | ブラックボックス評価・連続区間中心 | 連続区間のみ | 主に文字起こしテキスト |
| **プロ編集 & Agent 連携** | **CapCut/剪映ドラフト · FCPXML v1.10 · CMX3600 EDL · オフライン `review.html` · `shot-manifest.json` v1.0 · 16 ツール MCP** | 上位プランで限定 XML | クローズド環境 | MP4 / SRT のみ |

## ✨ 3 ステップで長尺動画からショート動画を作成

1. **インポート**：ローカルの配信アーカイブ・ポッドキャスト・講義・Vlog（`MP4 / MKV / MOV / FLV / TS`・音声のみも可）をドロップするか、**YouTube / Twitch / Kick / Bilibili / Douyin / Podcast RSS** の URL を貼り付けるだけ（API キー不要の **60 秒サンプルプロジェクト** でも即体験可能）。Bilibili・YouTube などのコメント／弾幕も自動取得してタイムライン熱量へ統合します。
2. **AI ハイライト抽出**：ローカル単語レベル文字起こし（SenseVoice / Parakeet TDT v3 / Whisper Large-v3-Turbo / Paraformer / FireRedASR2、または既存 SRT/VTT 取込）＋ **10 系統マルチモーダル証拠**（コメント熱量・YouTube リプレイヒートマップ・音量ピーク・TransNetV2 カット検出・表情・VLM・OCR 等）から、単一区間または**離れた伏線とオチを繋ぐ非連続結合クリップ**を提案。すべてのカットにスコア・フック・根拠が付き、Undo/Redo やテキスト打消しカットにも対応します。
3. **ワンクリック書き出し**：9:16 縦型（＋任意で横型同時出力）、12 種のハードウェア加速モーション字幕テンプレート、HDR→SDR BT.709 安全変換、-14 LUFS ラウドネス正規化、サムネイル、投稿コピー、オフライン `review.html`、さらには **FCPXML v1.10 / EDL / CapCut ドラフト** と **下書き優先（`draft: true`）パブリッシュブリッジ** まで一括連携。

## ⬇️ ダウンロード & インストール

**[最新リリースをダウンロード »](https://github.com/xixihhhh/hotclip/releases/latest)**

| プラットフォーム | ファイル | 備考 |
|---|---|---|
| Windows インストーラー | `HotClip-x.y.z-win-x64.exe` | Authenticode 署名なし |
| Windows ポータブル版 | `HotClip-x.y.z-win-x64.zip` | Authenticode 署名なし |
| macOS（Apple Silicon） | `HotClip-x.y.z-mac-arm64.dmg` | arm64 のみ。アドホック署名、Apple 公証なし |
| Linux（実験的） | `HotClip-x.y.z-linux-x86_64.AppImage` | CI ビルド・テストと展開内容のみ確認。デスクトップ起動未検証 |

### パッケージマネージャーで簡単インストール（Homebrew / Scoop）

```bash
# macOS（Homebrew Cask）
brew install --cask xixihhhh/tap/hotclip

# Windows（Scoop）
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

> OS にブロックされた場合はインストールを中止し、保護を有効に保ってください。[60 秒のサンプル](docs/offline-demo.md)には合成音声と字幕があり、オフラインで縦動画とレビュー用フォルダーを書き出せます。本番では自分の素材を使ってください。

## 🤖 AI エージェント向けクイックスタート（クローン不要 MCP）

Claude Code、Codex CLI、Cursor、Claude Desktop などから **16 ツール内蔵ローカル MCP サーバー** をそのまま呼び出せます：

```bash
# Claude Code
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.0/hotclip-mcp-0.43.0.tgz

# OpenAI Codex CLI
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.0/hotclip-mcp-0.43.0.tgz
```

- **16 ツール**：`ingest_url`, `transcribe_video`, `search_evidence`, `detect_highlights`, `clip_video`, `stitch_segments`, `export_jianying`, `export_shot_manifest`, `score_deformation`, `ingest_feedback`, `export_fcpxml`, `export_review_page`, `inspect_recipe`, `sanitize_recipe`, `format_bilingual_subtitles`, `master_audio_track`
- **日本語対応ローカル ASR**：`SenseVoice`（日中英韓広東語・158 MiB）および `Whisper Large-v3-Turbo`（99 言語対応）を CPU でローカル実行可能。

## 🛠️ 主な機能

- **単一 `<video>`＋`<canvas>` 低負荷プレビュー**：長時間の配信アーカイブでも二重デコードを避け、メモリと CPU 使用量を抑制しながら 9:16 切り抜き・配信者カメラ分割を滑らかにプレビュー。
- **クリエイタープロファイル（チャンネル知識グラフ）**：常連ゲスト・決めゼリフ・企画テーマ・好みの冒頭フックをローカル保存し、ハイライト検出とキーワード字幕に自動反映。
- **下書き優先パブリッシュブリッジ**：Webhook / `social-auto-upload` / Postiz と接続し、常に `draft: true` で安全に下書きを送信。
- **24 時間フォルダ監視 & Headless CLI**：OBS 等の録画フォルダを監視し、配信終了後に自動で切り抜き・書き出しまで完結。
- **パフォーマンス記憶による学習ループ**：投稿後の実データ（CSV / JSON）を取り込み、ローカル A/B 比較と次回のハイライト選定精度を継続改善。

## ライセンスとコミュニティ

- **ライセンス**：AGPL-3.0-only（[LICENSE](LICENSE)） · [プライバシー](PRIVACY.md) · [セキュリティ](SECURITY.md)
- **想定用途**：ご自身のコンテンツ、または許諾を得た公式切り抜き活動向けです。無断転載はサポートしていません。
- 💬 [Discussions](https://github.com/xixihhhh/hotclip/discussions) · 🐛 [Issues](https://github.com/xixihhhh/hotclip/issues)
