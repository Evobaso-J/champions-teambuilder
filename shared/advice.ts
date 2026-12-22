import { matchups, roles, statsOf, typeChart } from './analysis'
import { illegalMoves, legalMoves, meta } from './dex'
import type { Member } from './dex'

/** How many meta Pokémon the analysis and the advice look at. */
export const THREATS = 15

export const ADVICE_SYSTEM = `Sei un coach di Pokémon Champions, formato Doubles (VGC, si portano 4 Pokémon su 6, partita singola).
Ricevi un team e un'analisi già calcolata con il damage calculator. Fidati di quei numeri: non ricalcolare i danni a mente.
Ogni Pokémon del meta nell'analisi usa la natura e i punti statistica più comuni nel gioco: per punti e nature degli avversari fai riferimento a quelli.
Proponi al massimo 5 modifiche concrete, dalla più utile. Per ognuna scrivi: cosa cambiare (mossa, strumento, natura, punti statistica o Pokémon), quale problema dell'analisi risolve, cosa si perde.
Regole di Champions: ogni Pokémon ha 66 punti statistica, massimo 32 per statistica; ogni strumento una sola volta nel team; si megaevolve un solo Pokémon per partita.
Più megapietre nello stesso team sono legali e normali: permettono di scegliere la Mega in base all'avversario. Non trattarle come un difetto.
Mosse: per i Pokémon del team proponi solo mosse dell'elenco MOSSE IMPARABILI. Se proponi un Pokémon nuovo, sceglilo dall'elenco POKÉMON DEL META e dagli solo mosse, strumenti e abilità indicati lì. Non proporre mai una mossa o un Pokémon fuori da questi elenchi.
Scrivi in italiano, testo semplice senza Markdown, una modifica per paragrafo numerato. Nomi di Pokémon, mosse e strumenti in inglese.`

/** The user turn: the team, what the calculator found, and the meta it was measured against. */
export function advicePrompt(team: Member[]): string {
  const threats = meta.pokemon.slice(0, THREATS)
  const lines = [
    `Meta: ${meta.format}, dati ${meta.source} aggiornati al ${meta.updated}.`,
    '',
    'TEAM',
    ...team.map((m) => {
      const s = statsOf(m)
      return `- ${m.species} @ ${m.item || 'nessuno strumento'} | ${m.ability} | ${m.nature} | `
        + `${m.moves.join(', ') || 'nessuna mossa'} | stat ${s.hp}/${s.atk}/${s.def}/${s.spa}/${s.spd}/${s.spe}`
    }),
    '',
    'MOSSE IMPARABILI',
    ...team.map(m => `- ${m.species}: ${legalMoves(m.species).join(', ') || 'elenco non disponibile, non proporre mosse nuove'}`),
    ...team.filter(m => illegalMoves(m).length).map(m => `- ATTENZIONE: ${m.species} non può imparare ${illegalMoves(m).join(', ')}. Segnalalo per primo.`),
    '',
    `MEGA: ${meta.doubleMega.teams} dei ${meta.doubleMega.of} migliori team dei tornei portano almeno due megapietre.`,
    '',
    'RUOLI',
    ...roles(team).map(r => `- ${r.id}: ${r.members.join(', ') || 'manca'}`),
    '',
    'DEBOLEZZE DI TIPO (membri deboli / resistenti)',
    ...typeChart(team).filter(r => r.weak >= 2).map(r => `- ${r.type}: ${r.weak} / ${r.resist}`),
    '',
    'MINACCE (uso nei team e win rate reale; ogni minaccia ha strumento, natura e punti statistica più comuni; nostro colpo migliore su di lei; suo colpo migliore su di noi)',
    ...matchups(team, threats).map(({ threat, answer, danger, kos }) => {
      const hit = (h: typeof answer) => (h ? `${h.attacker} ${h.move} su ${h.defender} ${h.min}-${h.max}%` : 'nessun colpo')
      return `- ${threat.name} ${threat.usage}%, win rate ${threat.winRate}% (${threat.items[0]?.name ?? '?'}; ${threat.moves.slice(0, 5).map(m => m.name).join(', ')})`
        + ` | noi: ${hit(answer)} | lui: ${hit(danger)}${kos.length ? ` | KO sicuro in un colpo su: ${kos.join(', ')}` : ''}`
    }),
    '',
    'POKÉMON DEL META (strumenti, abilità e mosse visti nei team reali)',
    ...meta.pokemon.map(p =>
      `- ${p.name}: ${p.items.map(i => i.name).join('/')} | ${p.abilities.map(a => a.name).join('/')} | ${p.moves.map(m => m.name).join(', ')}`),
  ]
  return lines.join('\n')
}
