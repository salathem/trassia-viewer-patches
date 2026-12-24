/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Reads a `File` into a single buffer, streaming directly into a
 * `SharedArrayBuffer` for files above `STREAM_SAB_THRESHOLD`. Avoids the
 * doubled peak memory of `await file.arrayBuffer()` followed by a SAB
 * allocation+copy inside the geometry pipeline (issue #600).
 *
 * The returned `view` is suitable for every downstream consumer: parser,
 * fingerprinter, format detector, geometry processor. Each downstream uses
 * `new Uint8Array(buffer)` or works on the view directly, both of which
 * accept SAB-backed views.
 *
 * Cache writes (`saveToCache`) and server uploads do their own copy via
 * structured clone or `Blob`, so SAB ownership doesn't leak into IndexedDB
 * or `fetch`.
 */

import { yieldToTask } from '@ifc-lite/data';

// `STREAM_SAB_THRESHOLD` lives in `ifcConfig`, but importing that module
// eagerly drags in `import.meta.env.*` (Vite-only) and breaks Node-based
// unit tests. We dereference it lazily inside the public `acquireFileBuffer`
// wrapper so the test entry point (`__acquireFileBufferWithThreshold`) can
// run without ever loading `ifcConfig`.

/** Bytes copied between returns to the event loop while streaming a large file into its buffer. */
export const READ_YIELD_BYTES = 8 * 1024 * 1024;

export interface AcquiredBuffer {
  /**
   * Underlying buffer. Either a `SharedArrayBuffer` (large files when SAB is
   * supported) or an `ArrayBuffer` (small files, or environments without
   * cross-origin isolation).
   */
  buffer: ArrayBuffer | SharedArrayBuffer;
  /** Zero-copy view over `buffer`. Pass this to consumers expecting bytes. */
  view: Uint8Array;
  /** Whether the underlying buffer is a SharedArrayBuffer. */
  isShared: boolean;
}

function sharedArrayBufferAvailable(): boolean {
  if (typeof SharedArrayBuffer === 'undefined') return false;
  // `crossOriginIsolated` is the canonical gate; some early implementations
  // lack the global, hence the `?? true` permissiveness — if SAB *exists* in
  // scope the environment is generally COI-enabled.
  const coi = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated;
  return coi !== false;
}

/**
 * Internal entry point that accepts an injected threshold. Production code
 * should call `acquireFileBuffer` (which uses `STREAM_SAB_THRESHOLD` from
 * `ifcConfig`). Tests use this overload so they can exercise the streaming
 * branch without allocating a multi-hundred-MB buffer.
 */
export async function __acquireFileBufferWithThreshold(
  file: File,
  threshold: number,
  signal?: AbortSignal,
): Promise<AcquiredBuffer> {
  signal?.throwIfAborted();
  const useSharedStream =
    file.size >= threshold
    && sharedArrayBufferAvailable()
    && typeof file.stream === 'function';

  // Trassia (0085): a large file is read in chunks even without a SAB, so a Cancel stops the read.
  if (!useSharedStream && (!signal || file.size < threshold || typeof file.stream !== 'function')) {
    const buffer = await file.arrayBuffer();
    signal?.throwIfAborted();
    return {
      buffer,
      view: new Uint8Array(buffer),
      isShared: false,
    };
  }

  const buffer = useSharedStream ? new SharedArrayBuffer(file.size) : new ArrayBuffer(file.size);
  const view = new Uint8Array(buffer);
  const reader = (file.stream() as ReadableStream<Uint8Array>).getReader();
  const abort = () => { void reader.cancel(signal?.reason).catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  let offset = 0;
  let sinceYield = 0;

  try {
    // Stream chunks from the File directly into the SAB. No intermediate
    // ArrayBuffer means peak memory is ~`fileSize` instead of `2 × fileSize`
    // at this entry point.
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      if (offset + value.byteLength > buffer.byteLength) {
        // Defensive: file grew while reading (rare, but possible on local
        // disks with active writes). Truncate to the SAB size we promised.
        view.set(value.subarray(0, buffer.byteLength - offset), offset);
        offset = buffer.byteLength;
        break;
      }
      view.set(value, offset);
      offset += value.byteLength;
      // Chunks that are already buffered resolve as microtasks, so without this the whole read is one long
      // main-thread task (BWK, 327 MB: 250-300 ms) that holds back everything else the load started, such
      // as the renderer's device response and the cache lookup.
      sinceYield += value.byteLength;
      if (sinceYield >= READ_YIELD_BYTES) {
        sinceYield = 0;
        await yieldToTask();
      }
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    // releaseLock can throw if the reader is already closed/released by the
    // platform after a stream error. The lock is gone either way, so cleanup
    // is safe to swallow here. (CR feedback on #627.)
    try { reader.releaseLock(); } catch { /* swallow-ok: stream lock release during error cleanup */ }
  }

  // Early EOF leaves the buffer incomplete. Use the same read error as the
  // browser so the loader can tell the user to reopen the file.
  if (offset !== buffer.byteLength) {
    throw new DOMException(
      `acquireFileBuffer: short read for ${file.name} (got ${offset} of ${buffer.byteLength} bytes)`,
      'NotReadableError',
    );
  }

  return {
    buffer,
    view,
    isShared: useSharedStream,
  };
}

/**
 * Reads `file` into an in-memory buffer. Streams chunks into a pre-sized
 * `SharedArrayBuffer` for files ≥ `STREAM_SAB_THRESHOLD` when SAB is
 * available and `allowShared`, otherwise falls back to `await file.arrayBuffer()`.
 * Pass `allowShared: false` for JSON (IFCX): decoding a SAB-backed view
 * needs a full-file scratch copy on top of the string (#647).
 */
export async function acquireFileBuffer(file: File, allowShared = true, signal?: AbortSignal): Promise<AcquiredBuffer> {
  // Lazy import keeps Node-based test runs out of the Vite `import.meta.env`
  // path that `ifcConfig` evaluates at module-load time.
  const { STREAM_SAB_THRESHOLD } = await import('./ifcConfig.js');
  return __acquireFileBufferWithThreshold(file, allowShared ? STREAM_SAB_THRESHOLD : Number.POSITIVE_INFINITY, signal);
}
