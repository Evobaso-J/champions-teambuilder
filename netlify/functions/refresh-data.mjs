// Runs once a day on Netlify and asks for a new build of the site. The build command fetches
// fresh data from Pikalytics (see netlify.toml), so the site's meta is never more than a day old.
// Needs the BUILD_HOOK_URL variable: a build hook created in the site's Netlify settings.
export default async () => {
  const hook = process.env.BUILD_HOOK_URL
  if (!hook) return new Response('BUILD_HOOK_URL is not set', { status: 500 })
  const res = await fetch(hook, { method: 'POST' })
  return new Response(res.ok ? 'build requested' : `build hook answered ${res.status}`, { status: res.ok ? 200 : 502 })
}

export const config = { schedule: '@daily' }
