import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { FileSessionStore } from './FileSessionStore.js';

const TEST_DIR = './test-seqnums';

afterEach(() => {
  if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true });
});

describe('FileSessionStore', () => {
  it('returns defaults when no file exists', async () => {
    const store = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET');
    const state = await store.load();
    expect(state).toEqual({ outSeqNum: 1, inSeqNum: 1 });
  });

  it('persists and reloads sequence numbers', async () => {
    const store = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET');
    await store.save({ outSeqNum: 42, inSeqNum: 17 });

    const store2 = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET');
    const state = await store2.load();
    expect(state).toEqual({ outSeqNum: 42, inSeqNum: 17 });
  });

  it('overwrites previous state on subsequent saves', async () => {
    const store = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET');
    await store.save({ outSeqNum: 5, inSeqNum: 3 });
    await store.save({ outSeqNum: 10, inSeqNum: 8 });

    const state = await store.load();
    expect(state).toEqual({ outSeqNum: 10, inSeqNum: 8 });
  });

  it('uses separate files for different session identities', async () => {
    const storeA = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET_A');
    const storeB = new FileSessionStore(TEST_DIR, 'SENDER', 'TARGET_B');

    await storeA.save({ outSeqNum: 100, inSeqNum: 50 });
    await storeB.save({ outSeqNum: 200, inSeqNum: 75 });

    expect(await storeA.load()).toEqual({ outSeqNum: 100, inSeqNum: 50 });
    expect(await storeB.load()).toEqual({ outSeqNum: 200, inSeqNum: 75 });
  });

  it('creates the log directory if it does not exist', async () => {
    const nestedDir = `${TEST_DIR}/nested/path`;
    const store = new FileSessionStore(nestedDir, 'SENDER', 'TARGET');
    await store.save({ outSeqNum: 1, inSeqNum: 1 });
    expect(existsSync(nestedDir)).toBe(true);
  });
});
