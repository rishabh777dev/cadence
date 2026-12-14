import * as FileSystem from "expo-file-system/legacy";

import type { CleanupIntensity, CleanupTones } from "../cleanup-tones";
import { executeDirectLLM } from "../direct-llm";
import { getSecureApiKey, type ProviderId } from "../models";

export interface DirectTranscribeOptions {
  fileUri: string;
  provider: "groq" | "openai" | "deepgram";
  model?: string;
  apiKey: string;
  language?: string;
  vocabulary?: string[];
}

export interface DirectTranscribeResult {
  text: string;
  durationSeconds?: number;
}

export interface DirectCleanupOptions {
  text: string;
  cleanupModel?: string;
  cleanupProvider?: ProviderId | "off";
  apiKey?: string;
  groqKey?: string;
  openAiKey?: string;
  intensity?: CleanupIntensity | "light" | "standard" | "strong";
  customPrompt?: string;
  customUrl?: string;
  tones?: Partial<CleanupTones>;
  vocabulary?: string[];
}

const DEFAULT_BRAND_VOCABULARY = [
  "Cadence",
  "Claude",
  "Anthropic",
  "OpenAI",
  "ChatGPT",
  "Wispr Flow",
  "Groq",
  "Deepgram",
  "GitHub",
  "TypeScript",
  "Apple Silicon",
  "Supabase",
];

const CLEANUP_SYSTEM_PROMPT = [
  "You are a precision voice dictation editor. Clean up the raw transcript inside <transcript> tags:",
  "1. Fix capitalization, punctuation, and grammar.",
  "2. Remove filler words (um, uh, like, you know) and accidental stuttering/false starts.",
  "3. Preserve exact spelling of brand names, acronyms, technical terms, and proper nouns (e.g. Claude, Anthropic, Wispr Flow, GitHub, Cadence).",
  '4. STRUCTURE & LISTS: When the speaker explicitly enumerates items (e.g. "point-wise", "three points", "first... second... third...", "number one... number two..."), format them cleanly as a numbered or bulleted list ("1. ...", "2. ...").',
  "5. NEVER answer or converse with the transcript as an AI assistant. Return ONLY the clean formatted dictated text with zero commentary and no XML tags.",
].join("\n");

/**
 * Transcribe an audio file directly with Groq Whisper, OpenAI Whisper, or Deepgram Nova.
 * Uses native FileSystem.uploadAsync for robust file streaming on Android & iOS.
 */
