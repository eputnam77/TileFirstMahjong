import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'local/'] },
  js.configs.recommended,
  { files: ['src/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['test/**/*.js', 'tools/**/*.js', '.claude/**/*.js'], languageOptions: { globals: globals.node } },
  { files: ['tools/browser-check.js'], languageOptions: { globals: globals.browser } },
];
