// Which move a player picks, given the position: the decisions of a replay and the features of each
// option. scripts/policy.ts learns the weights. Loads the whole simulator, like showdown.ts.
import { Field, Move, Pokemon, calculate, toID } from '@smogon/calc'
import { battleForme, gen } from './dex'
import type { Member } from './dex'
import { actionSpeed, outspeeds, walk } from './positions'
import type { Seat, Side } from './positions'
import { readSheet } from './sheets'
import type { Spread } from './sheets'
import { SINGLE_TARGET, TERRAIN, WEATHER, calcName, dex } from './showdown'

export interface Active extends Member {
  nick: string
  /** 'a' or 'b' on the field, '' on the bench. */
  slot: string
  /** `species` is the current forme; this is the one on the team sheet. */
  base: string
  /** HP left, as a fraction. */
  hp: number
  status: string
  boosts: Record<string, number>
  firstTurn: boolean
  /** It used a stalling move on its previous turn. */
  stalled: boolean
  /** It used Fake Out on its previous turn. */
  fakedOut: boolean
  /** The id of the last move it used since it came in, '' for none. */
  last: string
  /** The moves the game does not let it pick now. */
  barred: string[]
}
/** What holds a Pokémon on the field to some of its moves: a move's name or id, '' for none. */
export interface Limits { locked: string, encore: string, disabled: string, taunted: boolean }
const FREE: Limits = { locked: '', encore: '', disabled: '', taunted: false }
export interface Team {
  active: Active[]
  /** Revealed and still standing, not on the field. */
  bench: Active[]
  conditions: Set<string>
  megaUsed: boolean
  /** How many of its Pokémon have fainted: Last Respects and Supreme Overlord grow with it. */
  fainted: number
  /** One of them fainted on the previous turn. */
  lostLast: boolean
}
/** A position seen by the side about to choose. Weather and terrain are the simulator's ids, '' for none. */
export interface Position { own: Team, foe: Team, turn: number, weather: string, terrain: string, trickRoom: boolean }
/** A move at a target, or a switch: `move` is then ''. */
export interface Option { move: string, target?: Active, switchTo?: Active }
export interface Decision { position: Position, seat: Seat, actor: Active, options: Option[], picked: number }

/** The moves of `moves` the game forbids now. `locked` is the last move used since coming in, which holds a Choice item. */
// shortcut: Throat Chop, Heal Block, Torment and moves that cannot be used twice in a row are not tracked, add them if they show in the skip count.
export function barred({ item, moves }: Pick<Active, 'item' | 'moves'>, { locked, encore, disabled, taunted }: Limits) {
  const only = [encore, item.startsWith('Choice') ? locked : ''].filter(Boolean).map(toID)
  return moves.filter((move) => {
    const id = toID(move)
    return only.some(o => o !== id) || id === toID(disabled)
      || ((taunted || item === 'Assault Vest') && dex.moves.get(move).category === 'Status')
  })
}

/** Each move at each living foe it can be aimed at, once otherwise. A healing status move goes to the partner. */
export function moveOptions(position: Position, actor: Active): Option[] {
  return actor.moves.filter(m => !actor.barred.includes(m)).flatMap((move): Option[] => {
    const { target, category, flags } = dex.moves.get(move)
    return SINGLE_TARGET.includes(target) && !(category === 'Status' && flags.heal)
      ? position.foe.active.map(foe => ({ move, target: foe }))
      : [{ move }]
  })
}

/** The Pokémon of a side that could come in: brought to the game, not fainted, not on the field. */
// shortcut: the brought four are known only in hindsight (those the replay ever shows), a live battle knows its bench.
// shortcut: Regenerator and Natural Cure show only on the next switch-in, and trapping is ignored, add them if the bot switches with this.
function reserve(brought: Set<Member>, revealed: Set<Member | undefined>, team: Team): Option[] {
  const unseen = [...brought].filter(m => !revealed.has(m)).map((m): Active => (
    { ...m, nick: m.species, slot: '', base: m.species, hp: 1, status: '', boosts: {}, firstTurn: true, stalled: false, fakedOut: false, last: '', barred: [] }
  ))
  return [...team.bench, ...unseen].map(switchTo => ({ move: '', switchTo }))
}

