// Where does the bot's support play differ from people's? Reads the ladder replays and the bot's games on
// the same matchups with the same reader (shared/policy.ts), and per family of support move counts how often
// it is picked when the Pokémon has it, by situation and by what the partner does the same turn.
// Usage: pnpm jiti scripts/support-gaps.ts [matchups=300] [gamesPerMatchup=4] [--workers=N] [--json=file] [--logs=folder]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { features, readDecisions, speed } from '../shared/policy'
import { actionSpeed } from '../shared/positions'
import type { Decision } from '../shared/policy'
import { readSheet } from '../shared/sheets'
import type { Spread } from '../shared/sheets'
import { dex } from '../shared/showdown'
import { playGame, playable } from '../shared/sim'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'
import { parallel, serve } from './workers'

type Tally = Record<string, [picked: number, chances: number]>
interface Job { index: number, sheets: string[], a: Member[], b: Member[], games: number, log?: string[] }

const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

/** Moves whose power falls with their user's HP: their user wants to move first and unhurt. */
const FADING = ['Dragon Energy', 'Eruption', 'Water Spout']

/** The family of a move: what it is for. */
export function family(name: string): string {
  const move = dex.moves.get(name)
  if (move.stallingMove) return 'protect'
  if (move.id === 'fakeout') return 'fakeout'
  if (move.category !== 'Status') {
    const drop = move.secondary?.chance === 100 && (move.secondary.boosts?.spe ?? 0) < 0
    return drop ? 'speed drop' : move.target === 'allAdjacentFoes' || move.target === 'allAdjacent' ? 'spread' : 'attack'
  }
  if (move.id === 'followme' || move.id === 'ragepowder') return 'redirect'
  if (move.id === 'tailwind' || move.id === 'trickroom') return move.id
  if (['reflect', 'lightscreen', 'auroraveil'].includes(move.id)) return 'screen'
  if (['taunt', 'encore', 'helpinghand', 'wideguard', 'quickguard'].includes(move.id)) return move.id
  if (move.flags.heal) return 'heal'
  if (move.status || move.id === 'yawn') return 'status condition'
  if (move.target === 'self' && move.boosts && Object.values(move.boosts).some(n => n > 0)) return 'setup'
  if (move.id === 'bellydrum' || move.id === 'substitute') return 'setup'
  return 'other status'
}

