# Champions Team Builder

Checks a Pokémon Champions doubles team against the current meta: damage matchups against the
most used Pokémon, type weaknesses, team roles, speed order, and suggested changes from Claude.

Built on Nuxt 4, Nuxt UI 4 and Tailwind 4. Analysis runs in the browser with `@smogon/calc`.

## Commands

```bash
pnpm dev        # dev server
pnpm test run   # tests
pnpm meta       # refresh shared/meta.json from public Pokémon Showdown replays
pnpm demo       # static build that runs from any folder, in .output/public
```

`pnpm meta` needs network access to `replay.pokemonshowdown.com`. Behind an HTTPS proxy, run it
with `NODE_USE_ENV_PROXY=1`.

## Data

- `shared/meta.json` holds usage and the most common item, ability, nature and moves of the top
  40 Pokémon. Usage comes from team preview. Sets come from best-of-three games, the only ones
  where team sheets are public. Stat points are never public, so matchups assume the worst case.
- `vendor/smogon-calc-*.tgz` is `@smogon/calc` built from the damage-calc repository at the commit
  in its file name. The npm release (0.12.0) lacks part of the Champions roster. Replace it with
  the npm package once a newer release ships.

## AI advice

`POST /api/advice` builds the prompt on the server and calls Claude. Set two variables on the host:

- `NUXT_ANTHROPIC_API_KEY`: an Anthropic API key
- `NUXT_APP_KEY`: a password of your choice, typed once in the app

Without them the endpoint answers 503 and the rest of the app works.

## Deploy

Netlify builds with `pnpm build`; `netlify.toml` sets the Node version.
