import { parseAppContextPayload } from "./editor/app-context.js";

/**
 * Curated high-signal brand, AI, and developer terms commonly misheard by
 * general-purpose speech models. Ordered highest-utility first because strict
 * streaming providers (e.g. Deepgram Nova-3 streaming = 25 terms) cap count.
 */
export const SMART_BRAND_AND_TECH_TERMS: readonly string[] = [
  "Claude",
  "Anthropic",
  "Wispr Flow",
  "Cadence",
  "ChatGPT",
  "OpenAI",
  "Gemini",
  "Cursor",
  "Windsurf",
  "GitHub",
  "GitLab",
  "VS Code",
  "Apple Silicon",
  "macOS",
  "Windows",
  "Linux",
  "TypeScript",
  "JavaScript",
  "Python",
  "Rust",
  "Electron",
  "React",
  "Next.js",
  "Node.js",
  "Whisper",
  "Parakeet",
  "Deepgram",
  "Groq",
  "Soniox",
  "ElevenLabs",
  "OpenRouter",
  "Vercel",
  "Docker",
  "Kubernetes",
  "PostgreSQL",
  "SQLite",
  "Supabase",
  "Tailwind CSS",
  "Raycast",
  "Notion",
  "Linear",
  "Figma",
  "Slack",
  "Discord",
  "Vite",
  "Vitest",
  "Hono",
];

const CONTEXT_BRAND_RULES: ReadonlyArray<readonly [RegExp, readonly string[]]> =
  [
    [/\bclaude(\.ai)?\b/i, ["Claude", "Claude Code", "Anthropic"]],
    [/\banthropic\b/i, ["Anthropic", "Claude"]],
    [/\bgithub(\.com)?\b/i, ["GitHub"]],
    [/\bgitlab(\.com)?\b/i, ["GitLab"]],
    [/\bchatgpt(\.com)?\b/i, ["ChatGPT", "OpenAI"]],
    [/\bopenai\b/i, ["OpenAI", "ChatGPT", "GPT-4o"]],
    [/\bcursor\b/i, ["Cursor"]],
    [/\bwindsurf\b/i, ["Windsurf"]],
    [/\b(vs ?code|visual studio code)\b/i, ["VS Code"]],
    [/\bnotion(\.so)?\b/i, ["Notion"]],
    [/\blinear(\.app)?\b/i, ["Linear"]],
    [/\bfigma(\.com)?\b/i, ["Figma"]],
    [/\bslack(\.com)?\b/i, ["Slack"]],
    [/\bdiscord(\.com)?\b/i, ["Discord"]],
    [/\bvercel(\.com)?\b/i, ["Vercel", "Next.js"]],
    [/\bsupabase\b/i, ["Supabase", "PostgreSQL"]],
    [/\bwispr\b/i, ["Wispr Flow"]],
    [/\bcadence\b/i, ["Cadence"]],
  ];

const GENERIC_TITLE_TOKENS = new Set([
  "app",
  "build",
  "chat",
  "code",
  "com",
  "create",
  "dashboard",
  "default",
  "dev",
  "docs",
  "edit",
  "file",
  "home",
  "https",
  "inbox",
  "index",
  "issues",
  "local",
  "localhost",
  "login",
  "mail",
  "main",
  "messages",
  "new",
  "org",
  "page",
  "profile",
  "project",
  "pulls",
  "search",
  "settings",
  "src",
  "studio",
  "tab",
  "untitled",
  "visual",
  "welcome",
  "window",
  "work",
  "workspace",
]);

function pushUnique(out: string[], seen: Set<string>, raw: string): void {
  const term = raw.trim();
  if (term.length < 2 || term.length > 48) return;
  const key = term.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  out.push(term);
}

/**
 * Derive dynamic, privacy-safe vocabulary terms from the focused window context
 * (URL host, window title, app name) and active developer stack tags — without
 * capturing screenshots.
 */
export function extractContextVocabularyTerms(
  appContext: string | null | undefined,
  developerTags: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const ctx = parseAppContextPayload(appContext ?? null);
  const surfaceText = [ctx?.app, ctx?.title, ctx?.windowTitle, ctx?.url]
    .filter(Boolean)
    .join(" ");

  if (surfaceText) {
    for (const [pattern, brands] of CONTEXT_BRAND_RULES) {
      if (pattern.test(surfaceText)) {
        for (const b of brands) pushUnique(out, seen, b);
      }
    }

    // Pull repository / project / camelCase / technical identifiers from title & URL path.
    const candidates = surfaceText.match(/\b[A-Za-z][A-Za-z0-9._-]{2,32}\b/g);
    if (candidates) {
      for (const token of candidates) {
        if (out.length >= 12) break;
        const lower = token.toLowerCase();
        if (GENERIC_TITLE_TOKENS.has(lower)) continue;
        if (
          /^(www|http|chrome|edge|brave|firefox|explorer|electron)$/i.test(
            lower,
          )
        ) {
          continue;
        }
        // Favor identifiers with mixed case, dashes/dots, or repo names after "/".
        const looksTechnical =
          /[A-Z].*[a-z]|[a-z][A-Z]|\.[a-z]{1,4}$|[-_]/.test(token);
        if (looksTechnical) {
          pushUnique(out, seen, token);
        }
      }
    }
  }

  for (const tag of developerTags) {
    pushUnique(out, seen, tag);
  }

  return out;
}