function tally(log: string[], t: Tally) {
  const game = readDecisions(log, spreads)
  if (!game) return
  const add = (key: string, picked: boolean) => {
    const row = (t[key] ??= [0, 0])
    row[1]++
    if (picked) row[0]++
  }
  const turns = new Map<string, Decision[]>()
  for (const d of game.decisions) {
    const key = `${d.seat}${d.position.turn}`
    turns.set(key, [...turns.get(key) ?? [], d])
  }
  for (const pair of turns.values()) {
    for (const d of pair) {
      const { position, actor, options, picked } = d
      const other = pair.find(o => o !== d)
      const mine = family(options[picked]!.move)
      const partner = other ? family(other.options[other.picked]!.move) : position.own.active.length > 1 ? 'unseen' : 'alone'
      add('all', true)
      add(`did ${mine}`, true)
      const seen = new Set<string>()
      for (const o of options) {
        const f = family(o.move)
        if (seen.has(f) || ['attack', 'spread'].includes(f)) continue
        seen.add(f)
        const x = features(position, actor, o, {})
        const hit = mine === f
        const first = actor.firstTurn ? 'first turn out' : 'later'
        add(`${f}`, hit)
        if (f === 'fakeout' && !actor.firstTurn) continue
        const where: string[] = [position.turn === 1 ? 'turn 1' : first]
        const ally = position.own.active.find(a => a !== actor)
        const allyHas = (fams: string[]) => !!ally && ally.moves.some(m => !ally.barred.includes(m) && fams.includes(family(m)))
        if (f === 'protect') {
          where.push(x.protectAgain ? 'again' : x.protectThreatened ? 'threatened' : x.protectDanger > 0.5 ? 'half danger' : 'safe')
          if (x.protectFakeOut) where.push('foe Fake Out')
          if (!ally) where.push('alone')
        }
        else if (f === 'redirect') {
          where.push(!ally ? 'alone' : x.redirectPartnerThreatened ? 'partner threatened' : 'partner safe')
          if (allyHas(['setup', 'tailwind', 'trickroom'])) where.push('partner can set up')
          if (ally?.moves.some(m => FADING.includes(m))) where.push(`partner has a fading move${position.turn === 1 ? ', turn 1' : ''}`)
        }
        else if (f === 'fakeout') {
          if (allyHas(['setup', 'tailwind', 'trickroom'])) where.push('partner can set up')
          if (position.terrain === 'psychicterrain') where.push('psychic terrain')
        }
        else if (f === 'tailwind') {
          // Does Tailwind let a Pokémon on the field outrun a foe on the field that it does not outrun now?
          const pace = (mon: typeof actor, team: typeof position.own, wind: boolean) => actionSpeed(speed(mon, team), mon.boosts.spe ?? 0, wind, mon.status === 'par', false)
          const foeWind = position.foe.conditions.has('tailwind')
          const gains = (mon: typeof actor) => position.foe.active.some(t => pace(mon, position.own, false) <= pace(t, position.foe, foeWind) && pace(mon, position.own, true) > pace(t, position.foe, foeWind))
          if (!x.tailwindUp && !position.trickRoom) where.push(ally && gains(ally) ? (ally.moves.some(m => FADING.includes(m)) ? 'partner gains, fading move' : 'partner gains') : gains(actor) ? 'only user gains' : 'field same')
          where.push(x.tailwindUp ? 'up' : x.tailwindRoom ? 'in room' : x.tailwindSlower ? 'new, slower' : 'new, faster')
        }
        else if (f === 'trickroom') where.push(position.trickRoom ? 'up' : x.trickRoomGood ? 'good' : 'bad')
        else if (f === 'screen') where.push(x.screenUp ? 'up' : 'new')
        else if (f === 'setup') where.push(x.setupDone ? 'done' : x.setupSafe ? 'safe' : 'threatened')
        else if (f === 'heal') where.push(actor.hp < 0.5 ? 'hurt' : 'healthy')
        else if (f === 'helpinghand') where.push(x.helpingHandSpread ? 'partner spread' : 'no spread')
        else if (f === 'wideguard') where.push(x.wideGuard ? 'foe spread' : 'no foe spread')
        if (ally && allyHas(['redirect'])) where.push('partner can redirect')
        for (const w of where) add(`${f} | ${w}`, hit)
        // What the partner does on the turns this move is picked, and when it is not.
        if (other) add(`${f} ${hit ? 'with' : 'without'} partner's ${partner}`, true)
      }
      // The pair as one, each once; `opening` is the same on the first turn of the game, as a share of the openings read.
      if (other && d === pair[0]) add(`pair ${[mine, partner].sort().join(' + ')}`, true)
      if (other && d === pair[0] && position.turn === 1) {
        add('opening', true)
        add(`opening ${[mine, partner].sort().join(' + ')}`, true)
      }
    }
  }
}

const packed = (team: Member[]) => team.map(m => `${m.species}|${m.species}|${m.item}|${m.ability}|${m.moves.join(',')}`).join(']')

function run({ index, sheets, a, b, games, log }: Job): Tally {
  const t: Tally = {}
  if (log) {
    tally(log, t)
    return t
  }
  for (let g = 0; g < games; g++) {
    const flip = g % 2 === 1
    playGame(flip ? b : a, flip ? a : b, index * 1000 + g, (raw) => {
      // The simulator writes a private line after "|split|", then the public one: keep the public one.
      const lines = raw.filter((l, i) => !l.startsWith('|split|') && !raw[i - 1]?.startsWith('|split|'))
      const [one, two] = flip ? [sheets[1], sheets[0]] : sheets
      tally([`|showteam|p1|${one}`, `|showteam|p2|${two}`, ...lines], t)
    })
  }
  return t
}

