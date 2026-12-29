import { bootstrap, JobQueueService, runMigrations } from '@vendure/core';
import sharp from 'sharp';
import { buildConfig } from './config';
import { runtime } from './photo.service';
import { loadSecrets, startupLock } from './secrets';
import { firstRun, syncAdminPassword, presetAdminLanguage } from './setup';

// Small server: process photos one at a time and do not keep them in memory.
sharp.concurrency(1);
sharp.cache(false);

export async function main() {
  const unlock = await startupLock();
  const secrets = await loadSecrets();
  runtime.uploadSecret = secrets.upload;
  const config = buildConfig(secrets);
  await runMigrations(config);
  const app = await bootstrap(config);
  await firstRun(app);
  await syncAdminPassword(app, secrets.admin);
  await presetAdminLanguage(app);
  await unlock();
  await app.get(JobQueueService).start(); // jobs run in the same process, which saves a second service
  console.log('Shop is running');
}
