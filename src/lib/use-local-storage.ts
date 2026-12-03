"use client";

import { useCallback, useSyncExternalStore } from "react";

const memoryFallback = new Map<string, string>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const handleStorage = () => callback();
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function useLocalStorageString(
  key: string,
  defaultValue: string
): [string, (nextValue: string) => void] {
  const getSnapshot = useCallback(() => {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored !== null) return stored;
    } catch {
      // Ignore storage access errors
    }
    return memoryFallback.get(key) ?? defaultValue;
  }, [key, defaultValue]);

  const getServerSnapshot = useCallback(() => defaultValue, [defaultValue]);

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback(
    (nextValue: string) => {
      memoryFallback.set(key, nextValue);
      try {
        window.localStorage.setItem(key, nextValue);
      } catch {
        // Ignore storage write errors
      }
      notifyListeners();
    },
    [key]
  );

  return [value, setValue];
}
