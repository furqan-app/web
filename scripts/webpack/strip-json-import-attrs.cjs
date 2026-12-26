// Strips ES2025 JSON import attributes (`with { type: "json" }`) from
// `@tilawa/core/dist/*.js` so webpack handles static JSON imports natively
// regardless of acorn/parser version (see ADR 0080).
module.exports = function stripJsonImportAttrs(source) {
  return source.replace(/\s+with\s*\{\s*type\s*:\s*["']json["']\s*\}/g, "");
};