/**
 * Every move choice a replay shows, and why the others were left out. Undefined without both team sheets
 * or a winner. A redirected move names the Pokémon it hit, not the one chosen.
 * With `switching`, switches are options too and a voluntary switch is a decision: `switches` counts
 * every switch after the leads by kind, `fielded` names who was on the field, once per turn.
 */
export function readDecisions(log: string[], spreads: Record<string, Spread> = {}, switching = false) {
  const sheet = (seat: Seat) => log.find(l => l.startsWith(`|showteam|${seat}|`))?.split('|').slice(3).join('|')
  const [one, two] = [sheet('p1'), sheet('p2')]
  if (!one || !two) return
  const teams = { p1: readSheet(one, spreads).team, p2: readSheet(two, spreads).team }

  const decisions: Decision[] = []
  const skipped: Record<string, number> = {}
  const skip = (reason: string) => (skipped[reason] = (skipped[reason] ?? 0) + 1)
  // Keyed by "p1:Nick".
  const pending = new Map<string, Omit<Decision, 'picked'>>()
  const acted = new Set<string>()
  const stalledOn = new Map<string, number>()
  const fakedOn = new Map<string, number>()
  const lastMove = new Map<string, string>()
  const lostOn = new Map<Seat, number>()
  const limits = new Map<string, Limits>()
  const limit = (key: string, change: Partial<Limits>) => limits.set(key, { ...limits.get(key) ?? FREE, ...change })
  const switches: Record<string, number> = {}
  const fielded: string[] = []
  const ejected = new Set<string>()
  let moving = false
  const items = new Map<string, string>()
  const mega = new Set<Seat>()
  let weather = ''
  let terrain = ''
  let turn = 0

  // Species clause: one of each, whatever the forme.
  const memberOf = (seat: Seat, species: string) =>
    teams[seat].find(m => m.species === species || battleForme(m.species, m.item) === species)
    ?? teams[seat].find(m => m.species.split('-')[0] === species.split('-')[0])
  const brought: Record<Seat, Set<Member>> = { p1: new Set(), p2: new Set() }
  for (const line of log) {
    const [, cmd, a = '', b = ''] = line.split('|')
    if (cmd !== 'switch' && cmd !== 'drag' && cmd !== 'replace') continue
    const seat = a.slice(0, 2) as Seat
    const member = memberOf(seat, b.split(',')[0]!)
    if (member) brought[seat].add(member)
  }

  const team = (seat: Seat, side: Side): Team => {
    const slots = new Map(Object.entries(side.slots).map(([slot, nick]) => [nick, slot]))
    const fainted = [...side.mons.values()].filter(m => m.fainted).length
    const out: Team = { active: [], bench: [], conditions: new Set(side.conditions), megaUsed: mega.has(seat), fainted, lostLast: lostOn.get(seat) === turn - 1 }
    for (const [nick, mon] of side.mons) {
      const member = memberOf(seat, mon.species)
      if (mon.fainted || !member) continue
      const key = `${seat}:${nick}`
      const forme = dex.species.get(mon.species)
      const slot = slots.get(nick) ?? ''
      const item = items.get(key) ?? member.item
      out[slot ? 'active' : 'bench'].push({
        ...member,
        nick,
        slot,
        base: member.species,
        species: mon.species,
        item,
        ability: forme.isMega ? forme.abilities[0] : member.ability,
        hp: mon.hp,
        status: mon.status,
        boosts: { ...mon.boosts },
        firstTurn: !acted.has(key),
        stalled: stalledOn.get(key) === turn - 1,
        fakedOut: fakedOn.get(key) === turn - 1,
        last: lastMove.get(key) ?? '',
        barred: slot ? barred({ item, moves: member.moves }, limits.get(key) ?? FREE) : [],
      })
    }
    return out
  }
  const drop = (key: string, reason: string) => {
    if (pending.delete(key)) skip(reason)
  }
  /** A switch line: the choice of the Pokémon leaving, unless something made it leave. */
  const leave = (seat: Seat, side: Side, parts: string[]) => {
    const [, cmd, a = '', b = ''] = parts
    const nick = side.slots[a[2]!]!
    const key = `${seat}:${nick}`
    const open = pending.get(key)
    const count = (kind: string) => (switches[kind] = (switches[kind] ?? 0) + 1)
    if (cmd === 'drag') count('dragged in')
    else if (parts.some(p => p.startsWith('[from]'))) count('by a move')
    else if (side.mons.get(nick)?.fainted) count('replacement after a faint')
    // Voluntary switches all come before the first move: later ones are Eject Button and the like.
    else if (!open || moving || ejected.has(key)) count('forced by an item or ability')
    else {
      count('voluntary')
      pending.delete(key)
      if (!open.options.some(o => o.move)) return skip('no move left to pick')
      const to = memberOf(seat, b.split(',')[0]!)?.species
      const picked = open.options.findIndex(o => o.switchTo?.base === to)
      if (picked < 0) return skip('switch target not an option')
      decisions.push({ ...open, picked })
    }
    drop(key, 'forced out first')
  }
  const close = () => {
    for (const key of pending.keys()) drop(key, 'no move line')
  }

  const winner = walk(log, (parts, { sides, trickRoom }) => {
    const [, cmd, a = '', b = '', c = ''] = parts
    const seat = a.slice(0, 2) as Seat
    const key = `${seat}:${a.slice(a.indexOf(': ') + 2)}`
    if (cmd === 'turn') {
      close()
      turn = Number(a)
      moving = false
      ejected.clear()
      const both = { p1: team('p1', sides.p1), p2: team('p2', sides.p2) }
      for (const [own, foe] of [['p1', 'p2'], ['p2', 'p1']] as const) {
        const position: Position = { own: both[own], foe: both[foe], turn, weather, terrain, trickRoom }
        const revealed = new Set([...sides[own].mons.values()].map(m => memberOf(own, m.species)))
        const incoming = switching ? reserve(brought[own], revealed, both[own]) : []
        for (const actor of position.own.active) {
          fielded.push(actor.base)
          pending.set(`${own}:${actor.nick}`, { position, seat: own, actor, options: [...moveOptions(position, actor), ...incoming] })
        }
      }
    }
    else if (cmd === '-weather') {
      weather = a === 'none' ? '' : toID(a)
    }
    else if (cmd === '-fieldstart' || cmd === '-fieldend') {
      const id = toID(a.replace(/^move: /, ''))
      if (id in TERRAIN) terrain = cmd === '-fieldstart' ? id : ''
    }
    else if (cmd === 'switch' || cmd === 'drag') {
      if (!switching) drop(`${seat}:${sides[seat].slots[a[2]!]}`, 'switched out')
      else if (turn) leave(seat, sides[seat], parts)
      acted.delete(key)
      stalledOn.delete(key)
      fakedOn.delete(key)
      lastMove.delete(key)
      limits.delete(key)
    }
    else if (cmd === '-mega') {
      mega.add(seat)
    }
    else if (cmd === '-item') {
      items.set(key, gen.items.get(toID(b))?.name ?? b)
      // Frisk only shows an item, every other line here hands over a new one.
      if (!parts.some(p => p.includes('Frisk'))) limit(key, { locked: '' })
    }
    else if (cmd === '-enditem') {
      if (b.startsWith('Eject')) ejected.add(key)
      items.set(key, '')
      limit(key, { locked: '' })
    }
    else if (cmd === '-start' || cmd === '-end') {
      const on = cmd === '-start'
      const effect = b.replace(/^move: /, '')
      // The last move it used is the one Encore holds it to.
      if (effect === 'Encore') limit(key, { encore: on ? limits.get(key)?.locked ?? '' : '' })
      else if (effect === 'Taunt') limit(key, { taunted: on })
      else if (effect === 'Disable') limit(key, { disabled: on ? c : '' })
    }
    else if (cmd === 'faint') {
      lostOn.set(seat, turn)
      drop(key, 'fainted first')
    }
    else if (cmd === 'cant') {
      moving = true
      acted.add(key)
      drop(key, 'cant')
    }
    else if (cmd === 'move') {
      moving = true
      const chosen = !parts.some(p => p.startsWith('[from]'))
      if (chosen) {
        acted.add(key)
        lastMove.set(key, toID(b))
        limit(key, { locked: b })
        if (dex.moves.get(b).stallingMove) stalledOn.set(key, turn)
        if (toID(b) === 'fakeout') fakedOn.set(key, turn)
      }
      const open = pending.get(key)
      if (!open) return
      pending.delete(key)
      if (!chosen) return skip('[from]')
      const own = open.options.filter(o => toID(o.move) === toID(b))
      if (!open.actor.moves.some(m => toID(m) === toID(b))) return skip('not among its moves')
      // The game allowed it, so the tracking of the limits is off.
      if (open.actor.barred.some(m => toID(m) === toID(b))) return skip('barred by the tracking')
      // The player chose a slot: whoever switched into it before the hit is not who they saw.
      const picked = own.find(o => !o.target || (c.slice(0, 2) !== seat && c[2] === o.target.slot))
      if (!picked) return skip('target not an option')
      decisions.push({ ...open, picked: open.options.indexOf(picked) })
    }
  })
  close()
  return winner ? { decisions, skipped, switches, fielded } : undefined
}

