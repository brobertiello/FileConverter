import { motion, type MotionStyle } from 'motion/react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { PropertyGlyph, type GlyphName } from './icons';
import { placeBelow, type Placement } from './usePopover';

export interface SelectOption {
  value: string;
  label: string;
  /** Muted text after the label ("stream copy", "plays everywhere"). */
  hint?: string;
  /** A colour dot before the label: a Tailwind background class. */
  dot?: string;
  /** A small swatch before the label: any CSS background (a gradient for a colour map). */
  swatch?: string;
  /** A glyph before the label, in its own colour. */
  icon?: GlyphName;
  /** A small tag after the label ("experimental", "default"). */
  badge?: string;
  /** Border and text colour classes for the badge. */
  badgeClass?: string;
  disabled?: boolean;
}

export interface SelectGroup {
  label?: string;
  icon?: GlyphName;
  options: readonly SelectOption[];
  /** Shown but not usable: the tab gets a flask and its options are disabled. */
  locked?: boolean;
  /** A line under the options, saying what would unlock them. */
  note?: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  /** Flat choices, or `groups` for headed sections or tabs. */
  options?: readonly SelectOption[];
  groups?: readonly SelectGroup[];
  /** Groups as headed sections one under the other, or as tabs with one group showing at a time. */
  layout?: 'stacked' | 'tabs';
  /** Accessible name of the field and of its list. */
  label: string;
  id?: string;
  testId?: string;
  className?: string;
  /** `sm` is the compact field of a table row. */
  size?: 'sm' | 'md';
  disabled?: boolean;
  /** Shown when nothing matches `value`. */
  placeholder?: string;
  /** Muted text at the start of the field ("To"). */
  prefix?: string;
  /** Show the chosen option's hint in the field as well as in the list. */
  triggerHint?: boolean;
  /** Width of the list in pixels; never narrower than the field. */
  menuWidth?: number;
  /** Swallow clicks and keys so a row underneath does not react to them. */
  isolate?: boolean;
}

const ROW_HEIGHT = { sm: 30, md: 34 } as const;
const GROUP_HEIGHT = 28;
const TABS_HEIGHT = 38;
const NOTE_HEIGHT = 44;
const MENU_MAX = 320;
const TYPE_AHEAD_MS = 700;

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** Whether an element's middle has scrolled past the edge of the viewport or of any ancestor that clips. */
function clippedOut(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  const middle = rect.top + rect.height / 2;
  let top = 0;
  let bottom = window.innerHeight;
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') {
      const box = node.getBoundingClientRect();
      top = Math.max(top, box.top);
      bottom = Math.min(bottom, box.bottom);
    }
  }
  return middle < top || middle > bottom;
}

function Marker({
  option,
  dotClass = 'size-1.5',
}: {
  option: SelectOption | undefined;
  dotClass?: string;
}) {
  if (!option) return null;
  if (option.icon) return <PropertyGlyph icon={option.icon} className="size-3.5 shrink-0" toned />;
  if (option.swatch) {
    return (
      <span
        className="h-3 w-5 shrink-0 rounded-sm ring-1 ring-white/15"
        style={{ background: option.swatch }}
        aria-hidden="true"
      />
    );
  }
  if (option.dot) {
    return (
      <span className={`shrink-0 rounded-full ${dotClass} ${option.dot}`} aria-hidden="true" />
    );
  }
  return null;
}

/**
 * The site's own dropdown: a button that opens a list, in the page's colours, with groups,
 * hints, colour dots and badges the native control cannot show. Groups can stack as headed
 * sections or sit behind tabs, one group showing at a time; a locked tab shows its options
 * disabled with a line saying what unlocks them. Keyboard: arrows move (left and right switch
 * tabs), Home and End jump, letters find, Enter picks, Escape closes. The list is portalled
 * into the nearest <dialog> (or the body) with fixed positioning, so neither a row's clipping
 * nor a sheet's top layer can hide it; it follows its field when a panel scrolls and closes
 * on a press or a resize elsewhere. For tests the button carries `data-value`, the menu is
 * `<testId>-menu` (with `data-tab`), each tab `<testId>-tab` with `data-values`, each row
 * `data-value`.
 */
