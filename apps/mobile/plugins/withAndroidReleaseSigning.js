/**
 * Expo config plugin: configures Android release keystore signing in
 * `android/app/build.gradle` during `expo prebuild`.
 *
 * Reads signing credentials from Gradle properties (`-PCADENCE_UPLOAD_*`) or
 * environment variables (`CADENCE_UPLOAD_*`) so no private key material is
 * checked into source control. When `CADENCE_REQUIRE_RELEASE_SIGNING=true`
 * (set in CI release builds when secrets are configured), Gradle fails fast
 * instead of silently falling back to the debug keystore.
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

const RELEASE_BUILD_TYPE_SIGNING = `            def hasReleaseSigning = signingConfigs.release.storeFile != null && signingConfigs.release.storeFile.exists()
            if (System.getenv('CADENCE_REQUIRE_RELEASE_SIGNING') == 'true' && !hasReleaseSigning) {
                throw new GradleException('CADENCE_REQUIRE_RELEASE_SIGNING=true requires valid Android release keystore credentials.')
            }
            signingConfig hasReleaseSigning ? signingConfigs.release : signingConfigs.debug`;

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

  if (!next.includes("CADENCE_REQUIRE_RELEASE_SIGNING")) {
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
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language === "groovy") {
      mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
    }
    return mod;
  });
}

module.exports = withAndroidReleaseSigning;
