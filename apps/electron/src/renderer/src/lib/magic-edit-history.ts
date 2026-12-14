export interface MagicEditHistoryPayload {
  type: "magic-edit" | "magic-generate";
  instruction: string;
  selectedText: string;
  appContext?: string | null;
}

/**
 * Checks if a history entry represents a Magic Edit transformation.
 */
export function isMagicEditEntry(entry: {
  voice_provider?: string | null;
  raw_text?: string | null;
}): boolean {
  if (entry.voice_provider === "magic-edit") return true;
  if (!entry.raw_text) return false;
  if (
    entry.raw_text.startsWith("[Magic Edit]") ||
    entry.raw_text.startsWith("[Magic Generate]")
  ) {
    return true;
  }
  try {
    const parsed = JSON.parse(entry.raw_text);
    return parsed?.type === "magic-edit" || parsed?.type === "magic-generate";
  } catch {
    return false;
  }
}

/**
 * Robust parser for Magic Edit history entries.
 * Supports:
 * 1. Modern JSON format: { type: "magic-edit"|"magic-generate", instruction: "...", selectedText: "...", appContext: "..." }
 * 2. Legacy string format: [Magic Edit] "${instruction}" on: "${selectedText...}"
 * 3. Legacy string format: [Magic Generate] "${instruction}"
 */
export function parseMagicEditEntry(entry: {
  voice_provider?: string | null;
  raw_text?: string | null;
}): MagicEditHistoryPayload | null {
  if (!isMagicEditEntry(entry) || !entry.raw_text) return null;

  // 1. Try JSON parsing
  try {
    const parsed = JSON.parse(entry.raw_text);
    if (
      parsed &&
      (parsed.type === "magic-edit" || parsed.type === "magic-generate")
    ) {
      return {
        type: parsed.type,
        instruction:
          typeof parsed.instruction === "string" ? parsed.instruction : "",
        selectedText:
          typeof parsed.selectedText === "string" ? parsed.selectedText : "",
        appContext:
          typeof parsed.appContext === "string" ? parsed.appContext : null,
      };
    }
  } catch {}

  // 2. Legacy [Magic Edit] "..." on: "..."
  const editMatch = entry.raw_text.match(
    /^\[Magic Edit\]\s*"([\s\S]*?)"\s*on:\s*"([\s\S]*)"$/,
  );
  if (editMatch) {
    return {
      type: "magic-edit",
      instruction: editMatch[1],
      selectedText: editMatch[2],
    };
  }

  // 3. Legacy [Magic Generate] "..."
  const genMatch = entry.raw_text.match(/^\[Magic Generate\]\s*"([\s\S]*?)"$/);
  if (genMatch) {
    return {
      type: "magic-generate",
      instruction: genMatch[1],
      selectedText: "",
    };
  }

  // Fallback if marked as magic-edit provider
  if (entry.voice_provider === "magic-edit") {
    return {
      type: "magic-edit",
      instruction: entry.raw_text,
      selectedText: "",
    };
  }

  return null;
}
