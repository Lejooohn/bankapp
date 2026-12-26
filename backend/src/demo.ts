// Command: `node dist/demo.js`, inside the API container of a freshly started stack.
import pool from './db.js';
import { seedDemo, InstanceInUseError } from './services/demo-seed.js';

const client = await pool.connect();
try {
  const { username, password, files } = await seedDemo(client, process.env.BACKUP_DIR || '/backups');
  console.log(`Demo data created.

  Username: ${username}
  Password: ${password}   (shown only now)

Statements to import, in your backup folder:
${files.map(f => `  ${f.split('/').pop()}`).join('\n')}

Sign in, open the demo account, import the OFX file, then the CSV file.`);
} catch (err) {
  console.error(err instanceof InstanceInUseError ? err.message : err);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
