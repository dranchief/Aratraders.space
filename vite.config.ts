import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {nodePolyfills} from 'vite-plugin-node-polyfills';

function patchCrossFetchForReadonlyWindowFetch(code: string): string {
  if (!code.includes('this.fetch = false;')) {
    return code;
  }
  return code
    .replace(
      /this\.fetch\s*=\s*false;/g,
      "Object.defineProperty(this, 'fetch', { value: false, writable: true, configurable: true, enumerable: true });"
    )
    .replace(
      /this\.DOMException\s*=\s*([^;\n]+);?/g,
      "Object.defineProperty(this, 'DOMException', { value: $1, writable: true, configurable: true, enumerable: true });"
    )
    .replace(
      /if\s*\(\s*!(\w+)\.fetch\s*\)\s*\{\s*\1\.fetch\s*=\s*fetch;\s*\1\.Headers\s*=\s*Headers;\s*\1\.Request\s*=\s*Request;\s*\1\.Response\s*=\s*Response;\s*\}/g,
      "if (!$1.fetch) { Object.defineProperty($1, 'fetch', { value: fetch, writable: true, configurable: true, enumerable: true }); Object.defineProperty($1, 'Headers', { value: Headers, writable: true, configurable: true, enumerable: true }); Object.defineProperty($1, 'Request', { value: Request, writable: true, configurable: true, enumerable: true }); Object.defineProperty($1, 'Response', { value: Response, writable: true, configurable: true, enumerable: true }); }"
    );
}

export default defineConfig(() => {
  return {
    plugins: [
      {
        name: 'patch-cross-fetch-readonly-window-fetch',
        enforce: 'pre',
        transform(code: string, id: string) {
          if (
            (id.includes('@coral-xyz/anchor') || id.includes('cross-fetch')) &&
            code.includes('this.fetch = false;')
          ) {
            return {
              code: patchCrossFetchForReadonlyWindowFetch(code),
              map: null,
            };
          }
          return null;
        },
      },
      react(),
      tailwindcss(),
      nodePolyfills({
        include: ['buffer', 'crypto', 'events', 'process', 'stream', 'util'],
        globals: {
          Buffer: true,
          global: true,
          process: true,
        },
        protocolImports: true,
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    optimizeDeps: {
      esbuildOptions: {
        plugins: [
          {
            name: 'esbuild-patch-cross-fetch-readonly-window-fetch',
            setup(build) {
              build.onLoad(
                {filter: /(?:@coral-xyz[/\\]anchor|cross-fetch)[/\\]dist[/\\].*\.js$/},
                async (args) => {
                  const contents = await fs.promises.readFile(args.path, 'utf8');
                  if (!contents.includes('this.fetch = false;')) {
                    return null;
                  }
                  return {
                    contents: patchCrossFetchForReadonlyWindowFetch(contents),
                    loader: 'js',
                  };
                }
              );
            },
          },
        ],
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@coral-xyz/anchor/dist/cjs/nodewallet': path.resolve(
          __dirname,
          'src/utils/anchorNodeWalletShim.ts'
        ),
        '@coral-xyz/anchor/dist/cjs/nodewallet.js': path.resolve(
          __dirname,
          'src/utils/anchorNodeWalletShim.ts'
        ),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
