import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import type { ContextMenuProps, ContextMenuItem, ContextMenuSection } from './types';
import { getGlobalSection } from './globalMenuItems';
import { titlebarBottom } from '../../platform';

const MENU_PADDING = 6;       // distance from viewport edges
const ANCHOR_GAP = 6;         // distance between anchor and menu
const MIN_AUTO_HEIGHT = 160;  // floor for 'auto' max-height — keeps menus usable on tiny viewports
const SHEET_DISMISS_SLOP = 12; // px a held finger may drift before an open sheet dismisses

interface NavEntry {
  /** Title shown in the back-button header */
  label: string;
  items: ContextMenuItem[];
}

const slideVariants: Variants = {
  initial: (dir: number) => ({ opacity: 0, x: dir > 0 ? 28 : -28 }),
  animate: { opacity: 1, x: 0 },
  exit:    (dir: number) => ({ opacity: 0, x: dir > 0 ? -28 : 28 }),
};

const slideTransition = { duration: 0.18, ease: [0.4, 0, 0.2, 1] as const };

export function ContextMenu({
  sections,
  position,
  anchor,
  maxHeight = 'auto',
  includeGlobalSection,
  onClose,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Opened by a finger: render as a bottom action sheet instead of a popover
  // at the press point, where it would sit under the finger that opened it.
  const sheet = !!position?.touch;

  // Popovers (anchor mode) are discrete pickers — global items just add noise.
  // Right-click menus (position mode) get the global section by default so
  // every right-click in the app surfaces Reload UI / Browser menu hint.
  const shouldIncludeGlobal = includeGlobalSection ?? !anchor;
  const resolvedSections = useMemo(
    () => (shouldIncludeGlobal ? [...sections, getGlobalSection(sheet)] : sections),
    [sections, shouldIncludeGlobal, sheet],
  );

  // Navigation stack — empty = root view; each entry = nested submenu
  const [stack, setStack] = useState<NavEntry[]>([]);
  // Slide direction: 1 = entering forward (deeper), -1 = going back
  const [direction, setDirection] = useState(1);

  const navigateTo = (item: ContextMenuItem) => {
    if (!item.items?.length) return;
    setDirection(1);
    setStack((s) => [...s, { label: item.label, items: item.items! }]);
  };
  const goBack = () => {
    setDirection(-1);
    setStack((s) => s.slice(0, -1));
  };

  const current = stack[stack.length - 1];
  const isRoot = !current;

  // Position + size clamp. Runs whenever position/anchor changes or stack
  // depth changes (nested view may have different intrinsic height).
  // The sheet is laid out entirely by CSS (pinned to the bottom edge).
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || sheet) return;

    // Topmost the menu may sit. Under the window-controls overlay the top band
    // is the title bar: the OS buttons paint over it and a click there drags
    // the window. titlebarBottom() is 0 everywhere else, so this is plain
    // MENU_PADDING. Every vertical decision below uses it, so neither the
    // flip nor the bottom clamp can land the menu in the band.
    const minY = titlebarBottom() + MENU_PADDING;
    const maxBottom = window.innerHeight - MENU_PADDING;

    let x = 0;
    let y = 0;
    if (position) {
      x = position.x;
      y = position.y;
    } else if (anchor) {
      x = anchor.rect.left;
      y = anchor.rect.bottom + ANCHOR_GAP;
    }
    y = Math.max(y, minY);

    // Apply maxHeight to the scrollable body so the chrome (back button) is
    // never clipped. 'auto' = whatever vertical room remains below the menu.
    const body = el.querySelector<HTMLElement>('.ctx-menu-body');
    if (body) {
      if (maxHeight === 'auto') {
        const available = maxBottom - y;
        body.style.maxHeight = `${Math.max(MIN_AUTO_HEIGHT, available)}px`;
      } else {
        body.style.maxHeight = `${maxHeight}px`;
      }
    }

    // Now measure post-layout and clamp the menu inside the viewport.
    const rect = el.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - MENU_PADDING) {
      x = window.innerWidth - rect.width - MENU_PADDING;
    }
    if (y + rect.height > maxBottom) {
      // For anchored popovers, prefer flipping above the anchor.
      const flipped = anchor ? anchor.rect.top - rect.height - ANCHOR_GAP : -Infinity;
      y = flipped >= minY ? flipped : Math.max(minY, maxBottom - rect.height);
    }
    // Still taller than the room between minY and the bottom edge (a short
    // window, or the MIN_AUTO_HEIGHT floor): shrink the scrollable body
    // rather than let the menu run off-screen.
    if (body && y + rect.height > maxBottom) {
      const overflow = y + rect.height - maxBottom;
      body.style.maxHeight = `${Math.max(0, body.getBoundingClientRect().height - overflow)}px`;
    }
    if (x < MENU_PADDING) x = MENU_PADDING;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }, [position, anchor, maxHeight, stack.length, sheet]);

  // Close on outside click / Escape / outside-scroll / blur. Scrolls inside
  // the menu must NOT close it (the body is scrollable when content overflows).
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = (e: Event) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t)) return;
      onClose();
    };
    const handleBlur = () => onClose();

    document.addEventListener('mousedown', handleClick, true);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('mousedown', handleClick, true);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, [onClose]);

  // Sheet mode: the finger that long-pressed is usually still down when the
  // sheet appears. If it then moves, the user is dragging the thing they
  // pressed (e.g. reordering a stage), not choosing from the menu, so the
  // menu gets out of the way. That's how iOS behaves too. A small slop
  // absorbs the jitter of a held finger.
  useEffect(() => {
    if (!sheet) return;
    let start: { x: number; y: number } | null = null;
    const handleMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || menuRef.current?.contains(e.target as Node)) return;
      start ??= { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > SHEET_DISMISS_SLOP) onClose();
    };
    document.addEventListener('pointermove', handleMove, { passive: true });
    return () => document.removeEventListener('pointermove', handleMove);
  }, [sheet, onClose]);

  return createPortal(
    <>
      {sheet && <div className="ctx-menu-backdrop" />}
      <div ref={menuRef} className={`ctx-menu${sheet ? ' ctx-menu--sheet' : ''}`}>
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div
            key={isRoot ? 'root' : `level-${stack.length}-${current!.label}`}
            custom={direction}
            variants={slideVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={slideTransition}
            className="ctx-menu-view"
          >
            {isRoot ? (
              <RootView sections={resolvedSections} onClose={onClose} onEnter={navigateTo} />
            ) : (
              <SubmenuView
                entry={current!}
                onBack={goBack}
                onClose={onClose}
                onEnter={navigateTo}
              />
            )}
          </motion.div>
        </AnimatePresence>
        {sheet && (
          <button type="button" className="ctx-menu-cancel" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </>,
    document.body,
  );
}

// ── Views ────────────────────────────────────────────────────────────

function RootView({
  sections,
  onClose,
  onEnter,
}: {
  sections: ContextMenuSection[];
  onClose: () => void;
  onEnter: (item: ContextMenuItem) => void;
}) {
  return (
    <div className="ctx-menu-body">
      {sections.map((section, si) => (
        <div key={si}>
          {si > 0 && <div className="ctx-menu-divider" />}
          {section.label && (
            <div className="ctx-menu-section-label">{section.label}</div>
          )}
          {section.items.map((item, ii) => (
            <MenuItem key={ii} item={item} onClose={onClose} onEnter={onEnter} />
          ))}
        </div>
      ))}
    </div>
  );
}

function SubmenuView({
  entry,
  onBack,
  onClose,
  onEnter,
}: {
  entry: NavEntry;
  onBack: () => void;
  onClose: () => void;
  onEnter: (item: ContextMenuItem) => void;
}) {
  return (
    <>
      <button type="button" className="ctx-menu-back" onClick={onBack}>
        <i className="ctx-menu-back-icon fa-solid fa-chevron-left" />
        <span className="ctx-menu-back-label">{entry.label}</span>
      </button>
      <div className="ctx-menu-divider" />
      <div className="ctx-menu-body">
        {entry.items.map((item, i) => (
          <MenuItem key={i} item={item} onClose={onClose} onEnter={onEnter} />
        ))}
      </div>
    </>
  );
}

// ── Menu item ────────────────────────────────────────────────────────

function MenuItem({
  item,
  onClose,
  onEnter,
}: {
  item: ContextMenuItem;
  onClose: () => void;
  onEnter: (item: ContextMenuItem) => void;
}) {
  const hasSubmenu = !!item.items?.length;

  const handleClick = () => {
    if (item.disabled) return;
    if (hasSubmenu) {
      onEnter(item);
    } else {
      item.onClick?.();
      onClose();
    }
  };

  // Use aria-disabled rather than the native `disabled` attribute so that
  // hover events still reach the element — Firefox in particular drops
  // mouse events on natively-disabled <button>s, which would suppress the
  // react-tooltip lookup for items that want to explain *why* they're
  // disabled. The --disabled modifier class carries the visual state.
  return (
    <button
      type="button"
      className={[
        'ctx-menu-item',
        item.disabled ? 'ctx-menu-item--disabled' : '',
        hasSubmenu ? 'ctx-menu-item--submenu' : '',
        item.description ? 'ctx-menu-item--detailed' : '',
      ].filter(Boolean).join(' ')}
      onClick={handleClick}
      aria-disabled={item.disabled || undefined}
      data-tooltip-id={item.tooltip ? 'tooltip' : undefined}
      data-tooltip-content={item.tooltip}
    >
      {item.icon ? (
        <i className={`ctx-menu-item-icon ${item.icon}`} />
      ) : (
        <span className="ctx-menu-item-icon" />
      )}
      <span className="ctx-menu-item-text">
        <span className="ctx-menu-item-label">
          {item.label}
          {item.badge && <span className="stage-beta-badge ctx-menu-item-badge">{item.badge}</span>}
        </span>
        {item.description && (
          <span className="ctx-menu-item-desc">{item.description}</span>
        )}
      </span>
      {hasSubmenu && <i className="ctx-menu-chevron fa-solid fa-chevron-right" />}
    </button>
  );
}
