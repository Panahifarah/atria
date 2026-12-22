import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../core/i18n.ts';
import { localizeManifest, sizeOf } from '../plugins/manifest.ts';
import { setCompact, setSize, uninstall, type InstalledPlugin } from '../plugins/registry.ts';

interface Props {
  plugin: InstalledPlugin;
  /** The widget's menu button, which the menu opens from and gives the focus back to. */
  button: HTMLElement;
  onOptions: () => void;
  /** Null where there is nothing to arrange, in a window with one column. */
  onMove: (() => void) | null;
  onClose: () => void;
}

const GAP = 6;
const EDGE = 8;

/**
 * The shorter way to a widget's options, to arranging it and to removing it. Part of the page,
 * not of the plugin's frame, so the plugin cannot open it or see it.
 */
export function WidgetMenu({ plugin, button, onOptions, onMove, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const manifest = localizeManifest(plugin.manifest);
  const { name } = manifest;
  const sizes = manifest.widget?.sizes;
  const current = sizeOf(manifest, plugin.size)?.name;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const element = menu.current!;
    // Manual, because a press inside a widget's frame never reaches this page to dismiss it.
    element.showPopover();
    button.ariaExpanded = 'true';
    const close = () => closeRef.current();
    const onPointerDown = ({ target }: PointerEvent) => {
      if (target instanceof Node && !element.contains(target) && !button.contains(target)) close();
    };
    const onFocusOut = ({ relatedTarget }: FocusEvent) => {
      // The button closes it itself, when it is pressed.
      if (
        relatedTarget instanceof Node &&
        !element.contains(relatedTarget) &&
        relatedTarget !== button
      ) {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    element.addEventListener('focusout', onFocusOut);
    // Focus going into a frame leaves this window.
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      element.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      button.ariaExpanded = 'false';
      if (element.matches(':popover-open')) element.hidePopover();
    };
  }, [button]);

  // Below the button and lined up with its end, or above it where there is no room below. Again
  // whenever the widget changes size, which moves the button along with its edge.
  useLayoutEffect(() => {
    const element = menu.current!;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      const left = Math.min(
        Math.max(anchor.right - width, EDGE),
        document.documentElement.clientWidth - width - EDGE,
      );
      const below = anchor.bottom + GAP;
      const top =
        below + height <= window.innerHeight - EDGE
          ? below
          : Math.max(anchor.top - GAP - height, EDGE);
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    if (button.parentElement) observer.observe(button.parentElement);
    return () => observer.disconnect();
  }, [button, asking]);

  // First the first item; after Keep, Remove again.
  const askedBefore = useRef(false);
  useEffect(() => {
    const target = asking
      ? '.button-danger'
      : askedBefore.current
        ? '[data-item=remove]'
        : 'button';
    askedBefore.current = asking;
    menu.current?.querySelector<HTMLElement>(target)?.focus();
  }, [asking]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      button.focus();
      return onClose();
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const items = [...menu.current!.querySelectorAll<HTMLElement>('button')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    items.at((index + step) % items.length)?.focus();
  };

  return (
    <div
      ref={menu}
      popover="manual"
      class="widget-menu"
      role="group"
      aria-label={name}
      onKeyDown={onKeyDown}
    >
      <strong>{name}</strong>
      {!asking && sizes && (
        <div class="widget-menu-sizes" role="group" aria-label={t('plugin.size')}>
          {sizes.map((size) => (
            <button
              key={size.name}
              type="button"
              aria-pressed={size.name === current}
              onClick={() => void setSize(plugin.id, size.name).catch(console.error)}
            >
              {size.label}
            </button>
          ))}
        </div>
      )}
      {asking ? (
        <>
          <button
            type="button"
            class="button button-danger"
            onClick={() => {
              onClose();
              void uninstall(plugin.id).catch(console.error);
            }}
          >
            {t('plugin.removeConfirm')}
          </button>
          <button type="button" class="widget-menu-item" onClick={() => setAsking(false)}>
            {t('plugin.keep')}
          </button>
        </>
      ) : (
        <>
          {manifest.widget?.compact && (
            <button
              type="button"
              class="widget-menu-item"
              onClick={() => void setCompact(plugin.id, !plugin.compact).catch(console.error)}
            >
              {t(plugin.compact ? 'widget.expand' : 'widget.compact')}
            </button>
          )}
          <button type="button" class="widget-menu-item" onClick={onOptions}>
            {t('plugin.options')}
          </button>
          {onMove && (
            <button type="button" class="widget-menu-item" onClick={onMove}>
              {t('widget.move')}
            </button>
          )}
          <button
            type="button"
            class="widget-menu-item"
            data-item="remove"
            onClick={() => setAsking(true)}
          >
            {t('widget.remove')}
          </button>
        </>
      )}
    </div>
  );
}
