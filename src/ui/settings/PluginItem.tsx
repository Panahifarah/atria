import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { firstLetter, t } from '../../core/i18n.ts';
import { sameJson } from '../../core/json.ts';
import { KEYS, onStorageChange, read } from '../../core/storage.ts';
import {
  PLACEMENTS,
  type PluginManifest,
  type SettingField,
  type SettingValues,
} from '../../plugin-api/types.ts';
import {
  clampToRange,
  isValidValue,
  localizeManifest,
  resolveConfig,
  TEXT_LIMIT,
} from '../../plugins/manifest.ts';
import {
  load,
  setConfigValue,
  setEnabled,
  setPlacement,
  uninstall,
  type InstalledPlugin,
} from '../../plugins/registry.ts';
import { placementOf, type PluginStatus } from '../../plugins/runtime.ts';
import type { PluginPackage } from '../../plugins/sources.ts';
import { Select, Toggle } from './fields.tsx';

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
}

export function PluginItem({ plugin, status, onReview, handle, style, dragged }: Props) {
  const { id, icon, enabled } = plugin;
  const manifest = localizeManifest(plugin.manifest);
  const { name } = manifest;
  return (
    <li class="plugin" style={style} data-dragged={dragged ? '' : undefined}>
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
      <details class="disclosure">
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
        <PluginConfig id={id} fields={manifest.settings} source={plugin.manifest} />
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
      case 'text':
        return (
          <label key={field.key} class="field field-row">
            <span>
              {field.label}
              {field.description && <small>{field.description}</small>}
            </span>
            <input
              {...(field.type === 'number'
                ? { type: 'number' as const, min: field.min, max: field.max }
                : { type: 'text' as const, maxLength: TEXT_LIMIT })}
              value={value as string | number}
              onChange={({ currentTarget }) => {
                if (field.type === 'text') return change(currentTarget.value);
                // A number out of range becomes the nearest allowed one, and an empty field gets
                // its last value back, so the field always shows what is saved.
                const entered = currentTarget.valueAsNumber;
                const next = Number.isNaN(entered)
                  ? (value as number)
                  : clampToRange(field, entered);
                currentTarget.value = String(next);
                change(next);
              }}
            />
          </label>
        );
    }
  });
}
