import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  FLIGHT_STATUS_CHANGED,
  SEAT_BOOKED,
  SEAT_LOCKED,
  SEAT_RELEASED,
  type FlightOccupancyMetricsDTO,
} from '@skysworn/shared';
import { useSeatMapSocket } from '../../hooks/useSeatMapSocket';
import { toApiError, type ApiError } from '../../services/api.client';
import { getFlightMetrics } from '../../services/flights.service';
import { serverNow } from '../../services/serverClock';
import {
  applyEvent,
  expireLocks,
  nextLockExpiry,
  pushFeed,
  snapshotFromMetrics,
  type Applied,
  type DashboardEvent,
  type DashboardSnapshot,
  type FeedEntry,
} from './dashboardEvents';

/** setTimeout fires at once past this delay; a lock never lasts that long anyway. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export interface LiveOccupancyState {
  /** `null` until the first photo arrives. */
  snapshot: DashboardSnapshot | null;
  feed: readonly FeedEntry[];
  /** The first photo failed: there is nothing to show yet. */
  loadError: ApiError | null;
  /** A resync failed: the data on screen may be stale (Q12). */
  syncFailed: boolean;
  connected: boolean;
}

type Action =
  | { type: 'connection'; connected: boolean }
  | { type: 'sync-started' }
  | { type: 'synced'; metrics: FlightOccupancyMetricsDTO; buffered: DashboardEvent[]; at: number }
  | { type: 'sync-failed'; error: ApiError; buffered: DashboardEvent[]; at: number }
  | { type: 'event'; event: DashboardEvent; at: number }
  | { type: 'expire'; now: number };

const INITIAL: LiveOccupancyState = {
  snapshot: null,
  feed: [],
  loadError: null,
  syncFailed: false,
  connected: false,
};

/** Applies `applied` to the state, or returns the very same state when nothing changed. */
function commit(state: LiveOccupancyState, applied: Applied, at: number): LiveOccupancyState {
  if (applied.snapshot === state.snapshot) return state;
  return { ...state, snapshot: applied.snapshot, feed: pushFeed(state.feed, applied.messages, at) };
}

/** Replays the events received while a photo was on its way, in order (Q5). */
function replay(state: LiveOccupancyState, events: DashboardEvent[], at: number) {
  return events.reduce((current, event) => {
    if (!current.snapshot) return current;
    return commit(current, applyEvent(current.snapshot, event), at);
  }, state);
}

function reducer(state: LiveOccupancyState, action: Action): LiveOccupancyState {
  switch (action.type) {
    case 'connection':
      return { ...state, connected: action.connected };
    case 'sync-started':
      return state.loadError ? { ...state, loadError: null } : state;
    case 'synced': {
      // The photo itself never reaches the feed: only the events after it do (Q6).
      const fresh = {
        ...state,
        snapshot: snapshotFromMetrics(action.metrics),
        loadError: null,
        syncFailed: false,
      };
      return replay(fresh, action.buffered, action.at);
    }
    case 'sync-failed':
      if (!state.snapshot) return { ...state, loadError: action.error };
      return replay({ ...state, syncFailed: true }, action.buffered, action.at);
    case 'event':
      if (!state.snapshot) return state;
      return commit(state, applyEvent(state.snapshot, action.event), action.at);
    case 'expire':
      if (!state.snapshot) return state;
      return commit(state, expireLocks(state.snapshot, action.now), action.now);
  }
}

/**
 * The live dashboard state of one flight. The photo is asked for each time the server confirms
 * the room join (D1): on the first join it is the initial load, on later ones the resync. The
 * events that arrive meanwhile wait in a buffer and are replayed over the photo (Q5).
 */
export function useLiveOccupancy(flightId: string) {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  /** The events received during a request; `null` when none is on its way. */
  const buffer = useRef<DashboardEvent[] | null>(null);
  const request = useRef<AbortController | null>(null);

  const sync = useCallback(() => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    // A request that replaces an aborted one keeps its events: replaying older events, in order,
    // still ends on the latest state of each seat.
    buffer.current ??= [];
    dispatch({ type: 'sync-started' });

    const settle = (action: (buffered: DashboardEvent[]) => Action) => {
      if (controller.signal.aborted) return;
      const buffered = buffer.current ?? [];
      buffer.current = null;
      dispatch(action(buffered));
    };
    getFlightMetrics(flightId, controller.signal)
      .then((metrics) =>
        settle((buffered) => ({ type: 'synced', metrics, buffered, at: serverNow() })),
      )
      .catch((error: unknown) =>
        settle((buffered) => ({
          type: 'sync-failed',
          error: toApiError(error),
          buffered,
          at: serverNow(),
        })),
      );
  }, [flightId]);

  useEffect(() => () => request.current?.abort(), []);

  const receive = (event: DashboardEvent) => {
    if (buffer.current) {
      buffer.current.push(event);
      return;
    }
    dispatch({ type: 'event', event, at: serverNow() });
  };

  useSeatMapSocket(flightId, {
    onSeatLocked: (payload) => receive({ type: SEAT_LOCKED, payload }),
    onSeatReleased: (payload) => receive({ type: SEAT_RELEASED, payload }),
    onSeatBooked: (payload) => receive({ type: SEAT_BOOKED, payload }),
    onStatusChanged: (payload) => receive({ type: FLIGHT_STATUS_CHANGED, payload }),
    onConnectionChange: (connected) => {
      dispatch({ type: 'connection', connected });
      if (connected) sync();
    },
  });

  // Local expiry (Q4): the earliest lock is released on time on the server clock.
  const expiry = state.snapshot ? nextLockExpiry(state.snapshot) : null;
  useEffect(() => {
    if (expiry === null) return;
    const delay = Math.min(Math.max(0, expiry - serverNow()), MAX_TIMER_MS);
    const timer = setTimeout(() => dispatch({ type: 'expire', now: serverNow() }), delay);
    return () => clearTimeout(timer);
  }, [expiry]);

  return { ...state, retry: sync };
}
