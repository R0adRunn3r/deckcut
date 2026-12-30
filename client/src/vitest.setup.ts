import '@testing-library/jest-dom';
import 'fake-indexeddb/auto';
import { webcrypto } from 'crypto';
import { afterAll, beforeEach, vi } from 'vitest';
import { ImageProcessor } from './helpers/imageProcessor.ts';


if (!globalThis.crypto) {
  globalThis.crypto = webcrypto as unknown as Crypto;
}

// Node 25+ has its own localStorage, which does not work without a backing file and shadows jsdom's.
const page = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;
if (page) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, name, { value: page[name], configurable: true, writable: true });
  }
}

if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = function () { };
}

// jsdom does not implement Blob.arrayBuffer().
if (!Blob.prototype.arrayBuffer) {
  Blob.prototype.arrayBuffer = function () {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        const buffer = new Uint8Array(fr.result as ArrayBuffer).buffer;
        resolve(buffer);
      };
      fr.onerror = () => {
        reject(fr.error);
      };
      fr.readAsArrayBuffer(this);
    });
  };
}

// Avoids spawning threads in tests
class MockWorker {
  url: string;
  onmessage: ((this: Worker, ev: MessageEvent) => void) | null = null;
  onerror: ((this: Worker, ev: ErrorEvent) => void) | null = null;
  constructor(stringUrl: string) {
    this.url = stringUrl;
  }
  postMessage(_msg: unknown) { }
  terminate() { }
  addEventListener() { }
  removeEventListener() { }
  dispatchEvent() { return true; }
}
global.Worker = MockWorker as unknown as typeof Worker;

// An unmocked fetch leaves undici connection pools that keep the process alive
vi.stubGlobal('fetch', vi.fn());

import { db } from './db';
import { setServerStatusForTests } from './store/serverStatus';

// Tests run as if the server answered at startup; tests of the no-server behaviour switch it off.
setServerStatusForTests('available');
beforeEach(() => setServerStatusForTests('available'));
import { debugLog } from './helpers/debug.ts';

afterAll(() => {
  // A test file may have left fake timers active
  try {
    vi.useRealTimers();
  } catch (e) {
    debugLog('Failed to use real timers in afterAll', e);
  }

  try {
    ImageProcessor.destroyAll();

    // An open Dexie connection keeps the process alive
    if (db && db.isOpen()) {
      db.close();
    }
  } catch (e) {
    console.error('[vitest.setup] Error during teardown:', e);
  }

});

// Dexie rejects pending operations when the database closes during teardown
process.on('unhandledRejection', (err: unknown) => {
  const e = err as { name?: string; message?: string } | null;
  if (e?.name === 'DatabaseClosedError' || e?.message?.includes('Database has been closed')) {
    return;
  }
  if (e instanceof Error && e.message === 'Database has been closed') {
    return;
  }

  if (e?.name === 'ConstraintError' && e?.message?.includes('mutation operation in the transaction failed')) {
    return;
  }

  console.error('Unhandled Rejection:', err);
});
