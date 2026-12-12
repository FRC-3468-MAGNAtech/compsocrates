"use client";

import { collection, doc, getDoc, onSnapshot, query, where, type Unsubscribe } from "@/lib/firebase/metered";
import { indexFlagStates } from "@/data/cs/scouting";
import type { CsFlagState } from "@/data/cs/types";
import { db } from "@/lib/firebase/client";
import { isQuotaExceeded } from "@/lib/quota";
import { DEFAULT_PROGRAM } from "@/config/programs/types";
import { isQuotaFailure, loadSnapshot, onSnapshotRefreshed, snapshotEnabled, type SnapshotLoad } from "@/lib/snapshot/client";
import type { SnapshotDoc } from "@/lib/snapshot/model";

/**
 * The team's `scoutingFlagStates` documents: ONE listener per team, shared by every reader (read reduction 2a). The entries feed (`lib/scout-entries.ts`) used to own
 * this listener while `lib/practice-extras.ts` read the same collection again with a one-time query, so a page that showed both paid for the documents twice. Now the
 * extras take the documents from the live listener when one is running (`liveFlagDocs`) and only query by themselves when none is.
 *
 * T-240 (b): with the `flags` snapshot switch ON the store is filled from the snapshot route instead (no listener); a Refresh replaces it, and a flag this device writes is
 * read back once (`refreshFlagStateDoc`). Any failure but the quota falls back to the listener. The switch is learned once per page load before either starts.
 */
const FLAG_COLLECTION = "scoutingFlagStates";

type FlagStore = {
  listeners: Set<() => void>;
  states: ReadonlyMap<string, CsFlagState>;
  docs: Record<string, unknown>[];
  /** Served from the snapshot: the documents by id, so a read-back can replace one. Null while the listener is the source. */
  byId: Map<string, Record<string, unknown>> | null;
  /** Resolves with the raw documents at the first snapshot; rejects with the listener's first error. */
  ready: Promise<Record<string, unknown>[]>;
  unsubscribe: Unsubscribe;
};
const flagStores = new Map<string, FlagStore>();

export function subscribeFlagStates(teamId: string, onChange: () => void): Unsubscribe {
  let store = flagStores.get(teamId);
  if (!store) {
    let resolveReady: (docs: Record<string, unknown>[]) => void = () => {};
    let rejectReady: (err: unknown) => void = () => {};
    const ready = new Promise<Record<string, unknown>[]>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    ready.catch(() => {}); // a store nobody asked `liveFlagDocs` about must not raise an unhandled rejection
    const created: FlagStore = { listeners: new Set(), states: new Map(), docs: [], byId: null, ready, unsubscribe: () => {} };
    let ended = false;
    let stopListener: Unsubscribe = () => {};
    let stopRefresh: () => void = () => {};
    const listen = (): Unsubscribe => onSnapshot(
      query(collection(db, FLAG_COLLECTION), where("teamId", "==", teamId)),
      (snap) => {
        created.docs = snap.docs.map((d) => d.data() as Record<string, unknown>);
        created.states = indexFlagStates(created.docs as CsFlagState[]);
        resolveReady(created.docs);
        created.listeners.forEach((listener) => listener());
      },
      (err) => {
        // CS does the same: carry on without flag states.
        console.warn("scoutingFlagStates subscription failed:", err);
        if (!isQuotaExceeded(err)) {
          created.states = new Map(); // quota: keep the last flag states
          created.docs = [];
        }
        rejectReady(err);
        created.listeners.forEach((listener) => listener());
      }
    );
    const startListener = () => {
      created.byId = null;
      stopListener = listen();
    };
    const fromSnapshot = (load: SnapshotLoad) => {
      created.byId = new Map((load.rows as SnapshotDoc[]).map((r) => [r.id, r.data]));
      publish(created);
      resolveReady(created.docs);
    };
    created.unsubscribe = () => {
      ended = true;
      stopListener();
      stopRefresh();
    };
    void snapshotEnabled("flags").then((on) => {
      if (ended) return;
      if (!on) return startListener();
      loadSnapshot("flags", DEFAULT_PROGRAM, teamId).then(
        (load) => {
          if (ended) return;
          if (load.teamId !== teamId) return startListener(); // answered for another team (a switch not caught up yet)
          fromSnapshot(load);
          stopRefresh = onSnapshotRefreshed((dataset, program, next) => {
            if (dataset === "flags" && program === DEFAULT_PROGRAM && next.teamId === teamId && created.byId) fromSnapshot(next);
          });
        },
        (err) => {
          if (ended) return;
          if (!isQuotaFailure(err)) return startListener();
          rejectReady(err); // quota: nothing to show yet; the banner says why
          created.listeners.forEach((listener) => listener());
        }
      );
    });
    flagStores.set(teamId, created);
    store = created;
  }
  const active = store;
  active.listeners.add(onChange);
  return () => {
    active.listeners.delete(onChange);
    if (active.listeners.size === 0) {
      active.unsubscribe();
      if (flagStores.get(teamId) === active) flagStores.delete(teamId);
    }
  };
}

/** The store's documents and index from its snapshot copy, and every reader told. */
function publish(store: FlagStore): void {
  if (!store.byId) return;
  store.docs = [...store.byId.values()];
  store.states = indexFlagStates(store.docs as CsFlagState[]);
  store.listeners.forEach((listener) => listener());
}

/**
 * After this device wrote one flag-state document: a store served from the snapshot reads it back once and replaces its copy (a listener already sees the write). Never
 * throws: a failed read leaves the snapshot's copy until the next Refresh.
 */
export async function refreshFlagStateDoc(teamId: string, docId: string): Promise<void> {
  const store = flagStores.get(teamId);
  if (!store?.byId) return;
  try {
    const snap = await getDoc(doc(db, FLAG_COLLECTION, docId));
    if (!store.byId) return;
    if (snap.exists()) store.byId.set(docId, snap.data() as Record<string, unknown>);
    else store.byId.delete(docId);
    publish(store);
  } catch (err) {
    console.warn("scoutingFlagStates read-back failed:", err instanceof Error ? err.message : err);
  }
}

export function currentFlagStates(teamId: string): ReadonlyMap<string, CsFlagState> {
  return flagStores.get(teamId)?.states ?? new Map();
}

/**
 * The team's raw flag-state documents from the listener that is ALREADY running for it (null when none is: the caller then makes its own one-time read). Waits for the
 * listener's first snapshot, so the answer is never an empty list that only means "not loaded yet". Rejects with the listener's error.
 */
export function liveFlagDocs(teamId: string): Promise<Record<string, unknown>[]> | null {
  return flagStores.get(teamId)?.ready ?? null;
}
