// Learns which move a player picks, given the position: a conditional logit over the options of every
// move choice in the cached bo3 replays (pnpm replays). Writes the model to .replays/policy.json,
// or with --save to shared/policy.json, the one the bot plays with. --pair (implied by --save) also
// fits the two choices of a side together and compares that with picking each alone.
// With --series it compares it with a model that also knows the earlier games of the series.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pairFeatures } from '../shared/policy'
import type { PairFeature, PolicyFeature } from '../shared/policy'
import { dex } from '../shared/showdown'
import { cacheKey, cached, sources } from './cache'
import { dot, invert } from './fit'
import { readRows, spreadsFile } from './policy-rows'
import type { Row } from './policy-rows'
import { readReplays } from './replays.mjs'

/** `x` holds one row of features per option. */
interface Choice { x: number[][], picked: number }
type Sample = Row
const L2 = 1e-4

function probabilities(w: number[], x: number[][]) {
  const scores = x.map(row => dot(w, row))
  const top = Math.max(...scores)
  const odds = scores.map(s => Math.exp(s - top))
  const total = odds.reduce((sum, v) => sum + v, 0)
  return odds.map(v => v / total)
}

/** The gradient of one decision's log loss: the expected features minus the picked ones. */
function slope(w: number[], { x, picked }: Choice) {
  const p = probabilities(w, x)
  return w.map((_, i) => x.reduce((sum, row, o) => sum + p[o]! * row[i]!, 0) - x[picked]![i]!)
}

/** Gradient descent with momentum, restarted whenever it points uphill. */
function fit(samples: Choice[], start = samples[0]!.x[0]!.map(() => 0)) {
  let w = start
  let ahead = w
  let momentum = 1
  // The loss is no more curved than the mean of each decision's largest squared row.
  const step = 1 / (samples.reduce((sum, s) => sum + Math.max(...s.x.map(row => dot(row, row))), 0) / samples.length + L2)
  for (let iterations = 1; iterations <= 100_000; iterations++) {
    const gradient = ahead.map(v => L2 * v)
    for (const sample of samples) {
      const g = slope(ahead, sample)
      for (let i = 0; i < g.length; i++) gradient[i]! += g[i]! / samples.length
    }
    if (gradient.every(g => Math.abs(g) < 1e-5)) return { w: ahead, iterations }
    const next = ahead.map((v, i) => v - step * gradient[i]!)
    const uphill = dot(gradient, next.map((v, i) => v - w[i]!)) > 0
    const following = uphill ? 1 : (1 + Math.sqrt(1 + 4 * momentum ** 2)) / 2
    ahead = uphill ? next : next.map((v, i) => v + (momentum - 1) / following * (v - w[i]!))
    momentum = following
    w = next
  }
  throw new Error('gradient descent did not converge')
}

/** Standard error of each weight, clustered by game as in scripts/train.ts. */
function standardErrors(w: number[], games: Choice[][]) {
  const count = games.reduce((sum, g) => sum + g.length, 0)
  const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
  const scores = games.map((samples) => {
    const score = w.map(() => 0)
    for (const sample of samples) {
      const p = probabilities(w, sample.x)
      const g = slope(w, sample)
      const mean = w.map((_, i) => g[i]! + sample.x[sample.picked]![i]!)
      for (let i = 0; i < w.length; i++) {
        score[i]! += g[i]! / count
        for (let j = 0; j < w.length; j++) {
          hessian[i]![j]! += (sample.x.reduce((sum, row, o) => sum + p[o]! * row[i]! * row[j]!, 0) - mean[i]! * mean[j]!) / count
        }
      }
    }
    return score
  })
  return invert(hessian).map(row => Math.sqrt(scores.reduce((sum, s) => sum + dot(row, s) ** 2, 0)))
}

const percent = (x: number) => `${(100 * x).toFixed(1)}%`
/** Tied best options share the hit. */
function hit(p: number[], picked: number) {
  const top = Math.max(...p)
  return p[picked] === top ? 1 / p.filter(v => v === top).length : 0
}

