// Packs the replay cache into data/replays.tar.gz, the copy kept in the repository, and unpacks it again.
// The players' names are replaced by numbers, the same number for the same player across every file, so
// series and held-out splits still work; chat, joins and timer lines are dropped.
// Usage: pnpm replays:pack   (from a full .replays/)   |   pnpm replays:unpack   (into an empty .replays/)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORMATS } from './replays.mjs'

const CACHE = fileURLToPath(new URL('../.replays/', import.meta.url))
const ARCHIVE = fileURLToPath(new URL('../data/replays.tar.gz', import.meta.url))
const toID = text => `${text}`.toLowerCase().replace(/[^a-z0-9]/g, '')
// Lines that only carry chatter or names.
const DROPPED = new Set(['j', 'l', 'n', 'c', 'c:', 'raw', 'html', 'inactive', 'inactiveoff', ''])
// Lines where a player is named: as a player, as the winner, as the owner of a side, or in a forfeit.
const NAMED = new Set(['player', 'win', '-message', '-sidestart', '-sideend', '-swapsidecondition'])

if (process.argv[2] === 'unpack') {
  if (existsSync(join(CACHE, FORMATS[0]))) throw new Error('.replays/ already holds replays: nothing unpacked')
  mkdirSync(CACHE, { recursive: true })
  execFileSync('tar', ['-xzf', ARCHIVE, '-C', CACHE])
  console.log(`unpacked into ${CACHE}`)
}
else {
  const out = mkdtempSync(join(tmpdir(), 'replays-'))
  // Numbers are dealt in a shuffled order, so they say nothing about who came first.
  const numbers = new Map()
  const alias = (prefix, name) => {
    const id = toID(name)
    if (!numbers.has(prefix + id)) numbers.set(prefix + id, `${prefix}${String(numbers.size + 1).padStart(6, '0')}`)
    return numbers.get(prefix + id)
  }
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let logs = 0
  for (const format of FORMATS) {
    mkdirSync(join(out, format))
    const index = JSON.parse(readFileSync(join(CACHE, format, 'index.json'), 'utf8')).sort(() => Math.random() - 0.5)
    const kept = []
    for (const { id, rating, players, uploadtime } of index) {
      const file = join(CACHE, format, `${id}.log`)
      if (!existsSync(file)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      const names = lines.filter(l => l.startsWith('|player|')).map(l => l.split('|')[3]).filter(Boolean)
      const swaps = [...new Set([...names, ...players])].sort((a, b) => b.length - a.length)
        .map(name => [new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, 'g'), alias('player', name)])
      const log = lines.flatMap((line) => {
        const parts = line.split('|')
        const cmd = parts[1] ?? ''
        if (DROPPED.has(cmd) || (cmd === 'uhtml' && parts[2] !== 'bestof')) return []
        if (cmd === 'player') return [`|player|${parts[2]}|${parts[3] ? alias('player', parts[3]) : ''}||${parts[5] ?? ''}`]
        return [NAMED.has(cmd) ? swaps.reduce((text, [name, number]) => text.replace(name, number), line) : line]
      })
      writeFileSync(join(out, format, `${id}.log`), log.join('\n'))
      kept.push({ id, rating, players: players.map(name => alias('player', name)), uploadtime })
      logs++
    }
    writeFileSync(join(out, format, 'index.json'), JSON.stringify(kept.sort((a, b) => (a.id < b.id ? -1 : 1))) + '\n')
  }
  const tournaments = JSON.parse(readFileSync(join(CACHE, 'tournaments.json'), 'utf8'))
  for (const t of tournaments) {
    const entrant = name => (typeof name === 'string' ? alias(`entrant-${t.id}-`, name).replace(`-${t.id}-`, '') : name)
    const known = new Set(t.standings.map(s => s.player))
    for (const s of t.standings) s.player = entrant(s.player)
    for (const p of t.pairings) for (const key of ['player1', 'player2', 'winner']) if (known.has(p[key])) p[key] = entrant(p[key])
  }
  writeFileSync(join(out, 'tournaments.json'), JSON.stringify(tournaments) + '\n')
  writeFileSync(join(out, 'spreads.json'), readFileSync(join(CACHE, 'spreads.json')))
  mkdirSync(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true })
  execFileSync('tar', ['-czf', ARCHIVE, '-C', out, ...readdirSync(out)], { env: { ...process.env, GZIP: '-9', COPYFILE_DISABLE: '1' } })
  rmSync(out, { recursive: true })
  console.log(`${logs} logs, ${tournaments.length} tournaments, ${numbers.size} names replaced`)
}
