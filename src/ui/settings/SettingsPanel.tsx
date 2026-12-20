import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../core/i18n.ts';
import type { Settings } from '../../core/settings.ts';
import type { InstalledPlugin } from '../../plugins/registry.ts';
import type { PluginStatus } from '../../plugins/runtime.ts';
import type { ChangeSettings } from '../hooks.ts';
import { CloseIcon } from '../icons.tsx';
import { AppearanceTab } from './AppearanceTab.tsx';
import { BackupTab } from './BackupTab.tsx';
import { PluginsTab } from './PluginsTab.tsx';
import { SearchTab } from './SearchTab.tsx';

const TABS = ['appearance', 'search', 'plugins', 'backup'] as const;

interface Props {
  settings: Settings;
  onChange: ChangeSettings;
  plugins: InstalledPlugin[];
  pluginStatus: Record<string, PluginStatus>;
  onClose: () => void;
}

/** A modal dialog without a backdrop, so every change is visible on the page behind it. */
export function SettingsPanel({ settings, onChange, plugins, pluginStatus, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('appearance');
  /** Whether the button of the current click went down beside the panel. */
  const pressedBeside = useRef(false);
  useLayoutEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      class="panel"
      aria-label={t('settings')}
      onClose={onClose}
      onPointerDown={(event) => (pressedBeside.current = isBeside(event))}
      onClick={(event) => {
        if (pressedBeside.current && isBeside(event)) dialog.current?.close();
      }}
    >
      <div class="panel-body">
        <header class="panel-header">
          <nav class="tabs" aria-label={t('settings.sections')}>
            {TABS.map((name) => (
              <button
                key={name}
                type="button"
                aria-current={name === tab ? 'page' : undefined}
                onClick={() => setTab(name)}
              >
                {t(`tab.${name}`)}
              </button>
            ))}
          </nav>
          <button
            type="button"
            class="icon-button"
            aria-label={t('settings.close')}
            onClick={() => dialog.current?.close()}
          >
            <CloseIcon />
          </button>
        </header>
        {tab === 'appearance' && <AppearanceTab settings={settings} onChange={onChange} />}
        {tab === 'search' && <SearchTab search={settings.search} onChange={onChange} />}
        {tab === 'plugins' && <PluginsTab plugins={plugins} status={pluginStatus} />}
        {tab === 'backup' && <BackupTab />}
      </div>
    </dialog>
  );
}

/**
 * True for a pointer on the page beside the panel, where the invisible backdrop is. The dialog is
 * also the target of a click on the empty end of a short section, and of a click that began in a
 * field and ended beside the panel, as when selecting text. Neither of those closes it.
 */
function isBeside({ target, currentTarget, clientX, clientY }: MouseEvent): boolean {
  if (target !== currentTarget || !(currentTarget instanceof HTMLElement)) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}
