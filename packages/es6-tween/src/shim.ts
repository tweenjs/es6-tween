/**
 * Callback invoked on the next frame.
 *
 * @param time - Timestamp of the frame in milliseconds
 */
export type FrameCallback = (time: number) => unknown;

/** Opaque handle of a scheduled frame, as returned by the host scheduler. */
export type FrameHandle = ReturnType<typeof setTimeout> | number;

/**
 * Schedules a callback for the next frame.
 *
 * @param callback - Callback to invoke
 * @returns Handle to cancel the frame with
 */
export type RequestFrame = (callback: FrameCallback) => FrameHandle;

/**
 * Cancels a frame scheduled with {@link RequestFrame}.
 *
 * @param handle - Handle of the frame; `undefined` is ignored
 */
export type CancelFrame = (handle: FrameHandle | undefined) => void;

/** The parts of Node.js' `process` the library reads. */
export interface HostProcess {
  /** High-resolution clock: `[seconds, nanoseconds]` */
  hrtime?: () => [number, number];
  /** Versions of the runtime; Electron is detected through it */
  versions?: { electron?: string | undefined };
}

/** The host environment: the global object of a browser, worker or Node.js. */
export type Host = typeof globalThis & { process?: HostProcess };

declare const global: Host | undefined;

/** Global object of the host: `self`, `window`, `global` or `globalThis`. */
export const root: Host =
  typeof self !== 'undefined'
    ? self
    : typeof window !== 'undefined'
      ? window
      : typeof global !== 'undefined'
        ? global
        : globalThis;

// Looked up dynamically: the function is absent outside of browsers even
// though the DOM typings always declare it.
const hostRequestFrame: RequestFrame | undefined = root.requestAnimationFrame;
const hostCancelFrame: ((handle: number) => void) | undefined =
  root.cancelAnimationFrame;

/**
 * Schedules a callback for the next frame. Falls back to a 60 fps timer
 * where the host has no `requestAnimationFrame` (Node.js).
 */
export const requestAnimationFrame: RequestFrame =
  hostRequestFrame || ((fn) => root.setTimeout(fn, 50 / 3));

/** Cancels a frame scheduled with {@link requestAnimationFrame}. */
export const cancelAnimationFrame: CancelFrame =
  (hostCancelFrame as CancelFrame | undefined) ||
  ((id) => root.clearTimeout(id));