/** The forme a Pokémon fights in this turn: its Mega while its side can still Mega Evolve. */
const fighting = (mon: Active, team: Team) => {
  const forme = team.megaUsed ? mon.species : battleForme(mon.species, mon.item)
  const species = dex.species.get(forme)
  return { name: calcName(species), ability: forme === mon.species ? mon.ability : species.abilities[0] }
}

function calcMon(mon: Active, team: Team) {
  const { name, ability } = fighting(mon, team)
  const options = { level: 50, item: mon.item || undefined, ability, nature: mon.nature, evs: mon.sp, boosts: mon.boosts, alliesFainted: team.fainted }
  const full = new Pokemon(gen, name, options)
  return mon.hp < 1 ? new Pokemon(gen, name, { ...options, curHP: Math.round(mon.hp * full.maxHP()) }) : full
}

// shortcut: Sucker Punch is rated as if it always worked, it fails when the target does not attack, model that if it is over-picked.
// shortcut: Prankster and Gale Wings do not raise the priority here, add them if the priority features matter for them.
/** A move's priority in this position: Grassy Glide gains one on Grassy Terrain when its user is on the ground. */
function priorityOf(position: Pick<Position, 'terrain'>, [mon, team]: [Active, Team], name: string) {
  const move = dex.moves.get(name)
  if (move.id !== 'grassyglide' || position.terrain !== 'grassyterrain') return move.priority
  const { name: forme, ability } = fighting(mon, team)
  return Number(!dex.species.get(forme).types.includes('Flying') && ability !== 'Levitate' && mon.item !== 'Air Balloon')
}

/** Average damage of `move` as a fraction of the defender's full HP, as `damage()` in sim.ts rates it. */
export function damage(position: Pick<Position, 'weather' | 'terrain'>, attacker: [Active, Team], defender: [Active, Team], move: string): number {
  try {
    const field = new Field({
      gameType: 'Doubles',
      weather: WEATHER[position.weather as keyof typeof WEATHER],
      terrain: TERRAIN[position.terrain as keyof typeof TERRAIN],
    })
    const target = calcMon(...defender)
    // The calculator knows neither: without the priority it lets Grassy Glide through Armor Tail.
    const overrides = {
      priority: priorityOf(position, attacker, move),
      ...toID(move) === 'lastrespects' && { basePower: 50 * (1 + attacker[1].fainted) },
    }
    const [lo, hi] = calculate(gen, calcMon(...attacker), target, new Move(gen, move, { overrides }), field).range()
    return (lo + hi) / 2 / target.maxHP()
  }
  catch {
    return 0
  }
}

/** The Speed stat; NaN for a Pokémon the calculator does not know. */
export function speed(mon: Active, team: Team) {
  try {
    return calcMon(mon, team).stats.spe
  }
  catch {
    return Number.NaN
  }
}

const isSpread = (move: string) => ['allAdjacentFoes', 'allAdjacent'].includes(dex.moves.get(move).target)

