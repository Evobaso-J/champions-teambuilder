import { matchups, roles, statsOf, typeChart } from './analysis'
import { meta } from './dex'
import type { Member } from './dex'

/** How many meta Pokémon the analysis and the advice look at. */
export const THREATS = 15

export const ADVICE_SYSTEM = `Sei un coach di Pokémon Champions, formato Doubles (VGC, si portano 4 Pokémon su 6, partita singola).
Ricevi un team e un'analisi già calcolata con il damage calculator. Fidati di quei numeri: non ricalcolare i danni a mente.
Proponi al massimo 5 modifiche concrete, dalla più utile. Per ognuna scrivi: cosa cambiare (mossa, strumento, natura, punti statistica o Pokémon), quale problema dell'analisi risolve, cosa si perde.
Regole di Champions: ogni Pokémon ha 66 punti statistica, massimo 32 per statistica; uno strumento per team; una sola Megaevoluzione per partita.
Non conosci i learnset di Champions: se non sei sicuro che un Pokémon impari una mossa, dillo.
Scrivi in italiano, testo semplice senza Markdown, una modifica per paragrafo numerato. Nomi di Pokémon, mosse e strumenti in inglese.`

/** The user turn: the team, what the calculator found, and the meta it was measured against. */
export function advicePrompt(team: Member[]): string {
  const threats = meta.pokemon.slice(0, THREATS)
  const lines = [
    `Meta: ${meta.format}, ${meta.games} partite pubbliche di Pokémon Showdown fino al ${meta.updated}.`,
    '',
    'TEAM',
    ...team.map((m) => {
      const s = statsOf(m)
      return `- ${m.species} @ ${m.item || 'nessuno strumento'} | ${m.ability} | ${m.nature} | `
        + `${m.moves.join(', ') || 'nessuna mossa'} | stat ${s.hp}/${s.atk}/${s.def}/${s.spa}/${s.spd}/${s.spe}`
    }),
    '',
    'RUOLI',
    ...roles(team).map(r => `- ${r.id}: ${r.members.join(', ') || 'manca'}`),
    '',
    'DEBOLEZZE DI TIPO (membri deboli / resistenti)',
    ...typeChart(team).filter(r => r.weak >= 2).map(r => `- ${r.type}: ${r.weak} / ${r.resist}`),
    '',
    'MINACCE (uso nei team; nostro colpo migliore contro la sua versione più resistente; suo colpo migliore alla massima potenza)',
    ...matchups(team, threats).map(({ threat, answer, danger, kos }) => {
      const hit = (h: typeof answer) => (h ? `${h.attacker} ${h.move} su ${h.defender} ${h.min}-${h.max}%` : 'nessun colpo')
      return `- ${threat.name} ${threat.usage}% (${threat.items[0]?.name ?? '?'}; ${threat.moves.slice(0, 5).map(m => m.name).join(', ')})`
        + ` | noi: ${hit(answer)} | lui: ${hit(danger)}${kos.length ? ` | KO sicuro in un colpo su: ${kos.join(', ')}` : ''}`
    }),
  ]
  return lines.join('\n')
}
