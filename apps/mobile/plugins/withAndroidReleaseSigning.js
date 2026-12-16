/**
 * Expo config plugin: configures Android release keystore signing in
 * `android/app/build.gradle` during `expo prebuild`.
 *
 * Reads signing credentials from Gradle properties (`-PCADENCE_UPLOAD_*`) or
 * environment variables (`CADENCE_UPLOAD_*`) so no private key material is
 * checked into source control. Debug builds remain available without release keys.
 */
const { withAppBuildGradle } = require("expo/config-plugins");

const RELEASE_SIGNING_CONFIG = `        release {
            def releaseStoreFile = findProperty('CADENCE_UPLOAD_STORE_FILE') ?: System.getenv('CADENCE_UPLOAD_STORE_FILE')
            def releaseStorePassword = findProperty('CADENCE_UPLOAD_STORE_PASSWORD') ?: System.getenv('CADENCE_UPLOAD_STORE_PASSWORD')
            def releaseKeyAlias = findProperty('CADENCE_UPLOAD_KEY_ALIAS') ?: System.getenv('CADENCE_UPLOAD_KEY_ALIAS')
            def releaseKeyPassword = findProperty('CADENCE_UPLOAD_KEY_PASSWORD') ?: System.getenv('CADENCE_UPLOAD_KEY_PASSWORD')
            if (releaseStoreFile && releaseStorePassword && releaseKeyAlias && releaseKeyPassword) {
                storeFile file(releaseStoreFile)
                storePassword releaseStorePassword
                keyAlias releaseKeyAlias
                keyPassword releaseKeyPassword
            }
        }`;

const RELEASE_BUILD_TYPE_SIGNING =
  "            signingConfig signingConfigs.release";

function addReleaseSigning(buildGradle) {
  let next = buildGradle;

  if (!next.includes("CADENCE_UPLOAD_STORE_FILE")) {
    const debugSigningAnchor =
      /(\n\s*signingConfigs\s*\{\s*\n\s*debug\s*\{[\s\S]*?\n\s*\})/;
    if (!debugSigningAnchor.test(next)) {
      throw new Error(
        "withAndroidReleaseSigning: could not locate signingConfigs.debug block in app/build.gradle",
      );
    }
    next = next.replace(debugSigningAnchor, `$1\n${RELEASE_SIGNING_CONFIG}`);
  }

  if (!next.includes("signingConfig signingConfigs.release")) {
    const releaseSigningLine =
      /(buildTypes\s*\{[\s\S]*?\n\s*release\s*\{[\s\S]*?\n)\s*signingConfig\s+signingConfigs\.debug/;
    if (!releaseSigningLine.test(next)) {
      throw new Error(
        "withAndroidReleaseSigning: could not locate buildTypes.release signingConfig line in app/build.gradle",
      );
    }
    next = next.replace(releaseSigningLine, `$1${RELEASE_BUILD_TYPE_SIGNING}`);
  }

  return next;
}

function withAndroidReleaseSigning(config) {
  // Reserve three digits each for minor and patch in stable releases.
  const [major, minor, patch] = config.version
    .split("-")[0]
    .split(".")
    .map(Number);
  const code = major * 1000000 + minor * 1000 + patch;
  if (
    !Number.isSafeInteger(code) ||
    code < 1 ||
    code > 2100000000 ||
    minor >= 1000 ||
    patch >= 1000
  ) {
    throw new Error("Invalid Android release version");
  }
  config.android.versionCode = code;
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language === "groovy") {
      mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
    }
    return mod;
  });
}

module.exports = withAndroidReleaseSigning;