const meanSpeed = (team: Team) => {
  const known = [...team.active, ...team.bench].map(m => speed(m, team)).filter(Number.isFinite)
  return known.reduce((sum, v) => sum + v, 0) / known.length
}

/** Pick rates, keyed by `habitKey`. A key with an empty species is the move across all species. */
export type Habits = Record<string, number>
export const habitKey = (species: string, move: string, firstTurn: boolean) => `${species}|${move}|${firstTurn ? 'first' : 'later'}`

/** The strongest hit `attacker` has into `defender`, as a fraction of its full HP. */
const bestDamage = (position: Position, attacker: [Active, Team], defender: [Active, Team]) =>
  Math.max(0, ...attacker[0].moves.filter(m => dex.moves.get(m).category !== 'Status').map(m => damage(position, attacker, defender, m)))

export function features(position: Position, actor: Active, { move: name, target }: Option, habits: Habits) {
  const { own, foe, trickRoom } = position
  const move = dex.moves.get(name)
  const status = move.category === 'Status'
  const spread = isSpread(name)
  const hits = (target ? [target] : spread ? foe.active : [])
    .map(t => ({ t, dmg: status ? 0 : Math.min(1, damage(position, [actor, own], [t, foe], name)) }))
  const aimed = !status && target
  const order = (mon: Active, team: Team) =>
    actionSpeed(speed(mon, team), mon.boosts.spe ?? 0, team.conditions.has('tailwind'), mon.status === 'par', trickRoom)

  const stall = !!move.stallingMove
  const recoil = !!(move.recoil || move.hasCrashDamage || move.mindBlownRecoil)
  const tailwind = move.id === 'tailwind'
  const room = move.id === 'trickroom'
  const redirect = move.id === 'followme' || move.id === 'ragepowder'
  const raised = status
    ? Object.entries((move.target === 'self' ? move.boosts : move.self?.boosts) ?? {}).filter(([, n]) => n > 0).map(([stat]) => stat)
    : []
  const done = raised.some(stat => (actor.boosts[stat] ?? 0) >= 2)
  const heal = status && !!move.flags.heal
  const roomGood = room && !trickRoom && meanSpeed(own) < meanSpeed(foe)
  const rate = habits[habitKey(actor.base, name, actor.firstTurn)] ?? habits[habitKey('', name, actor.firstTurn)]
  // What the target of a hit can do back, to the actor and to its partner.
  const threats = aimed
    ? [actor, ...own.active.filter(a => a !== actor)].map(mon => ({ dmg: bestDamage(position, [aimed, foe], [mon, own]), hp: mon.hp }))
    : []
  // Each foe's hardest hit into the actor, for the stalling move and for priority.
  const blows = foe.active.map(f => ({ f, dmg: bestDamage(position, [f, foe], [actor, own]) }))
  const killers = blows.filter(b => b.dmg >= actor.hp)
  const knocksOut = (f: Active) => actor.moves.some(m => !actor.barred.includes(m) &&
    dex.moves.get(m).category !== 'Status' && damage(position, [actor, own], [f, foe], m) >= f.hp)
  const priority = priorityOf(position, [actor, own], name) > 0
  const partner = own.active.find(a => a !== actor)
  // A status move that does something other than block this turn.
  const active = status && !stall
  // The partner's hits are only worth computing for Helping Hand.
  const helped = move.id === 'helpinghand' ? partner : undefined
  const helpedHits = helped ? { ...helped, moves: damaging(helped.moves.filter(m => !helped.barred.includes(m))) } : undefined
  const encored = move.id === 'encore' ? target : undefined
  const screen = move.id === 'reflect' ? ['Physical'] : move.id === 'lightscreen' ? ['Special'] : move.id === 'auroraveil' ? ['Physical', 'Special'] : undefined
  /** The category of a foe's hardest hit into the actor, undefined when it cannot hurt it. */
  const hitsWith = (f: Active) => damaging(f.moves)
    .map(m => ({ category: dex.moves.get(m).category, dmg: damage(position, [f, foe], [actor, own], m) }))
    .filter(h => h.dmg > 0).sort((a, b) => b.dmg - a.dmg)[0]?.category
  const boosting = raised.length > 0 && !done
  const pivot = status && !!move.selfSwitch
  return {
    habit: Math.log(rate === undefined ? 0.25 : rate + 0.01),
    dmg: hits.reduce((sum, h) => sum + h.dmg, 0),
    ko: hits.filter(h => h.dmg > 0 && h.dmg >= h.t.hp).length,
    targetHurt: aimed ? 1 - target.hp : 0,
    // shortcut: abilities and items that change Speed (Choice Scarf, Chlorophyll) are ignored, add them if `outspeeds` earns weight.
    outspeeds: aimed ? outspeeds(order(actor, own), order(target, foe)) : 0,
    targetThreat: Math.min(1, Math.max(0, ...threats.map(t => t.dmg))),
    targetKoThreat: Number(threats.some(t => t.dmg >= t.hp)),
    targetFirstTurn: Number(!!aimed && aimed.firstTurn),
    targetStalled: Number(!!aimed && aimed.stalled),
    spread: Number(spread && foe.active.length === 2),
    recoil: Number(recoil),
    recoilLowHp: Number(recoil && actor.hp <= 1 / 3),
    selfDrop: Number(Object.values(move.self?.boosts ?? {}).some(n => n < 0)),
    priority: Number(priority),
    priorityFinish: Number(priority && hits.some(h => h.dmg > 0 && h.dmg >= h.t.hp)),
    priorityNeeded: Number(priority && !!aimed && killers.length > 0 && outspeeds(order(actor, own), order(aimed, foe)) === 0),
    protect: Number(stall),
    protectThreatened: Number(stall && killers.length > 0),
    protectDanger: stall ? Math.min(1, Math.max(0, ...blows.map(b => b.dmg)) / actor.hp) : 0,
    protectDouble: Number(stall && killers.length === 2),
    protectFakeOut: Number(stall && foe.active.some(f => f.firstTurn && f.moves.some(m => toID(m) === 'fakeout'))),
    protectFirstKo: Number(stall && killers.length > 0
      && killers.every(({ f }) => outspeeds(order(actor, own), order(f, foe)) === 1 && knocksOut(f))),
    protectAgain: Number(stall && actor.stalled),
    // A second stalling move in a row mostly fails, however much the danger that called for the first is still there.
    protectAgainThreatened: Number(stall && actor.stalled && killers.length > 0),
    // Stalling with the last Pokémon only delays.
    protectLast: Number(stall && !partner && own.fainted >= 3),
    fakeOutFirst: Number(move.id === 'fakeout' && actor.firstTurn),
    fakeOutLate: Number(move.id === 'fakeout' && !actor.firstTurn),
    tailwindNew: Number(tailwind && !own.conditions.has('tailwind')),
    tailwindUp: Number(tailwind && own.conditions.has('tailwind')),
    trickRoomGood: Number(roomGood),
    trickRoomBad: Number(room && !roomGood),
    redirect: Number(redirect && own.active.length > 1),
    setup: Number(boosting),
    setupDone: Number(done),
    heal: heal ? 1 - actor.hp : 0,
    status: Number(status && !stall && !tailwind && !room && !redirect && !raised.length && !heal),
    statusOnStatused: Number(!!move.status && !!target?.status),
    helpingHand: Number(!!helped),
    helpingHandKo: Number(!!helpedHits && foe.active.some((f) => {
      const dmg = bestDamage(position, [helpedHits, own], [f, foe])
      return dmg < f.hp && 1.5 * dmg >= f.hp
    })),
    helpingHandSpread: Number(!!helpedHits && helpedHits.moves.some(isSpread)),
    encoreStatus: Number(!!encored?.last && dex.moves.get(encored.last).category === 'Status'),
    encoreFresh: Number(!!encored && !encored.last),
    quickGuard: Number(move.id === 'quickguard' && foe.active.some(f => damaging(f.moves)
      .some(m => priorityOf(position, [f, foe], m) > 0 && (toID(m) !== 'fakeout' || f.firstTurn)))),
    wideGuard: Number(move.id === 'wideguard' && foe.active.some(f => damaging(f.moves).some(isSpread))),
    // Hazards go on the other side, and Tailwind has its own features.
    screenUp: Number(status && move.target === 'allySide' && !tailwind && own.conditions.has(toID(move.sideCondition))),
    screenMatch: screen && foe.active.length ? foe.active.filter(f => screen.includes(hitsWith(f)!)).length / foe.active.length : 0,
    veilNoSnow: Number(move.id === 'auroraveil' && position.weather !== 'snowscape'),
    setupFirstTurn: Number(boosting && actor.firstTurn),
    setupSafe: Number(boosting && killers.length === 0),
    statusCovered: Number(active && !!partner && partner.moves.some(m =>
      ['followme', 'ragepowder'].includes(toID(m)) || (partner.firstTurn && toID(m) === 'fakeout'))),
    statusAlone: Number(active && !partner),
    statusOneFoe: Number(active && foe.active.length === 1),
    statusTurn1: Number(active && position.turn === 1),
    tailwindRoom: Number(tailwind && trickRoom),
    tailwindSlower: Number(tailwind && !own.conditions.has('tailwind') && meanSpeed(own) < meanSpeed(foe)),
    redirectPartnerThreatened: Number(redirect && !!partner && foe.active.some(f => bestDamage(position, [f, foe], [partner, own]) >= partner.hp)),
    pivot: Number(pivot),
    pivotThreatened: Number(pivot && killers.length > 0),
    weatherUp: Number((!!move.weather && toID(move.weather) === position.weather) || (!!move.terrain && move.terrain === position.terrain)),
  }
}
export type PolicyFeature = keyof ReturnType<typeof features>
export type SwitchFeature = keyof typeof NOT_A_SWITCH

