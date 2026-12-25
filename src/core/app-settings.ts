/**
 * 本机应用设置(桌面 / CLI / MCP 共用一份):落 <userData>/settings.json。
 *
 * 包含「模型存放位置」与「发布桥接配置(草稿优先)」。
 * 读取是同步的:modelsRoot() 在各处被当普通取值用,异步化会污染一大片调用链。
 * 写入采用 0o600 权限以保护可选的桥接 API Key / Token。
 */
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import type {
  PublishBridgeConfig,
  PublishBridgeKind,
  PublishBridgePlatform,
} from "../shared/api-types";

export const PUBLISH_BRIDGE_PLATFORMS: readonly PublishBridgePlatform[] = [
  "bilibili",
  "douyin",
  "youtube",
  "tiktok",
  "xiaohongshu",
  "channels",
  "reels",
] as const;

const PUBLISH_BRIDGE_KIND_SET = new Set<PublishBridgeKind>([
  "webhook",
  "social-auto-upload",
  "postiz",
]);
const PUBLISH_BRIDGE_PLATFORM_SET = new Set<PublishBridgePlatform>(PUBLISH_BRIDGE_PLATFORMS);

export const DEFAULT_PUBLISH_BRIDGE_CONFIG: PublishBridgeConfig = {
  enabled: false,
  kind: "webhook",
  url: "",
  apiKey: "",
  integrationId: "",
  platform: "bilibili",
};

export interface AppSettings {
  /** 模型存放根目录;缺省 = <userData>/models。 */
  modelsDir?: string;
  /** 可选发布桥接配置(严格默认草稿优先)。 */
  publishBridge?: PublishBridgeConfig;
}

export function settingsPath(userDataDir: string): string {
  return join(userDataDir, "settings.json");
}

/** 清洗并规范化发布桥接配置,缺失或非法字段安全回落默认。 */
export function normalizePublishBridgeConfig(raw: unknown): PublishBridgeConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_PUBLISH_BRIDGE_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const kind = PUBLISH_BRIDGE_KIND_SET.has(obj.kind as PublishBridgeKind)
    ? (obj.kind as PublishBridgeKind)
    : DEFAULT_PUBLISH_BRIDGE_CONFIG.kind;
  const platform = PUBLISH_BRIDGE_PLATFORM_SET.has(obj.platform as PublishBridgePlatform)
    ? (obj.platform as PublishBridgePlatform)
    : DEFAULT_PUBLISH_BRIDGE_CONFIG.platform;
  const url = typeof obj.url === "string" ? obj.url.trim().slice(0, 500) : "";
  const apiKey = typeof obj.apiKey === "string" ? obj.apiKey.trim().slice(0, 500) : "";
  const integrationId =
    typeof obj.integrationId === "string" && obj.integrationId.trim()
      ? obj.integrationId.trim().slice(0, 200)
      : "";
  return {
    enabled: obj.enabled === true,
    kind,
    url,
    apiKey,
    ...(integrationId ? { integrationId } : {}),
    platform,
  };
}

/** 读设置;文件缺失或损坏一律回落出厂默认——设置读不出来绝不该挡住出片。 */
export function readAppSettings(userDataDir: string): AppSettings {
  try {
    const parsed = JSON.parse(readFileSync(settingsPath(userDataDir), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const raw = parsed as Record<string, unknown>;
    const out: AppSettings = {};
    if (typeof raw.modelsDir === "string" && raw.modelsDir.trim()) {
      out.modelsDir = raw.modelsDir.trim();
    }
    if (raw.publishBridge && typeof raw.publishBridge === "object") {
      out.publishBridge = normalizePublishBridgeConfig(raw.publishBridge);
    }
    return out;
  } catch {
    return {};
  }
}

export function writeAppSettings(userDataDir: string, next: AppSettings): void {
  mkdirSync(userDataDir, { recursive: true });
  writeFileSync(settingsPath(userDataDir), JSON.stringify(next, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
}

export function readPublishBridgeConfig(userDataDir: string): PublishBridgeConfig {
  return readAppSettings(userDataDir).publishBridge ?? { ...DEFAULT_PUBLISH_BRIDGE_CONFIG };
}

export function writePublishBridgeConfig(
  userDataDir: string,
  config: unknown
): PublishBridgeConfig {
  const normalized = normalizePublishBridgeConfig(config);
  const prev = readAppSettings(userDataDir);
  writeAppSettings(userDataDir, { ...prev, publishBridge: normalized });
  return normalized;
}

/** 出厂模型目录——用户没改过时就是它。 */
export function defaultModelsRoot(userDataDir: string): string {
  return join(userDataDir, "models");
}

/** 模型根目录:用户设过用他的,否则出厂位置。 */
export function resolveModelsRoot(userDataDir: string): string {
  return readAppSettings(userDataDir).modelsDir ?? defaultModelsRoot(userDataDir);
}
