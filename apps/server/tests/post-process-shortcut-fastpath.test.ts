import { PluginRegistry } from "cadence-voice";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, writeSetting } from "../src/lib/db.js";
import { invalidateDictionaryCache } from "../src/lib/dictionary-replacements.js";

const createChatModelSpy = vi.fn().mockResolvedValue({});
const cleanupSpy = vi.fn().mockResolvedValue({
  model: "test-model",
  cleaned: "LLM REWRITTEN TEXT",
  inputTokens: 10,
  outputTokens: 5,
});

vi.mock("../src/lib/providers.js", () => ({
  createChatModel: createChatModelSpy,
  getDefaultModels: () => ({
    llm: { provider: "test-llm", model_id: "test-model" },
  }),
}));

vi.mock("@cadence-voice/stt", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@cadence-voice/stt")>();
  return { ...actual, postProcess: cleanupSpy };
});

vi.mock("../src/routes/models.js", () => ({
  isCleanupModelSupported: () => Promise.resolve(true),
  getModelCost: () => Promise.resolve(null),
}));

const registry = { current: new PluginRegistry() };
vi.mock("../src/lib/plugins/index.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/lib/plugins/index.js")>();
  return { ...actual, plugins: () => registry.current };
});

const { postProcess } = await import("../src/lib/post-process.js");
const { createHookApi } = await import("../src/lib/plugins/pipeline.js");

describe("postProcess — dictionary shortcut fast-path", () => {
  beforeEach(() => {
    registry.current = new PluginRegistry();
    createChatModelSpy.mockClear();
    cleanupSpy.mockClear();
    writeSetting("llm_cleanup", "true");

    const db = getDb();
    db.exec("DELETE FROM dictionary");
    db.prepare("INSERT INTO dictionary (key, value) VALUES (?, ?)").run(
      "my github",
      "https://github.com/rishabh777dev",
    );
    invalidateDictionaryCache(db);
  });

  it("bypasses LLM cleanup completely when utterance is a standalone shortcut", async () => {
    const result = await postProcess("My GitHub.", null, {
      includeTimings: true,
    });

    expect(createChatModelSpy).not.toHaveBeenCalled();
    expect(cleanupSpy).not.toHaveBeenCalled();
    expect(result.cleaned).toBe("https://github.com/rishabh777dev");
    expect(result.llmProvider).toBeNull();
    expect(result.llmModel).toBeNull();
    expect(result.inputTokens).toBe(0);
    expect(result.outputTokens).toBe(0);
    expect(result.timings?.llmMs).toBe(0);

    const row = getDb()
      .prepare("SELECT usage_count FROM dictionary WHERE key = ?")
      .get("my github") as { usage_count: number };
    expect(row.usage_count).toBe(1);
  });

  it("still runs afterCleanup plugins on shortcut output", async () => {
    registry.current = new PluginRegistry([
      {
        name: "suffixer",
        afterCleanup: (_input, output) => {
          output.text = `${output.text}/repos`;
        },
      },
    ]);
    const api = await createHookApi();

    const result = await postProcess("Um, my git hub.", null, { api });

    expect(cleanupSpy).not.toHaveBeenCalled();
    expect(result.cleaned).toBe("https://github.com/rishabh777dev/repos");
  });

  it("honors beforeCleanup abort without incrementing shortcut usage", async () => {
    registry.current = new PluginRegistry([
      {
        name: "aborter",
        beforeCleanup: (_input, _output, api) => api.control.abort("blocked"),
      },
    ]);
    const api = await createHookApi();

    const result = await postProcess("My GitHub.", null, { api });

    expect(cleanupSpy).not.toHaveBeenCalled();
    expect(api.control.state).toBe("aborted");
    expect(result.cleaned).toBe("My GitHub.");

    const row = getDb()
      .prepare("SELECT usage_count FROM dictionary WHERE key = ?")
      .get("my github") as { usage_count: number };
    expect(row.usage_count).toBe(0);
  });

  it("still uses LLM cleanup for longer prose sentences", async () => {
    const result = await postProcess("Please send me my github soon.", null);

    expect(createChatModelSpy).toHaveBeenCalledTimes(1);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(result.cleaned).toBe("LLM REWRITTEN TEXT");
  });
});