/** One partner's side of a pair: the option and the features `features()` gave it. */
export interface Half { option: Option, x: ReturnType<typeof features> }

/** What pairing reads of a `Half`: the cached rows of scripts/policy.ts keep no more. */
interface PairHalf { option: { move: string, target?: { slot: string }, switchTo?: unknown }, x: Half['x'] }

/** What the two options of a side do together. */
export function pairFeatures(a: PairHalf, b: PairHalf) {
  const [one, two] = [a, b].map(({ option, x }) => {
    const move = dex.moves.get(option.move)
    const damaging = !option.switchTo && move.category !== 'Status'
    return {
      damaging,
      /** The foe's slot it is aimed at, when damaging and single-target. */
      aim: damaging ? option.target?.slot : undefined,
      ko: x.ko > 0,
      fakeOut: x.fakeOutFirst > 0,
      sets: x.setup + x.setupDone + x.tailwindNew + x.tailwindUp + x.trickRoomGood + x.trickRoomBad > 0,
      stall: x.protect > 0,
      hitsPartner: move.target === 'allAdjacent',
    }
  }) as [PairSide, PairSide]
  const aimed = !!one.aim && !!two.aim
  const sameTarget = aimed && one.aim === two.aim
  return {
    sameTarget: Number(sameTarget),
    overkill: Number(sameTarget && (one.ko || two.ko)),
    splitKo: Number(aimed && !sameTarget && one.ko && two.ko),
    fakeOutCover: Number((one.fakeOut && two.sets) || (two.fakeOut && one.sets)),
    bothProtect: Number(one.stall && two.stall),
    protectAndHit: Number((one.stall && !two.stall && two.damaging) || (two.stall && !one.stall && one.damaging)),
    spreadIntoPartner: Number((one.hitsPartner && !two.stall) || (two.hitsPartner && !one.stall)),
  }
}
interface PairSide { damaging: boolean, aim: string | undefined, ko: boolean, fakeOut: boolean, sets: boolean, stall: boolean, hitsPartner: boolean }
export type PairFeature = keyof ReturnType<typeof pairFeatures>

