import { render } from 'preact';
import { debug, isDebug, watchErrors } from './core/debug.ts';
import { cachedLanguage, setLanguage } from './core/i18n.ts';
import { onStorageChange } from './core/storage.ts';
import { App } from './ui/App.tsx';

watchErrors();
// Only which key changed: the values can be anyone's notes.
if (isDebug()) onStorageChange((key) => debug('storage', key));
setLanguage(cachedLanguage());
render(<App />, document.body);