async function main() {
  const flag = process.argv.find(a => a.startsWith('--workers='))
  const json = process.argv.find(a => a.startsWith('--json='))?.slice(7)
  const args = process.argv.slice(2).filter(a => !a.startsWith('--'))
  const matchups = Number(args[0] ?? 300)
  const games = Number(args[1] ?? 4)
  const real: Job[] = []
  const jobs: Job[] = []
  // --logs=<folder>: every .log file of a folder instead of the cached ladder games.
  const folder = process.argv.find(a => a.startsWith('--logs='))?.slice(7)
  const replays = (folder
    ? readdirSync(folder).filter(f => f.endsWith('.log')).map(f => ({ id: f, log: readFileSync(`${folder}/${f}`, 'utf8').split('\n') }))
    : readReplays(BO3) as { id: string, log: string[] }[]).sort((x, y) => (x.id < y.id ? -1 : 1))
  for (const { log } of replays) {
    if (jobs.length === matchups) break
    const sheets = ['p1', 'p2'].map(p => log.find(l => l.startsWith(`|showteam|${p}|`))?.split('|').slice(3).join('|'))
    if (!sheets[0] || !sheets[1] || !log.some(l => l.startsWith('|win|'))) continue
    const [a, b] = sheets.map(sheet => readSheet(sheet!, spreads).team)
    if (!playable(a!) || !playable(b!)) continue
    // The bot's sheets name each Pokémon by its species, as its logs do.
    jobs.push({ index: jobs.length, sheets: [packed(a!), packed(b!)], a: a!, b: b!, games })
    real.push({ index: 0, sheets: [], a: [], b: [], games: 0, log })
  }
  const workers = Number(flag?.split('=')[1] ?? availableParallelism())
  const sum = (parts: Tally[]) => {
    const total: Tally = {}
    for (const part of parts) for (const [k, [p, c]] of Object.entries(part)) total[k] = [(total[k]?.[0] ?? 0) + p, (total[k]?.[1] ?? 0) + c]
    return total
  }
  const people = sum(await parallel<Job, Tally>(fileURLToPath(import.meta.url), [], real, workers))
  const start = Date.now()
  const bot = sum(await parallel<Job, Tally>(fileURLToPath(import.meta.url), [], jobs, workers))
  if (json) writeFileSync(json, JSON.stringify({ people, bot }))
  const all = { people: people.all![1], bot: bot.all![1] }
  console.log(`${jobs.length} matchups, decisions read: people ${all.people}, bot ${all.bot} (${((Date.now() - start) / 1000).toFixed(0)} s)`)
  const pct = (x: number) => (100 * x).toFixed(1)
  const rows = [...new Set([...Object.keys(people), ...Object.keys(bot)])].filter(k => k !== 'all').map((k) => {
    const [pp, pc] = people[k] ?? [0, 0]
    const [bp, bc] = bot[k] ?? [0, 0]
    // Counts that are not a rate (did, pair, with) are shares of all decisions.
    const share = !/\| |^[a-z ]+$/.test(k) || k.startsWith('did ') || k.startsWith('pair ') || / with(out)? partner/.test(k)
    const opening = k.startsWith('opening ')
    const p = opening ? pp / people.opening![1] : share ? pp / all.people : pp / pc
    const b = opening ? bp / bot.opening![1] : share ? bp / all.bot : bp / bc
    // What the gap is worth in play: picks per 100 decisions.
    const weight = share ? b - p : (b - p) * pc / all.people
    return { k, people: pct(p), bot: pct(b), n: pc, gap: (100 * weight).toFixed(2), w: Math.abs(weight) }
  })
  for (const group of [(k: string) => k.startsWith('did '), (k: string) => !/^(did|pair|opening) |^opening$| partner's /.test(k), (k: string) => k.includes(' partner\'s '), (k: string) => k.startsWith('pair '), (k: string) => k.startsWith('opening ')]) {
    const part = rows.filter(r => group(r.k) && r.n >= (r.k.startsWith("opening") ? 8 : 30))
    const sorted = group('x | y') ? part.sort((x, y) => (x.k < y.k ? -1 : 1)) : part.sort((x, y) => y.w - x.w).slice(0, 45)
    console.log(sorted.map(r => `${r.k.padEnd(52)} people ${r.people.padStart(5)}  bot ${r.bot.padStart(5)}  n ${String(r.n).padStart(6)}  gap/100 ${r.gap.padStart(6)}`).join('\n') + '\n')
  }
}

if (process.argv[2] === '--child') serve(run)
else await main()
