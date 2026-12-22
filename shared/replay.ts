/** One thing that happened in a simulated game, ready to be put into words. */
export interface ReplayEvent {
  /** What happened. The app has one sentence per kind, so a new kind needs a new `replay.*` text. */
  kind: 'turn' | 'switch' | 'move' | 'damage' | 'heal' | 'faint' | 'mega' | 'cant' | 'win'
    | 'protect' | 'blocked' | 'miss' | 'immune' | 'fail' | 'crit' | 'strong' | 'weak' | 'hits'
    | 'boost' | 'unboost' | 'status' | 'ability' | 'item' | 'effect' | 'effectEnd'
    | 'field' | 'fieldEnd' | 'side' | 'sideEnd' | 'weather' | 'weatherEnd'
  /** True when it concerns the user's side. */
  mine?: boolean
  /** Pokémon acting or affected, and the one targeted. */
  who?: string
  target?: string
  /** Move, effect, stat, status or turn number. */
  what?: string
  /** HP left after damage or healing, in %. */
  hp?: number
  /** Stages gained or lost, or hits landed. */
  n?: number
  /** What caused it, when the log says: an item, an ability, the weather. */
  by?: string
  /** True for consequences of the line above (damage, a boost), shown indented under it. */
  detail?: boolean
}

const name = (ref: string) => ref.slice(ref.indexOf(':') + 2)
/** "move: Protect" and "ability: Intimidate" are shown as the bare name. */
const bare = (effect: string) => effect.replace(/^(move|ability|item): /, '').trim()
const PROTECT = ['Protect', 'Detect', 'Spiky Shield', 'King\'s Shield', 'Baneful Bunker', 'Silk Trap', 'Burning Bulwark', 'Wide Guard', 'Quick Guard']

/** Reads a simulator log into events. `seat` is the user's side, `p1` or `p2`. */
export function readReplay(log: string[], seat: 'p1' | 'p2'): ReplayEvent[] {
  const events: ReplayEvent[] = []
  for (let i = 0; i < log.length; i++) {
    const line = log[i]!
    const [, cmd = '', a = '', b = '', c = ''] = line.split('|')
    // After "|split|" the simulator writes a line twice: one side's private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    // "[silent]" lines are bookkeeping the game never shows.
    if (line.includes('[silent]')) continue
    const mine = a.startsWith(seat)
    const who = name(a)
    const by = /\[from\] ([^|]+)/.exec(line)?.[1]
    const from = by ? bare(by) : undefined
    const hp = () => {
      const [left, full] = b.split(' ')[0]!.split('/').map(Number)
      return full ? Math.max(1, Math.round(100 * left! / full)) : undefined
    }
    const detail = (kind: ReplayEvent['kind'], more: Partial<ReplayEvent> = {}) => events.push({ kind, mine, who, detail: true, ...more })

    if (cmd === 'turn') events.push({ kind: 'turn', what: a })
    else if (cmd === 'switch' || cmd === 'drag') events.push({ kind: 'switch', mine, who: b.split(',')[0] })
    else if (cmd === 'move') events.push({ kind: 'move', mine, who, what: b, target: c.includes(':') && c !== a ? name(c) : undefined })
    else if (cmd === 'cant') events.push({ kind: 'cant', mine, who, what: bare(b) })
    else if (cmd === 'faint') events.push({ kind: 'faint', mine, who })
    else if (cmd === '-mega') events.push({ kind: 'mega', mine, who })
    else if (cmd === 'win') events.push({ kind: 'win', mine: (a === 'a') === (seat === 'p1') })
    else if (cmd === '-damage' && !b.endsWith('fnt')) detail('damage', { hp: hp(), by: from })
    else if (cmd === '-heal') detail('heal', { hp: hp(), by: from })
    else if (cmd === '-singleturn') detail(PROTECT.includes(bare(b)) ? 'protect' : 'effect', { what: bare(b) })
    else if (cmd === '-activate' || cmd === '-block') detail(PROTECT.includes(bare(b)) ? 'blocked' : 'effect', { what: bare(b) })
    else if (cmd === '-miss') detail('miss', { target: b.includes(':') ? name(b) : undefined })
    else if (cmd === '-immune') detail('immune')
    else if (cmd === '-fail') detail('fail')
    else if (cmd === '-crit') detail('crit')
    else if (cmd === '-supereffective') detail('strong')
    else if (cmd === '-resisted') detail('weak')
    else if (cmd === '-hitcount') detail('hits', { n: Number(b) })
    else if (cmd === '-boost' || cmd === '-unboost') detail(cmd === '-boost' ? 'boost' : 'unboost', { what: b, n: Number(c), by: from })
    else if (cmd === '-status') detail('status', { what: b, by: from })
    else if (cmd === '-ability') detail('ability', { what: bare(b) })
    else if (cmd === '-enditem') detail('item', { what: bare(b) })
    else if (cmd === '-start' || cmd === '-prepare') detail('effect', { what: bare(b) })
    else if (cmd === '-end') detail('effectEnd', { what: bare(b) })
    else if (cmd === '-fieldstart') events.push({ kind: 'field', what: bare(a), by: from })
    else if (cmd === '-fieldend') events.push({ kind: 'fieldEnd', what: bare(a) })
    else if (cmd === '-sidestart') events.push({ kind: 'side', mine, what: bare(b) })
    else if (cmd === '-sideend') events.push({ kind: 'sideEnd', mine, what: bare(b) })
    // The weather is logged again every turn it lasts: only its start and end are news.
    else if (cmd === '-weather' && !line.includes('[upkeep]')) events.push(a === 'none' ? { kind: 'weatherEnd' } : { kind: 'weather', what: a, by: from })
  }
  return events
}
