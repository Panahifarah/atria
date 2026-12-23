import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { firstLetter, locale, t } from '../../core/i18n.ts';
import { sameJson } from '../../core/json.ts';
import { KEYS, onStorageChange, read } from '../../core/storage.ts';
import {
  PLACEMENTS,
  type PluginManifest,
  type SettingField,
  type SettingValues,
} from '../../plugin-api/types.ts';
import {
  isValidValue,
  localizeManifest,
  resolveConfig,
  sizeOf,
  TEXT_LIMIT,
} from '../../plugins/manifest.ts';
import {
  load,
  setBackgroundOpacity,
  setCompact,
  setConfigValue,
  setEnabled,
  setPlacement,
  setSize,
  uninstall,
  type InstalledPlugin,
} from '../../plugins/registry.ts';
import { readActivity, type HostSummary } from '../../plugins/activity.ts';
import { dataSize, formatSize, fullnessOf, STORAGE_LIMIT } from '../../core/usage.ts';
import { placementOf, surfaceOpacityOf, type PluginStatus } from '../../plugins/runtime.ts';
import type { PluginPackage } from '../../plugins/sources.ts';
import { NumberField, Select, Toggle } from './fields.tsx';

export function PluginIcon({ name, icon }: { name: string; icon: string | undefined }) {
  return (
    <span class="plugin-icon" aria-hidden="true">
      {icon ? <img src={icon} alt="" /> : firstLetter(name)}
    </span>
  );
}

export const versionOf = ({ version, author }: PluginManifest) =>
  author ? t('plugin.versionBy', { version, author }) : t('plugin.version', { version });

interface Props {
  plugin: InstalledPlugin;
  status: PluginStatus | undefined;
  onReview: (pkg: PluginPackage) => void;
  handle: ComponentChildren;
  style: CSSProperties | undefined;
  dragged: boolean;
  /** Opens the options when it appears, as when they were asked for from the widget. */
  opened?: boolean;
}

export function PluginItem({ plugin, status, onReview, handle, style, dragged, opened }: Props) {
  const { id, icon, enabled } = plugin;
  const options = useRef<HTMLDetailsElement>(null);
  // After the panel put the focus on its first tab.
  useEffect(() => {
    const details = options.current;
    if (!opened || !details) return;
    details.open = true;
    details.scrollIntoView({ block: 'nearest' });
    details.querySelector('summary')?.focus();
  }, []);
  const manifest = localizeManifest(plugin.manifest);
  const { name } = manifest;
  return (
    <li class="plugin" data-key={id} style={style} data-dragged={dragged ? '' : undefined}>
      <div class="plugin-summary">
        {handle}
        <PluginIcon name={manifest.name} icon={icon} />
        <div>
          <strong>{manifest.name}</strong>
          <p>{manifest.description}</p>
        </div>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          aria-label={t('plugin.turnOn', { name })}
          checked={enabled}
          onChange={(event) => void setEnabled(id, event.currentTarget.checked)}
        />
      </div>
      {status?.state === 'failed' && (
        <p class="error">{t('plugin.stopped', { name, reason: status.message })}</p>
      )}
      {status?.state === 'needs-approval' && (
        <div class="notice">
          <p>{t('plugin.needsApproval')}</p>
          <button
            type="button"
            class="button"
            onClick={() => void load(plugin).then(onReview, console.error)}
          >
            {t('plugin.review')}
          </button>
        </div>
      )}
      <details ref={options} class="disclosure">
        <summary aria-label={t('plugin.optionsNamed', { name })}>{t('plugin.options')}</summary>
        {manifest.widget && (
          <Select
            label={t('place')}
            value={placementOf(plugin)}
            options={(plugin.position ? (['free', ...PLACEMENTS] as const) : PLACEMENTS).map(
              (value) => ({ value, label: t(`place.${value}`) }),
            )}
            onChange={(place) => {
              if (place !== 'free') void setPlacement(id, place);
            }}
          />
        )}
        {manifest.widget?.sizes && (
          <Select
            label={t('plugin.size')}
            value={sizeOf(manifest, plugin.size)!.name}
            options={manifest.widget.sizes.map(({ name, label }) => ({ value: name, label }))}
            onChange={(size) => void setSize(id, size).catch(console.error)}
          />
        )}
        {manifest.widget && <BackgroundOpacityField id={id} value={plugin.backgroundOpacity} />}
        {manifest.widget?.compact && (
          <Toggle
            label={t('plugin.compact')}
            checked={Boolean(plugin.compact)}
            onChange={(compact) => void setCompact(id, compact).catch(console.error)}
          />
        )}
        <PluginConfig id={id} fields={manifest.settings} source={plugin.manifest} />
        {plugin.manifest.permissions.includes('network') && <SitesContacted id={id} />}
        <PluginStorage id={id} name={name} />
        <p class="hint">
          {versionOf(manifest)}
          {plugin.source.type === 'development' && (
            <small>{t('plugin.loadedFrom', { address: plugin.source.url })}</small>
          )}
        </p>
        <RemoveButton name={name} onRemove={() => void uninstall(id)} />
      </details>
    </li>
  );
}