const series = process.argv.includes('--series')
/** With --switch, switching out is among the options of every decision. */
const switching = process.argv.includes('--switch')

const seconds: string[] = []
function timed<T>(label: string, run: () => T): T {
  const from = performance.now()
  const result = run()
  seconds.push(`${label} ${((performance.now() - from) / 1000).toFixed(1)}`)
  return result
}
function printSeconds() {
  console.log(`seconds: rows ${rowSeconds}, ${seconds.join(', ')}`)
}

const from = performance.now()
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const replays = readReplays('gen9championsvgc2026regmdbo3')
const flagged = [series && 'series', switching && 'switch'].filter(Boolean)
const tag = ['rows', ...flagged].join('-')
const key = cacheKey([
  tag,
  ...sources(file('./policy-rows.ts')),
  // The versions of the simulator and the calculator.
  readFileSync(file('../pnpm-lock.yaml'), 'utf8'),
  existsSync(spreadsFile) ? readFileSync(spreadsFile, 'utf8') : '',
  JSON.stringify(replays),
])
const { value: read, hit: warm } = await cached(file('../.replays'), tag, key, () => readRows(replays, series, switching), process.argv.includes('--no-cache'))
const rowSeconds = ((performance.now() - from) / 1000).toFixed(1)
console.log(`rows ${warm ? 'from the cache' : 'computed'} in ${rowSeconds}s (reading and features)`)

const { unreadable, skipped, switches, habits, switchHabits, seriesInfo, names, games } = read
const moved = (s: Sample) => !s.options[s.picked]!.switchTo
const trained = games.filter(g => !g.test).map(g => g.rows)
const train = trained.flat()
const test = games.filter(g => g.test).flatMap(g => g.rows)

console.log(`logs skipped without both sheets or a winner: ${unreadable}`)
console.log(`choices left out: ${Object.entries(skipped).map(([reason, n]) => `${reason} ${n}`).join(', ')}`)
if (switching) console.log(`switches after the leads: ${Object.entries(switches).map(([kind, n]) => `${kind} ${n}`).join(', ')}`)
console.log(`train: ${trained.length} games, ${train.length} decisions${switching ? `, of which ${train.filter(s => !moved(s)).length} switches` : ''}`)
console.log(`held out: ${games.length - trained.length} games, ${test.length} decisions, ${(test.reduce((sum, s) => sum + s.x.length, 0) / test.length).toFixed(2)} options on average`)

function judge(label: string, w: number[], samples: Sample[]) {
  let right = 0
  let loss = 0
  for (const { x, picked } of samples) {
    const p = probabilities(w, x)
    right += hit(p, picked) / samples.length
    loss -= Math.log(p[picked]!) / samples.length
  }
  console.log(`${label}: top-1 ${percent(right)}, log loss ${loss.toFixed(4)}`)
}

/** Fits on these features alone and judges on the held-out decisions. */
function model(label: string, used: string[]) {
  const only = (s: Sample): Sample => ({ ...s, x: s.x.map(row => used.map(k => row[names.indexOf(k)]!)) })
  const { w, iterations } = timed(label.split(/[ ,]/)[0]!, () => fit(train.map(only)))
  judge(`${label} (${iterations} iterations)`, w, test.map(only))
  return w
}

function weightTable(w: number[], errors: number[], shown: string[]) {
  const options = train.flatMap(s => s.x)
  console.table(Object.fromEntries(shown.map((name) => {
    const i = names.indexOf(name)
    return [name, {
      'weight': Math.round(w[i]! * 1000) / 1000,
      '± se': Math.round(errors[i]! * 1000) / 1000,
      'options': percent(options.filter(row => row[i] !== 0).length / options.length),
    }]
  })))
}

function save(out: string, w: number[], pair?: object) {
  writeFileSync(new URL(`../${out}`, import.meta.url), JSON.stringify({ weights: Object.fromEntries(names.map((name, i) => [name, w[i]])), habits, switchHabits, pair }) + '\n')
  console.log(`wrote ${out}`)
}

