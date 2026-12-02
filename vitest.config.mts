import { configDefaults, defineConfig } from 'vitest/config';

// Session worktrees under .claude/ are full copies of the repo; their tests belong to those sessions
// .lead/ and .cache/ hold gitignored local copies and logs, not tests of this tree
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '.claude/**', '.lead/**', '.cache/**'],
  },
});
