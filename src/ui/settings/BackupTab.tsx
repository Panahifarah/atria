import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  BACKUP_LIMIT,
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  type Backup,
} from '../../backup.ts';
import { formatOf, listNames, locale, t } from '../../core/i18n.ts';
import type { Settings } from '../../core/settings.ts';
import { onStorageChange } from '../../core/storage.ts';
import { formatSize, fullnessOf, readUsage, type Usage } from '../../core/usage.ts';
import { collectDetails } from '../../diagnostics.ts';
import type { PluginManifest } from '../../plugin-api/types.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import type { InstalledPlugin } from '../../plugins/registry.ts';
import type { PluginStatus } from '../../plugins/runtime.ts';
import { readBundled } from '../../plugins/sources.ts';
import { Section } from './fields.tsx';

const nameOf = ({ manifest }: { manifest: PluginManifest }) => localizeManifest(manifest).name;

export function BackupTab(props: {
  settings: Settings;
  plugins: InstalledPlugin[];
  status: Record<string, PluginStatus>;
  onRestoreFocus: () => void;
}) {
  const { onRestoreFocus } = props;
  const [backup, setBackup] = useState<Backup | null>(null);
  const [restored, setRestored] = useState<Backup | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const wasReviewing = useRef(false);
  useLayoutEffect(() => {
    if (backup) {
      wasReviewing.current = true;
    } else if (wasReviewing.current) {
      wasReviewing.current = false;
      onRestoreFocus();
    }
  }, [backup, onRestoreFocus]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      await action();
    } catch (cause) {
      if (!(cause instanceof BackupError)) console.error(cause);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    const url = URL.createObjectURL(await createBackup());
    const link = document.createElement('a');
    link.href = url;
    link.download = `atria-backup-${new Date().toLocaleDateString('sv')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const open = async (file: File) => {
    setRestored(null);
    if (file.size > BACKUP_LIMIT) throw new BackupError(t('backup.tooLarge'));
    setBackup(parseBackup(await file.text(), await readBundled()));
  };

  const problem = error && (
    <p class="error" role="alert">
      {error}
    </p>
  );

  return (
    <>
      {backup ? (
        <BackupReview
          backup={backup}
          busy={busy}
          onRestore={() =>
            run(async () => {
              await restoreBackup(backup);
              setRestored(backup);
              setBackup(null);
            })
          }
          onCancel={() => {
            setError('');
            setBackup(null);
          }}
        >
          {problem}
        </BackupReview>
      ) : (
        <>
          <Section title={t('backup.save')}>
            <p>{t('backup.saveHint')}</p>
            <button type="button" class="button" disabled={busy} onClick={() => run(download)}>
              {t('backup.download')}
            </button>
          </Section>
          <StorageUsage />
          <Section title={t('backup.restore')}>
            <p>{t('backup.restoreHint')}</p>
            <label class="button">
              {t('backup.choose')}
              <input
                type="file"
                accept=".json,application/json"
                class="visually-hidden"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void run(() => open(file));
                }}
              />
            </label>
            {problem}
          </Section>
          <BugDetails
            settings={props.settings}
            plugins={props.plugins}
            status={props.status}
            onCopied={setCopied}
          />
        </>
      )}
      <div key="backup-status" role="status">
        {restored && <RestoreResult backup={restored} />}
        {copied && <p>{t('details.copied')}</p>}
      </div>
    </>
  );
}

/** What Atria stores, in four parts, and how close that is to what the browser allows. */
function StorageUsage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    let alive = true;
    const show = () =>
      void readUsage().then(
        (next) => alive && setUsage(next),
        (error: unknown) => console.error(error),
      );
    show();
    // Any change can be one of the parts, and a new image comes with new settings.
    const stop = onStorageChange(show);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  if (!usage) return null;
  const parts = [
    ['storage.settings', usage.settings],
    ['storage.image', usage.image],
    ['storage.code', usage.code],
    ['storage.data', usage.data],
    ['storage.total', usage.stored + usage.image],
  ] as const;
  return (
    <Section title={t('storage.title')}>
      <p>{t('storage.hint')}</p>
      <dl class="usage">
        {parts.map(([label, size]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{formatSize(size)}</dd>
          </div>
        ))}
      </dl>
      {usage.quota && (
        <p class="hint">
          {t('storage.quota', { used: formatSize(usage.stored), quota: formatSize(usage.quota) })}
        </p>
      )}
      {usage.quota && fullnessOf(usage.stored, usage.quota) !== 'fine' && (
        <p class="error">{t('storage.nearlyFull')}</p>
      )}
    </Section>
  );
}

/** The state of Atria to paste into a bug report, shown in full before it is copied. */
function BugDetails(props: {
  settings: Settings;
  plugins: InstalledPlugin[];
  status: Record<string, PluginStatus>;
  /** Told in the tab's one status region, which screen readers already follow. */
  onCopied: (copied: boolean) => void;
}) {
  const { onCopied } = props;
  const [details, setDetails] = useState<string | null>(null);
  const shown = useRef<HTMLTextAreaElement>(null);
  const show = () =>
    void collectDetails(props.settings, props.plugins, props.status).then((text) => {
      onCopied(false);
      setDetails(text);
    }, console.error);
  // Shown once asked for, then kept up to date, so what is copied is what the page has now.
  useEffect(() => {
    if (details !== null) show();
  }, [props.settings, props.plugins, props.status]);
  useLayoutEffect(() => {
    // The button that showed them is gone, so the focus goes on to what it showed.
    if (details !== null) shown.current?.focus();
  }, [details === null]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details ?? '');
      onCopied(true);
    } catch (error) {
      // Without the clipboard, the text is selected for the user to copy.
      console.error(error);
      shown.current?.select();
    }
  };
  return (
    <Section title={t('details.title')}>
      <p>{t('details.hint')}</p>
      {details === null ? (
        <button type="button" class="button" onClick={show}>
          {t('details.show')}
        </button>
      ) : (
        <>
          <textarea
            ref={shown}
            class="details"
            readOnly
            rows={10}
            dir="ltr"
            spellcheck={false}
            aria-label={t('details.title')}
            value={details}
          />
          <button type="button" class="button" onClick={() => void copy()}>
            {t('details.copy')}
          </button>
        </>
      )}
    </Section>
  );
}

function BackupReview(props: {
  backup: Backup;
  busy: boolean;
  onRestore: () => void;
  onCancel: () => void;
  children: ComponentChildren;
}) {
  const { backup, busy } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), []);
  const names = backup.plugins.map(nameOf);
  const unchecked = backup.plugins.filter(({ code }) => code !== null);
  return (
    <section class="section review">
      <h3 ref={heading} tabIndex={-1}>
        {t('backup.confirm')}
      </h3>
      {backup.created && (
        <p>
          {t('backup.date', {
            date: backup.created.toLocaleDateString(formatOf(locale().language), {
              dateStyle: 'long',
            }),
          })}
        </p>
      )}
      <ul class="permissions">
        <li>{t('settings')}</li>
        {backup.image && <li>{t('backup.image')}</li>}
        {names.length > 0 && <li>{t('backup.plugins', { names: listNames(names) })}</li>}
      </ul>
      {unchecked.length > 0 && (
        <p class="hint">{t('backup.unchecked', { names: listNames(unchecked.map(nameOf)) })}</p>
      )}
      <Skipped names={backup.skipped} />
      <p>
        <strong>{t('backup.replaces')}</strong>
      </p>
      {props.children}
      <div class="actions">
        <button
          type="button"
          class="button button-danger"
          disabled={busy}
          onClick={props.onRestore}
        >
          {t(busy ? 'backup.restoring' : 'backup.replace')}
        </button>
        <button type="button" class="text-button" disabled={busy} onClick={props.onCancel}>
          {t('cancel')}
        </button>
      </div>
    </section>
  );
}

function RestoreResult({ backup }: { backup: Backup }) {
  const waiting = backup.plugins
    .filter(({ enabled, manifest }) => enabled && manifest.permissions.length)
    .map(nameOf);
  return (
    <>
      <p>{t('backup.restored')}</p>
      {waiting.length > 0 && <p>{t('backup.waiting', { names: listNames(waiting) })}</p>}
    </>
  );
}

function Skipped({ names }: { names: string[] }) {
  if (!names.length) return null;
  return <p class="hint">{t('backup.skipped', { names: listNames(names) })}</p>;
}
