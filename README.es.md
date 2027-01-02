<!-- Open AI Video Suite · HotClip -->
> For AI Agents: read [install.md](install.md)

<div align="center">

**Open AI Video Suite**: [Hub](https://xixihhhh.github.io/) · **HotClip (Recorte IA)** · [Dramake (Director de Microdramas)](https://github.com/xixihhhh/ai-short-drama-skill) · [ClipForge (Fábrica de Video E-commerce)](https://github.com/xixihhhh/clipforge)

<a href="https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en">
  <img src="docs/media/review-en.jpg" alt="HotClip · Edición local de video y revisión de subtítulos con cortes fijos" width="100%">
</a>

# HotClip · Edición local de video y revisión de subtítulos con cortes fijos

**[Prueba la revisión en 15 segundos](https://xixihhhh.github.io/hotclip/review-challenge.html?lang=en)** · [CLI y compilación local](install.md)

Edita sin créditos ni marcas de agua. Los servicios en la nube son opcionales.

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

[Sitio web](https://xixihhhh.github.io/hotclip/en.html) | [Instalación Agent](install.md) | [Privacidad](PRIVACY.md) | [Seguridad](SECURITY.md) | [Comunidad](https://github.com/xixihhhh/hotclip/discussions)

<p>
  <a href="https://github.com/xixihhhh/hotclip/releases/latest"><img src="https://img.shields.io/github/v/release/xixihhhh/hotclip?label=release&color=ff5722" alt="Latest release"></a>
  <a href="https://github.com/xixihhhh/hotclip/releases"><img src="https://img.shields.io/github/downloads/xixihhhh/hotclip/total?label=downloads&color=ff9800" alt="Downloads"></a>
  <a href="skills.sh.json"><img src="https://img.shields.io/badge/skills.sh-hotclip-111827?logo=sparkles&logoColor=ff7043" alt="skills.sh"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-blue" alt="Platform">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xixihhhh/hotclip" alt="License"></a>
  <a href="https://github.com/xixihhhh/hotclip/stargazers"><img src="https://img.shields.io/github/stars/xixihhhh/hotclip?style=social" alt="GitHub stars"></a>
</p>

**Detección IA de 10 señales · 12 plantillas de subtítulos animados · FCPXML v1.10 y revisión offline · cambio multicámara para podcasts · servidor MCP de 16 herramientas sin clonar**

Edición local · sin marca de agua · sin créditos · sin límite de duración · sin registro

<p>
  <a href="docs/media/clip-1.mp4">
    <img src="docs/media/clip-1-preview.gif" width="260" alt="Vista previa de short vertical 9:16 generado por HotClip con subtítulos dinámicos (clic para ver el MP4 completo)">
  </a>
</p>
<sub><b>Vista previa real 9:16</b> — reencuadre vertical automático + subtítulos sincronizados por palabra · <a href="docs/media/clip-1.mp4">▶ Ver MP4 completo</a></sub>

</div>

## ⚡ De un vistazo: por qué creadores y agentes eligen HotClip

| Aspecto | **HotClip (AGPL-3.0)** | OpusClip / Klap / Vizard (SaaS) | CapCut Recorte Inteligente | Otros OSS (`autoclip` / `FunClip`) |
|---|---|---|---|---|
| **Precio y límites** | **Gratis para siempre** · 0 marcas de agua · 0 créditos · duración ilimitada | $15–29+/mes, créditos por minuto, [OpusClip Pro permite acumular el saldo durante dos meses](https://www.opus.pro/pricing), marca de agua gratis | Funciones clave y subtítulos bajo suscripción Pro | Gratis y código abierto |
| **Privacidad** | Video local + SRT + selección manual o por receta sin enviar datos. Opcionalmente se envían audio para transcripción, hojas de contacto JPEG para visión o texto y metadatos para el modelo de texto. [PRIVACY.md](PRIVACY.md) | Subida obligatoria a la nube | Procesamiento mayormente en la nube | Local / autoalojado |
| **Multimodal y montaje** | **10 señales** (ASR + chat en directo/danmaku + mapa de calor Most-Replayed de YouTube) + **unión de segmentos no contiguos** | Puntuación opaca, cortes continuos | Solo rangos continuos | Principalmente texto de transcripción |
| **Flujo Pro y Agentes** | **Borradores CapCut/Jianying · FCPXML v1.10 · CMX3600 EDL · `review.html` offline · `shot-manifest.json` v1.0 · MCP de 16 herramientas** | XML limitado en planes de pago | Ecosistema cerrado | Solo MP4 / SRT |

## ✨ Convierte videos largos en shorts en 3 pasos

1. **Importar**: Arrastra grabaciones locales (`MP4 / MKV / MOV / FLV / TS` o solo audio) o pega una URL de **YouTube, Twitch, Kick, Bilibili, Douyin o Podcast RSS** (también incluye un **proyecto de muestra de 60 s sin API key**). El chat en vivo y el danmaku de Bilibili se descargan automáticamente para generar la curva de intensidad.
2. **Detectar momentos virales**: Transcripción local palabra por palabra (`Parakeet TDT v3` con soporte para español y 25 idiomas europeos, `Whisper Large-v3-Turbo` con 99 idiomas, `SenseVoice` o importación de SRT/WebVTT) + **10 señales multimodales** proponen clips continuos o **clips compuestos que unen planteamiento y remate separados por minutos**, con puntuación, gancho y justificación verificable.
3. **Exportar en un clic**: Vertical 9:16 (y versión horizontal opcional), 12 plantillas de subtítulos aceleradas por hardware, mapeo seguro HDR→SDR BT.709, normalización -14 LUFS, portadas, textos para redes, `review.html` offline, **FCPXML v1.10 / EDL / borradores CapCut** y **puente de publicación siempre en borrador (`draft: true`)**.

## ⬇️ Descarga e instalación

**[Descargar la última versión »](https://github.com/xixihhhh/hotclip/releases/latest)**

| Plataforma | Archivo | Notas |
|---|---|---|
| Instalador Windows | `HotClip-x.y.z-win-x64.exe` | Sin firma Authenticode |
| Windows portátil | `HotClip-x.y.z-win-x64.zip` | Sin firma Authenticode |
| macOS (Apple Silicon) | `HotClip-x.y.z-mac-arm64.dmg` | Solo arm64. Firma ad hoc sin notarización de Apple |
| Linux (experimental) | `HotClip-x.y.z-linux-x86_64.AppImage` | Compilación y pruebas en CI, contenido extraído y revisado. Inicio de escritorio sin verificar |

### Gestores de paquetes (Homebrew / Scoop)

```bash
# macOS (Homebrew Cask)
brew install --cask xixihhhh/tap/hotclip

# Windows (Scoop)
scoop bucket add xixihhhh https://github.com/xixihhhh/scoop-bucket && scoop install hotclip
```

> Si el sistema bloquea la aplicación, detén la instalación y mantén las protecciones activas. El [ejemplo de 60 s](docs/offline-demo.md) incluye voz sintética y subtítulos. Exporta un video vertical y una carpeta de revisión sin conexión. Para publicar, usa tu propio material.

## 🤖 Inicio rápido para Agentes IA (MCP sin clonar)

Conecta el **servidor MCP local de 16 herramientas** directamente en Claude Code, Codex CLI, Cursor o Claude Desktop:

```bash
# Claude Code
claude mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.4/hotclip-mcp-0.43.4.tgz

# OpenAI Codex CLI
codex mcp add hotclip -- npx -y https://github.com/xixihhhh/hotclip/releases/download/v0.43.4/hotclip-mcp-0.43.4.tgz
```

- **16 herramientas MCP**: `ingest_url`, `transcribe_video`, `search_evidence`, `detect_highlights`, `clip_video`, `stitch_segments`, `export_jianying`, `export_shot_manifest`, `score_deformation`, `ingest_feedback`, `export_fcpxml`, `export_review_page`, `inspect_recipe`, `sanitize_recipe`, `format_bilingual_subtitles`, `master_audio_track`.

## 🛠️ Funciones destacadas

- **Previsualización ligera con un solo `<video>` + `<canvas>`**: Elimina la doble decodificación en grabaciones largas, reduciendo el consumo de CPU y memoria mientras mantiene el encuadre 9:16 y la vista dividida en tiempo real.
- **Perfiles de Creador (grafo de conocimiento del canal)**: Guarda invitados recurrentes, muletillas, series temáticas y estilos de gancho preferidos para guiar la detección y resaltar palabras clave al exportar.
- **Puente de publicación seguro (borrador por defecto)**: Compatible con Webhook, `social-auto-upload` y Postiz, bloqueado estrictamente en `draft: true` desde el escritorio.
- **Carpeta vigilada 24/7 y CLI headless**: Monitorea tus grabaciones de OBS y genera clips automáticamente al terminar el directo.
- **Memoria de rendimiento en bucle cerrado**: Importa métricas reales en CSV/JSON para ejecutar pruebas A/B locales y mejorar la siguiente selección.

## Licencia y comunidad

- **Licencia**: AGPL-3.0-only ([LICENSE](LICENSE)) · [Privacidad](PRIVACY.md) · [Seguridad](SECURITY.md)
- **Uso previsto**: Pensado para tu propio contenido o clips autorizados. No se respalda la resubida sin permiso.
- 💬 [Discussions](https://github.com/xixihhhh/hotclip/discussions) · 🐛 [Issues](https://github.com/xixihhhh/hotclip/issues)
