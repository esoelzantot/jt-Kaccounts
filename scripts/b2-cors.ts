/**
 * Sets the CORS rule on the B2 bucket so browsers can upload images straight to it (signed PUT links)
 * and read them back (signed GET links). Run it once per bucket, and again when the app's address changes:
 *
 *   npm run b2:cors                                  origins: APP_URL + http://localhost:3000 + http://localhost:3300
 *   npm run b2:cors -- https://other.example.com     add more origins
 *
 * Uses B2's native API (b2_update_bucket), which needs a key with the `writeBuckets` capability. Keys made
 * in the B2 web UI never have it, so run it once with the Master Application Key in B2_ADMIN_KEY_ID /
 * B2_ADMIN_APPLICATION_KEY, set for that shell only (not saved in any file).
 * Env (names only): B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET, APP_URL; optional B2_ADMIN_KEY_ID, B2_ADMIN_APPLICATION_KEY.
 * No secret is printed.
 */

class Fail extends Error {}

/** Stops with a message. Thrown, not process.exit(), so open network handles close cleanly on Windows. */
function fail(msg: string): never {
  throw new Fail(msg);
}

interface Authorized {
  accountId: string;
  authorizationToken: string;
  apiInfo: {
    storageApi: {
      apiUrl: string;
      allowed?: { capabilities?: string[]; buckets?: { id: string; name: string | null }[] | null };
    };
  };
}

function origins(): string[] {
  const list = [process.env.APP_URL, 'http://localhost:3000', 'http://localhost:3300', ...process.argv.slice(2)];
  return [
    ...new Set(
      list
        .filter((o): o is string => !!o)
        .map((o) => {
          try {
            return new URL(o).origin;
          } catch {
            return fail(`Not a valid origin: ${o}`);
          }
        }),
    ),
  ];
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as T & { code?: string; message?: string };
  if (!res.ok) fail(`${new URL(url).pathname.split('/').pop()} failed (${res.status} ${body.code ?? ''}) ${body.message ?? ''}`.trim());
  return body;
}

async function main() {
  const keyId = process.env.B2_ADMIN_KEY_ID || process.env.B2_KEY_ID;
  const appKey = process.env.B2_ADMIN_APPLICATION_KEY || process.env.B2_APPLICATION_KEY;
  const bucketName = process.env.B2_BUCKET;
  if (!keyId || !appKey || !bucketName) fail('Missing B2_KEY_ID, B2_APPLICATION_KEY or B2_BUCKET in .env.local.');
  const allowedOrigins = origins();

  const auth = await call<Authorized>('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: { authorization: `Basic ${Buffer.from(`${keyId}:${appKey}`).toString('base64')}` },
  });
  const api = `${auth.apiInfo.storageApi.apiUrl}/b2api/v3`;
  const headers = { authorization: auth.authorizationToken, 'content-type': 'application/json' };
  const allowed = auth.apiInfo.storageApi.allowed ?? {};

  if (allowed.capabilities && !allowed.capabilities.includes('writeBuckets')) {
    fail(
      'This key cannot change bucket settings (no writeBuckets capability; keys made in the B2 web UI never have it).\n' +
        'Run it once with your Master Application Key, set only in this PowerShell window:\n' +
        '  $env:B2_ADMIN_KEY_ID = "<master keyID>"; $env:B2_ADMIN_APPLICATION_KEY = "<master applicationKey>"\n' +
        '  npm run b2:cors\n' +
        '  Remove-Item Env:B2_ADMIN_KEY_ID, Env:B2_ADMIN_APPLICATION_KEY',
    );
  }

  // A key restricted to one bucket already names it; otherwise look it up (needs listBuckets).
  let bucketId = allowed.buckets?.find((b) => b.name === bucketName)?.id;
  if (!bucketId) {
    if (allowed.buckets?.length) fail(`This key is restricted to other buckets, not ${bucketName}.`);
    const { buckets } = await call<{ buckets: { bucketId: string; bucketName: string; bucketType: string }[] }>(`${api}/b2_list_buckets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accountId: auth.accountId, bucketName }),
    });
    const bucket = buckets.find((b) => b.bucketName === bucketName) ?? fail(`Bucket ${bucketName} not found for this key.`);
    if (bucket.bucketType !== 'allPrivate') console.warn(`Warning: bucket ${bucketName} is ${bucket.bucketType}; it should be private.`);
    bucketId = bucket.bucketId;
  }

  await call(`${api}/b2_update_bucket`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      accountId: auth.accountId,
      bucketId,
      corsRules: [
        {
          corsRuleName: 'shipperDeskUploads',
          allowedOrigins,
          allowedOperations: ['s3_put', 's3_get', 's3_head'],
          allowedHeaders: ['content-type', 'range'],
          exposeHeaders: ['etag'],
          maxAgeSeconds: 3600,
        },
      ],
    }),
  });
  console.log(`CORS set on ${bucketName} for:\n  ${allowedOrigins.join('\n  ')}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
