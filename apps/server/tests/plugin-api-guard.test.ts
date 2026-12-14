import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { pluginApiGuard } from "../src/lib/plugin-api-guard.js";

describe("pluginApiGuard", () => {
  const app = new Hono()
    .use(pluginApiGuard)
    .get("/api/keys", (c) => c.json({ secret: true }))
    .get("/api/health", (c) => c.json({ ok: true }))
    .get("/api/plugins/sample/ui/index.html", (c) => c.text("ok"));

  it("blocks plugin requests identified by x-cadence-plugin even when Referer is stripped", async () => {
    const res = await app.request("/api/keys", {
      headers: { "x-cadence-plugin": "sample" },
    });
    expect(res.status).toBe(403);
  });

  it("allows plugin UI/health namespace and unrestricted first-party calls", async () => {
    const pluginOwn = await app.request("/api/plugins/sample/ui/index.html", {
      headers: { "x-cadence-plugin": "sample" },
    });
    expect(pluginOwn.status).toBe(200);

    const pluginHealth = await app.request("/api/health", {
      headers: { "x-cadence-plugin": "sample" },
    });
    expect(pluginHealth.status).toBe(200);

    const firstParty = await app.request("/api/keys");
    expect(firstParty.status).toBe(200);
  });
});
