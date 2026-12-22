# Champions Team Builder

Checks a Pokémon Champions doubles team against the current meta: damage matchups against the
most used Pokémon, type weaknesses, team roles, speed order, and suggested changes from Claude.

Built on Nuxt 4, Nuxt UI 4 and Tailwind 4. Analysis runs in the browser with `@smogon/calc`.

## Commands

```bash
pnpm dev        # dev server
pnpm test run   # tests
pnpm meta       # refresh shared/meta.json and shared/teams.json from Pikalytics
pnpm baseline   # replay the common teams against each other, into shared/baseline.json (minutes)
pnpm learnsets  # refresh shared/learnsets.json: legal moves and abilities per Pokémon
pnpm sprites    # refresh public/sprites.webp from Pokémon Showdown (needs Python with Pillow)
pnpm demo       # static build that runs from any folder, in .output/public
```

`pnpm meta` needs network access to `www.pikalytics.com`, `pnpm sprites` to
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
Games run in the browser; the simulator is a separate chunk loaded on first use.

- Both sides use the same bot: it attacks where it deals the most damage and knows Fake Out,
  Protect, Trick Room and Tailwind. It never switches by choice and ignores other status moves,
  so teams built on support moves or pivoting score lower than they should.
- `shared/baseline.json` holds each top team's win rate against the others with this bot.
- The bot is not validated: on an earlier field of 20 ladder teams its win rates did not follow
  the teams' real results (rank correlation -0.16). The tab is marked experimental for that reason.
- Run `pnpm baseline` after `pnpm meta` or after any change to the bot.

## AI advice

`POST /api/advice` builds the prompt on the server and calls Claude. Set two variables on the host:

- `NUXT_ANTHROPIC_API_KEY`: an Anthropic API key
- `NUXT_APP_KEY`: a password of your choice, typed once in the app

Without them the endpoint answers 503 and the rest of the app works.

## Deploy

Netlify builds with `pnpm build`; `netlify.toml` sets the Node version.
