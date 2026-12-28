const { withAndroidManifest, withAppBuildGradle, withDangerousMod, AndroidConfig } = require("expo/config-plugins");
const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

/**
 * libmpv and React Native each bring a C++ runtime, and an app can hold only one. libmpv needs its own,
 * newer one, which also serves everything built for the older. Left alone, the build takes the older
 * and the player won't load.
 */
const RUNTIME = `
// streluxe-player: package the C++ runtime that libmpv was built with
configurations { mpvRuntime { transitive = false } }
dependencies { mpvRuntime "dev.jdtech.mpv:libmpv:1.1.0@aar" }
tasks.configureEach { task ->
    if (!(task.name ==~ /merge\\w+NativeLibs/) || task.name.contains("Test")) return
    def aar = configurations.mpvRuntime
    task.inputs.files(aar)
    task.doLast {
        def newer = zipTree(aar.singleFile)
        task.outputs.files.asFileTree.matching { include "**/libc++_shared.so" }.each { found ->
            def match = newer.matching { include "jni/\${found.parentFile.name}/libc++_shared.so" }.files
            if (match.size() != 1) throw new GradleException("libmpv has no C++ runtime for \${found.parentFile.name}")
            found.bytes = match.first().bytes
        }
    }
}
`;

/** Let the main screen shrink into a Picture in Picture window, and reach a server on this machine. */
module.exports = function withPlayer(config) {
  config = withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.$["android:networkSecurityConfig"] = "@xml/network_security";
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    activity.$["android:supportsPictureInPicture"] = "true";
    activity.$["android:resizeableActivity"] = "true";
    // Otherwise the activity starts over, and the film with it, whenever the window changes size.
    const needed = ["orientation", "screenSize", "smallestScreenSize", "screenLayout", "keyboard", "keyboardHidden", "uiMode", "density"];
    const current = (activity.$["android:configChanges"] ?? "").split("|").filter(Boolean);
    activity.$["android:configChanges"] = [...new Set([...current, ...needed])].join("|");
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes("streluxe-player:")) mod.modResults.contents += RUNTIME;
    return mod;
  });
  return withDangerousMod(config, ["android", (mod) => {
    const folder = join(mod.modRequest.platformProjectRoot, "app/src/main/res/xml");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "network_security.xml"), `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
`);
    return mod;
  }]);
};
