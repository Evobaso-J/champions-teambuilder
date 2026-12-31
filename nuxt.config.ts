// The demo build (`pnpm demo`) must run from any folder: see scripts/demo.mjs.
const demo = !!process.env.DEMO

/**
 * A page kept from before a deploy names files that are gone, and one opened during a deploy can keep a "not found"
 * for a year (the host marks it immutable): either stays blank at every opening. It asks for its files again past the
 * browser's cache and reloads, at most once every ten seconds. Inline, because the app's own code is what is missing.
 */
const RELOAD_STALE = `addEventListener('error',function(e){
if(!e.target||!e.target.src||e.target.src.indexOf('/_nuxt/')<0)return
try{if(Date.now()-(sessionStorage.stale||0)<1e4)return;sessionStorage.stale=Date.now()}catch(_){return}
var files=[].map.call(document.querySelectorAll('script[src],link[rel=modulepreload]'),function(x){return fetch(x.src||x.href,{cache:'reload'}).catch(function(){})})
Promise.all(files).then(function(){location.reload()})
},true)`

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
      script: demo ? [] : [{ innerHTML: RELOAD_STALE, tagPriority: 'critical' }],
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
  // The page is never kept: it names the files of its own deploy.
  routeRules: { '/': { headers: { 'cache-control': 'no-store' } } },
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