const NOT_A_SWITCH = {
  switch: 0, switchHabit: 0, switchThreatened: 0, switchNoDamage: 0, switchInSafer: 0, switchInThreat: 0, switchDropped: 0, switchFirstTurn: 0,
  switchAfterFakeOut: 0, switchAfterStall: 0, switchWeak: 0, switchWeakNew: 0, switchWalled: 0, switchPartnerFainted: 0, switchEarly: 0, switchLate: 0,
  switchSlowed: 0, switchAsleep: 0, switchLocked: 0, switchLockedWeak: 0, switchInResists: 0, switchInFakeOut: 0, switchInIntimidate: 0, switchInNew: 0,
}

// shortcut: the type chart alone, so abilities (Levitate) and moves that change type are ignored, use `damage` if these earn weight.
/** How many times its normal damage `move` does to a Pokémon, by the types of the forme it fights in. */
function effectiveness(move: string, mon: Active, team: Team) {
  const { types } = dex.species.get(team.megaUsed ? mon.species : battleForme(mon.species, mon.item))
  const { type } = dex.moves.get(move)
  return dex.getImmunity(type, types) ? 2 ** dex.getEffectiveness(type, types) : 0
}

const damaging = (moves: string[]) => moves.filter(m => dex.moves.get(m).category !== 'Status')

