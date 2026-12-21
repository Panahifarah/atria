import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

/**
 * The ports above 1023 that fetch refuses, see https://fetch.spec.whatwg.org/#bad-port. A system
 * whose free ports start low, at 1024 for example, can give one of them to listen(0).
 */
const BAD_PORTS = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
]);

/** Listens on a free port that the script's fetch can reach. */
async function listen(server: Server): Promise<number> {
  for (;;) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    if (!BAD_PORTS.has(port)) return port;
    server.close();
    await once(server, 'close');
  }
}

/** Runs the script against a stand-in for addons.mozilla.org. */
async function publish({
  exists = false,
  existingId = 7,
  valid = true,
  uploadVersion = version,
  lookupStatus,
  patchFails = false,
}: {
  exists?: boolean;
  existingId?: number | null;
  valid?: boolean;
  uploadVersion?: string;
  lookupStatus?: number;
  patchFails?: boolean;
} = {}) {
  const requests: string[] = [];
  const bodies: string[] = [];
  let polls = 0;
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const [scheme, jwt = ''] = (request.headers.authorization ?? '').split(' ');
    const [head, claims, signature] = jwt.split('.');
    const expected = createHmac('sha256', 'secret').update(`${head}.${claims}`).digest('base64url');
    let payload: { iss?: unknown; iat?: unknown; exp?: unknown; jti?: unknown } = {};
    try {
      payload = JSON.parse(Buffer.from(claims ?? '', 'base64url').toString());
    } catch {
      payload = {};
    }
    const now = Math.floor(Date.now() / 1000);
    const tokenValid =
      scheme === 'JWT' &&
      signature === expected &&
      payload.iss === 'user:1:2' &&
      typeof payload.iat === 'number' &&
      Math.abs(now - payload.iat) <= 10 &&
      typeof payload.exp === 'number' &&
      payload.exp - payload.iat === 120 &&
      typeof payload.jti === 'string' &&
      payload.jti.length > 0;
    const path = (request.url ?? '').replace('/api/v5/addons/', '');
    requests.push(`${request.method} ${path}`);
    bodies.push(Buffer.concat(chunks).toString('latin1'));

    const answer = (status: number, body: object) => {
      response.statusCode = status;
      response.end(JSON.stringify(body));
    };
    if (!tokenValid) return answer(401, {});
    if (path.endsWith(`/versions/v${version}/`)) {
      if (lookupStatus) return answer(lookupStatus, { detail: 'lookup failed' });
      if (!exists) return answer(404, {});
      return answer(200, existingId === null ? {} : { id: existingId });
    }
    if (path === 'upload/') return answer(201, { uuid: 'u1', processed: false });
    if (path === 'upload/u1/') {
      const processed = ++polls > 1;
      return answer(200, {
        uuid: 'u1',
        processed,
        valid,
        version: uploadVersion,
        validation: { errors: 1 },
      });
    }
    if (request.method === 'PATCH' && patchFails) return answer(500, { detail: 'patch failed' });
    return answer(request.method === 'POST' ? 201 : 200, { id: 7 });
  });
  const port = await listen(server);

  const result = await new Promise<{ failed: boolean; output: string }>((done) =>
    execFile(
      process.execPath,
      ['scripts/publish-firefox.mjs', 'LICENSE', 'README.md'],
      {
        env: {
          AMO_JWT_ISSUER: 'user:1:2',
          AMO_JWT_SECRET: 'secret',
          AMO_URL: `http://127.0.0.1:${port}`,
          AMO_POLL_MS: '1',
        },
      },
      (error, stdout, stderr) => done({ failed: Boolean(error), output: stdout + stderr }),
    ),
  );
  server.close();
  return { ...result, requests, bodies };
}

const addon = 'addon/atria@panahifarah.github.io/versions/';

test('submits the package with its source and notes', async () => {
  const { failed, output, requests, bodies } = await publish({});
  assert.ok(!failed, output);
  assert.deepEqual(requests, [
    `GET ${addon}v${version}/`,
    'POST upload/',
    'GET upload/u1/',
    'GET upload/u1/',
    `POST ${addon}`,
    `PATCH ${addon}7/`,
  ]);
  assert.match(bodies[1]!, /name="channel"\r\n\r\nlisted/);
  assert.match(bodies[4]!, /name="upload"\r\n\r\nu1/);
  assert.match(bodies[4]!, /name="source"; filename="README.md"/);
  assert.match(bodies[5]!, /build:store/);
});

test('updates the review notes when the version was already submitted', async () => {
  const { failed, output, requests, bodies } = await publish({ exists: true });
  assert.ok(!failed, output);
  assert.deepEqual(requests, [`GET ${addon}v${version}/`, `PATCH ${addon}7/`]);
  assert.match(bodies[1]!, /build:store/);
});

test('fails clearly when an existing version has no id to update', async () => {
  const { failed, output } = await publish({ exists: true, existingId: null });
  assert.ok(failed);
  assert.match(output, /no version id/);
});

test('a rerun adds notes after the first submission failed at the PATCH', async () => {
  const first = await publish({ patchFails: true });
  assert.ok(first.failed);
  assert.match(first.output, /answered 500/);
  assert.ok(first.requests.includes(`PATCH ${addon}7/`));
  const second = await publish({ exists: true });
  assert.ok(!second.failed, second.output);
  assert.deepEqual(second.requests, [`GET ${addon}v${version}/`, `PATCH ${addon}7/`]);
  assert.match(second.bodies[1]!, /build:store/);
});

test('stops when Mozilla rejects the package', async () => {
  const { failed, output, requests } = await publish({ valid: false });
  assert.ok(failed);
  assert.match(output, /rejected the package/);
  assert.ok(!requests.includes(`POST ${addon}`));
});

test('reports a failed version lookup instead of treating it as missing', async () => {
  const { failed, output, requests } = await publish({ lookupStatus: 500 });
  assert.ok(failed);
  assert.match(output, /Looking up .* answered 500/);
  assert.deepEqual(requests, [`GET ${addon}v${version}/`]);
});

test('stops when the uploaded package has another version', async () => {
  const { failed, output, requests } = await publish({ uploadVersion: '9.9.9' });
  assert.ok(failed);
  assert.match(output, /package is version 9\.9\.9, not /);
  assert.ok(!requests.includes(`POST ${addon}`));
});
