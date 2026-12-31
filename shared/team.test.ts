import { expect, it } from 'vitest'
import { parseTeam } from './team'

it('reads a single pasted Pokémon', () => {
  const { members, unknown } = parseTeam('Farigiraf @ Sitrus Berry\nAbility: Armor Tail\nEVs: 32 HP / 32 SpD\nCalm Nature\n- Trick Room\n- Psychic\n')
  expect(unknown).toEqual([])
  expect(members).toHaveLength(1)
  expect(members[0]).toMatchObject({ species: 'Farigiraf', ability: 'Armor Tail', nature: 'Calm', moves: ['Trick Room', 'Psychic'], sp: { hp: 32, spd: 32 } })
})
