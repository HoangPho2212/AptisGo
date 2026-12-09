'use strict';

const { connectDatabase, disconnectDatabase } = require('../config/database');
const Test = require('../models/Test');
const User = require('../models/User');
const { hashPassword } = require('../utils/password');
const {
  DEMO_PASSWORD,
  DEMO_USERS,
  SeedValidationError,
  assertDemoPassword,
  buildDemoTestDocuments,
  resolveDemoPassword,
  validateDemoData,
} = require('./demoData');

const USAGE = `Usage: npm run seed:demo -- [--dry-run] [--allow-remote]

  --dry-run        validate and report what would change without writing
  --allow-remote   allow a non-loopback MongoDB host (deliberate opt-in)
  --help, -h       show this message

Environment:
  MONGODB_URI          target database (required)
  DEMO_SEED_PASSWORD   override the demo password (8-72 bytes)
`;

const LOCAL_HOSTS = Object.freeze(['localhost', '127.0.0.1', '::1']);

class SeedArgumentError extends Error {
  /**
   * @param {string} message
   */
  constructor(message) {
    super(message);
    this.name = 'SeedArgumentError';
  }
}

/**
 * @param {string[]} [argv]
 * @returns {{ dryRun: boolean, allowRemote: boolean, help: boolean }}
 */
