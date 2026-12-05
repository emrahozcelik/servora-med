import { cp, mkdir, rm } from 'node:fs/promises';
import { PLATFORM_ACCESS_MARKER } from '../dist/db/platform-access.js';

const source = new URL('../src/db/migrations/', import.meta.url);
const destination = new URL('../dist/db/migrations/', import.meta.url);

// A preparation release never carries an activation marker, including in a reused dist.
await rm(new URL(`../dist/db/${PLATFORM_ACCESS_MARKER}`, import.meta.url), { force: true });
await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });
