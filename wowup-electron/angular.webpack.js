/**
 * Custom angular webpack configuration
 */

module.exports = (config) => {
  // The renderer is a web page: importing a Node module has to fail the build
  config.target = "web";

  // Angular names its cache after its own options only. A cache from another target resolves packages to their Node
  // entries (uuid's imports node:crypto), which breaks this build, so the target goes into the name.
  if (config.cache && config.cache.name) {
    config.cache.name += "-web";
  }

  return config;
};