function parseSeedArgs(argv = []) {
  const options = { dryRun: false, allowRemote: false, help: false };

  for (const argument of argv) {
    if (argument === '--dry-run') {
      options.dryRun = true;
    } else if (argument === '--allow-remote') {
      options.allowRemote = true;
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else if (typeof argument === 'string' && argument.startsWith('-')) {
      throw new SeedArgumentError(`Unknown option: ${argument}`);
    } else {
      throw new SeedArgumentError(`Unexpected argument: ${argument}`);
    }
  }

  return options;
}

/**
 * Only plain loopback targets are seeded without an explicit opt-in, so a
 * copied command cannot reset demo passwords on a shared cluster.
 *
 * @param {unknown} uri
 * @returns {boolean}
 */
function mongoHostIsLocal(uri) {
  if (typeof uri !== 'string' || !/^mongodb:\/\//i.test(uri)) {
    return false;
  }

  const authority = uri.slice('mongodb://'.length).split('/')[0];
  const hostPart = authority.includes('@') ? authority.split('@').pop() : authority;
  const hosts = hostPart.split(',').map((entry) => {
    const host = entry.trim().toLowerCase();

    if (host.startsWith('[')) {
      const closing = host.indexOf(']');

      return closing >= 0 ? host.slice(1, closing) : host;
    }

    return host.replace(/:\d+$/, '');
  });

  return hosts.length > 0 && hosts.every((host) => LOCAL_HOSTS.includes(host));
}

/**
 * `host:port/database` without credentials, safe to print.
 *
 * @param {unknown} uri
 * @returns {string}
 */
function describeMongoTarget(uri) {
  if (typeof uri !== 'string' || uri.trim() === '') {
    return 'unconfigured';
  }

  const match = /^mongodb(?:\+srv)?:\/\/([^/]*)(?:\/([^?]*))?/i.exec(uri.trim());

  if (!match) {
    return 'unrecognised target';
  }

  const authority = match[1].includes('@') ? match[1].split('@').pop() : match[1];
  const database = (match[2] ?? '').trim();

  return database === '' ? authority : `${authority}/${database}`;
}

/**
 * Upsert the demo accounts and the question bank. Nothing is deleted: a test
 * that already exists is updated in place, and its deterministic question ids
 * keep saved attempts valid across re-seeds.
 *
 * @param {{
 *   uri?: string,
 *   password?: string,
 *   dryRun?: boolean,
 *   allowRemote?: boolean,
 *   log?: { log: (...args: unknown[]) => void } | null,
 * }} [options]
 * @returns {Promise<{
 *   dryRun: boolean,
 *   target: string,
 *   usesDefaultPassword: boolean,
 *   users: { created: string[], updated: string[] },
 *   tests: { created: string[], updated: string[], ids: Record<string, string> },
 *   duplicates: Array<{ title: string, count: number }>,
 * }>}
 */
async function seedDemo({
  uri = process.env.MONGODB_URI,
  password = resolveDemoPassword(),
  dryRun = false,
  allowRemote = false,
  log = null,
} = {}) {
  const targetUri = typeof uri === 'string' ? uri.trim() : '';

  if (targetUri === '') {
    throw new Error('MONGODB_URI is not configured');
  }

  if (!/^mongodb(\+srv)?:\/\//i.test(targetUri)) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  const target = describeMongoTarget(targetUri);

  if (!allowRemote && !mongoHostIsLocal(targetUri)) {
    throw new Error(
      `Refusing to seed ${target}: only localhost targets are allowed by default. ` +
        'Pass --allow-remote to confirm this write.'
    );
  }

  assertDemoPassword(password);
  validateDemoData();

  const documents = buildDemoTestDocuments();

  for (const document of documents) {
    await new Test(document).validate();
  }

  const summary = {
    dryRun,
    target,
    usesDefaultPassword: password === DEMO_PASSWORD,
    users: { created: [], updated: [] },
    tests: { created: [], updated: [], ids: {} },
    duplicates: [],
  };

  if (log) {
    log.log(`Seeding ${target}${dryRun ? ' (dry run)' : ''}`);
  }

  await connectDatabase({ uri: targetUri });

  try {
    for (const user of DEMO_USERS) {
      const existing = await User.findOne({ email: user.email }).select('_id');
      const bucket = existing ? summary.users.updated : summary.users.created;

      if (!dryRun) {
        const passwordHash = await hashPassword(password);

        if (existing) {
          existing.set({ name: user.name, role: user.role, studentId: user.studentId });
          existing.password = passwordHash;
          await existing.save();
        } else {
          await User.create({
            name: user.name,
            email: user.email,
            role: user.role,
            studentId: user.studentId,
            currentLevel: user.currentLevel,
            password: passwordHash,
          });
        }
      }

      bucket.push(user.email);
    }

    for (const document of documents) {
      const existing = await Test.findOne({
        title: document.title,
        type: document.type,
      }).select('_id');
      const bucket = existing ? summary.tests.updated : summary.tests.created;

      let testId = existing ? String(existing._id) : null;

      if (!dryRun) {
        const saved = await Test.findOneAndUpdate(
          { title: document.title, type: document.type },
          { $set: document },
          {
            upsert: true,
            returnDocument: 'after',
            setDefaultsOnInsert: true,
            runValidators: true,
          }
        );

        testId = String(saved._id);
      }

      if (testId) {
        summary.tests.ids[document.title] = testId;
      }

      bucket.push(document.title);
    }

    for (const document of documents) {
      const count = await Test.countDocuments({ title: document.title });

      if (count > 1) {
        summary.duplicates.push({ title: document.title, count });
      }
    }
  } finally {
    await disconnectDatabase();
  }

  return summary;
}

/**
 * @param {Awaited<ReturnType<typeof seedDemo>>} summary
 * @param {{ log: (...args: unknown[]) => void, warn: (...args: unknown[]) => void }} [log]
 */
function printSummary(summary, log = console) {
  log.log(`${summary.dryRun ? 'Dry run' : 'Seeded'}: ${summary.target}`);
  log.log('Accounts:');

  for (const email of summary.users.created) {
    log.log(`  + ${email} (create)`);
  }

  for (const email of summary.users.updated) {
    log.log(`  ~ ${email} (update password)`);
  }

  log.log('Papers:');

  for (const title of summary.tests.created) {
    const id = summary.tests.ids[title];
    log.log(`  + ${title}${id ? ` -> http://localhost:5173/tests/${id}` : ''}`);
  }

  for (const title of summary.tests.updated) {
    const id = summary.tests.ids[title];
    log.log(`  ~ ${title}${id ? ` -> http://localhost:5173/tests/${id}` : ''}`);
  }

  log.log(
    `Password: ${summary.usesDefaultPassword ? DEMO_PASSWORD : 'set via DEMO_SEED_PASSWORD'}`
  );

  for (const duplicate of summary.duplicates) {
    log.warn(
      `Warning: ${duplicate.count} tests are titled "${duplicate.title}". ` +
        'Remove the extras manually; the seed never deletes documents.'
    );
  }

  if (summary.dryRun) {
    log.log('No writes were made.');
  }
}

/**
 * @param {string[]} [argv]
 * @returns {Promise<number>} process exit code
 */
async function main(argv = process.argv.slice(2)) {
  require('dotenv').config({ quiet: true });

  const options = parseSeedArgs(argv);

  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const summary = await seedDemo({
    dryRun: options.dryRun,
    allowRemote: options.allowRemote,
  });

  printSummary(summary);

  return 0;
}

if (require.main === module) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`Seed failed: ${error.message}`);

      if (error instanceof SeedArgumentError) {
        console.error(`\n${USAGE}`);
      }

      process.exitCode = 1;
    });
}

module.exports = {
  DEMO_PASSWORD,
  SeedArgumentError,
  SeedValidationError,
  USAGE,
  assertDemoPassword,
  describeMongoTarget,
  main,
  mongoHostIsLocal,
  parseSeedArgs,
  printSummary,
  seedDemo,
};
