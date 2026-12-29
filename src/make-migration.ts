import { generateMigration } from '@vendure/core';
import path from 'node:path';
import { config } from './vendure-config';
generateMigration(config, { name: process.argv[2] ?? 'zmena', outputDir: path.join(__dirname, '../src/migrations') }).then(() => process.exit(0));
