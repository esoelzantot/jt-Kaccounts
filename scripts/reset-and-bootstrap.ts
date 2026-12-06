/**
 * Wipes the project's data and creates the first admin (supervisor) account. Interactive, run it yourself:
 *
 *   npm run bootstrap               wipe everything except settings, then create the admin
 *   npm run bootstrap -- --admin-only   only create an admin (nothing is deleted)
 *
 * Deletes: every Firebase Auth user, and every root Firestore collection (with subcollections) except
 * `settings` and `problemTypes`. Nothing is deleted until you type the project ID back to confirm.
 * The admin password is typed by you (hidden) and is never printed or stored anywhere.
 * Note: images already uploaded to Cloudinary are not deleted by this script.
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { DEFAULT_CHANNEL_PREFS } from '../src/lib/defaults';

/** Collections kept by the wipe: app configuration, not business data. */
const KEEP = new Set(['settings', 'problemTypes']);
const ADMIN_ONLY = process.argv.includes('--admin-only');

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;

if (emulator) {
  initializeApp({ projectId: projectId || 'demo-shipper-desk' });
} else {
  if (!projectId || !clientEmail || !privateKey) {
    console.error('Missing FIREBASE_ADMIN_* variables in .env.local.');
    process.exit(1);
  }
  initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
}
const db = getFirestore();
const auth = getAuth();
const target = emulator ? `${projectId || 'demo-shipper-desk'} (EMULATOR)` : projectId!;

// One reader for the whole run. While `muted`, what you type is not echoed (password entry).
let muted = false;
const rl = createInterface({
  input: process.stdin,
  output: new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  }),
  terminal: !!process.stdin.isTTY,
});
const lines: string[] = [];
const waiting: ((line: string) => void)[] = [];
rl.on('line', (line) => (waiting.length ? waiting.shift()!(line) : lines.push(line)));
rl.on('close', () => waiting.splice(0).forEach((w) => w('')));

function nextLine(): Promise<string> {
  return lines.length ? Promise.resolve(lines.shift()!) : new Promise((resolve) => waiting.push(resolve));
}

async function ask(question: string): Promise<string> {
  process.stdout.write(question);
  return (await nextLine()).trim();
}

/** Reads a line without echoing it (for the password). */
async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  muted = true;
  try {
    return await nextLine();
  } finally {
    muted = false;
    process.stdout.write('\n');
  }
}

async function countAuthUsers(): Promise<number> {
  let n = 0;
  let token: string | undefined;
  do {
    const page = await auth.listUsers(1000, token);
    n += page.users.length;
    token = page.pageToken;
  } while (token);
  return n;
}

async function deleteAllAuthUsers(): Promise<number> {
  let n = 0;
  for (;;) {
    const page = await auth.listUsers(1000);
    if (!page.users.length) return n;
    const res = await auth.deleteUsers(page.users.map((u) => u.uid));
    n += res.successCount;
    if (res.failureCount) throw new Error(`Could not delete ${res.failureCount} auth users`);
  }
}

async function wipe(): Promise<void> {
  const cols = await db.listCollections();
  const doomed = cols.filter((c) => !KEEP.has(c.id));
  const counts = await Promise.all(doomed.map(async (c) => [c.id, (await c.count().get()).data().count] as const));
  const authUsers = await countAuthUsers();

  console.log(`\nProject: ${target}`);
  console.log(`Will DELETE permanently (no undo):`);
  console.log(`  - ${authUsers} Firebase Auth accounts`);
  for (const [id, n] of counts) console.log(`  - ${id}: ${n} docs (plus their subcollections)`);
  console.log(`Will KEEP: ${[...KEEP].filter((k) => cols.some((c) => c.id === k)).join(', ') || '(none present)'}`);

  const typed = await ask(`\nType the project ID (${emulator ? projectId || 'demo-shipper-desk' : projectId}) to confirm, anything else cancels: `);
  if (typed !== (emulator ? projectId || 'demo-shipper-desk' : projectId)) {
    console.log('Cancelled. Nothing was deleted.');
    process.exit(0);
  }
  for (const c of doomed) {
    await db.recursiveDelete(c);
    console.log(`  cleared ${c.id}`);
  }
  console.log(`  deleted ${await deleteAllAuthUsers()} auth accounts`);
}

async function createAdmin(): Promise<void> {
  console.log('\nFirst admin (supervisor) account:');
  const name = await ask('  Name: ');
  const email = (await ask('  Email: ')).toLowerCase();
  let password = '';
  for (;;) {
    password = await askHidden('  Password (8+ characters, hidden): ');
    if (password.length < 8) {
      if (!password) {
        console.error('No password entered.');
        process.exit(1);
      }
      console.log('  Too short, try again.');
      continue;
    }
    if ((await askHidden('  Repeat password: ')) === password) break;
    console.log('  Passwords do not match, try again.');
  }
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Name and a valid email are required. Run again with --admin-only.');
    process.exit(1);
  }
  // Same shape as the app's createUser(): Auth user + custom claims + users/{uid} profile.
  const rec = await auth.createUser({ email, password, displayName: name });
  await auth.setCustomUserClaims(rec.uid, { role: 'admin' });
  await db.doc(`users/${rec.uid}`).set({
    name,
    email,
    role: 'admin',
    shipperId: null,
    phone: null,
    locale: 'ar',
    channelPrefs: DEFAULT_CHANNEL_PREFS,
    disabled: false,
    createdAt: new Date(),
  });
  console.log(`\nAdmin created: ${email} (role: admin). Sign in, then add agents and customers from Settings.`);
}

async function main() {
  if (!ADMIN_ONLY) await wipe();
  await createAdmin();
  const [settings, problemTypes] = await Promise.all([db.doc('settings/global').get(), db.collection('problemTypes').count().get()]);
  if (!settings.exists) console.log('Note: settings/global is missing; the app uses defaults until you save Settings > General.');
  if (!problemTypes.data().count) console.log('Note: there are no problem types; add them in Settings > Problem types before creating requests.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
