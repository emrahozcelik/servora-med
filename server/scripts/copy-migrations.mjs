import { cp, mkdir, writeFile } from 'node:fs/promises';
import { PLATFORM_ACCESS_MARKER, PLATFORM_ACCESS_VERSION } from '../dist/db/platform-access.js';

const source = new URL('../src/db/migrations/', import.meta.url);
const destination = new URL('../dist/db/migrations/', import.meta.url);

await mkdir(destination, { recursive: true });
await cp(source, destination, { recursive: true });


await writeFile(new URL(`../dist/db/${PLATFORM_ACCESS_MARKER}`, import.meta.url), `${PLATFORM_ACCESS_VERSION}\n`);