/** What a switch option adds to `features`; all 0 for a move. `rates` is how often each species switches out, '' all of them. */
export function switchFeatures(position: Position, actor: Active, { switchTo }: Option, rates: Record<string, number>): typeof NOT_A_SWITCH {
  if (!switchTo) return NOT_A_SWITCH
  const { own, foe, turn } = position
  const threat = (mon: Active) => Math.max(0, ...foe.active.map(f => bestDamage(position, [f, foe], [mon, own])))
  const threatened = threat(actor)
  const superEffective = foe.active.flatMap(f => damaging(f.moves)
    .filter(move => effectiveness(move, actor, own) > 1).map(move => ({ f, move })))
  const usable = actor.moves.filter(m => !actor.barred.includes(m))
  const attacks = damaging(usable)
  // A Choice item or Encore leaves one move.
  const locked = actor.barred.length > 0 && usable.length === 1 ? usable[0]! : undefined
  return {
    switch: 1,
    switchHabit: Math.log((rates[actor.base] ?? rates[''] ?? 0.1) + 0.01),
    switchThreatened: Number(foe.active.length > 0 && threatened >= actor.hp),
    switchNoDamage: Number(foe.active.every(f => bestDamage(position, [actor, own], [f, foe]) < 0.15 * f.hp)),
    switchInSafer: Math.max(-1, Math.min(1, threatened - threat(switchTo))),
    switchInThreat: Math.min(1, Math.max(0, ...foe.active.map(f => bestDamage(position, [switchTo, own], [f, foe])))),
    switchDropped: Number(damaging(actor.moves).some(m => (actor.boosts[dex.moves.get(m).category === 'Physical' ? 'atk' : 'spa'] ?? 0) < 0)),
    switchFirstTurn: Number(actor.firstTurn),
    switchAfterFakeOut: Number(actor.fakedOut),
    switchAfterStall: Number(actor.stalled),
    switchWeak: Number(superEffective.length > 0),
    // On its first turn out after turn 1: it has just come in.
    switchWeakNew: Number(turn > 1 && superEffective.some(t => t.f.firstTurn)),
    switchWalled: Number(attacks.length > 0 && foe.active.length > 0
      && attacks.every(m => foe.active.every(f => effectiveness(m, f, foe) < 1))),
    // A replacement for the one that fainted is not its partner.
    switchPartnerFainted: Number(own.lostLast && !actor.firstTurn),
    switchEarly: Number(turn <= 3),
    switchLate: Number(turn >= 7),
    switchSlowed: Number((actor.boosts.spe ?? 0) < 0),
    switchAsleep: Number(actor.status === 'slp'),
    switchLocked: Number(!!locked),
    switchLockedWeak: Number(!!locked && foe.active.every(f => dex.moves.get(locked).category === 'Status'
      || damage(position, [actor, own], [f, foe], locked) < 0.25)),
    switchInResists: Number(superEffective.length > 0 && superEffective.every(t => effectiveness(t.move, switchTo, own) < 1)),
    switchInFakeOut: Number(switchTo.moves.some(m => toID(m) === 'fakeout')),
    switchInIntimidate: Number(switchTo.ability === 'Intimidate'
      && foe.active.some(f => f.moves.some(m => dex.moves.get(m).category === 'Physical'))),
    switchInNew: Number(!own.bench.includes(switchTo)),
  }
}
