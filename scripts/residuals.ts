// Where is a `pnpm validate --tournaments` run wrong? Real minus simulated win rate for the teams the bot
// is suspected to misjudge: fewer status moves than the opponent, redirection across the table, some species.
// Usage: pnpm jiti scripts/residuals.ts .replays/run.json [other.json...]
import { readFileSync } from 'node:fs'
import { dex } from '../shared/showdown'

interface Mon { id: string, name: string, attacks: string[] }
interface Tournament { id: string, standings: { player: string, decklist?: Mon[] }[] }
interface Row { id: string, real: number, prediction: number }

const tournaments: Tournament[] = JSON.parse(readFileSync(new URL('../.replays/tournaments.json', import.meta.url), 'utf8'))
const sheets = new Map(tournaments.flatMap(t => t.standings.flatMap(s => (s.decklist?.length ? [[`${t.id}|${s.player}`, s.decklist] as const] : []))))
const status = (team: Mon[]) => team.flatMap(m => m.attacks).filter(a => dex.moves.get(a).category === 'Status').length
/** By the start of the sheet's id, so every Tatsugiri form counts. */
const has = (team: Mon[], id: string) => team.some(m => m.id.startsWith(id))
const moves = (team: Mon[], ...names: string[]) => team.some(m => m.attacks.some(a => names.includes(a)))
const redirects = (team: Mon[]) => moves(team, 'Follow Me', 'Rage Powder')

/** Each group reads a team and its opponent. */
const groups: [string, (mine: Mon[], theirs: Mon[]) => boolean][] = [
  ['2 or 3 fewer status moves', (a, b) => [2, 3].includes(status(b) - status(a))],
  ['4 or more fewer status moves', (a, b) => status(b) - status(a) >= 4],
  ['against redirection', (_, b) => redirects(b)],
  ['with redirection', a => redirects(a)],
  ['Rillaboom against redirection', (a, b) => has(a, 'rillaboom') && redirects(b)],
  ['Rillaboom against the others', (a, b) => has(a, 'rillaboom') && !redirects(b)],
  ['Regidrago with Indeedee-F', a => has(a, 'regidrago') && has(a, 'indeedee-f')],
  ['Regidrago without Indeedee-F', a => has(a, 'regidrago') && !has(a, 'indeedee-f')],
  ...['Gengar', 'Tatsugiri', 'Venusaur', 'Grimmsnarl', 'Sinistcha'].map(name => [name, (a: Mon[]) => has(a, name.toLowerCase())] as [string, (mine: Mon[]) => boolean]),
  ['with Tailwind', a => moves(a, 'Tailwind')],
  ['with Trick Room', a => moves(a, 'Trick Room')],
  ['with Fake Out', a => moves(a, 'Fake Out')],
]

for (const file of process.argv.slice(2)) {
  const rows: Row[] = JSON.parse(readFileSync(file, 'utf8'))
  console.log(file)
  for (const [name, test] of groups) {
    const seen: { real: number, prediction: number }[] = []
    for (const { id, real, prediction } of rows) {
      const t = tournaments.find(t => id.startsWith(`${t.id}-`))!
      // "<tournament>-<phase>-<round>-<player1>-<player2>": the players are found among those with a sheet.
      const rest = id.slice(t.id.length + 1).split('-').slice(2).join('-')
      const one = t.standings.find(s => rest.startsWith(`${s.player}-`) && sheets.has(`${t.id}|${rest.slice(s.player.length + 1)}`))
      if (!one) continue
      const [a, b] = [sheets.get(`${t.id}|${one.player}`)!, sheets.get(`${t.id}|${rest.slice(one.player.length + 1)}`)!]
      // A mirror of the group says nothing about it.
      if (test(a, b) && !test(b, a)) seen.push({ real, prediction })
      else if (test(b, a) && !test(a, b)) seen.push({ real: 1 - real, prediction: 1 - prediction })
    }
    const n = seen.length
    const mean = (f: (r: typeof seen[number]) => number) => seen.reduce((sum, r) => sum + f(r), 0) / n
    const residual = mean(r => r.real - r.prediction)
    const sd = Math.sqrt(mean(r => (r.real - r.prediction - residual) ** 2) / n)
    console.log(`  ${name.padEnd(32)} n ${String(n).padStart(4)}  simulated ${(100 * mean(r => r.prediction)).toFixed(1)}  real ${(100 * mean(r => r.real)).toFixed(1)}  real − simulated ${(100 * residual).toFixed(1)} (± ${(196 * sd).toFixed(1)})`)
  }
}
