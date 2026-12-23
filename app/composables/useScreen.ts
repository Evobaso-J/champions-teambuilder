export const SCREENS = ['team', 'threats', 'winrate', 'types', 'roles', 'speed'] as const
export type Screen = typeof SCREENS[number]

/** Puts keyboard and screen-reader focus on the first heading on show inside `root`. */
export function focusHeading(root: Element) {
  const heading = [...root.querySelectorAll<HTMLElement>('h2')].find(h => h.getClientRects().length)
  if (!heading) return
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
}

/** The screen on show. It is state, not a route: the demo build runs from any folder, where paths do not resolve. */
export function useScreen() {
  const screen = useState<Screen>('screen', () => SCREENS.find(s => s === location.hash.slice(1)) ?? 'team')

  /** Shows a screen from its top, or from the element with the id `anchor`. */
  async function go(to: Screen, anchor?: string) {
    screen.value = to
    try {
      // replaceState and not location.hash: a hash change would wake Nuxt's router, which rewrites the address.
      history.replaceState(history.state, '', `#${to}`)
    }
    catch { /* a sandboxed page may refuse: a reload then opens the team */ }
    await nextTick()
    const target = anchor && document.getElementById(anchor)
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
    // A control that went away with its screen would drop focus on the page: the new view's heading takes it.
    // The bottom bar stays on show, so its buttons keep theirs.
    const focused = document.activeElement
    if (!focused || focused === document.body || !focused.getClientRects().length) focusHeading(target || document.querySelector('main')!)
  }

  return { screen, go }
}
