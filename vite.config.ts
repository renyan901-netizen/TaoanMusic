import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';

/**
 * Legacy Android TV / Projector WebView 66 compatibility plugin (ONLY active when VITE_LEGACY_TARGET=1):
 * 1. Transpiles all raw built-in LX source scripts (src/core/sources/**\/*.js?raw) to chrome66 via esbuild
 *    so new Function(scriptCode) works cleanly on WebView 66 (no ?. / ?? / catch {} / 1_000 SyntaxError!).
 * 2. Replaces Unicode 11/12/13 regex property escapes (\p{Extended_Pictographic}, \p{Emoji*}, etc.)
 *    with Unicode 10 \p{So}.
 * 3. Strips :where(...), overflow:clip, inset:0 from emitted CSS.
 */
function legacyWebView66Plugin(): Plugin {
  return {
    name: 'legacy-webview66-compat',
    enforce: 'pre',
    async load(id) {
      if (process.env.VITE_LEGACY_TARGET !== '1') return null;
      if (!id.endsWith('.js?raw')) return null;
      const cleanPath = id.slice(0, -4);
      const norm = cleanPath.replace(/\\/g, '/');
      if (!norm.includes('/src/core/sources/')) return null;
      if (!fs.existsSync(cleanPath)) return null;
      const rawCode = fs.readFileSync(cleanPath, 'utf8');
      // Only transpile scripts that actually contain post-Chrome-66 syntax (?. / ?? / numeric separators / ??= / ||= / &&=),
      // leaving already Chrome-66-compatible obfuscated scripts untouched so selfDefending traps never trigger!
      const needsTranspile = /\?\.|\?\?|\d_\d|\|\|=|&&=/.test(rawCode);
      let safeCode = rawCode;
      if (needsTranspile) {
        const res = await transformWithEsbuild(rawCode, cleanPath, {
          target: 'chrome66',
          loader: 'js',
          minify: false,
        });
        safeCode = res.code;
      }
      safeCode = safeCode.replace(
        /\\p\{(?:Extended_Pictographic|Emoji_Presentation|Emoji_Component|Emoji|Regional_Indicator|Script=Hanifi_Rohingya|Script=Yezidi)\}/g,
        '\\p{So}'
      );
      return `export default ${JSON.stringify(safeCode)};`;
    },
    renderChunk(code) {
      if (process.env.VITE_LEGACY_TARGET !== '1') return null;
      const replaced = code.replace(
        /\\p\{(?:Extended_Pictographic|Emoji_Presentation|Emoji_Component|Emoji|Regional_Indicator|Script=Hanifi_Rohingya|Script=Yezidi)\}/g,
        '\\p{So}'
      );
      return replaced === code ? null : { code: replaced, map: null };
    },
    generateBundle(_options, bundle) {
      if (process.env.VITE_LEGACY_TARGET !== '1') return;
      for (const asset of Object.values(bundle)) {
        if (asset.type === 'asset' && asset.fileName.endsWith('.css') && typeof asset.source === 'string') {
          asset.source = asset.source
            // Chrome 66 does not support :where(...), which breaks Tailwind's button { background-color: transparent } reset
            .replace(/:where\(([^()]+)\)/g, '$1')
            // Chrome 66 does not support overflow: clip (Chrome 90+)
            .replace(/overflow:clip/g, 'overflow:hidden')
            // Chrome 66 does not support inset:0 shorthand (Chrome 87+)
            .replace(/([;{])inset:0(?=[;}])/g, '$1top:0;right:0;bottom:0;left:0');
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), legacyWebView66Plugin()],
  base: './',
  resolve: {
    alias: {
      '@folia-runtime': path.resolve(__dirname, 'src/folia/src'),
      '@': path.resolve(__dirname, 'src/folia/src'),
      '@folia/folium-source-kit': path.resolve(__dirname, 'src/folia/shims/foliumSourceKit.ts'),
      '@applemusic-like-lyrics/ttml': path.resolve(__dirname, 'src/folia/shims/ttmlShim.ts'),
      '@xmldom/xmldom': path.resolve(__dirname, 'src/folia/shims/ttmlShim.ts'),
      'blueimp-md5': path.resolve(__dirname, 'src/folia/shims/blueimpMd5.ts'),
      'music-metadata': path.resolve(__dirname, 'src/folia/shims/musicMetadata.ts'),
      'file-type/core': path.resolve(__dirname, 'src/folia/shims/miscShims.ts'),
      'opencc-js/t2cn': path.resolve(__dirname, 'src/folia/shims/miscShims.ts'),
      'virtual:folia-command-pinyin': path.resolve(__dirname, 'src/folia/shims/miscShims.ts'),
      'virtual:folia-locale-zh-TW': path.resolve(__dirname, 'src/folia/shims/miscShims.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api/wy-interface3': {
        target: 'https://interface3.music.163.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/wy-interface3/, ''),
        headers: { Referer: 'https://music.163.com/', Origin: 'https://music.163.com' },
      },
      '/api/wy-interface': {
        target: 'https://interface.music.163.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/wy-interface/, ''),
        headers: { Referer: 'https://music.163.com/', Origin: 'https://music.163.com' },
      },
      '/api/wy': {
        target: 'https://music.163.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/wy/, ''),
        headers: { Referer: 'https://music.163.com/', Origin: 'https://music.163.com' },
      },
      '/api/tx': {
        target: 'https://u.y.qq.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/tx/, ''),
        headers: { Referer: 'https://y.qq.com/', Origin: 'https://y.qq.com' },
      },
      '/api/kg-search': {
        target: 'https://songsearch.kugou.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kg-search/, ''),
      },
      '/api/kg-rank': {
        target: 'http://mobilecdnbj.kugou.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kg-rank/, ''),
      },
      '/api/kg-lrc': {
        target: 'http://lyrics.kugou.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kg-lrc/, ''),
      },
      '/api/kg': {
        target: 'http://mobilecdn.kugou.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/kg/, ''),
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: process.env.VITE_LEGACY_TARGET === '1' ? 'chrome66' : 'es2020',
  },
});
