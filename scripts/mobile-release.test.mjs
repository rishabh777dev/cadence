import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import withSigning from "../apps/mobile/plugins/withAndroidReleaseSigning.js";
import { detectPlatform } from "../apps/site/lib/platform.ts";
import { resolveDownloadUrl } from "../apps/site/lib/releases.ts";

test("mobile platforms take precedence over desktop user agent tokens", () => {
  assert.equal(detectPlatform("Linux; Android 15; Pixel"), "android");
  assert.equal(detectPlatform("iPhone; CPU iPhone OS like Mac OS X"), "ios");
  assert.equal(detectPlatform("iPad; CPU OS like Mac OS X"), "ios");
  assert.equal(detectPlatform("Macintosh; Intel Mac OS X", 5), "ios");
  assert.equal(detectPlatform("Macintosh; Intel Mac OS X"), "mac");
  assert.equal(detectPlatform("X11; Linux x86_64"), "linux");
  assert.equal(detectPlatform("Windows NT 10.0"), "windows");
  assert.equal(detectPlatform(""), "unknown");
});

function release(version) {
  const name = "Cadence-" + version + ".apk";
  return {
    version,
    tag: "v" + version,
    assets: [
      {
        name,
        size: 123,
        browser_download_url: "https://github.com/" + name,
        digest: "sha256:" + "a".repeat(64),
      },
    ],
  };
}

test("missing and stale artifacts resolve to the known production APK", () => {
  for (const info of [
    release("0.7.6"),
    release("0.7.7"),
    release("0.7.8"),
    { ...release("0.8.0"), assets: [], fallbackReleases: [release("0.7.7")] },
  ]) {
    const result = resolveDownloadUrl(info, "android");
    assert.equal(result.tag, "v0.7.9");
    assert.match(result.url, /\/v0\.7\.9\/Cadence-0\.7\.9\.apk$/);
  }
});

test("select the checksum and tag of the same published file", () => {
  const info = {
    ...release("0.8.0"),
    assets: [],
    fallbackReleases: [release("0.7.10")],
  };
  const result = resolveDownloadUrl(info, "android");
  assert.equal(result.filename, "Cadence-0.7.10.apk");
  assert.equal(result.tag, "v0.7.10");
  assert.equal(result.checksum, "a".repeat(64));
  assert.equal(resolveDownloadUrl(release("1.0.0"), "android").tag, "v1.0.0");
});

test("Expo template only uses debug signing for debug builds", async () => {
  const template = fileURLToPath(
    new URL("../apps/mobile/node_modules/expo/template.tgz", import.meta.url),
  );
  const contents = execFileSync(
    "tar",
    ["-xOf", template, "package/android/app/build.gradle"],
    { encoding: "utf8" },
  );
  const config = withSigning({ version: "0.7.9", android: {} });
  assert.equal(config.android.versionCode, 7009);
  const apply = async (source) =>
    (
      await config.mods.android.appBuildGradle({
        ...config,
        modRequest: {},
        modResults: { language: "groovy", contents: source },
      })
    ).modResults.contents;
  const result = await apply(contents);
  assert.deepEqual(result.match(/signingConfig signingConfigs\.\w+/g), [
    "signingConfig signingConfigs.debug",
    "signingConfig signingConfigs.release",
  ]);
  assert.match(result, /CADENCE_UPLOAD_STORE_FILE/);
  assert.equal(await apply(result), result);
});
