import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://aethernal.net',
  vite: { ssr: { external: ['@resvg/resvg-js'] } }, // a native module, which can't be bundled
});
