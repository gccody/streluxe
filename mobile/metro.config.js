const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
const web = path.resolve(__dirname, "../src");

// The catalog, profiles, sync and source selection are the web client's own code.
config.watchFolders = [...(config.watchFolders ?? []), web, path.resolve(__dirname, "../shared")];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];

// Only what it needs from the browser is replaced.
const browser = path.join(web, "core/platform.ts");
const device = path.resolve(__dirname, "src/core/platform.ts");
const next = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  const found = (next ?? context.resolveRequest)(context, name, platform);
  return found.type === "sourceFile" && found.filePath === browser ? { type: "sourceFile", filePath: device } : found;
};

module.exports = config;
