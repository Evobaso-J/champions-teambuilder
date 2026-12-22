// Makes the generated site work from any folder (a Claude artifact, a file preview):
// Nuxt only writes absolute asset paths, so the page's own links become relative
// and the app reads its base path from the address it was opened at.
// Usage: pnpm demo, then publish .output/public.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'

const dir = new URL('../.output/public/', import.meta.url)
const SEARCH = 'Team builder for Pokémon Champions doubles. Add up to six Pokémon or paste a Showdown team, '
  + 'then read damage matchups against the most used Pokémon, type weaknesses, team roles and speed order, '
  + 'and ask Claude for suggested changes. Mobile-first single page in Italian.'

const html = readFileSync(new URL('index.html', dir), 'utf8')
  .replaceAll(/(href|src)="\/assets\//g, '$1="./assets/')
  .replace('"#entry":"/assets/', '"#entry":"./assets/')
  .replace('baseURL:"/"', 'baseURL:location.pathname.replace(/[^/]*$/,"")')
  .replace('</title>', `</title><meta name="claude:search" content="${SEARCH}">`)
if (!html.includes('baseURL:location.pathname') || html.includes('="/assets/')) throw new Error('Nuxt changed its page layout: update scripts/demo.mjs')
writeFileSync(new URL('index.html', dir), html)
for (const extra of ['200.html', '404.html']) rmSync(new URL(extra, dir), { force: true })
