// The demo build (`pnpm demo`) must run from any folder: see scripts/demo.mjs.
const demo = !!process.env.DEMO

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-02-21',
  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxtjs/i18n', '@nuxt/test-utils/module'],
  // Analysis runs in the browser on a team kept in localStorage: nothing to render on the server.
  ssr: false,
  css: ['~/assets/css/main.css'],
  devtools: { enabled: true },
  app: {
    // Claude artifacts reserve folder names that start with an underscore.
    buildAssetsDir: demo ? '/assets/' : '/_nuxt/',
    head: {
      title: 'Champions Team Builder',
      htmlAttrs: { lang: 'it' },
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }],
      // The demo runs from a sub-folder, where absolute icon paths would miss; favicon.ico is its fallback.
      link: demo
        ? []
        : [
            { rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png' },
            { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
            { rel: 'manifest', href: '/manifest.webmanifest' },
          ],
    },
  },
  router: { options: { hashMode: demo } },
  // The app manifest is fetched from an absolute path, which a relocated demo cannot serve.
  experimental: { appManifest: !demo },
  runtimeConfig: {
    // Set NUXT_ANTHROPIC_API_KEY and NUXT_APP_KEY on the host. Without them the advice endpoint answers 503.
    anthropicApiKey: '',
    appKey: '',
  },
  // `.claude/` holds agent worktrees: watching them exhausts file descriptors.
  ignore: ['**/*.test.ts', '**/*.spec.ts', '.claude/**'],
  typescript: {
    /**
     * Might throw and error on running the dev server that looks like this:
     * ```sh
     * [uncaughtException] ENOENT: no such file or directory, chmod '[directory-path]'
     * ```
     * Ignore it. Only happens on the first run and is caused by the type checking process when no typescript files are present in the project.
     */
    typeCheck: true,
  },
  // The simulator copies a battle by class name ("[Pokemon:p1a]"), so minified builds must keep those names.
  vite: {
    build: { rolldownOptions: { output: { keepNames: true } } },
    // Simulation threads are bundled apart from the page and need the same names kept.
    worker: { format: 'es', rolldownOptions: { output: { keepNames: true } } },
  },
  // System fonts: no font download at build time or in the browser.
  ui: { fonts: false },
  // Icons ship inside the bundle instead of being fetched from the Iconify API.
  icon: { provider: 'none', clientBundle: { scan: true } },
  i18n: {
    strategy: 'no_prefix',
    locales: [
      { code: 'it', language: 'it-IT', file: 'it.json' },
    ],
    defaultLocale: 'it',
  },
  eslint: {
    /* Your ESLint options here */
  },
})
