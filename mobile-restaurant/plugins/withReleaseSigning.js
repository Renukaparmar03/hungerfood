// Signs Android release builds with credentials/hunger-restaurant-release.jks. The key and its
// passwords live in credentials/keystore.properties, which is gitignored. Without that file,
// release builds keep the template's debug signing.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// @hunger release-signing";

const SIGNING_CONFIG = `
        release {
            ${MARKER}
            def props = new Properties()
            def propsFile = new File(rootDir, "../credentials/keystore.properties")
            if (propsFile.exists()) {
                propsFile.withInputStream { props.load(it) }
                storeFile new File(rootDir, "../credentials/" + props["storeFile"])
                storePassword props["storePassword"]
                keyAlias props["keyAlias"]
                keyPassword props["keyPassword"]
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;

    // Add a release signing config next to the template's debug one.
    gradle = gradle.replace(/(signingConfigs\s*\{\s*\n\s*debug\s*\{[^}]*\})/, `$1${SIGNING_CONFIG}`);

    // Point the release build type at it (only when the properties file is present).
    gradle = gradle.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig new File(rootDir, "../credentials/keystore.properties").exists() ? signingConfigs.release : signingConfigs.debug`,
    );

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
