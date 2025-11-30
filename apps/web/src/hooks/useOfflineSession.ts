import { useSession } from "../lib/auth";
import { useEffect, useState, useMemo, useCallback } from "react";

interface CachedSession {
  user: {
    id: string;
    email: string;
    name: string;
  };
  session: {
    id: string;
    expiresAt: number;
  };
  cachedAt: number;
}

const CACHE_KEY = "sync5-session-cache";
const CACHE_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days

export function useOfflineSession() {
  const { data: serverSession, isPending, error } = useSession();
  const [cachedSession, setCachedSession] = useState<CachedSession | null>(
    null
  );

  // Read cached session on mount and when forced
  const refreshCachedSession = useCallback((): CachedSession | null => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed: CachedSession = JSON.parse(cached);
        const now = Date.now();

        // Check if cache is still valid
        if (
          now - parsed.cachedAt < CACHE_DURATION &&
          parsed.session.expiresAt > now
        ) {
          return parsed;
        } else {
          // Clear expired cache
          localStorage.removeItem(CACHE_KEY);
          return null;
        }
      }
    } catch (error) {
      console.error("Failed to load cached session:", error);
      localStorage.removeItem(CACHE_KEY);
    }
    return null;
  }, []);

  // Initialize cached session on mount
  useEffect(() => {
    setCachedSession(refreshCachedSession());
  }, [refreshCachedSession]);

  // Update cache when server session is available
  useEffect(() => {
    if (serverSession && !error) {
      const cacheData: CachedSession = {
        user: serverSession.user,
        session: {
          id: serverSession.session.id,
          expiresAt: new Date(serverSession.session.expiresAt).getTime(),
        },
        cachedAt: Date.now(),
      };

      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
        setCachedSession(cacheData);
      } catch (error) {
        console.error("Failed to cache session:", error);
      }
    }
  }, [serverSession, error]);

  // Revalidate session when coming back online
  useEffect(() => {
    const handleOnline = () => {
      // When coming back online, the useSession hook will automatically revalidate
      // If the cached session is invalid server-side, serverSession will become null
      // and the user will be redirected to login
      setCachedSession(refreshCachedSession());
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [refreshCachedSession]);

  // Clear cache on sign out
  const clearCache = useCallback(() => {
    localStorage.removeItem(CACHE_KEY);
    setCachedSession(null);
  }, []);

  // Derive isUsingCache from current state
  const isUsingCache = useMemo(() => {
    const isOnline = navigator.onLine;
    return !isOnline && !!cachedSession && !serverSession;
  }, [cachedSession, serverSession]);

  // Determine which session to use
  const session = useMemo(() => {
    const isOnline = navigator.onLine;

    if (isOnline) {
      // Online: use server session
      return serverSession || null;
    } else {
      // Offline: use cached session if available
      return cachedSession || null;
    }
  }, [serverSession, cachedSession]);

  const sessionIsPending = useMemo(() => {
    const isOnline = navigator.onLine;
    if (isOnline) {
      return isPending;
    }
    // Offline: not pending
    return false;
  }, [isPending]);

  const sessionError = useMemo(() => {
    const isOnline = navigator.onLine;
    if (isOnline) {
      return error;
    }
    // Offline: no error if using cache
    return cachedSession ? null : error;
  }, [error, cachedSession]);

  return {
    data: session,
    isPending: sessionIsPending,
    error: sessionError,
    isUsingCache,
    clearCache,
  };
}
