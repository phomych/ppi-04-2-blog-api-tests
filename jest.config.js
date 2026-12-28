export default {
  testMatch: ["<rootDir>/tests/**/*.test.ts"],
  setupFiles: ["<rootDir>/tests/env.ts"],
  transform: { "^.+\\.ts$": ["@swc/jest", { jsc: { parser: { syntax: "typescript" }, target: "es2023" } }] },
  // У коді імпорти мають розширення .js, а файли .ts
  moduleNameMapper: { "^(\\.{1,2}/.*)\\.js$": "$1" },
};
