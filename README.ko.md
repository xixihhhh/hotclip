<!-- Open AI Video Suite · HotClip -->
> For AI Agents: read [install.md](install.md)

<div align="center">

**Open AI Video Suite**: [Hub](https://xixihhhh.github.io/) · **HotClip (쇼츠 클리핑)** · [Dramake (숏드라마 디렉터)](https://github.com/xixihhhh/ai-short-drama-skill) · [ClipForge (커머스 영상 팩토리)](https://github.com/xixihhhh/clipforge)

<a href="https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en">
  <img src="docs/media/review-en.jpg" alt="HotClip · 로컬 영상 편집과 컷 고정 자막 검토" width="100%">
</a>

# HotClip · 로컬 영상 편집과 컷 고정 자막 검토

**[브라우저에서 15초 검토 체험](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en)** · [로컬 CLI 및 소스 빌드](install.md)

크레딧과 워터마크 없이 편집합니다. 클라우드 기능은 선택 사항입니다.

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

[웹사이트](https://xixihhhh.github.io/hotclip/en.html) | [Agent 설치](install.md) | [개인정보](PRIVACY.md) | [보안 정책](SECURITY.md) | [커뮤니티](https://github.com/xixihhhh/hotclip/discussions)

<p>
  <a href="https://github.com/xixihhhh/hotclip/releases/latest"><img src="https://img.shields.io/github/v/release/xixihhhh/hotclip?label=release&color=ff5722" alt="Latest release"></a>
  <a href="https://github.com/xixihhhh/hotclip/releases"><img src="https://img.shields.io/github/downloads/xixihhhh/hotclip/total?label=downloads&color=ff9800" alt="Downloads"></a>
  <a href="skills.sh.json"><img src="https://img.shields.io/badge/skills.sh-hotclip-111827?logo=sparkles&logoColor=ff7043" alt="skills.sh"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xixihhhh/hotclip" alt="License"></a>
  <a href="https://github.com/xixihhhh/hotclip/stargazers"><img src="https://img.shields.io/github/stars/xixihhhh/hotclip?style=social" alt="GitHub stars"></a>
</p>

**10개 멀티모달 하이라이트 신호 · 12종 모션 자막 템플릿 · FCPXML v1.10 & 오프라인 리뷰 · 멀티캠 팟캐스트 자동 전환 · 클론 없는 16도구 MCP**

로컬 편집 · 워터마크 없음 · 크레딧 없음 · 길이 제한 없음 · 회원가입 불필요

<p>
  <a href="docs/media/clip-1.mp4">
    <img src="docs/media/clip-1-preview.gif" width="260" alt="HotClip 자동 생성 9:16 세로 쇼츠 및 다이내믹 키워드 자막 미리보기 (클릭하여 원본 MP4 보기)">
  </a>
</p>
<sub><b>실제 9:16 출력 미리보기</b> — 자동 세로 리프레임 + 단어 동기화 다이내믹 자막 · <a href="docs/media/clip-1.mp4">▶ 원본 MP4 보기</a></sub>

</div>

## ⚡ 한눈에 비교: 크리에이터와 AI 에이전트가 HotClip을 선택하는 이유

| 항목 | **HotClip (AGPL-3.0)** | OpusClip / Klap / Vizard (SaaS) | CapCut 스마트 클리핑 | 기타 오픈소스 (`autoclip` / `FunClip`) |
|---|---|---|---|---|
| **비용 및 제한** | **영구 무료** · 워터마크 0 · 크레딧 0 · 길이 무제한 | 월 $15–29+, 분당 크레딧 차감·[OpusClip Pro 미사용분 2개월 이월](https://www.opus.pro/pricing), 무료판 워터마크 | 핵심 AI 클리핑·자동 자막 유료 구독 | 무료 오픈소스 |
| **프라이버시** | 로컬 영상과 SRT를 수동 또는 레시피로 편집하면 데이터 전송이 없습니다. 클라우드 전사는 오디오, 시각 분석은 JPEG 모음, 텍스트 모델은 원고와 메타데이터를 전송합니다. [PRIVACY.md](PRIVACY.md) | 클라우드 영상 업로드 필수 | 클라우드 처리 중심 | 로컬 / 셀프호스팅 |
| **멀티모달 & 이어붙이기** | **10개 신호** (ASR + 라이브 채팅/탄막 + YouTube 최다 리플레이 히트맵 등) + **비연속 멀티 세그먼트 이어붙이기** | 블랙박스 점수, 연속 구간 위주 | 연속 구간만 지원 | 주로 자막 텍스트 의존 |
| **전문 편집 & Agent 연계** | **CapCut/Jianying 초안 · FCPXML v1.10 · CMX3600 EDL · 오프라인 `review.html` · `shot-manifest.json` v1.0 · 16도구 MCP** | 유료 플랜 일부 XML 지원 | 폐쇄형 생태계 | MP4 / SRT만 출력 |

## ✨ 3단계로 긴 영상을 쇼츠로 완성

1. **가져오기**: 로컬 영상/오디오(`MP4 / MKV / MOV / FLV / TS`)를 끌어다 놓거나 **YouTube, Twitch, Kick, Bilibili, Douyin, Podcast RSS** URL을 붙여넣으세요(API 키 없이 바로 체험 가능한 **60초 샘플 프로젝트** 내장). 라이브 채팅과 Bilibili 탄막까지 자동 수집해 타임라인 열기 곡선에 반영합니다.
2. **AI 하이라이트 선정**: 로컬 단어 단위 음성인식(`SenseVoice` 한국어·영어·중국어·일본어 지원 / `Whisper Large-v3-Turbo` 99개 언어 / `Parakeet TDT v3`) + **10개 멀티모달 증거**로 단일 구간 또는 **멀리 떨어진 빌드업과 반전을 잇는 비연속 클립**을 제안합니다. 모든 후보에 점수·훅·이유가 제공되며, 텍스트 취소선 컷과 60단계 실행 취소/재실행을 지원합니다.
3. **원클릭 내보내기**: 9:16 세로(및 선택적 가로 동시 출력), 12종 하드웨어 가속 모션 자막 템플릿, HDR→SDR BT.709 안전 변환, -14 LUFS 음량 정규화, 커버 이미지, 게시 문구, 오프라인 `review.html`, **FCPXML v1.10 / EDL / CapCut 초안**, **초안 우선(`draft: true`) 퍼블리시 브리지**까지 한 번에 처리합니다.

## ⬇️ 다운로드 및 설치

**[최신 릴리스 다운로드 »](https://github.com/xixihhhh/hotclip/releases/latest)**

| 플랫폼 | 파일 | 참고 |
|---|---|---|
| Windows 설치 버전 | `HotClip-x.y.z-win-x64.exe` | Authenticode 서명 없음 |
| Windows 포터블 | `HotClip-x.y.z-win-x64.zip` | Authenticode 서명 없음 |
| macOS (Apple Silicon) | `HotClip-x.y.z-mac-arm64.dmg` | arm64 전용. 임시 서명, Apple 공증 없음 |
| Linux (실험적) | `HotClip-x.y.z-linux-x86_64.AppImage` | CI 빌드와 테스트 및 압축 해제 후 내용 확인. 데스크톱 실행 미검증 |

### 패키지 매니저로 설치 (Homebrew / Scoop)

```bash
# macOS (Homebrew Cask)
brew install --cask xixihhhh/tap/hotclip

# Windows (Scoop)
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

> 시스템에서 차단하면 설치를 중단하고 보호 기능을 유지하세요. [60초 샘플](docs/offline-demo.md)에는 합성 음성과 자막이 포함되어 있습니다. 오프라인에서 세로 영상과 검토 폴더를 내보낼 수 있습니다. 실제 작업에는 본인의 영상을 사용하세요.

## 🤖 AI 에이전트 빠른 시작 (클론 없는 MCP)

저장소를 클론하지 않고 Claude Code, Codex CLI, Cursor, Claude Desktop에서 **16도구 로컬 MCP 서버**를 바로 연결할 수 있습니다:

```bash
# Claude Code
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.1/hotclip-mcp-0.43.1.tgz

# OpenAI Codex CLI
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.1/hotclip-mcp-0.43.1.tgz
```

- **16개 MCP 도구**: `ingest_url`, `transcribe_video`, `search_evidence`, `detect_highlights`, `clip_video`, `stitch_segments`, `export_jianying`, `export_shot_manifest`, `score_deformation`, `ingest_feedback`, `export_fcpxml`, `export_review_page`, `inspect_recipe`, `sanitize_recipe`, `format_bilingual_subtitles`, `master_audio_track`

## 🛠️ 핵심 기능

- **단일 `<video>` + `<canvas>` 경량 프리뷰**: 긴 방송 녹화본에서도 중복 디코딩을 제거해 CPU와 메모리 부담을 크게 줄이면서 9:16 크롭과 스트리머 분할 화면을 부드럽게 미리봅니다.
- **크리에이터 프로필(채널 지식 그래프)**: 고정 출연자·유행어·시리즈 주제·선호 오프닝 훅을 로컬에 저장해 하이라이트 점수와 키워드 자막에 자동 반영합니다.
- **초안 우선 퍼블리시 브리지**: Webhook / `social-auto-upload` / Postiz 연동을 지원하며 항상 `draft: true` 안전 잠금으로 초안만 생성합니다.
- **24/7 폴더 감시 & Headless CLI**: OBS 녹화 폴더를 자동 감시해 방송이 끝나면 자동으로 클립을 생성합니다.
- **실제 성과 피드백 루프**: 플랫폼 성과 CSV/JSON을 가져와 로컬 A/B 실험과 다음 하이라이트 탐색 품질을 지속적으로 개선합니다.

## 라이선스 및 커뮤니티

- **라이선스**: AGPL-3.0-only ([LICENSE](LICENSE)) · [개인정보 보호](PRIVACY.md) · [보안 정책](SECURITY.md)
- **사용 범위**: 본인의 콘텐츠 또는 정식 허가를 받은 클리핑 작업용입니다. 무단 재업로드는 지원하지 않습니다.
- 💬 [Discussions](https://github.com/xixihhhh/hotclip/discussions) · 🐛 [Issues](https://github.com/xixihhhh/hotclip/issues)
