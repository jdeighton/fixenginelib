import { cpSync } from 'node:fs';
cpSync('src/dictionary/specs', 'dist/dictionary/specs', { recursive: true });
