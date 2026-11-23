import { configDefaults, defineConfig } from 'vitest/config';

// Tests default to the node environment (lib/state/api are renderer-free by
// design). Component tests opt into jsdom with a `@vitest-environment jsdom`
// docblock pragma per file.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    // Node 25+ defines its own global localStorage (undefined without
    // --localstorage-file), which hides jsdom's; Node 24 accepts the flag too.
    execArgv: ['--no-experimental-webstorage'],
    exclude: [...configDefaults.exclude, 'tests/e2e/**'],
  },
});
