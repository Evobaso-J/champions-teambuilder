// Where does the bot play worse than people? It plays the matchups of real open-team-sheet games
// (pnpm replays), and the same counter reads its logs and the real ones: moves into Protect, into an
// immunity, failed, Pokémon knocked out before they acted, switches... The largest gaps are what to teach it.
// The bot's logs go to .replays/bot-games.jsonl, to look at the turns behind a number.
// Usage: pnpm blunders [matchups=300] [gamesPerMatchup=10] [--play=none,sample] [--bring=model|habits] [--guide=habits] [--slip=0.15] [--depth=1] [--out=file.jsonl] [--workers=N]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { readSheet } from '../shared/sheets'
import type { Spread } from '../shared/sheets'
import { COUNTS, blank, count } from '../shared/reasons'
import type { Tally } from '../shared/reasons'
import { playGame, playable, settings } from '../shared/sim'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'
import { parallel, serve } from './workers'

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

// --slip=<bars>: what the planner takes off an option per slip (settings.slip, both sides).
const slipFlag = process.argv.find(a => a.startsWith('--slip='))
if (slipFlag) {
  const slip = Number(slipFlag.split('=')[1])
  settings.slip = { p1: slip, p2: slip }
}

// --depth=<turns>: how far the planner plays ahead (settings.depth, both sides).
const depthFlag = process.argv.find(a => a.startsWith('--depth='))
if (depthFlag) {
  const depth = Number(depthFlag.split('=')[1])
  settings.depth = { p1: depth, p2: depth }
}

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
  const args = process.argv.slice(2).filter(a => a !== flag && a !== playFlag && a !== bringFlag && a !== guideFlag && a !== outFlag && a !== slipFlag && a !== depthFlag)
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

  const done = await parallel<Job, Done>(fileURLToPath(import.meta.url), [flag, playFlag, bringFlag, guideFlag, slipFlag, depthFlag].flatMap(f => f ?? []), jobs, Number(flag?.split('=')[1] ?? availableParallelism()))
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
