/**
 * Starts Chromium, Google Chrome or Microsoft Edge with an unpacked extension. Chrome and Edge
 * ignore `--load-extension` since version 137, so the extension is loaded through the DevTools
 * protocol instead, which works in every Chromium from version 126 on.
 * https://chromedevtools.github.io/devtools-protocol/tot/Extensions/#method-loadUnpacked
 */
import { chromium, type BrowserContext } from 'playwright-core';

type Options = NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>;

export const { CHROMIUM_PATH = '/usr/bin/chromium' } = process.env;

export async function launchWithExtension(
  profile: string,
  extension: string,
  options: Options = {},
): Promise<BrowserContext> {
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: CHROMIUM_PATH,
    headless: false,
    ...options,
    // Playwright turns extensions off unless told otherwise.
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', '--enable-unsafe-extension-debugging', ...(options.args ?? [])],
  });
  try {
    const devtools = await context.browser()!.newBrowserCDPSession();
    await devtools.send('Extensions.loadUnpacked', { path: extension });
  } catch (error) {
    await context.close();
    throw error;
  }
  return context;
}