/** Reads the active ground's default surface opacity so the slider starts where the theme is. */
function useDefaultSurfaceOpacity(): number {
  const read = () =>
    surfaceOpacityOf(
      getComputedStyle(document.documentElement).getPropertyValue('--ground-surface').trim(),
    ) ?? 55;
  const [opacity, setOpacity] = useState(read);
  useEffect(() => {
    setOpacity(read());
    const observer = new MutationObserver(() => setOpacity(read()));
    observer.observe(document.documentElement, {
      attributes: true,
      // Surfaces are more opaque on an image, see IMAGE_SURFACE in paint.ts.
      attributeFilter: ['data-ground', 'data-background'],
    });
    return () => observer.disconnect();
  }, []);
  return opacity;
}

function BackgroundOpacityField(props: { id: string; value: number | undefined }) {
  const { id, value } = props;
  const fallback = useDefaultSurfaceOpacity();
  return (
    <>
      <label class="field field-row">
        <span>
          {t('plugin.backgroundOpacity')}
          <small>{t('plugin.backgroundOpacityHint')}</small>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={value ?? fallback}
          onInput={(event) =>
            void setBackgroundOpacity(id, event.currentTarget.valueAsNumber).catch(console.error)
          }
        />
      </label>
      {value !== undefined && (
        <button
          type="button"
          class="text-button"
          onClick={() => void setBackgroundOpacity(id, undefined).catch(console.error)}
        >
          {t('plugin.backgroundOpacityReset')}
        </button>
      )}
    </>
  );
}

/** Asks once more in place, because removing also deletes what the plugin stored. */
function RemoveButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" class="text-button" onClick={() => setAsking(true)}>
        {t('plugin.remove', { name })}
      </button>
    );
  }
  return (
    <div class="actions">
      <button type="button" class="button button-danger" onClick={onRemove}>
        {t('plugin.removeConfirm')}
      </button>
      <button type="button" class="text-button" onClick={() => setAsking(false)}>
        {t('plugin.keep')}
      </button>
    </div>
  );
}

/** How much of its storage the plugin uses, measured as the limit is. */
function PluginStorage({ id, name }: { id: string; name: string }) {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void read(KEYS.pluginData(id)).then(
      (stored) => alive && setSize(dataSize(stored)),
      (error: unknown) => console.error(error),
    );
    const stop = onStorageChange((key, { newValue }) => {
      if (key === KEYS.pluginData(id)) setSize(dataSize(newValue));
    });
    return () => {
      alive = false;
      stop();
    };
  }, [id]);
  if (size === null) return null;
  const fullness = fullnessOf(size);
  return (
    <div class="plugin-storage" data-fullness={fullness}>
      <p class="hint">
        {t('plugin.storage', { used: formatSize(size), limit: formatSize(STORAGE_LIMIT) })}
      </p>
      {fullness !== 'fine' && (
        <p class={fullness === 'full' ? 'error' : 'hint'}>
          {t(fullness === 'full' ? 'plugin.storageFull' : 'plugin.storageNearly', { name })}
        </p>
      )}
    </div>
  );
}

