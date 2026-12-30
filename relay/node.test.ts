/** The relay's answers written to a Node response: the body in its order, and nothing left behind by a reader that is slow or gone. */
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { answerOnNode } from '../shared/relay/node';

/** A response that takes nothing more until it is told to go on */
class SlowResponse extends EventEmitter {
  statusCode = 0;
  destroyed = false;
  ended = false;
  written: number[] = [];
  /** The most who listened for one thing at a time */
  most = 0;
  setHeader() {}
  write(value: Uint8Array) {
    this.written.push(value[0]);
    this.most = Math.max(this.most, this.listenerCount('close'), this.listenerCount('drain'));
    return false;
  }
  end() { this.ended = true; }
  destroy() {
    this.destroyed = true;
    this.emit('close');
  }
}

const PIECES = 40;
function body(onCancel: () => void = () => {}) {
  let piece = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (piece === PIECES) controller.close();
      else controller.enqueue(new Uint8Array([piece++]));
    },
    cancel: onCancel,
  });
}
const asked = { method: 'GET', url: '/', headers: {} } as IncomingMessage;
const answer = (response: SlowResponse, stream: ReadableStream) => answerOnNode(async () => new Response(stream), asked, response as unknown as ServerResponse);
const soon = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('an answer written to a slow reader', () => {
  it('waits for it at each piece, and has no more listening for it at the end than at the start', async () => {
    const response = new SlowResponse();
    const done = answer(response, body());
    while (!response.ended) {
      await soon();
      response.emit('drain');
    }
    await done;
    expect(response.written).toEqual(Array.from({ length: PIECES }, (_, i) => i));
    expect(response.most).toBe(1);
  });

  it('stops, and stops its source, when the reader goes away', async () => {
    const response = new SlowResponse();
    let cancelled = false;
    const done = answer(response, body(() => { cancelled = true; }));
    await soon();
    response.destroy();
    await done;
    expect(response.written).toEqual([0]);
    expect(cancelled).toBe(true);
    expect(response.ended).toBe(false);
  });

  it('does not begin for a reader who left before the answer was there', async () => {
    const response = new SlowResponse();
    response.destroy();
    let cancelled = false;
    await answer(response, body(() => { cancelled = true; }));
    expect(response.written).toEqual([]);
    expect(cancelled).toBe(true);
  }, 2_000);
});
