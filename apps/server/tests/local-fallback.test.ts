import { describe, expect, it } from "vitest";
import {
  CadenceCloudUsageError,
  FreestyleCloudRequestError,
} from "../src/lib/cadence-cloud.js";
import { shouldAttemptLocalFailover } from "../src/lib/local-fallback.js";

describe("shouldAttemptLocalFailover", () => {
  it("triggers for Cadence Cloud usage limits and 5xx/network errors", () => {
    expect(
      shouldAttemptLocalFailover(new CadenceCloudUsageError(), "cadence-cloud"),
    ).toBe(true);
    expect(
      shouldAttemptLocalFailover(
        new FreestyleCloudRequestError(503, "unavailable"),
        "cadence-cloud",
      ),
    ).toBe(true);
    expect(
      shouldAttemptLocalFailover(
        new Error("fetch failed: ECONNREFUSED"),
        "groq",
      ),
    ).toBe(true);
  });

  it("never loops on local providers or non-transient 400 errors", () => {
    expect(
      shouldAttemptLocalFailover(new Error("fetch failed"), "local-whisper"),
    ).toBe(false);
    expect(
      shouldAttemptLocalFailover(
        new FreestyleCloudRequestError(400, "bad audio"),
        "cadence-cloud",
      ),
    ).toBe(false);
  });
});