/** The current model against the one that also sees the earlier games of the series. */
function seriesReport() {
  const { added, lines } = seriesInfo!
  for (const line of lines) console.log(line)
  const current = names.filter(n => !added.includes(n))
  const base = model('current, all decisions', current)
  const full = model('series, all decisions', names)
  const before = names.map(n => base[current.indexOf(n)] ?? 0)
  for (const [label, keep] of [
    ['game 1', (s: Sample) => s.number === 1],
    ['games 2 and 3', (s: Sample) => (s.number ?? 1) > 1],
    ['first turn out, games 2 and 3', (s: Sample) => (s.number ?? 1) > 1 && s.firstTurn],
  ] as const) {
    const part = test.filter(keep)
    judge(`current, ${label}, ${part.length} decisions`, before, part)
    judge(`series, ${label}, ${part.length} decisions`, full, part)
  }
  // The games of a series share their history, so the errors are clustered by series.
  const clusters = Map.groupBy(trained.flat(), s => s.series!)
  weightTable(full, standardErrors(full, [...clusters.values()]), added)
  save('.replays/policy-series.json', full)
}

if (series) {
  // The bot plays single games, so a model that needs the earlier games of a series is never saved for it.
  if (process.argv.includes('--save')) throw new Error('--series cannot be saved: the bot has no earlier games to read')
  seriesReport()
  // With --pair or --switch the report goes on, with the series features in every model below.
  if (!process.argv.includes('--pair') && !switching) {
    printSeconds()
    process.exit(0)
  }
}
// The bot still switches by its own rule, so it cannot play a model that has switches among its options.
if (switching && process.argv.includes('--save')) throw new Error('--switch cannot be saved: the bot does not choose its switches with the model')

judge('(a) uniform', names.map(() => 0), test)
model('(b) habit', ['habit'])
model('(c) habit + dmg + ko', ['habit', 'dmg', 'ko'])
const w = model('(d) full', names)

const stalling = (s: Sample) => !!dex.moves.get(s.options[s.picked]!.move).stallingMove
const category = (s: Sample) => dex.moves.get(s.options[s.picked]!.move).category
for (const [label, keep] of [
  ['first turn out', (s: Sample) => s.firstTurn],
  ['later turns', (s: Sample) => !s.firstTurn],
  ['picked a damaging move', (s: Sample) => moved(s) && category(s) !== 'Status'],
  ['picked a stalling move', stalling],
  ['picked another status move', (s: Sample) => category(s) === 'Status' && !stalling(s)],
  ['picked a move', (s: Sample) => moved(s)],
  ['picked a switch', (s: Sample) => !moved(s)],
] as const) {
  const part = test.filter(keep)
  if (part.length && (switching || !label.endsWith('a move'))) judge(`(d) ${label}, ${part.length} decisions`, w, part)
}
if (switching) {
  // A switch is predicted when the likeliest option is one, whoever comes in.
  const predicted = (s: Sample) => {
    const p = probabilities(w, s.x)
    return !!s.options[p.indexOf(Math.max(...p))]!.switchTo
  }
  const real = test.filter(s => !moved(s))
  const caught = real.filter(predicted).length
  const called = test.filter(predicted).length
  console.log(`(d) switch recall ${percent(caught / real.length)} (${caught} of ${real.length}), precision ${percent(caught / called)} (${caught} of ${called})`)
}

weightTable(w, timed('errors', () => standardErrors(w, trained)), names)

/** The turns of a game: the decisions that share a position, one or two of them. */
function turns(samples: Sample[]) {
  return [...Map.groupBy(samples, s => s.turn).values()]
}

const halves = ({ x, options }: Sample) => x.map((row, o) => ({
  option: options[o]!,
  x: Object.fromEntries(names.map((name, i) => [name, row[i]!])) as Record<PolicyFeature, number>,
}))

/**
 * A turn as one choice among pairs of options: the two rows of features summed, then what the pair does.
 * A lone decision stays as it is, with no pair features.
 */
