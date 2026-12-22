/** One thing that happened in a simulated game, ready to be put into words. */
export interface ReplayEvent {
  kind: 'turn' | 'switch' | 'move' | 'damage' | 'faint' | 'mega' | 'cant' | 'field' | 'win'
  /** True when it concerns the user's side. */
  mine?: boolean
  /** Pokémon acting or affected, and the one targeted. */
  who?: string
  target?: string
  /** Move, field effect or turn number. */
  what?: string
  /** HP left after damage, in %. */
  hp?: number
}

const name = (ref: string) => ref.slice(ref.indexOf(':') + 2)

/** Reads a simulator log into events. `seat` is the user's side, `p1` or `p2`. */
export function readReplay(log: string[], seat: 'p1' | 'p2'): ReplayEvent[] {
  const events: ReplayEvent[] = []
  for (let i = 0; i < log.length; i++) {
    const [, cmd, a = '', b = '', c = ''] = log[i]!.split('|')
    // After "|split|" the simulator writes a line twice: one side's private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    const mine = a.startsWith(seat)
    if (cmd === 'turn') events.push({ kind: 'turn', what: a })
    else if (cmd === 'switch' || cmd === 'drag') events.push({ kind: 'switch', mine, who: b.split(',')[0] })
    else if (cmd === 'move') events.push({ kind: 'move', mine, who: name(a), what: b, target: c.includes(':') && c !== a ? name(c) : undefined })
    else if (cmd === '-damage' && !b.endsWith('fnt')) {
      const [left, full] = b.split(' ')[0]!.split('/').map(Number)
      if (full) events.push({ kind: 'damage', mine, who: name(a), hp: Math.max(1, Math.round(100 * left! / full)) })
    }
    else if (cmd === 'faint') events.push({ kind: 'faint', mine, who: name(a) })
    else if (cmd === '-mega') events.push({ kind: 'mega', mine, who: name(a) })
    else if (cmd === 'cant') events.push({ kind: 'cant', mine, who: name(a), what: b })
    else if (cmd === '-fieldstart' || cmd === '-weather') {
      if (a !== 'none' && !log[i]!.includes('[upkeep]')) events.push({ kind: 'field', what: a.replace('move: ', '') })
    }
    else if (cmd === '-sidestart') events.push({ kind: 'field', mine, what: b.replace('move: ', '') })
    else if (cmd === 'win') events.push({ kind: 'win', mine: (a === 'a') === (seat === 'p1') })
  }
  return events
}
