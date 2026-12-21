/**
 * Window Controls Overlay (installed desktop PWA, Chromium).
 *
 * With `display_override: ["window-controls-overlay"]` the installed window has
 * no title bar and the OS paints min/max/close over the top of the page. The
 * layout itself is pure CSS (`_platform.scss`, keyed on the `display-mode`
 * media query and the `env(titlebar-area-*)` aliases in `_variables.scss`).
 * This module covers the two things CSS cannot express:
 *
 *  - WHICH side the buttons are on. Windows puts them top-right; macOS puts
 *    the traffic lights top-left, where our logo would otherwise sit under
 *    them. Read from the geometry, never from the platform string.
 *  - How tall the band is, in px, for JS-positioned popovers.
 */

const WCO_QUERY = '(display-mode: window-controls-overlay)';

interface TitlebarOverlay extends EventTarget {
  visible: boolean;
  getTitlebarAreaRect(): DOMRect;
}

function overlay(): TitlebarOverlay | undefined {
  return (navigator as Navigator & { windowControlsOverlay?: TitlebarOverlay })
    .windowControlsOverlay;
}

/**
 * Is the window currently drawn with the overlay?
 *
 * The media query reports what the window IS: false in a tab, false in a
 * plain standalone window, false once the user collapses the overlay with the
 * title-bar chevron, and false in fullscreen. `overlay().visible` agrees but
 * only exists in Chromium; the query is the one the CSS uses, so JS and CSS
 * can never disagree about the mode.
 */
export function isWindowControlsOverlay(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(WCO_QUERY).matches;
}

/**
 * Bottom edge of the title-bar band in CSS px, or 0 without the overlay.
 *
 * Floating UI that positions itself in JS (context menus) clamps to this, so
 * it can't open under the OS buttons or inside the drag region, where a click
 * moves the window instead of choosing the item. `getComputedStyle` returns
 * the raw `env()` token rather than a length, so the geometry is read here.
 */
export function titlebarBottom(): number {
  if (!isWindowControlsOverlay()) return 0;
  const rect = overlay()?.getTitlebarAreaRect();
  return rect ? rect.y + rect.height : 0;
}

/**
 * Publish `data-wco-controls="left" | "right"` on <html> while the overlay is
 * on, and remove it when it is off.
 *
 * The free strip starts at x > 0 only when the buttons are on the left
 * (macOS). Re-read whenever the display mode flips, which covers the user
 * toggling the overlay off and on. `geometrychange` is deliberately not used:
 * it fires every frame during a resize, and the side never changes mid-resize.
 */
export function trackWindowControlsSide(): void {
  const mq = window.matchMedia(WCO_QUERY);
  const root = document.documentElement;

  const apply = () => {
    const rect = mq.matches ? overlay()?.getTitlebarAreaRect() : undefined;
    if (rect) {
      root.dataset.wcoControls = rect.x > 0 ? 'left' : 'right';
    } else {
      delete root.dataset.wcoControls;
    }
  };

  apply();
  mq.addEventListener('change', apply);
}
