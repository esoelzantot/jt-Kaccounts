/**
 * Deploys firestore.rules and firestore.indexes.json using the service account
 * in .env.local (no Firebase CLI login needed):
 *   npm run deploy:firestore
 * Existing indexes are left alone; new ones take a few minutes to build.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cert, initializeApp } from 'firebase-admin/app';
import { getSecurityRules } from 'firebase-admin/security-rules';

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
if (!projectId || !clientEmail || !privateKey) {
  console.error('Missing FIREBASE_ADMIN_* variables in .env.local');
  process.exit(1);
}
const credential = cert({ projectId, clientEmail, privateKey });
initializeApp({ credential, projectId });

interface IndexDef {
  collectionGroup: string;
  queryScope: string;
  fields: { fieldPath: string; order: string }[];
}

/** Retries transient network errors (connection resets) a few times. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

async function deployRules() {
  const source = readFileSync(join(process.cwd(), 'firestore.rules'), 'utf8');
  const ruleset = await getSecurityRules().releaseFirestoreRulesetFromSource(source);
  console.log(`Rules released: ${ruleset.name}`);
}

async function deployIndexes() {
  const { indexes } = JSON.parse(readFileSync(join(process.cwd(), 'firestore.indexes.json'), 'utf8')) as { indexes: IndexDef[] };
  const { access_token } = await credential.getAccessToken();
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/collectionGroups`;
  let created = 0;
  let existing = 0;
  const failed: string[] = [];
  for (const idx of indexes) {
    const res = await withRetry(() => fetch(`${base}/${idx.collectionGroup}/indexes`, {
      method: 'POST',
      headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ queryScope: idx.queryScope, fields: idx.fields.map((f) => ({ fieldPath: f.fieldPath, order: f.order })) }),
    }));
    const label = `${idx.collectionGroup}(${idx.fields.map((f) => f.fieldPath).join(', ')})`;
    if (res.ok) created++;
    else if (res.status === 409) existing++;
    else failed.push(`${label}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  console.log(`Indexes: ${created} created (building), ${existing} already existed, ${failed.length} failed.`);
  for (const f of failed) console.log(`  ✗ ${f}`);
  if (failed.length) process.exitCode = 1;
}

async function main() {
  await deployRules();
  await deployIndexes();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
