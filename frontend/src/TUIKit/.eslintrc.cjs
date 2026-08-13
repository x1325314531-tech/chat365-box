module.exports = {
  root: true,
  extends: ['@tencentcloud/eslint-config-hybrid/vue3'],
  parserOptions: {
    project: [
      'tsconfig.app.json',
      'tsconfig.playground.json',
    ],
    tsconfigRootDir: __dirname,
  },
  settings: {
    'import/resolver': {
      node: {
        extensions: ['.js', '.jsx', '.ts', '.tsx', '.vue'],
      },
    },
  },
  ignorePatterns: [
    'node_modules',
    'public',
    'dist',
    '*.d.ts',
    '!.*.cjs',
    '!.storybook',
    'playground/debug',
  ],
};
