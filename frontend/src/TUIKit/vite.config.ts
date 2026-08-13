import { resolve } from 'path';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { libInjectCss } from 'vite-plugin-lib-inject-css';
import dts from 'vite-plugin-dts';
import vueDevTools from 'vite-plugin-vue-devtools';
import { peerDependencies, version, name } from './package.json';

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __CHAT_ATOMICX_VERSION__: JSON.stringify(version),
    __CHAT_ATOMICX_NAME__: JSON.stringify(name),
  },
  build: {
    minify: 'esbuild',
    emptyOutDir: true,
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      formats: ['es'],
    },
    cssCodeSplit: true,
    rollupOptions: {
      external: [
        'vue',
        'classnames',
        /^tuikit-atomicx-vue3(\/.*)?$/,
        /^@tencentcloud\/roomkit-web-vue3(\/.*)?$/,
        ...Object.keys(peerDependencies),
      ],
      input: getComponentEntries(),
      output: {
        format: 'es',
        hoistTransitiveImports: false,
        entryFileNames: '[name].js',
        chunkFileNames: '_internal/[name]-[hash:8].js',
        assetFileNames: 'styles/[name]-[hash:8][extname]',
        manualChunks: {
          'reka-ui': ['reka-ui'],
          'tiptap': [
            '@tiptap/vue-3',
            '@tiptap/starter-kit',
            '@tiptap/extension-mention',
            '@tiptap/extension-placeholder',
            '@tiptap/extension-image',
            '@tiptap/suggestion',
            '@tiptap/pm/state',
            '@tiptap/pm/model',
          ],
        },
      },
    },
  },

  plugins: [
    vue(),
    vueDevTools(),
    libInjectCss(),
    dts({
      tsconfigPath: './tsconfig.app.json',
      include: [
        'src/index.ts',
        'src/components/*/index.ts',
        'src/components/*/*.vue',
      ],
      exclude: ['playground/**/*'],
      outDir: 'dist',
      entryRoot: 'src',
    }),
  ],
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.vue'],
  },
  css: {
    modules: {
      generateScopedName: name => `uikit-${name}`,
    },
  },
});

function getComponentEntries(): Record<string, string> {
  const components = [
    'Chat',
    'ChatHeader',
    'ChatHeaderH5',
    'ChatSetting',
    'ChatSettingH5',
    'ContactList',
    'ContactListH5',
    'ConversationList',
    'ConversationListH5',
    'FloatingConference',
    'FloatingConferenceH5',
    'MessageInput',
    'MessageInputH5',
    'MessageList',
    'MessageListH5',
    'Search',
    'SearchH5',
  ];

  const entries: Record<string, string> = {
    index: resolve(__dirname, 'src/index.ts'),
  };

  for (const comp of components) {
    entries[`components/${comp}/index`] = resolve(__dirname, `src/components/${comp}/index.ts`);
  }

  return entries;
}
