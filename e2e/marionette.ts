/**
 * Starts Firefox and controls it through Marionette, the remote protocol built into it. Playwright
 * cannot load extensions in Firefox, and this needs no other package.
 * Protocol: https://firefox-source-docs.mozilla.org/testing/marionette/Protocol.html
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

type Reply = [type: number, id: number, error: { message: string } | null, result: any];

export async function retry<T>(action: () => Promise<T>, timeout = 10_000): Promise<T> {
  for (const end = Date.now() + timeout; ; await sleep(100)) {
    try {
      return await action();
    } catch (error) {
      if (Date.now() > end) throw error;
    }
  }
}

export class Firefox {
  readonly #socket: Socket;
  readonly #waiting = new Map<number, (reply: Reply) => void>();
  readonly #stop: () => Promise<void>;
  #received = Buffer.alloc(0);
  #lastId = 0;

  private constructor(socket: Socket, stop: () => Promise<void>) {
    this.#socket = socket;
    this.#stop = stop;
    socket.on('data', (chunk: Buffer) => this.#read(chunk));
  }

  /** `prefs` are more of Firefox's preferences, such as `ui.prefersReducedMotion`. */
  static async start(
    binary: string,
    prefs: Record<string, string | number | boolean> = {},
  ): Promise<Firefox> {
    const profile = await mkdtemp(join(tmpdir(), 'atria-firefox-'));
    // Port 0 lets Firefox pick a free one, which it writes into the profile.
    const lines = Object.entries({ 'marionette.port': 0, ...prefs }).map(
      ([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`,
    );
    await writeFile(join(profile, 'user.js'), lines.join(''));
    const child = spawn(
      binary,
      ['--headless', '--no-remote', '--marionette', '--profile', profile],
      // Needed to reach the browser around the page, for example its New Tab button.
      { env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' }, stdio: 'ignore' },
    );
    const exited = once(child, 'exit');
    const stop = async () => {
      child.kill();
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    };
    try {
      await once(child, 'spawn');
      const socket = await retry(async () => {
        const port = Number(await readFile(join(profile, 'MarionetteActivePort'), 'utf8'));
        const connection = connect(port, '127.0.0.1');
        await once(connection, 'connect');
        return connection;
      }, 60_000);
      const firefox = new Firefox(socket, stop);
      await firefox.send('WebDriver:NewSession', { capabilities: {} });
      return firefox;
    } catch (error) {
      if (child.pid) await stop();
      throw error;
    }
  }

  async close(): Promise<void> {
    this.#socket.destroy();
    await this.#stop();
  }

  /** Messages are JSON with their length in bytes in front: `12:[0,1,"…"]`. */
  #read(chunk: Buffer): void {
    this.#received = Buffer.concat([this.#received, chunk]);
    for (;;) {
      const colon = this.#received.indexOf(':');
      if (colon < 0) return;
      const end = colon + 1 + Number(this.#received.subarray(0, colon).toString());
      if (this.#received.length < end) return;
      const message = JSON.parse(this.#received.subarray(colon + 1, end).toString()) as unknown;
      this.#received = this.#received.subarray(end);
      // The first message is a greeting and not a reply.
      if (Array.isArray(message)) this.#waiting.get(message[1])?.(message as Reply);
    }
  }

  async send(name: string, params: object = {}): Promise<any> {
    const id = ++this.#lastId;
    const body = Buffer.from(JSON.stringify([0, id, name, params]));
    const reply = new Promise<Reply>((resolve) => this.#waiting.set(id, resolve));
    this.#socket.write(Buffer.concat([Buffer.from(`${body.length}:`), body]));
    const [, , error, result] = await reply;
    this.#waiting.delete(id);
    if (error) throw new Error(`${name}: ${error.message}`);
    return result;
  }

  /** Runs the body of an async function in the page and returns its result. */
  async run<T>(body: string, ...args: unknown[]): Promise<T> {
    const script = `const done = arguments[arguments.length - 1];
      (async (...args) => { ${body} })(...[...arguments].slice(0, -1)).then(
        (value) => done({ value }), (error) => done({ error: String(error) }));`;
    const { value } = await this.send('WebDriver:ExecuteAsyncScript', { script, args });
    if (value.error) throw new Error(value.error);
    return value.value;
  }

  /** Like `run`, but in the browser's own window. */
  async runInBrowser<T>(body: string, ...args: unknown[]): Promise<T> {
    await this.send('Marionette:SetContext', { value: 'chrome' });
    try {
      return await this.run<T>(body, ...args);
    } finally {
      await this.send('Marionette:SetContext', { value: 'content' });
    }
  }

  /** Waits for an element and returns its id. */
  find(selector: string, using = 'css selector'): Promise<string> {
    return retry(async () => {
      const { value } = await this.send('WebDriver:FindElement', { using, value: selector });
      return Object.values(value)[0] as string;
    });
  }

  async click(button: string): Promise<void> {
    const id = await this.find(
      `//button[@aria-label="${button}" or normalize-space(.)="${button}"]`,
      'xpath',
    );
    await this.send('WebDriver:ElementClick', { id });
  }

  async type(selector: string, text: string): Promise<void> {
    await this.send('WebDriver:ElementSendKeys', { id: await this.find(selector), text });
  }

  async inFrame<T>(selector: string, action: () => Promise<T>): Promise<T> {
    await this.send('WebDriver:SwitchToFrame', { element: await this.find(selector) });
    try {
      return await action();
    } finally {
      await this.send('WebDriver:SwitchToParentFrame');
    }
  }
}
