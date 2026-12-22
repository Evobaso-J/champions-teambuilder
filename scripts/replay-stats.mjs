// Counts what players do in battle logs: which Pokémon they bring and lead, which move each
// one picks on its first turn out and later, and how often they switch out.
// Used on real replays (scripts/playbook.mjs) and on the bot's own games (scripts/fidelity.ts),
// so the two can be compared with the same yardstick.
import calc from '@smogon/calc'

const gen = calc.Generations.get(0)
const species = raw => gen.species.get(calc.toID(raw.split(',')[0].replace(/-\*$/, '')))?.name ?? null
const moveName = raw => gen.moves.get(calc.toID(raw))?.name ?? null

const blank = () => ({ team: 0, brought: 0, lead: 0, turns: 0, switches: 0, used: [{}, {}], avail: [{}, {}] })
const bump = (obj, key) => { obj[key] = (obj[key] ?? 0) + 1 }

/** Moves of each Pokémon from a `|showteam|` line, which only open-team-sheet games have. */
function sheet(packed) {
  const moves = new Map()
  for (const mon of packed.split(']')) {
    const [nick, name, , , list] = mon.split('|')
    const s = species(name || nick)
    if (s) moves.set(s, list.split(',').map(moveName).filter(Boolean))
  }
  return moves
}

/**
 * Adds one game to `stats` (a Map of Pokémon name to counters).
 * `sets` gives each side's movesets when the log has no team sheets (the bot's games).
 * Move choices are only counted when the moveset is known: "picked 1 time in 3 it could".
 */
export function addLog(stats, log, sets = {}) {
  const of = (name) => {
    if (!stats.has(name)) stats.set(name, blank())
    return stats.get(name)
  }
  const sides = { p1: { preview: new Set(), brought: new Set(), lead: new Set(), slots: {} }, p2: { preview: new Set(), brought: new Set(), lead: new Set(), slots: {} } }
  let turn = 0
  for (let i = 0; i < log.length; i++) {
    const line = log[i]
    const [, cmd, who = '', arg = ''] = line.split('|')
    // The simulator's own logs write some lines twice after "|split|": a private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    const side = sides[who.slice(0, 2)]
    if (cmd === 'turn') {
      turn = Number(who)
      for (const s of Object.values(sides)) {
        for (const slot of Object.values(s.slots)) {
          if (slot.fainted) continue
          of(slot.species).turns++
          slot.moved = false
        }
      }
      continue
    }
    if (!side) continue
    if (cmd === 'poke') {
      const s = species(arg)
      if (s) side.preview.add(s)
    }
    else if (cmd === 'showteam') {
      sets[who] = sheet(line.split('|').slice(3).join('|'))
    }
    else if (cmd === 'switch' || cmd === 'drag') {
      const s = species(arg)
      const key = who[2]
      const prev = side.slots[key]
      // A switch chosen instead of a move: the Pokémon leaves alive, before acting, and not dragged out.
      if (cmd === 'switch' && turn > 0 && prev && !prev.fainted && !prev.moved) of(prev.species).switches++
      if (!s) {
        delete side.slots[key]
        continue
      }
      side.slots[key] = { species: s, acts: 0, fainted: false, moved: false }
      side.brought.add(s)
      if (turn === 0) side.lead.add(s)
    }
    else if (cmd === 'move' || cmd === 'cant') {
      const slot = side.slots[who[2]]
      // "[from]" marks moves nobody chose: a locked Outrage, a move called by another move.
      if (!slot || line.includes('[from]')) continue
      const bucket = slot.acts ? 1 : 0
      const move = cmd === 'move' && moveName(arg)
      const known = sets[who.slice(0, 2)]?.get(slot.species)
      if (move && known?.includes(move)) {
        const st = of(slot.species)
        bump(st.used[bucket], move)
        for (const m of known) bump(st.avail[bucket], m)
      }
      slot.acts++
      slot.moved = true
    }
    else if (cmd === 'faint') {
      const slot = side.slots[who[2]]
      if (slot) slot.fainted = true
    }
  }
  for (const s of Object.values(sides)) {
    for (const name of s.preview) of(name).team++
    for (const name of s.brought) of(name).brought++
    for (const name of s.lead) of(name).lead++
  }
}

const round = x => Math.round(x * 100) / 100

/** Turns counters into rates. Thin samples are left out so the bot falls back to general rules. */
export function rates(stats, { minGames = 30, minChances = 15 } = {}) {
  const out = {}
  const all = blank()
  for (const [name, st] of stats) {
    for (const b of [0, 1]) {
      for (const [m, n] of Object.entries(st.avail[b])) all.avail[b][m] = (all.avail[b][m] ?? 0) + n
      for (const [m, n] of Object.entries(st.used[b])) all.used[b][m] = (all.used[b][m] ?? 0) + n
    }
    all.turns += st.turns
    all.switches += st.switches
    if (st.brought < minGames) continue
    const picks = b => Object.fromEntries(Object.entries(st.avail[b])
      .filter(([, n]) => n >= minChances)
      .map(([m, n]) => [m, round((st.used[b][m] ?? 0) / n)]))
    out[name] = {
      bring: round(st.brought / Math.max(st.team, st.brought)),
      lead: round(st.lead / st.brought),
      switch: round(st.switches / Math.max(1, st.turns)),
      first: picks(0),
      later: picks(1),
    }
  }
  const moves = {}
  for (const m of new Set([...Object.keys(all.avail[0]), ...Object.keys(all.avail[1])])) {
    if ((all.avail[0][m] ?? 0) + (all.avail[1][m] ?? 0) < minChances * 4) continue
    moves[m] = [0, 1].map(b => round((all.used[b][m] ?? 0) / Math.max(1, all.avail[b][m] ?? 0)))
  }
  return { switch: round(all.switches / Math.max(1, all.turns)), species: out, moves }
}