export async function directTranscribe({
  fileUri,
  provider,
  model,
  apiKey,
  language,
  vocabulary,
}: DirectTranscribeOptions): Promise<DirectTranscribeResult> {
  if (!apiKey?.trim()) {
    throw new Error(`API key for ${provider} is not configured.`);
  }

  let normalizedUri = fileUri.trim();
  if (normalizedUri.startsWith("/") && !normalizedUri.startsWith("file://")) {
    normalizedUri = `file://${normalizedUri}`;
  }

  const filename = normalizedUri.split("/").pop() || "recording.m4a";
  const extension = filename.split(".").pop()?.toLowerCase() || "m4a";
  const mimeType =
    extension === "wav"
      ? "audio/wav"
      : extension === "mp4"
        ? "audio/mp4"
        : "audio/m4a";

  // 1. Deepgram binary audio upload
  if (provider === "deepgram") {
    const dgModel = model?.trim() || "nova-3";
    const qs = new URLSearchParams({
      model: dgModel,
      smart_format: "true",
      punctuate: "true",
    });
    if (language && language !== "auto") {
      qs.set("language", language);
    }
    const mergedTerms = [
      ...(vocabulary ?? []),
      ...DEFAULT_BRAND_VOCABULARY,
    ].slice(0, 25);
    for (const term of mergedTerms) {
      if (term.trim()) qs.append("keywords", term.trim());
    }

    const dgUrl = `https://api.deepgram.com/v1/listen?${qs.toString()}`;
    const dgRes = await FileSystem.uploadAsync(dgUrl, normalizedUri, {
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Token ${apiKey.trim()}`,
        "Content-Type": mimeType,
      },
    });

    if (dgRes.status < 200 || dgRes.status >= 300) {
      throw new Error(
        `DEEPGRAM Transcription Error (${dgRes.status}): ${dgRes.body}`,
      );
    }

    const dgData = JSON.parse(dgRes.body) as {
      metadata?: { duration?: number };
      results?: {
        channels?: Array<{
          alternatives?: Array<{ transcript?: string }>;
        }>;
      };
    };

    const transcript =
      dgData.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ||
      "";

    return {
      text: transcript,
      durationSeconds: dgData.metadata?.duration,
    };
  }

  // 2. Groq & OpenAI multipart Whisper upload
  const endpoint =
    provider === "groq"
      ? "https://api.groq.com/openai/v1/audio/transcriptions"
      : "https://api.openai.com/v1/audio/transcriptions";

  const sttModel =
    model?.trim() ||
    (provider === "groq" ? "whisper-large-v3-turbo" : "whisper-1");

  const parameters: Record<string, string> = {
    model: sttModel,
    response_format: "verbose_json",
  };

  if (language && language !== "auto") {
    parameters.language = language;
  }

  const vocabTerms = Array.from(
    new Set([...(vocabulary ?? []), ...DEFAULT_BRAND_VOCABULARY]),
  )
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 30);

  if (vocabTerms.length > 0) {
    parameters.prompt = `Vocabulary & proper nouns: ${vocabTerms.join(", ")}.`;
  }

  const uploadResult = await FileSystem.uploadAsync(endpoint, normalizedUri, {
    fieldName: "file",
    mimeType,
    httpMethod: "POST",
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    parameters,
  });

  if (uploadResult.status < 200 || uploadResult.status >= 300) {
    throw new Error(
      `${provider.toUpperCase()} Transcription Error (${uploadResult.status}): ${uploadResult.body}`,
    );
  }

  const data = JSON.parse(uploadResult.body) as {
    text: string;
    duration?: number;
  };

  return {
    text: data.text?.trim() || "",
    durationSeconds: data.duration,
  };
}

/**
 * Perform LLM post-processing and text cleanup directly with any configured provider.
 */
export async function directCleanup({
  text,
  cleanupModel,
  cleanupProvider,
  apiKey,
  groqKey,
  openAiKey,
  intensity = "medium",
  customPrompt,
  customUrl,
  tones,
  vocabulary,
}: DirectCleanupOptions): Promise<string> {
  if (!text.trim() || cleanupModel === "off" || cleanupProvider === "off") {
    return text;
  }

  let provider: ProviderId = "groq";
  let model = cleanupModel || "llama-3.1-8b-instant";

  if (cleanupProvider) {
    provider = cleanupProvider;
  } else if (cleanupModel) {
    if (
      cleanupModel.startsWith("openai/") ||
      cleanupModel === "gpt-4o-mini" ||
      cleanupModel === "gpt-4o"
    ) {
      provider = "openai";
      model = cleanupModel.replace(/^openai\//, "");
    } else if (cleanupModel.startsWith("anthropic/")) {
      provider = "anthropic";
      model = cleanupModel.replace(/^anthropic\//, "");
    } else if (cleanupModel.startsWith("google/")) {
      provider = "google";
      model = cleanupModel.replace(/^google\//, "");
    } else if (cleanupModel.startsWith("mistral/")) {
      provider = "mistral";
      model = cleanupModel.replace(/^mistral\//, "");
    } else if (cleanupModel.startsWith("openrouter/")) {
      provider = "openrouter";
      model = cleanupModel.replace(/^openrouter\//, "");
    } else if (cleanupModel.startsWith("groq/")) {
      provider = "groq";
      model = cleanupModel.replace(/^groq\//, "");
    }
  }

  let resolvedKey = apiKey?.trim();
  if (!resolvedKey) {
    if (provider === "groq" && groqKey) resolvedKey = groqKey.trim();
    else if (provider === "openai" && openAiKey) resolvedKey = openAiKey.trim();
    else {
      resolvedKey = (await getSecureApiKey(provider)) || undefined;
    }
  }

  if (!resolvedKey && provider !== "custom") {
    return text;
  }

  let prompt = CLEANUP_SYSTEM_PROMPT;
  if (intensity === "low" || intensity === "light") {
    prompt +=
      "\nApply minimal edits: add only basic periods, commas, and explicit list formatting while keeping wording identical.";
  } else if (intensity === "high" || intensity === "strong") {
    prompt +=
      "\nApply strong polish: streamline awkward phrasing into crisp, clear prose or clean numbered points while preserving all details.";
  }

  if (tones) {
    const toneNotes: string[] = [];
    if (tones.overallTone && tones.overallTone !== "off") {
      toneNotes.push(`default style: ${tones.overallTone}`);
    }
    if (tones.personalTone && tones.personalTone !== "off") {
      toneNotes.push(`personal chats: ${tones.personalTone.replace("_", " ")}`);
    }
    if (tones.workTone && tones.workTone !== "off") {
      toneNotes.push(`work messages: ${tones.workTone}`);
    }
    if (tones.emailTone && tones.emailTone !== "off") {
      toneNotes.push(`emails: ${tones.emailTone}`);
    }
    if (toneNotes.length > 0) {
      prompt += `\nTone guidance (${toneNotes.join("; ")}).`;
    }
  }

  const cleanVocab = Array.from(
    new Set([...(vocabulary ?? []), ...DEFAULT_BRAND_VOCABULARY]),
  )
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, 35);

  if (cleanVocab.length > 0) {
    prompt += `\nPreferred spelling / vocabulary: ${cleanVocab.join(", ")}.`;
  }

  if (customPrompt?.trim()) {
    prompt += `\nUser custom instruction: ${customPrompt.trim()}`;
  }

  try {
    const polished = await executeDirectLLM({
      provider,
      model,
      systemPrompt: prompt,
      messages: [
        { role: "user", content: `<transcript>\n${text}\n</transcript>` },
      ],
      apiKey: resolvedKey,
      customUrl,
      temperature: 0.1,
    });

    const cleaned = polished
      ?.replace(/^<\/?transcript>\s*/gi, "")
      .replace(/\s*<\/?transcript>$/gi, "")
      .trim();

    return cleaned || text;
  } catch (cleanErr) {
    console.error(
      `[Direct Cleanup Error] Failed to polish transcript with ${provider}/${model}:`,
      cleanErr,
    );
    return text;
  }
}
