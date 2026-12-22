// Release APKs only for real phones: armeabi-v7a + arm64-v8a. The template also builds x86 and
// x86_64 (emulators), which roughly doubles the native libraries in a universal APK.
const { withGradleProperties } = require("expo/config-plugins");

const ABIS = "armeabi-v7a,arm64-v8a";

module.exports = function withPhoneAbis(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults.filter((item) => !(item.type === "property" && item.key === "reactNativeArchitectures"));
    props.push({ type: "property", key: "reactNativeArchitectures", value: ABIS });
    cfg.modResults = props;
    return cfg;
  });
};
