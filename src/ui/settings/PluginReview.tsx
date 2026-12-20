import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../core/i18n.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import { describePermissions, requestBrowserPermissions } from '../../plugins/permissions.ts';
import { install, type InstalledPlugin } from '../../plugins/registry.ts';
import { PluginIcon, versionOf } from './PluginItem.tsx';
import type { Candidate } from './PluginsTab.tsx';

interface Props {
  candidate: Candidate;
  replaces: InstalledPlugin | undefined;
  onDone: () => void;
}

/** The only path to installing a plugin: says what it can do before it can do it. */
export function PluginReview({ candidate, replaces, onDone }: Props) {
  const { pkg, source } = candidate;
  const { manifest } = pkg;
  const { name, description } = localizeManifest(manifest);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), []);
  const permissions = describePermissions(manifest);

  const add = async () => {
    try {
      if (!(await requestBrowserPermissions(manifest))) {
        setError(t('review.declined', { name }));
        return;
      }
      await install(pkg, source);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <section class="section review">
      <div class="plugin-summary">
        <PluginIcon name={name} icon={pkg.icon} />
        <div>
          <h3 ref={heading} tabIndex={-1}>
            {name}
          </h3>
          <p>{versionOf(manifest)}</p>
        </div>
      </div>
      {description && <p>{description}</p>}
      {permissions.length ? (
        <>
          <p>{t('review.access')}</p>
          <ul class="permissions">
            {permissions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>{t('review.noAccess')}</p>
      )}
      {source.type !== 'bundled' && <p class="hint">{t('review.unchecked')}</p>}
      {replaces && (
        <p class="hint">{t('review.replaces', { version: replaces.manifest.version })}</p>
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <div class="actions">
        <button type="button" class="button button-primary" onClick={add}>
          {t(replaces ? 'review.replace' : 'review.add')}
        </button>
        <button type="button" class="text-button" onClick={onDone}>
          {t('cancel')}
        </button>
      </div>
    </section>
  );
}
