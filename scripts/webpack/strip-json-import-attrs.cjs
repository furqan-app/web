// Strips ES2025 JSON import attributes (`with { type: "json" }`) from
// `@tilawa/core/dist/*.js` so Next.js 14's Webpack 5 / acorn parser can
// bundle its static JSON imports natively (see ADR 0080).
module.exports = function stripJsonImportAttrs(source) {
  return source.replace(/\s+with\s*\{\s*type\s*:\s*["']json["']\s*\}/g, "");
};
