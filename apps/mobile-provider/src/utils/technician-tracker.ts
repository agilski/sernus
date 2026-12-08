/**
 * Live location while a booking is On the way.
 *
 * Start with the expo-location implementation behind this interface. If real
 * devices show gaps (aggressive Android battery managers), swap in a native
 * Kotlin module or a paid library without touching callers.
 */
export interface TrackedPoint {
  clientPointId: string;
  lat: number;
  lng: number;
  accuracy?: number;
  recordedAt: string;
}

/**
 * What the On the way screen shows about sharing location.
 * `lastPointAt` (UTC ISO string) lets the screen warn when points stop arriving.
 */
export type TrackerStatus =
  | { state: 'idle' }
  | { state: 'running'; bookingId: string; lastPointAt?: string }
  | { state: 'permission_denied' }
  | { state: 'error'; reason: string };

export interface TechnicianTracker {
  /** Starts a foreground location service scoped to one booking. */
  start(bookingId: string, trackingToken: string): Promise<void>;
  /** Stops the service and flushes buffered points. */
  stop(): Promise<void>;
  getStatus(): Promise<TrackerStatus>;
}
