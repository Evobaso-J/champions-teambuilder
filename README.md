# Champions Team Builder

Checks a Pokémon Champions doubles team against the current meta: damage matchups against the
most used Pokémon, type weaknesses, team roles, speed order, and suggested changes from Claude.

Built on Nuxt 4, Nuxt UI 4 and Tailwind 4. Analysis runs in the browser with `@smogon/calc`.

## Commands

```bash
pnpm dev        # dev server
pnpm test run   # tests
pnpm meta       # refresh shared/meta.json, shared/teams.json and shared/spreads.json from Pikalytics
pnpm replays    # cache public Showdown replays in .replays/ (--bo3: best-of-three only)
pnpm replays:unpack  # or start from the 22,000 replays and 10 tournaments kept in data/replays.tar.gz (players' names replaced by numbers)
pnpm replays:pack    # rebuild that archive from a full .replays/
pnpm playbook   # refresh shared/playbook.json: players' habits from those replays
pnpm spreads    # nature and stat points from Pikalytics for species outside the meta, for validate
pnpm validate   # how well simulated win rates predict real results (--compare=a.json,b.json: two runs)
pnpm ladder     # does a team's simulated win rate against the field follow the rating its players reach
pnpm tournaments # cache the regulation's tournaments from Limitless in .replays/, for validate --tournaments
pnpm calibrate  # fit shared/calibration.json on a validate --tournaments run: simulated rate and species to a real chance
pnpm train      # learn the position weights from those replays, into .replays/weights.json
pnpm policy     # learn which move players pick in a position, into .replays/policy.json
pnpm bring      # learn which two players lead and which two wait behind them, into .replays/bring.json
pnpm fidelity   # compare the bot's play with the playbook
pnpm duel       # one way of planning against another, same teams, on all cores (--workers=N)
pnpm baseline   # replay the top teams against each other, into shared/baseline.json (a minute)
pnpm learnsets  # refresh shared/learnsets.json: legal moves and abilities per Pokémon
pnpm sprites    # refresh public/sprites.webp from Pokémon Showdown (needs Python with Pillow)
pnpm demo       # static build that runs from any folder, in .output/public
```

`pnpm meta` and `pnpm spreads` need network access to `www.pikalytics.com`, `pnpm replays` and `pnpm playbook` to
`replay.pokemonshowdown.com`, `pnpm sprites` to
`play.pokemonshowdown.com`. Behind an HTTPS proxy, run it
with `NODE_USE_ENV_PROXY=1`.

## Data

