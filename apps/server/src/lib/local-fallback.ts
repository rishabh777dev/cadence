import { createAppLogger } from "@cadence-voice/utils";
import {
  CADENCE_CLOUD_PROVIDER_ID,
  CadenceCloudUsageError,
  isTransientCloudError,
} from "./cadence-cloud.js";
import { getDb, readSetting } from "./db.js";
import {
  getMlxAsrModel,
  MLX_ASR_MODELS,
  MLX_ASR_PROVIDER_ID,
} from "./mlx-asr/constants.js";
import { isMlxModelDownloaded } from "./mlx-asr/models.js";
import { canRunMlxAsr } from "./mlx-asr/server.js";
import { findWhisperServer } from "./whisper/binary.js";
import { WHISPER_MODELS, WHISPER_PROVIDER_ID } from "./whisper/constants.js";
import { getDownloadedModelPath } from "./whisper/models.js";

const log = createAppLogger("failover");

export interface LocalVoiceFallbackTarget {
  providerId: string;
  modelId: string;
}

const LOCAL_VOICE_PROVIDERS = new Set([
  WHISPER_PROVIDER_ID,
  MLX_ASR_PROVIDER_ID,
]);

export function isCloudLocalFailoverEnabled(): boolean {
  return readSetting("cloud_local_failover") !== "false";
}

/**
 * True when an upstream cloud STT/LLM error represents offline unavailability,
 * usage exhaustion, or transient upstream disruption where falling back to an
 * installed on-device model rescues the dictation.
 */
export function shouldAttemptLocalFailover(
  err: unknown,
  providerId: string,
): boolean {
  if (!isCloudLocalFailoverEnabled()) return false;
  if (LOCAL_VOICE_PROVIDERS.has(providerId)) return false;

  if (err instanceof CadenceCloudUsageError) return true;
  if (isTransientCloudError(err)) return true;

  if (err && typeof err === "object") {
    const maybeStatus =
      (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (
      typeof maybeStatus === "number" &&
      (maybeStatus === 429 || maybeStatus >= 500)
    ) {
      return true;
    }
    const msg =
      err instanceof Error
        ? err.message.toLowerCase()
        : String(err).toLowerCase();
    if (
      msg.includes("fetch failed") ||
      msg.includes("network") ||
      msg.includes("econn") ||
      msg.includes("etimedout") ||
      msg.includes("enotfound") ||
      msg.includes("rate limit") ||
      msg.includes("429")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Locate the best ready on-device STT model on this machine so cloud outages or
 * usage limits fall back gracefully instead of dropping dictations.
 */
export function findReadyLocalVoiceFallback(): LocalVoiceFallbackTarget | null {
  let configuredLocal: Array<{ provider: string; model_id: string }> = [];
  try {
    configuredLocal = getDb()
      .prepare(
        "SELECT provider, model_id FROM model_configs WHERE type = 'voice' AND provider IN (?, ?) ORDER BY is_default DESC, id DESC",
      )
      .all(MLX_ASR_PROVIDER_ID, WHISPER_PROVIDER_ID) as Array<{
      provider: string;
      model_id: string;
    }>;
  } catch {
    configuredLocal = [];
  }

  // 1. Prefer local MLX on Apple Silicon when runtime + downloaded weights exist.
  if (canRunMlxAsr()) {
    for (const row of configuredLocal) {
      if (row.provider !== MLX_ASR_PROVIDER_ID) continue;
      const short = row.model_id.replace(/^local-mlx\//, "");
      const def = getMlxAsrModel(short);
      if (def && isMlxModelDownloaded(def)) {
        return {
          providerId: MLX_ASR_PROVIDER_ID,
          modelId: row.model_id,
        };
      }
    }
    for (const def of MLX_ASR_MODELS) {
      if (isMlxModelDownloaded(def)) {
        return {
          providerId: MLX_ASR_PROVIDER_ID,
          modelId: `${MLX_ASR_PROVIDER_ID}/${def.id}`,
        };
      }
    }
  }

  // 2. Fall back to local whisper.cpp when binary + model GGUF exist.
  if (findWhisperServer()) {
    for (const row of configuredLocal) {
      if (row.provider !== WHISPER_PROVIDER_ID) continue;
      const short = row.model_id.replace(/^local-whisper\//, "");
      if (getDownloadedModelPath(short)) {
        return {
          providerId: WHISPER_PROVIDER_ID,
          modelId: row.model_id,
        };
      }
    }
    for (const def of WHISPER_MODELS) {
      if (getDownloadedModelPath(def.id)) {
        return {
          providerId: WHISPER_PROVIDER_ID,
          modelId: `${WHISPER_PROVIDER_ID}/${def.id}`,
        };
      }
    }
  }

  return null;
}

/**
 * Find a configured `local-llm` model when a cloud cleanup request fails.
 */
export function findConfiguredLocalLlmFallback(
  failedProviderId: string,
): { provider: string; model_id: string } | null {
  if (!isCloudLocalFailoverEnabled()) return null;
  if (
    failedProviderId === "local-llm" ||
    failedProviderId !== CADENCE_CLOUD_PROVIDER_ID
  ) {
    return null;
  }
  try {
    const row = getDb()
      .prepare(
        "SELECT provider, model_id FROM model_configs WHERE type = 'llm' AND provider = 'local-llm' ORDER BY is_default DESC, id DESC LIMIT 1",
      )
      .get() as { provider: string; model_id: string } | undefined;
    return row ?? null;
  } catch (err) {
    log.debug(`Local LLM fallback lookup skipped: ${err}`);
    return null;
  }
}
