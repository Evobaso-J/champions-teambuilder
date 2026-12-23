/**
 * The game as a replay file of Pokémon Showdown: the same HTML its "Download replay" button
 * writes. Opened in a browser, it loads Showdown's own viewer and plays the battle.
 * `seat` is the user's side, so the players are named for who they are.
 */
export function showdownReplay(log: string[], seat: 'p1' | 'p2', you: string, foe: string): string {
  // The simulator names the players "a" and "b" (p1 and p2).
  const label = { a: seat === 'p1' ? you : foe, b: seat === 'p1' ? foe : you }
  const lines: string[] = []
  for (let i = 0; i < log.length; i++) {
    let line = log[i]!
    // After "|split|" comes a line twice: one side's private view, then the public one a replay shows.
    if (line.startsWith('|split|')) line = log[i += 2] ?? ''
    lines.push(line
      .replace(/^\|player\|(p[12])\|([ab])\|/, (_, side, id: 'a' | 'b') => `|player|${side}|${label[id]}|`)
      .replace(/^\|win\|([ab])$/, (_, id: 'a' | 'b') => `|win|${label[id]}`)
      .replace(/\|(p[12]): ([ab])\|/, (_, side, id: 'a' | 'b') => `|${side}: ${label[id]}|`))
  }
  const title = `Champions Doubles replay: ${label.a} vs. ${label.b}`
  return `<!DOCTYPE html>
<meta charset="utf-8" />
<!-- version 1 -->
<title>${title}</title>
<div class="wrapper replay-wrapper" style="max-width:1180px;margin:0 auto">
<input type="hidden" name="replayid" value="champions-teambuilder" />
<div class="battle"></div><div class="battle-log"></div><div class="replay-controls"></div><div class="replay-controls-2"></div>
<h1 style="font-weight:normal;text-align:center">${title}</h1>
<script type="text/plain" class="battle-log-data">${lines.join('\n').replace(/\//g, '\\/')}</script>
</div>
<script>
let daily = Math.floor(Date.now()/1000/60/60/24);document.write('<script src="https://play.pokemonshowdown.com/js/replay-embed.js?version'+daily+'"></'+'script>');
</script>
`
}