- `shared/meta.json` and `shared/teams.json` come from [Pikalytics](https://www.pikalytics.com/ai)'
  pages for AI agents: usage, win rate, common moves, items and abilities, and the in-game
  ladder's most common nature and stat points for the top 40 Pokémon; and the ten best recent
  tournament teams. Pikalytics asks for attribution, which the app's header gives.
- A team sheet shows item, ability and moves. Nature and stat points of a top team's members are
  the ladder's most common ones for that Pokémon. Floette-Eternal has no sheets on Pikalytics,
  so it gets its most common Mega build.
- `shared/learnsets.json` is the legal moves and abilities per Pokémon, from Pokémon Showdown's
  Champions validator.
- `vendor/smogon-calc-*.tgz` is `@smogon/calc` built from the damage-calc repository at the commit
  in its file name. The npm release (0.12.0) lacks part of the Champions roster. Replace it with
  the npm package once a newer release ships.

## Simulated win rate

`shared/sim.ts` plays full games with the Pokémon Showdown simulator (`@pkmn/sim` with the
Champions mod) between the user's team and the ten teams in `shared/teams.json`.
Games run in the browser on Web Workers, one per core but one and eight at most
(`app/workers/sim.worker.ts`), and never on the main thread, so the page stays usable: if no worker can start, the page says so.
The schedule of games is drawn up front from a fixed seed, with the same number of games against each opponent, so a team gets the same result
whatever order the workers finish in.

- Both sides use the same bot. `shared/playbook.json` holds how real players use each Pokémon,
  measured on public Showdown replays (`pnpm playbook`): how often it is brought and led, how
  often each move is picked on its first turn out and later, how often it is switched out. The
  bot draws leads, status moves and switches at those rates and picks attacks by damage,
  weighted by how much players favour each one. A Pokémon with too few replays falls back to
  each move's average rate, then to fixed rules.
  A hit that lands before the foe moves, by priority or by Speed, also counts what it saves: the foe's hardest hit
  when it knocks it out, and for a move that weakens with its user's HP (Dragon Energy) the share the hit takes off.
  The bot then uses priority attacks 2.0 times a game against 1.3 before (people: 2.5, on 600 ladder games).
  Support moves follow the situation and the partner: the Pokémon with Follow Me, Rage Powder, Helping Hand or Fake Out
  picks after its partner and knows its move. Redirection covers a set-up or a move that weakens with HP and is never
  used for a partner that protects or leaves; Protect follows the danger in three steps; Tailwind needs a Pokémon it
  lets outrun a foe and is set most when the partner then fires such a move first; Trick Room and screens are set late
  as often as players set them. `pnpm jiti scripts/support-gaps.ts` compares people and bot per family of move and
  situation (Protect when a foe can knock the Pokémon out: people 31%, bot 43% before and 31% now; Tailwind on the first
  turn of a game: 13%, 35% and 14%). On 1032 tournament matches at 100 games: AUC 0.620 against 0.604 (+0.016, 95%
  +0.001 to +0.034), Brier 0.240 against 0.244. Teams with fewer status moves than their opponent are still overrated
  (`pnpm jiti scripts/residuals.ts run.json`).
  No priority move is aimed at a side with Armor Tail, Queenly Majesty or Dazzling, holder or partner. One Pokémon a
  side switches out by choice each turn. A Pokémon that can finish a faster foe with priority picks before its partner:
  with such a foe at 10% HP or less it does so 66% of the time, against 55% before (people: 36%, on 300 ladder games).
  Dondozo comes without its Tatsugiri in 7% of games against 29% before (people: 6%): the two weights for that pair in
  `shared/bring.json` were fitted alone, on the teams that have both, with the others kept as they were.
- `pnpm fidelity` plays the field against itself and compares the bot's rates with the
  playbook's. With the playbook the mean gap is 8.9 points on move choice (13.9 without), 7.1 on
  leads (12.5) and 1.7 on switch rate (9.5). It measures resemblance, not playing strength.
- Before each turn the bot also plans: it copies the battle, tries its usual choice, an
  attacks-only one and each slot protecting, plays two turns ahead with both sides on their
  habits, and keeps the option that leaves the best position. Misses, added effects, speed order
  and next-turn payoffs (a Speed Boost gained behind Protect) come from the simulator itself.
  `pnpm duel` plays each top team against itself with a different plan per side: this planner
  won 71% of 200 games against no planning. Planning costs about half a second per game.
- A second planner (`settings.plan = 'all'`) tries every usable move at every sensible target
  plus one switch per slot, so the simulator shows it what each move does. Against the default
  planner it won 63% of 300 games, at about twice the cost.
- The site plays on the four-option planner with `settings.guide = 'switch'`: the planner also tries
  the learned model's three likeliest moves per Pokémon, in every combination, and per Pokémon the switch
  the switch model finds likeliest. Without the switch it is level with the
  second planner (50.7% of 300 games, margin 6 points) in about half the time per game.
  `shared/baseline.json` was computed with the four-option planner and is no longer shown.
- A position is scored on HP and Pokémon left (and apart: the HP on the field, the healthiest Pokémon,
  being down to the last one), stat stages, status conditions (a burn on a physical attacker counted
  apart), how many pairs on the field move first or hit with a super effective or resisted own type,
  Tailwind, screens and Trick Room with the turns they still last, Speed doubled by the weather, moves
  the weather or the terrain strengthens or weakens, items still held, the Mega still to come, and what
  holds a Pokémon back (Taunt, Encore, confusion, Leech Seed, a Protect just used) or shields it
  (Substitute). The replay reader only knows base Speed, the simulator the real one.
  The weights are in `shared/weights.json`, fitted by `pnpm train` on who won the cached games
  (72.4% of held-out positions called right; 70.4% with the earlier hand-set weights). It writes a
  candidate to `.replays/weights.json`; compare it with `pnpm duel 100 few few --guide=candidates,candidates --weights=.replays/weights.json,`
  before adopting it with `--out=shared/weights.json`.
- `pnpm policy` learns from the cached games which move a player picks given the position (partner,
  foes, HP, speed order, field) and reports, on held-out games, how often it guesses the pick and
  what each feature weighs. `pnpm policy --save` writes the weights to `shared/policy.json` and each
  species' pick rates to `shared/habits.json`; the bot
  picks moves with them only when `settings.policy` says so (off by default): try it with
  `pnpm duel 20 none none --policy=best,off` or `pnpm validate --policy=best`.
  `pnpm policy --series` also gives it what both sides did in the earlier games of the best-of-three
  and compares the two on held-out games (`.replays/policy-series.json`; the bot does not use it).
  When both Pokémon of a side pick by the model they pick as a pair (doubling into one foe, Fake Out
  to cover set-up...); `pnpm policy --pair` compares that with two separate picks on held-out turns.
  `pnpm policy --switch` also learns when players switch out: it writes `.replays/policy-switch.json`,
  or with `--save` adds that model to `shared/policy.json` and each species' switch rate to
  `shared/habits.json`, for `settings.guide = 'switch'`.
  The rows it reads from the replays are cached in `.replays/rows-*.bin` until the code, the data or
  the replays change; `--no-cache` computes them again.
- `pnpm bring` learns from the cached games which two of six a player leads and which two wait behind them,
  given both team sheets and the earlier games of the series, and reports on held-out games how often it
  guesses them. It writes the model to `.replays/bring.json`; copy it to `shared/bring.json` and the bot
  draws its four and its leads from it (`settings.bring`, `model` by default; `habits` is the older rule).
  Compare the two with `pnpm duel 20 none none --bring=model,habits`.
- `models/` keeps the fitted models the bot does not play with yet, so a training run is not lost with the
  `.replays/` cache: `policy-switch.json` (`pnpm policy --switch`) and `policy-series-switch.json` (`pnpm policy --series --switch`).
- `settings.guide` says how the planner uses that model: `candidates` also tries the likeliest
  moves together, `opponent` supposes both sides play the likeliest one while looking ahead, `on` does both,
  `switch` is `candidates` plus, per Pokémon, the switch the switch model finds likeliest (the default;
  `settings.switchOdds` offers it only above that p(switch)).
  `habits` is `switch` plus the likeliest status move always tried and no second stalling move in a row (off:
  closer to people's habits, not stronger).
  Measure with `pnpm duel 30 few all --guide=candidates,off` (plan and guide per side).
- `pnpm blunders` shows where the bot plays unlike people: it plays the matchups of real open-team-sheet
  games and counts the same events in its logs and in the real ones (status moves, Protect and failed
  Protects, switches, hits into Protect or an immunity, Pokémon knocked out before acting). On 300 matchups
  the bot uses fewer status moves (6.4 against 10.1 per 100 Pokémon turns) and more Protect (14.6 against 11.1).
  Its logs go to `.replays/bot-games.jsonl`.
- `shared/baseline.json` holds each top team's win rate against the others with this bot.
- The bot is not validated: on an earlier field of 20 ladder teams its win rates did not follow
  the teams' real results (rank correlation -0.16). The tab is marked experimental for that reason.
- `pnpm replays` saves replay logs in `.replays/`, each downloaded once. `pnpm validate` then
  simulates the teams of real open-team-sheet games and reports how well the simulated win rate
  predicts who won (AUC, accuracy, Brier score). Run it after any change to the bot.
  Sheets hide nature and stat points: a Pokémon outside `shared/meta.json` gets Pikalytics' ones
  from `.replays/spreads.json` (`pnpm spreads`). A nature the page does not name is picked by the
  Pokémon's role, and so are both for a Pokémon Pikalytics says nothing about.
  `pnpm validate --compare=a.json,b.json` compares two runs on the same matchups, with a 95%
  interval on each difference; a difference whose interval holds 0 is not yet told from noise.
- One real game says little about a team: the same two players with the same teams see the earlier
  winner win the next game 57% of the time, and the species on the two teams alone predict a winner as
  well as the simulation does (AUC 0.555 on 4,137 held-out games). Ladder games also pair players of
  like rating, so a team's win rate there is not a measure of it (two halves of its games agree 0.1).
  The rating its players reach is steadier: `pnpm ladder` takes every team played by at least six rated
  players (59 of them), plays it against the field as the site does and reports how its simulated win
  rate follows their mean rating. Rank correlation, with 0.83 the most a perfect simulator could show:
  0.07 for the bot on habits alone, 0.22 with the learned model picking the moves, 0.27 for the site's
  bot (95% 0.00 to 0.52, 60 games a team); a plain table of how its species do in other teams reaches 0.43.
  `pnpm tournaments` saves the regulation's tournaments from Limitless (full team sheets with natures,
  pairings and winners), and `pnpm validate --tournaments` simulates those matches in place of ladder
  games. On 981 best-of-three matches of 10 tournaments the site's bot reaches AUC 0.570 (95% 0.534 to
  0.606), the species table 0.567, the two added 0.592. A rate from 10 games overstates: the matches it
  gives at 76% are won 60% of the time, those at 17% are won 37%. Most of that is the luck of 10 games,
  not the bot: luck is 64% of the spread between the simulated rates, and `pnpm validate` reports what
  is left with it taken out. A simulated point over 50% is then worth 0.90 real ones on these matches
  (95% 0.44 to 1.43), against 0.32 as measured (0.16 to 0.49). The site states that luck as the margin
  next to its win rate, so the win rate itself is shown as simulated.
  Mirror duels (`pnpm duel`) say which bot beats which, not which rates teams better: the planner wins
  85% of them against the model alone and is only this much better here.
  The number of games counts for more than the bot's strength. On the same 981 matches the planner over
  10 games reaches AUC 0.591 and Brier 0.253 (0.250 is always saying 50%); the bot on habits alone 0.562
  and 0.266 over 10 games, 0.584 and 0.249 over 40, 0.597 and 0.245 over 100, 0.616 and 0.240 over 400,
  where luck is 4% of the spread. Against the planner that is Brier -0.013 (95% -0.024 to -0.003) in
  less time, so the site plays on habits alone, 100 or 400 games against each opponent. The planner with
  every option beats the four-option one in 66.9% of 1000 duels and reaches 0.568.
