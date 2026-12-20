"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { SettingsStore } from "./core";

export const useSettingsStore = <T>(store: SettingsStore<T>) => {
  const settings = useSyncExternalStore(
    store.subscribe,
    store.get,
    () => store.definition.defaults as T
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === store.storageKey) {
        store.reload();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [store]);

  return {
    settings,
    setSettings: store.set,
    updateSettings: store.update,
    resetSettings: store.reset,
  };
};
