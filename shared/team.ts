import { toID } from '@smogon/calc'
import type { StatID } from '@smogon/calc'
import { SP_MAX, emptyMember, gen } from './dex'
import type { Member } from './dex'

const STAT_LABELS: Record<string, StatID> = { hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe' }

/** Reads a team in Pokémon Showdown's text format. Names Champions lacks land in `unknown`. */
export function parseTeam(text: string): { members: Member[], unknown: string[] } {
  const members: Member[] = []
  const unknown: string[] = []
  for (const block of text.trim().split(/\n\s*\n/)) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean)
    const first = lines.shift()
    if (!first) continue
    const [head = '', item = ''] = first.split(' @ ')
    let name = head.replace(/\s*\((M|F)\)\s*$/, '').trim()
    const species = /\(([^)]+)\)$/.exec(name)
    if (species?.[1]) name = species[1]
    const found = gen.species.get(toID(name))
    if (!found) {
      unknown.push(name)
      continue
    }
    const member = emptyMember(found.name)
    member.item = gen.items.get(toID(item))?.name ?? ''
    for (const line of lines) {
      if (line.startsWith('- ')) {
        const move = gen.moves.get(toID(line.slice(2)))
        if (move && member.moves.length < 4) member.moves.push(move.name)
        else if (!move) unknown.push(line.slice(2))
      }
      else if (line.startsWith('Ability:')) {
        member.ability = gen.abilities.get(toID(line.slice(8)))?.name ?? member.ability
      }
      else if (line.endsWith(' Nature')) {
        member.nature = gen.natures.get(toID(line.slice(0, -7)))?.name ?? member.nature
      }
      else if (/^(EVs|SPs|Stat Points):/i.test(line)) {
        const parts = line.slice(line.indexOf(':') + 1).split('/').map((part) => {
          const [value, label = ''] = part.trim().split(/\s+/)
          return { stat: STAT_LABELS[label.toLowerCase()], n: Number(value) }
        })
        // shortcut: a line with a value above 32 is read as classic EVs (252 = 32 points), exact only at the caps.
        const classic = parts.some(p => p.n > SP_MAX)
        for (const { stat, n } of parts) {
          if (stat && n >= 0) member.sp[stat] = classic ? Math.min(SP_MAX, Math.round(n / 8)) : n
        }
      }
    }
    if (members.length < 6) members.push(member)
  }
  return { members, unknown }
}

/** Rebuilds a team from untrusted input (saved state, request bodies), keeping only what Champions has. */
export function sanitizeTeam(input: unknown): Member[] {
  if (!Array.isArray(input)) return []
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const members: Member[] = []
  for (const raw of input.slice(0, 6)) {
    const found = gen.species.get(toID(text(raw?.species)))
    if (!found) continue
    const member = emptyMember(found.name)
    member.item = gen.items.get(toID(text(raw.item)))?.name ?? ''
    member.ability = gen.abilities.get(toID(text(raw.ability)))?.name ?? member.ability
    member.nature = gen.natures.get(toID(text(raw.nature)))?.name ?? member.nature
    member.moves = (Array.isArray(raw.moves) ? raw.moves : []).slice(0, 4)
      .map((m: unknown) => gen.moves.get(toID(text(m)))?.name).filter(Boolean)
    for (const stat of Object.values(STAT_LABELS)) {
      const n = Math.trunc(Number(raw.sp?.[stat]))
      member.sp[stat] = n > 0 ? Math.min(SP_MAX, n) : 0
    }
    members.push(member)
  }
  return members
}