export function Select({
  value,
  onChange,
  options,
  groups,
  layout = 'stacked',
  label,
  id,
  testId,
  className = '',
  size = 'md',
  disabled = false,
  placeholder = 'Choose…',
  prefix,
  triggerHint = false,
  menuWidth,
  isolate = false,
}: SelectProps) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>({ width: 0 });
  const [host, setHost] = useState<Element | null>(null);
  const [active, setActive] = useState(-1);
  const [tab, setTab] = useState(0);
  const typed = useRef({ text: '', at: 0 });
  /** The list's size as decided when it opened, for repositioning on scroll. */
  const extent = useRef({ width: 0, height: 0 });

  const sections = useMemo<readonly SelectGroup[]>(
    () => groups ?? [{ options: options ?? [] }],
    [groups, options]
  );
  const tabbed = layout === 'tabs' && sections.length > 1;
  const flat = useMemo(() => sections.flatMap((group) => group.options), [sections]);
  // Where each group starts in `flat`, so a row knows its index without counting in render.
  const starts = useMemo(
    () =>
      sections.map((_, i) =>
        sections.slice(0, i).reduce((sum, group) => sum + group.options.length, 0)
      ),
    [sections]
  );
  const enabled = useMemo(
    () => flat.flatMap((option, index) => (option.disabled ? [] : [index])),
    [flat]
  );
  const selectedIndex = flat.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? flat[selectedIndex] : undefined;
  const tabOf = (index: number) => {
    let t = 0;
    for (let i = 0; i < starts.length; i++) if (starts[i]! <= index) t = i;
    return t;
  };
  /** The enabled rows the keyboard can reach: one tab's when tabbed, otherwise all of them. */
  const reachable = (t: number) =>
    tabbed
      ? enabled.filter((i) => i >= starts[t]! && i < starts[t]! + sections[t]!.options.length)
      : enabled;
  const navigable = reachable(tab);
  const shown = tabbed ? [sections[tab]!] : sections;
  const current = tabbed ? sections[tab] : undefined;

  const openMenu = () => {
    const element = trigger.current;
    if (!element || disabled) return;
    const rect = element.getBoundingClientRect();
    const width = Math.max(rect.width, menuWidth ?? 0);
    const rows = tabbed ? Math.max(...sections.map((group) => group.options.length)) : flat.length;
    const chrome = tabbed
      ? TABS_HEIGHT + (sections.some((group) => group.note) ? NOTE_HEIGHT : 0)
      : sections.filter((group) => group.label).length * GROUP_HEIGHT;
    const height = Math.min(MENU_MAX, rows * ROW_HEIGHT[size] + chrome + 8);
    extent.current = { width, height };
    setPlacement(placeBelow(rect, width, height, 'start'));
    setHost(element.closest('dialog') ?? document.body);
    const startTab = selectedIndex >= 0 ? tabOf(selectedIndex) : 0;
    setTab(startTab);
    setActive(selectedIndex >= 0 ? selectedIndex : (reachable(startTab)[0] ?? -1));
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const commit = (index: number) => {
    const option = flat[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    close(true);
  };
  const switchTab = (t: number) => {
    if (t < 0 || t >= sections.length) return;
    setTab(t);
    const rows = reachable(t);
    setActive(selectedIndex >= 0 && tabOf(selectedIndex) === t ? selectedIndex : (rows[0] ?? -1));
  };
  const move = (delta: number) => {
    if (navigable.length === 0) return;
    const at = navigable.indexOf(active);
    const next =
      at < 0
        ? delta > 0
          ? 0
          : navigable.length - 1
        : Math.max(0, Math.min(navigable.length - 1, at + delta));
    setActive(navigable[next]!);
  };
  const typeAhead = (key: string, at: number) => {
    const text = (at - typed.current.at < TYPE_AHEAD_MS ? typed.current.text : '') + key;
    typed.current = { text, at };
    // The same letter again cycles through the options starting with it.
    const needle = /^(.)\1*$/.test(text) ? text[0]! : text;
    const from = navigable.indexOf(active);
    for (let i = needle.length === 1 ? 1 : 0; i <= navigable.length; i++) {
      const index = navigable[(from + i + navigable.length) % navigable.length]!;
      if (flat[index]!.label.toLowerCase().startsWith(needle)) {
        setActive(index);
        return;
      }
    }
  };

  // The list takes focus when it opens; the highlighted row stays in view as it moves.
  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open || active < 0) return;
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  // Going disabled while open (a conversion starting) closes the list.
  if (disabled && open) setOpen(false);
  // A press elsewhere or a resize closes it. A scroll elsewhere moves it along with its field
  // (the click that opens it also focuses the button, and that focus can scroll the panel a
  // frame later), and closes it once the field has scrolled out of sight.
  useEffect(() => {
    if (!open) return undefined;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (menu.current?.contains(target) === true || trigger.current?.contains(target) === true);
    const onPointer = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onScroll = (event: Event) => {
      if (inside(event.target)) return;
      const element = trigger.current;
      if (!element || clippedOut(element)) {
        setOpen(false);
        return;
      }
      const { width, height } = extent.current;
      setPlacement(placeBelow(element.getBoundingClientRect(), width, height, 'start'));
    };
    const onResize = () => setOpen(false);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const onTriggerKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (isolate) event.stopPropagation();
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) openMenu();
    }
  };
  const onListKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (isolate) event.stopPropagation();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        return;
      case 'ArrowRight':
      case 'ArrowLeft':
        if (!tabbed) return;
        event.preventDefault();
        switchTab(
          (tab + (event.key === 'ArrowRight' ? 1 : -1) + sections.length) % sections.length
        );
        return;
      case 'PageDown':
        event.preventDefault();
        move(5);
        return;
      case 'PageUp':
        event.preventDefault();
        move(-5);
        return;
      case 'Home':
        event.preventDefault();
        if (navigable.length) setActive(navigable[0]!);
        return;
      case 'End':
        event.preventDefault();
        if (navigable.length) setActive(navigable[navigable.length - 1]!);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        commit(active);
        return;
      case 'Escape':
        event.preventDefault();
        close(true);
        return;
      case 'Tab':
        // Focus goes back to the field, and from there wherever Tab would take it.
        close(true);
        return;
      default:
        if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          typeAhead(event.key.toLowerCase(), event.timeStamp);
        }
    }
  };

  const { width, ...offsets } = placement;
  const fromAbove = placement.top !== undefined;
  const menuStyle: MotionStyle = { width, maxHeight: MENU_MAX, ...offsets };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label}
        id={id}
        data-testid={testId}
        data-value={value}
        disabled={disabled}
        className={`select-trigger ${size === 'sm' ? 'select-trigger-sm' : ''} ${className}`}
        onClick={(event) => {
          if (isolate) event.stopPropagation();
          if (open) close(true);
          else openMenu();
        }}
        onKeyDown={onTriggerKey}
      >
        {prefix && <span className="shrink-0 text-xs font-normal text-slate-500">{prefix}</span>}
        <Marker option={selected} />
        <span className="min-w-0 flex-1 truncate">
          {selected ? (
            selected.label
          ) : (
            <span className="font-normal text-slate-500">{placeholder}</span>
          )}
          {triggerHint && selected?.hint && (
            <span className="font-normal text-slate-500"> · {selected.hint}</span>
          )}
        </span>
        <svg
          viewBox="0 0 16 16"
          className="size-4 shrink-0 text-slate-500"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {host &&
        open &&
        createPortal(
          <motion.div
            ref={menu}
            data-testid={testId ? `${testId}-menu` : undefined}
            data-tab={current?.label ?? ''}
            initial={{ opacity: 0, y: fromAbove ? -4 : 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.13, ease: 'easeOut' }}
            className="select-menu fixed z-50"
            style={menuStyle}
            onPointerDown={stop}
            onClick={stop}
          >
            {tabbed && (
              <div role="tablist" aria-label={`${label}, by kind`} className="select-tabs">
                {sections.map((group, g) => (
                  <button
                    key={group.label ?? g}
                    type="button"
                    role="tab"
                    tabIndex={-1}
                    aria-selected={g === tab}
                    aria-controls={listId}
                    data-testid={testId ? `${testId}-tab` : undefined}
                    data-group={group.label ?? ''}
                    data-locked={group.locked ? 'true' : 'false'}
                    data-values={group.options.map((option) => option.value).join(' ')}
                    className={`select-tab ${g === tab ? 'is-active' : ''} ${group.locked ? 'is-locked' : ''}`}
                    title={group.locked ? group.note : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => switchTab(g)}
                  >
                    {group.icon && <PropertyGlyph icon={group.icon} className="size-3.5" toned />}
                    <span>{group.label}</span>
                    {group.locked && (
                      <PropertyGlyph icon="flask" className="size-3 text-violet-300" />
                    )}
                  </button>
                ))}
              </div>
            )}
            <div
              ref={list}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-label={current?.label ? `${label}: ${current.label}` : label}
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              className="select-list"
              onKeyDown={onListKey}
            >
              {shown.map((group) => {
                const g = sections.indexOf(group);
                const groupId = `${listId}-g${g}`;
                const headed = !tabbed && Boolean(group.label);
                return (
                  <div
                    key={groupId}
                    role={headed ? 'group' : undefined}
                    aria-labelledby={headed ? groupId : undefined}
                  >
                    {headed && (
                      <div id={groupId} className="select-group">
                        {group.icon && (
                          <PropertyGlyph icon={group.icon} className="size-3.5" toned />
                        )}
                        {group.label}
                      </div>
                    )}
                    {group.options.map((option, j) => {
                      const at = starts[g]! + j;
                      const isSelected = option.value === value;
                      return (
                        <div
                          key={option.value}
                          id={`${listId}-${at}`}
                          role="option"
                          aria-selected={isSelected}
                          aria-disabled={option.disabled ? true : undefined}
                          data-value={option.value}
                          data-index={at}
                          className={`select-option ${at === active ? 'is-active' : ''} ${isSelected ? 'is-selected' : ''} ${option.disabled ? 'is-disabled' : ''}`}
                          onPointerMove={() => {
                            if (!option.disabled && at !== active) setActive(at);
                          }}
                          onClick={() => commit(at)}
                        >
                          <Marker option={option} dotClass="size-2" />
                          <span className="min-w-0 flex-1 truncate">
                            {option.label}
                            {option.hint && (
                              <span className="font-normal text-slate-500"> · {option.hint}</span>
                            )}
                          </span>
                          {option.badge && (
                            <span
                              className={`select-badge ${option.badgeClass ?? 'border-slate-600 text-slate-400'}`}
                            >
                              {option.badge}
                            </span>
                          )}
                          {isSelected && (
                            <svg
                              viewBox="0 0 16 16"
                              className="size-3.5 shrink-0 text-sky-300"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m3.5 8.5 3 3 6-7" />
                            </svg>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {current?.note && (
              <p className="select-note" data-testid={testId ? `${testId}-note` : undefined}>
                <PropertyGlyph icon="flask" className="size-3.5 shrink-0" toned />
                <span>{current.note}</span>
              </p>
            )}
          </motion.div>,
          host
        )}
    </>
  );
}
