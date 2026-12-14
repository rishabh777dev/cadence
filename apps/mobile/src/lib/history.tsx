/**
 * Dictation history for Cadence Mobile.
 * Keeps a local store in AsyncStorage, and automatically synchronizes
 * with Supabase `cadence_history` whenever the user is signed in.
 */

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { getJsonPref, setJsonPref } from "./storage";
import { supabase } from "./supabase";

export const HISTORY_MAX = 500;

export interface HistoryEntry {
  id: string;
  /** Final transcript, after AI cleanup and local dictionary replacement. */
  text: string;
  /** Unix epoch (ms) when the dictation completed. */
  createdAt: number;
  /** Recording length in milliseconds. */
  durationMs: number;
  /** Optional metadata for Magic Edit */
  type?: "magic-edit" | "magic-generate" | "dictation";
  instruction?: string;
  sourceText?: string;
}

export interface HistoryMeta {
  type?: "magic-edit" | "magic-generate" | "dictation";
  instruction?: string;
  sourceText?: string;
}

const HISTORY_KEY = "history";

function newId(): string {
  // RFC 4122 v4 UUID so client IDs match Supabase UUID primary keys cleanly
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

interface HistoryContextValue {
  history: HistoryEntry[];
  ready: boolean;
  addHistory: (text: string, durationMs: number, meta?: HistoryMeta) => void;
  removeHistory: (id: string) => void;
  clearHistory: () => void;
}

const HistoryContext = createContext<HistoryContextValue | null>(null);

export function HistoryProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [ready, setReady] = useState(false);

  const syncFromCloud = useCallback(async (localSnapshot?: HistoryEntry[]) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data, error } = await supabase
        .from("cadence_history")
        .select("id, text, duration_ms, created_at")
        .order("created_at", { ascending: false })
        .limit(100);

      if (!error && data && data.length > 0) {
        const cloudEntries: HistoryEntry[] = data.map((row) => ({
          id: row.id,
          text: row.text,
          createdAt: new Date(row.created_at).getTime(),
          durationMs: row.duration_ms || 0,
        }));

        setHistory((prev) => {
          const base = localSnapshot ?? prev;
          const byId = new Map<string, HistoryEntry>();
          for (const item of base) {
            byId.set(item.id, item);
          }
          // Merge local entries (which may have magic-edit metadata) + cloud rows
          const map = new Map<string, HistoryEntry>();
          for (const item of [...base, ...cloudEntries]) {
            const existing = byId.get(item.id);
            const dedupeKey = `${item.text}_${Math.floor(item.createdAt / 5000)}`;
            if (
              !map.has(dedupeKey) ||
              existing?.instruction ||
              existing?.type
            ) {
              map.set(dedupeKey, existing ?? item);
            }
          }
          const merged = Array.from(map.values())
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, HISTORY_MAX);

          void setJsonPref(HISTORY_KEY, merged);
          return merged;
        });
      }
    } catch {
      // Offline
    }
  }, []);

  // Load from local storage, sync with Supabase, and re-sync when signing in
  useEffect(() => {
    let active = true;
    (async () => {
      const stored = await getJsonPref<HistoryEntry[]>(HISTORY_KEY, []);
      if (!active) return;
      setHistory(stored);
      setReady(true);
      await syncFromCloud(stored);
    })();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        active &&
        session?.user &&
        (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")
      ) {
        void syncFromCloud();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [syncFromCloud]);

  const value = useMemo<HistoryContextValue>(
    () => ({
      history,
      ready,
      addHistory: (text, durationMs, meta) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        const entry: HistoryEntry = {
          id: newId(),
          text: trimmed,
          createdAt: Date.now(),
          durationMs,
          type: meta?.type,
          instruction: meta?.instruction,
          sourceText: meta?.sourceText,
        };
        setHistory((prev) => {
          const next = [entry, ...prev].slice(0, HISTORY_MAX);
          void setJsonPref(HISTORY_KEY, next);
          return next;
        });

        // Sync to Supabase in background
        void (async () => {
          try {
            const {
              data: { user },
            } = await supabase.auth.getUser();
            if (user) {
              const { data: inserted } = await supabase
                .from("cadence_history")
                .insert({
                  id: entry.id,
                  user_id: user.id,
                  text: trimmed,
                  duration_ms: durationMs,
                })
                .select("id")
                .maybeSingle();
              if (inserted?.id && inserted.id !== entry.id) {
                setHistory((prev) => {
                  const next = prev.map((e) =>
                    e.id === entry.id ? { ...e, id: inserted.id } : e,
                  );
                  void setJsonPref(HISTORY_KEY, next);
                  return next;
                });
              }
            }
          } catch {
            // Non-blocking
          }
        })();
      },
      removeHistory: (id) => {
        setHistory((prev) => {
          const next = prev.filter((e) => e.id !== id);
          void setJsonPref(HISTORY_KEY, next);
          return next;
        });
        void (async () => {
          try {
            await supabase.from("cadence_history").delete().eq("id", id);
          } catch {
            // Non-blocking
          }
        })();
      },
      clearHistory: () => {
        setHistory([]);
        void setJsonPref(HISTORY_KEY, []);
        void (async () => {
          try {
            const {
              data: { user },
            } = await supabase.auth.getUser();
            if (user) {
              await supabase
                .from("cadence_history")
                .delete()
                .eq("user_id", user.id);
            }
          } catch {
            // Non-blocking
          }
        })();
      },
    }),
    [history, ready],
  );

  return (
    <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>
  );
}

export function useHistory(): HistoryContextValue {
  const ctx = useContext(HistoryContext);
  if (!ctx) {
    throw new Error("useHistory must be used within a HistoryProvider");
  }
  return ctx;
}
