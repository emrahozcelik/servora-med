import { randomUUID } from 'node:crypto';

// Process identity is shared by outcome commands and offboarding supersession.
export const outcomeWriterGeneration = randomUUID();
