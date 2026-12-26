// Where does the bot play worse than people? It plays the matchups of real open-team-sheet games
// (pnpm replays), and the same counter reads its logs and the real ones: moves into Protect, into an
// immunity, failed, Pokémon knocked out before they acted, switches... The largest gaps are what to teach it.
// The bot's logs go to .replays/bot-games.jsonl, to look at the turns behind a number.
// Usage: pnpm blunders [matchups=300] [gamesPerMatchup=10] [--play=none,sample] [--bring=model|habits] [--guide=habits] [--out=file.jsonl] [--workers=N]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { readSheet } from '../shared/sheets'
import type { Spread } from '../shared/sheets'
import { dex } from '../shared/showdown'
import { playGame, playable, settings } from '../shared/sim'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'
import { parallel, serve } from './workers'

const COUNTS = ['games', 'turns', 'moves', 'attacks', 'status', 'protects', 'switches', 'cant', 'blocked', 'immune', 'failed', 'protectFailed',
  'missed', 'noTarget', 'resisted', 'superEffective', 'faints', 'faintedBeforeActing', 'switchInFainted'] as const
type Tally = Record<typeof COUNTS[number], number>
const blank = () => Object.fromEntries(COUNTS.map(k => [k, 0])) as Tally
const BLOCKS = /^move: (Protect|Detect|Wide Guard|Quick Guard|Spiky Shield|King's Shield|Baneful Bunker|Silk Trap|Burning Bulwark|Obstruct)/

/** Counts what happened in one game's log, a replay's or the simulator's. */
export function count(log: string[], t: Tally) {
  // Who has acted and who came in this turn, as "p1: Nick"; the action phase ends at the upkeep.
  let acted = new Set<string>()
  let cameIn = new Set<string>()
  let acting = false
  let moved = false
  let stalling = false
  const who = (ident: string) => `${ident.slice(0, 2)}${ident.slice(ident.indexOf(':'))}`
  t.games++
  for (let i = 0; i < log.length; i++) {
    const parts = log[i]!.split('|')
    const [, cmd, a = '', b = ''] = parts
    // The simulator's own logs write some lines twice after "|split|": a private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    if (cmd === 'turn') {
      t.turns++
      acted = new Set()
      cameIn = new Set()
      acting = true
      moved = false
    }
    else if (cmd === 'upkeep') acting = false
    if (!acting) continue
    if (cmd === 'switch' && !moved) {
      t.switches++
      acted.add(who(a))
      cameIn.add(who(a))
    }
    else if (cmd === 'move') {
      const move = dex.moves.get(b)
      moved = true
      acted.add(who(a))
      stalling = !!move.stallingMove
      t.moves++
      t[stalling ? 'protects' : move.category === 'Status' ? 'status' : 'attacks']++
      if (parts.includes('[notarget]')) t.noTarget++
    }
    else if (cmd === 'cant') {
      t.cant++
      acted.add(who(a))
    }
    else if (cmd === '-activate' && BLOCKS.test(b)) t.blocked++
    else if (cmd === '-immune') t.immune++
    else if (cmd === '-miss') t.missed++
    else if (cmd === '-fail') t[stalling ? 'protectFailed' : 'failed']++
    else if (cmd === '-resisted') t.resisted++
    else if (cmd === '-supereffective') t.superEffective++
    else if (cmd === 'faint') {
      t.faints++
      if (!acted.has(who(a))) t.faintedBeforeActing++
      if (cameIn.has(who(a))) t.switchInFainted++
    }
  }
}

// Read by the parent and by each worker, which is started with the same flag.
// For diagnosis: --play=none,sample plays on the model's draws without the planner (plan,policy for both sides).
const playFlag = process.argv.find(a => a.startsWith('--play='))
if (playFlag) {
  const [plan, policy] = playFlag.split('=')[1]!.split(',') as [typeof settings.plan.p1, typeof settings.policy.p1]
  settings.plan = { p1: plan, p2: plan }
  settings.policy = { p1: policy, p2: policy }
}

// --guide=<mode>: where the planner asks the model (both sides).
const guideFlag = process.argv.find(a => a.startsWith('--guide='))
if (guideFlag) {
  const guide = guideFlag.split('=')[1] as typeof settings.guide.p1
  settings.guide = { p1: guide, p2: guide }
}
// --out=<name>: the bot's logs go to .replays/<name> instead of bot-games.jsonl, so two runs can be kept.
const outFlag = process.argv.find(a => a.startsWith('--out='))

const bringFlag = process.argv.find(a => a.startsWith('--bring='))
if (bringFlag) {
  const bring = bringFlag.split('=')[1] as typeof settings.bring.p1
  settings.bring = { p1: bring, p2: bring }
}

interface Job { index: number, a: Member[], b: Member[], games: number }
interface Done { tally: Tally, logs: string[][] }

function run({ index, a, b, games }: Job): Done {
  const tally = blank()
  const logs: string[][] = []
  for (let g = 0; g < games; g++) {
    // Seats alternate, as in scripts/validate.ts.
    playGame(g % 2 ? b : a, g % 2 ? a : b, index * 1000 + g, (log) => {
      count(log, tally)
      logs.push([...log])
    })
  }
  return { tally, logs }
}

async function main() {
  const flag = process.argv.find(a => a.startsWith('--workers='))
  const args = process.argv.slice(2).filter(a => a !== flag && a !== playFlag && a !== bringFlag && a !== guideFlag && a !== outFlag)
  const matchups = Number(args[0] ?? 300)
  const games = Number(args[1] ?? 10)
  const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
  const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

  const people = blank()
  const jobs: Job[] = []
  const replays = (readReplays(BO3) as { id: string, log: string[] }[]).sort((x, y) => (x.id < y.id ? -1 : 1))
  for (const { log } of replays) {
    if (jobs.length === matchups) break
    const sheets = ['p1', 'p2'].map(p => log.find(l => l.startsWith(`|showteam|${p}|`))?.split('|').slice(3).join('|'))
    if (!sheets[0] || !sheets[1] || !log.some(l => l.startsWith('|win|'))) continue
    const [a, b] = sheets.map(sheet => readSheet(sheet!, spreads).team)
    if (!playable(a!) || !playable(b!)) continue
    count(log, people)
    jobs.push({ index: jobs.length, a: a!, b: b!, games })
  }

  const done = await parallel<Job, Done>(fileURLToPath(import.meta.url), [flag, playFlag, bringFlag, guideFlag].flatMap(f => f ?? []), jobs, Number(flag?.split('=')[1] ?? availableParallelism()))
  const bot = blank()
  for (const { tally } of done) COUNTS.forEach(k => (bot[k] += tally[k]))
  writeFileSync(new URL(`../.replays/${outFlag?.split('=')[1] ?? 'bot-games.jsonl'}`, import.meta.url), done.flatMap(d => d.logs.map(l => JSON.stringify(l))).join('\n') + '\n')

  // Every Pokémon's turn ends in one of these.
  const slots = (t: Tally) => t.moves + t.switches + t.cant + t.faintedBeforeActing
  const rows: [string, (t: Tally) => number][] = [
    ['turns per game', t => t.turns / t.games],
    ['per 100 Pokémon turns: attack', t => 100 * t.attacks / slots(t)],
    ['  status move', t => 100 * t.status / slots(t)],
    ['  Protect', t => 100 * t.protects / slots(t)],
    ['  switch', t => 100 * t.switches / slots(t)],
    ['  could not move', t => 100 * t.cant / slots(t)],
    ['  knocked out before acting', t => 100 * t.faintedBeforeActing / slots(t)],
    ['per 100 attacks: into Protect', t => 100 * t.blocked / t.attacks],
    ['  into an immunity', t => 100 * t.immune / t.attacks],
    ['  missed', t => 100 * t.missed / t.attacks],
    ['  resisted hits', t => 100 * t.resisted / t.attacks],
    ['  super effective hits', t => 100 * t.superEffective / t.attacks],
    ['per 100 moves: failed', t => 100 * t.failed / t.moves],
    ['  no target left', t => 100 * t.noTarget / t.moves],
    ['per 100 Protects: failed', t => 100 * t.protectFailed / t.protects],
    ['per 100 switches: knocked out the same turn', t => 100 * t.switchInFainted / t.switches],
  ]
  console.log(`${jobs.length} matchups: ${people.games} real games, ${bot.games} by the bot`)
  console.table(Object.fromEntries(rows.map(([name, f]) => [name, { people: f(people).toFixed(2), bot: f(bot).toFixed(2), 'bot / people': (f(bot) / f(people)).toFixed(2) }])))
}

if (process.argv[2] === '--child') serve(run)
else await main()
