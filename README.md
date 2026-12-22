# Champions Team Builder

Checks a Pokémon Champions doubles team against the current meta: damage matchups against the
most used Pokémon, type weaknesses, team roles, speed order, and suggested changes from Claude.

Built on Nuxt 4, Nuxt UI 4 and Tailwind 4. Analysis runs in the browser with `@smogon/calc`.

## Commands

```bash
pnpm dev        # dev server
pnpm test run   # tests
pnpm meta       # refresh shared/meta.json and shared/teams.json from public Pokémon Showdown replays
pnpm baseline   # replay the common teams against each other, into shared/baseline.json (minutes)
pnpm learnsets  # refresh shared/learnsets.json: legal moves and abilities per Pokémon
pnpm sprites    # refresh public/sprites.webp from Pokémon Showdown (needs Python with Pillow)
pnpm demo       # static build that runs from any folder, in .output/public
```

`pnpm meta` needs network access to `replay.pokemonshowdown.com`, `pnpm sprites` to
`play.pokemonshowdown.com`. Behind an HTTPS proxy, run it
with `NODE_USE_ENV_PROXY=1`.

## Data

- `shared/meta.json` holds usage and the most common item, ability, nature and moves of the top
  40 Pokémon. Usage comes from team preview. Sets come from best-of-three games, the only ones
  where team sheets are public. Stat points are never public, so matchups assume the worst case.
- `vendor/smogon-calc-*.tgz` is `@smogon/calc` built from the damage-calc repository at the commit
  in its file name. The npm release (0.12.0) lacks part of the Champions roster. Replace it with
  the npm package once a newer release ships.

## Simulated win rate

`shared/sim.ts` plays full games with the Pokémon Showdown simulator (`@pkmn/sim` with the
Champions mod) between the user's team and the 20 most common teams in `shared/teams.json`.
Games run in the browser; the simulator is a separate chunk loaded on first use.

- Both sides use the same bot: it attacks where it deals the most damage and knows Fake Out,
  Protect, Trick Room and Tailwind. It never switches by choice and ignores other status moves,
  so teams built on support moves or pivoting score lower than they should.
- Team sheets hide stat points, so `scripts/meta.mjs` gives every common team a textbook spread.
- `shared/baseline.json` holds each common team's win rate against the others with this bot, and
  `agreement`: the rank correlation between those rates and the teams' real results in replays.
  Read a win rate with that number in mind.
- Run `pnpm baseline` after `pnpm meta` or after any change to the bot.

## AI advice

`POST /api/advice` builds the prompt on the server and calls Claude. Set two variables on the host:

- `NUXT_ANTHROPIC_API_KEY`: an Anthropic API key
- `NUXT_APP_KEY`: a password of your choice, typed once in the app

Without them the endpoint answers 503 and the rest of the app works.

## Deploy

Netlify builds with `pnpm build`; `netlify.toml` sets the Node version.
