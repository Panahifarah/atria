import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../core/i18n.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import { requestDevelopmentAccess } from '../../plugins/permissions.ts';
import type { InstalledPlugin } from '../../plugins/registry.ts';
import type { PluginStatus } from '../../plugins/runtime.ts';
import {
  folderReader,
  parseDevelopmentUrl,
  readBundled,
  readPackage,
  urlReader,
  type PluginPackage,
  type PluginSource,
} from '../../plugins/sources.ts';
import { Section } from './fields.tsx';
import { PluginIcon } from './PluginItem.tsx';
import { PluginList } from './PluginList.tsx';
import { PluginReview } from './PluginReview.tsx';

export interface Candidate {
  pkg: PluginPackage;
  source: PluginSource;
}

interface Props {
  plugins: InstalledPlugin[];
  status: Record<string, PluginStatus>;
  onArrange: () => void;
  onRestoreFocus: () => void;
}

export function PluginsTab({ plugins, status, onArrange, onRestoreFocus }: Props) {
  const bundled = useBundledPlugins();
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [error, setError] = useState('');
  const wasReviewing = useRef(false);
  useLayoutEffect(() => {
    if (candidate) {
      wasReviewing.current = true;
    } else if (wasReviewing.current) {
      wasReviewing.current = false;
      onRestoreFocus();
    }
  }, [candidate, onRestoreFocus]);

  const review = async (source: PluginSource, read: () => Promise<PluginPackage>) => {
    setError('');
    try {
      const pkg = await read();
      if (
        source.type !== 'bundled' &&
        bundled.some(({ manifest }) => manifest.id === pkg.manifest.id)
      ) {
        throw new Error(t('plugins.idTaken', { id: pkg.manifest.id }));
      }
      setCandidate({ pkg, source });
    } catch (cause) {
      setError(
        cause instanceof TypeError
          ? t('plugins.developNoAnswer')
          : cause instanceof Error
            ? cause.message
            : String(cause),
      );
    }
  };

  if (candidate) {
    return (
      <PluginReview
        candidate={candidate}
        replaces={plugins.find(({ id }) => id === candidate.pkg.manifest.id)}
        onDone={() => setCandidate(null)}
      />
    );
  }

  const available = bundled.filter(
    ({ manifest }) => !plugins.some((plugin) => plugin.id === manifest.id),
  );

  return (
    <>
      <Section title={t('plugins.installed')}>
        {plugins.length ? (
          <>
            <button type="button" class="button arrange-button" onClick={onArrange}>
              {t('arrange')}
            </button>
            <PluginList
              plugins={plugins}
              status={status}
              onReview={({ source }, pkg) => setCandidate({ pkg, source })}
            />
          </>
        ) : (
          <p class="hint">{t('plugins.none')}</p>
        )}
      </Section>

      {available.length > 0 && (
        <Section title={t('plugins.included')}>
          <ul class="plugin-list">
            {available
              .map((pkg) => ({ pkg, ...localizeManifest(pkg.manifest) }))
              .map(({ pkg, id, name, description }) => (
                <li key={id} class="plugin">
                  <div class="plugin-summary">
                    <PluginIcon name={name} icon={pkg.icon} />
                    <div>
                      <strong>{name}</strong>
                      <p>{description}</p>
                    </div>
                    <button
                      type="button"
                      class="button"
                      aria-label={t('plugins.addNamed', { name })}
                      onClick={() => setCandidate({ pkg, source: { type: 'bundled' } })}
                    >
                      {t('plugins.add')}
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        </Section>
      )}

      {!globalThis.STORE_EDITION && (
        <Section title={t('plugins.addOwn')}>
          <FolderPicker
            onPick={(files) => review({ type: 'folder' }, () => readPackage(folderReader(files)))}
          />
          <DevelopmentForm
            onLoad={(url) =>
              review({ type: 'development', url }, () => readPackage(urlReader(url)))
            }
            onError={setError}
          />
          {error && (
            <p class="error" role="alert" dir="auto">
              {error}
            </p>
          )}
        </Section>
      )}
    </>
  );
}

function useBundledPlugins(): PluginPackage[] {
  const [packages, setPackages] = useState<PluginPackage[]>([]);
  useEffect(() => {
    readBundled().then(setPackages, (error: unknown) => console.error(error));
  }, []);
  return packages;
}

function FolderPicker({ onPick }: { onPick: (files: File[]) => void }) {
  return (
    <label class="button">
      {t('plugins.addFolder')}
      <input
        type="file"
        // Standard in every browser but missing from Preact's types.
        {...{ webkitdirectory: true }}
        class="visually-hidden"
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          if (files.length) onPick(files);
        }}
      />
    </label>
  );
}

function DevelopmentForm(props: {
  onLoad: (url: string) => void;
  onError: (text: string) => void;
}) {
  const [address, setAddress] = useState('');
  return (
    <details class="disclosure">
      <summary>{t('plugins.develop')}</summary>
      <form
        class="inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const url = parseDevelopmentUrl(address);
          if (!url) return props.onError(t('plugins.developInvalid'));
          if (await requestDevelopmentAccess(url)) props.onLoad(url);
          else props.onError(t('plugins.developDeclined'));
        }}
      >
        <input
          type="text"
          dir="ltr"
          aria-label={t('plugins.developAddress')}
          placeholder="http://localhost:4321/"
          value={address}
          onInput={(event) => setAddress(event.currentTarget.value)}
        />
        <button type="submit" class="button">
          {t('plugins.developLoad')}
        </button>
      </form>
      <p class="hint">{t('plugins.developHint')}</p>
    </details>
  );
}