function joint([a, b]: Sample[], pairNames: PairFeature[]): Choice {
  if (!b) return { x: a!.x.map(row => [...row, ...pairNames.map(() => 0)]), picked: a!.picked }
  const second = halves(b)
  return {
    x: halves(a!).flatMap((one, i) => second.map((two, j) => {
      const together = pairFeatures(one, two)
      return [...a!.x[i]!.map((v, k) => v + b.x[j]![k]!), ...pairNames.map(name => together[name])]
    })),
    picked: a!.picked * b.x.length + b.picked,
  }
}

/** Fits the pair model on the training turns, reports it against the two choices taken alone, and returns its weights. */
function pairModel() {
  const first = games.flatMap(g => turns(g.rows)).find(t => t.length === 2)!
  const pairNames = Object.keys(pairFeatures(halves(first[0]!)[0]!, halves(first[1]!)[0]!)) as PairFeature[]
  const clusters = timed('pair features', () => trained.map(g => turns(g).map(t => ({ two: t.length === 2, ...joint(t, pairNames) }))))
  const { w: both, iterations } = timed('pair fit', () => fit(clusters.flat(), [...w, ...pairNames.map(() => 0)]))

  const held = games.filter(g => g.test).flatMap(g => turns(g.rows)).filter(t => t.length === 2)
  const totals = { independent: { right: 0, loss: 0, each: 0 }, joint: { right: 0, loss: 0, each: 0 } }
  let pairs = 0
  for (const turn of held) {
    const [a, b] = turn as [Sample, Sample]
    const choice = joint(turn, pairNames)
    const n = b.x.length
    pairs += choice.x.length / held.length
    const pb = probabilities(w, b.x)
    const models = {
      independent: probabilities(w, a.x).flatMap(p => pb.map(q => p * q)),
      joint: probabilities(both, choice.x),
    }
    for (const key of ['independent', 'joint'] as const) {
      const p = models[key]
      const total = totals[key]
      total.right += hit(p, choice.picked) / held.length
      total.loss -= Math.log(p[choice.picked]!) / held.length
      // Each partner's own odds: the pairs summed over the other one.
      const one = a.x.map((_, i) => p.slice(i * n, (i + 1) * n).reduce((sum, v) => sum + v, 0))
      const two = b.x.map((_, j) => a.x.reduce((sum, _, i) => sum + p[i * n + j]!, 0))
      total.each += (hit(one, a.picked) + hit(two, b.picked)) / 2 / held.length
    }
  }
  console.log(`\nheld out turns with two choices: ${held.length}, ${pairs.toFixed(2)} pairs on average`)
  for (const [label, { right, loss, each }] of [['(a) independent', totals.independent], [`(b) joint (${iterations} iterations)`, totals.joint]] as const) {
    console.log(`${label}: both right ${percent(right)}, log loss per turn ${loss.toFixed(4)}, per-Pokémon top-1 ${percent(each)}`)
  }
  const errors = timed('pair errors', () => standardErrors(both, clusters))
  const rows = clusters.flat().filter(t => t.two).flatMap(t => t.x)
  console.table(Object.fromEntries(pairNames.map((name, i) => [name, {
    'weight': Math.round(both[names.length + i]! * 1000) / 1000,
    '± se': Math.round(errors[names.length + i]! * 1000) / 1000,
    'pairs': percent(rows.filter(row => row[names.length + i] !== 0).length / rows.length),
  }])))
  return {
    weights: Object.fromEntries(names.map((name, i) => [name, both[i]])),
    together: Object.fromEntries(pairNames.map((name, i) => [name, both[names.length + i]])),
  }
}

const saving = process.argv.includes('--save')
// Saving always refits the pairs, so the bot's two sets of weights come from the same replays.
const pair = saving || process.argv.includes('--pair') ? pairModel() : undefined

const flags = ['series', 'pair', 'switch'].filter(flag => process.argv.includes(`--${flag}`)).map(flag => `-${flag}`).join('')
save(saving ? 'shared/policy.json' : `.replays/policy${flags}.json`, w, pair)
printSeconds()