/** Which sites the plugin's requests went to lately, as the broker recorded them. */
function SitesContacted({ id }: { id: string }) {
  const [sites, setSites] = useState<HostSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    const show = () =>
      void readActivity(id).then(
        (summary) => alive && setSites(summary),
        (error: unknown) => console.error(error),
      );
    show();
    const stop = onStorageChange((key) => {
      if (key === KEYS.pluginNetwork(id)) show();
    });
    return () => {
      alive = false;
      stop();
    };
  }, [id]);
  if (!sites) return null;
  const { language } = locale();
  const number = new Intl.NumberFormat(language);
  const time = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <section class="sites" aria-labelledby={`sites-${id}`}>
      <h4 id={`sites-${id}`}>{t('plugin.sites')}</h4>
      {sites.length === 0 ? (
        <p class="hint">{t('plugin.sitesNone')}</p>
      ) : (
        <ul>
          {sites.map(({ host, sent, refused, last }) => (
            <li key={host}>
              <bdi>{host}</bdi>
              <small>
                {[
                  sent > 0 && t('plugin.sitesSent', { count: number.format(sent) }),
                  refused > 0 && t('plugin.sitesRefused', { count: number.format(refused) }),
                  t('plugin.sitesLast', { time: time.format(last) }),
                ]
                  .filter(Boolean)
                  .join(' ')}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PluginConfig(props: { id: string; fields: SettingField[]; source: PluginManifest }) {
  const { id, fields, source } = props;
  const [values, setValues] = useState<SettingValues | null>(null);
  const pending = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const show = (stored: unknown) =>
      setValues((current) => {
        const next = resolveConfig(source.settings, stored);
        return sameJson(current, next) ? current : next;
      });
    void read(KEYS.pluginConfig(id)).then(
      (stored) => {
        if (alive.current && pending.current === 0) show(stored);
      },
      (error: unknown) => console.error(error),
    );
    const stop = onStorageChange((key, { newValue }) => {
      if (key !== KEYS.pluginConfig(id) || pending.current) return;
      show(newValue);
    });
    return () => {
      alive.current = false;
      stop();
    };
  }, [id, source]);
  if (!values) return null;

  return fields.map((field) => {
    const value = values[field.key]!;
    const change = (next: string | number | boolean) => {
      if (!isValidValue(field, next)) return;
      setValues((current) => (current ? { ...current, [field.key]: next } : current));
      pending.current += 1;
      void setConfigValue(id, field.key, next)
        .catch((error: unknown) => console.error(error))
        .finally(() => {
          pending.current -= 1;
          if (pending.current !== 0 || !alive.current) return;
          // Reconcile after in-flight writes, including changes another tab made meanwhile.
          void read(KEYS.pluginConfig(id)).then(
            (stored) => {
              if (alive.current && pending.current === 0) {
                setValues((current) => {
                  const resolved = resolveConfig(source.settings, stored);
                  return sameJson(current, resolved) ? current : resolved;
                });
              }
            },
            (error: unknown) => console.error(error),
          );
        });
    };
    switch (field.type) {
      case 'boolean':
        return (
          <Toggle
            key={field.key}
            label={field.label}
            hint={field.description}
            checked={value as boolean}
            onChange={change}
          />
        );
      case 'select':
        return (
          <Select
            key={field.key}
            label={field.label}
            value={value as string}
            options={field.options}
            onChange={change}
          />
        );
      case 'number':
        return (
          <NumberField
            key={field.key}
            label={field.label}
            hint={field.description}
            value={value as number}
            min={field.min}
            max={field.max}
            onChange={change}
          />
        );
      case 'text':
        return (
          <label key={field.key} class="field field-row">
            <span>
              {field.label}
              {field.description && <small>{field.description}</small>}
            </span>
            <input
              type="text"
              maxLength={TEXT_LIMIT}
              value={value as string}
              onChange={({ currentTarget }) => change(currentTarget.value)}
            />
          </label>
        );
    }
  });
}