- `pnpm calibrate 100 [run.json] [--save]` fits `shared/calibration.ts` on a `pnpm validate --tournaments` run of
  that many games: a logistic blend, without a constant, of the simulated edge and of the gap between the two teams
  in a table of how each species' teams fared in tournaments. It scores every model on tournaments left out of
  both the weights and the table. On 1032 matches of 11 tournaments at 100 games the simulation as played reaches
  AUC 0.601 and Brier 0.2437; shrunk alone 0.598 and 0.2425; with the species 0.606 and 0.2411, which is AUC +0.006
  (95% -0.006 to +0.017) and Brier -0.0026 (-0.0060 to +0.0007): not told from noise. At 40 games the same blend is
  Brier -0.0056 (-0.0099 to -0.0012), at 10 games -0.021: the fewer the games, the more it adds. One player's
  matches come out in the right order 61.4% of the time against 60.4% (+1.0, 95% -0.4 to +2.4). The fitted weights
  give a simulated point over 50% about 0.6 real ones. Rare species lose more in tournaments (43.5% for those on
  fewer than 60 sheets), which may say as much of who picks them as of the Pokémon. The site does not use it yet.
- Run `pnpm baseline` after `pnpm meta` or after any change to the bot.

## When the regulation changes

1. Change `scripts/regulation.mjs`.
2. Run `pnpm replays`, `pnpm meta`, `pnpm spreads`, `pnpm playbook` and `pnpm learnsets`.
3. Once it has enough games, run `pnpm policy --pair --save` and `pnpm policy --switch --save`. Run `pnpm bring` and copy `.replays/bring.json` to `shared/bring.json`.

