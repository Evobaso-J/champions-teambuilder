export const SCREENS = ['team', 'threats', 'winrate', 'types', 'roles', 'speed'] as const
export type Screen = typeof SCREENS[number]
/** The five analyses: every screen but the home. */
export const ANALYSES = ['threats', 'winrate', 'types', 'roles', 'speed'] as const satisfies readonly Screen[]
export type Analysis = typeof ANALYSES[number]

/** Puts keyboard and screen-reader focus on the first heading on show inside `root`. */
export function focusHeading(root: Element) {
  const heading = [...root.querySelectorAll<HTMLElement>('h2')].find(h => h.getClientRects().length)
  if (!heading) return
  heading.tabIndex = -1
  heading.focus({ preventScroll: true })
}

/** Gives focus to the view's heading when it sits on nothing: the control that had it went away. */
export function refocus() {
  const focused = document.activeElement
  if (!focused || focused === document.body || !focused.getClientRects().length) focusHeading(document.querySelector('main')!)
}

/** After a sheet has closed: its trigger may be gone with what was edited. Waits for the dialog to hand focus back first. */
export const refocusLater = () => setTimeout(refocus, 50)

/** Where on the home the reader left from: the scroll and the control, to hand both back. */
let left: { scroll: number, control: Element | null } | undefined

/** The screen on show. It is state, not a route: the demo build runs from any folder, where paths do not resolve. */
export function useScreen() {
  const screen = useState<Screen>('screen', () => SCREENS.find(s => s === location.hash.slice(1)) ?? 'team')
  /** The kind of the problem an analysis was opened from, if any: its action stays at hand there. */
  const from = useState('screen-from', () => '')

  /** Shows a screen from its top. Back on the home, the page is where it was left. */
  async function go(to: Screen, problem = '') {
    if (screen.value === 'team' && to !== 'team') left = { scroll: window.scrollY, control: document.activeElement }
    const back = to === 'team' ? left : undefined
    if (to === 'team') left = undefined
    screen.value = to
    from.value = problem
    try {
      // replaceState and not location.hash: a hash change would wake Nuxt's router, which rewrites the address.
      history.replaceState(history.state, '', `#${to}`)
    }
    catch { /* a sandboxed page may refuse: a reload then opens the team */ }
    await nextTick()
    window.scrollTo(0, back?.scroll ?? 0)
    // The control that opened the analysis takes focus back. Else a control that went away with its screen
    // would drop focus on the page: the new view's heading takes it. The row of analyses stays, so its buttons keep theirs.
    const control = back?.control
    if (control instanceof HTMLElement && control.getClientRects().length) control.focus({ preventScroll: true })
    else refocus()
  }

  return { screen, from, go }
}
