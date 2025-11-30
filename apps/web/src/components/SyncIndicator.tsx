import { Cloud, CloudOff, RefreshCw, AlertCircle, Check } from "lucide-react";
import { useSyncStore } from "../stores/sync";
import { useMemo, useEffect, useState } from "react";

export function SyncIndicator() {
  const { status, pendingChanges, isOnline, lastSyncedAt, error, sync } =
    useSyncStore();
  const [currentTime, setCurrentTime] = useState(() => Date.now());

  // Update time every minute for relative time display
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 60000); // Update every minute

    return () => clearInterval(interval);
  }, []);

  const icon = useMemo(() => {
    if (!isOnline) return <CloudOff className="w-4 h-4" />;
    switch (status) {
      case "syncing":
        return <RefreshCw className="w-4 h-4 animate-spin" />;
      case "error":
        return <AlertCircle className="w-4 h-4" />;
      default:
        return pendingChanges > 0 ? (
          <Cloud className="w-4 h-4" />
        ) : (
          <Check className="w-4 h-4" />
        );
    }
  }, [isOnline, status, pendingChanges]);

  const statusText = useMemo(() => {
    if (!isOnline) return "Offline";
    switch (status) {
      case "syncing":
        return "Syncing...";
      case "error":
        return error || "Sync error";
      default:
        if (pendingChanges > 0) {
          return `${pendingChanges} pending`;
        }
        if (lastSyncedAt) {
          const ago = Math.round((currentTime - lastSyncedAt) / 1000);
          if (ago < 60) return "Synced just now";
          if (ago < 3600) return `Synced ${Math.round(ago / 60)}m ago`;
          return `Synced ${Math.round(ago / 3600)}h ago`;
        }
        return "Synced";
    }
  }, [isOnline, status, error, pendingChanges, lastSyncedAt, currentTime]);

  const statusColor = useMemo(() => {
    if (!isOnline) return "text-orange-500 bg-orange-100 dark:bg-orange-900/30";
    switch (status) {
      case "syncing":
        return "text-blue-500";
      case "error":
        return "text-red-500";
      default:
        return pendingChanges > 0 ? "text-yellow-500" : "text-green-500";
    }
  }, [isOnline, status, pendingChanges]);

  return (
    <button
      onClick={() => sync()}
      disabled={!isOnline || status === "syncing"}
      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors
        ${statusColor}
        hover:bg-gray-100 dark:hover:bg-gray-800
        disabled:cursor-not-allowed disabled:opacity-50`}
      title={error || "Click to sync"}
    >
      {icon}
      <span className="hidden sm:inline">{statusText}</span>
    </button>
  );
}