The general weights in `shared/policy.json` carry over: they stay as the starting model until that
refit, which also rebuilds the rates in `shared/habits.json`.

## AI advice

`POST /api/advice` builds the prompt on the server and calls Claude. Set two variables on the host:

- `NUXT_ANTHROPIC_API_KEY`: an Anthropic API key
- `NUXT_APP_KEY`: a password of your choice, typed once in the app

Without them the endpoint answers 503 and the rest of the app works.

## Deploy

The site runs on Cloudflare Workers (`wrangler.jsonc`). Build with
`NITRO_PRESET=cloudflare_module pnpm build`, then `wrangler deploy`; with Workers Builds connected
to this repository, every push to `main` does both.

The meta refreshes by itself: `.github/workflows/refresh-data.yml` runs `pnpm meta` once a day
and commits `shared/meta.json` and `shared/teams.json` when they changed, which triggers a
deploy. When Pikalytics cannot be read the run fails and the site keeps the last data; the page
shows that data's date. The workflow can also be started by hand from the Actions tab.

Data is fetched once a day and not on each visit: a refresh reads about 45 Pikalytics pages,
which is too slow and too heavy on their server to repeat for every visitor. `pnpm playbook`
(players' habits from Showdown replays) and `pnpm learnsets` stay manual: they change slowly.

The AI advice needs two secrets on the Worker: `NUXT_ANTHROPIC_API_KEY` and `NUXT_APP_KEY`.

## Credits

- Meta data (usage, win rates, common sets, top tournament teams): [Pikalytics](https://www.pikalytics.com).
  Tournament players' names are not stored.
- Battle simulator, move data, replays and sprites: [Pokémon Showdown](https://pokemonshowdown.com)
  and the `@pkmn` packages built from it.
- Damage calculator: [`@smogon/calc`](https://github.com/smogon/damage-calc).

Pokémon and its character names are trademarks of Nintendo, Creatures and Game Freak. This is an
unofficial fan project.
