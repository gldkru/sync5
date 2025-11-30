import { useState, useEffect, useCallback } from "react";
import { useNavigate, useParams, Outlet } from "react-router-dom";
import { Hash, Plus, LogOut, Menu, X, Compass } from "lucide-react";
import { type LocalChannel } from "../lib/db";
import { signOut, useSession } from "../lib/auth";
import { SyncIndicator } from "./SyncIndicator";
import { useSyncStore } from "../stores/sync";
import { useWebSocket } from "../hooks/useWebSocket";
import { DiscoverChannels } from "./DiscoverChannels";
import { dbService } from "../lib/dexie-db-service";

export function ChatLayout() {
  const navigate = useNavigate();
  const { channelId } = useParams();
  const { data: session } = useSession();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [showDiscover, setShowDiscover] = useState(false);
  const [channels, setChannels] = useState<LocalChannel[]>([]);
  const sync = useSyncStore((state) => state.sync);
  const initialize = useSyncStore((state) => state.initialize);
  const addRefreshCallback = useSyncStore((state) => state.addRefreshCallback);
  const removeRefreshCallback = useSyncStore(
    (state) => state.removeRefreshCallback
  );

  // Refresh channels function
  const refreshChannels = useCallback(async () => {
    const channelsList = await dbService.getChannels();
    setChannels(channelsList);
  }, []);

  // Register refresh callback
  useEffect(() => {
    addRefreshCallback(refreshChannels);
    return () => removeRefreshCallback(refreshChannels);
  }, [addRefreshCallback, removeRefreshCallback, refreshChannels]);

  // Initialize sync and perform initial sync on mount
  useEffect(() => {
    initialize();
    sync();
  }, [initialize]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load channels from local DB
  useEffect(() => {
    const loadChannels = async () => {
      const channelsList = await dbService.getChannels();
      setChannels(channelsList);
    };
    loadChannels();
  }, []);

  // WebSocket connection - use session token for authentication
  const { subscribeToChannel, unsubscribeFromChannel, isConnected } =
    useWebSocket(session?.session?.token ?? null);

  // Subscribe to active channel
  useEffect(() => {
    if (channelId && isConnected) {
      subscribeToChannel(channelId);
      return () => unsubscribeFromChannel(channelId);
    }
  }, [channelId, isConnected, subscribeToChannel, unsubscribeFromChannel]);

  // WebSocket connection - use session ID as identifier

  const handleCreateChannel = async () => {
    if (!newChannelName.trim()) return;

    const tempId = `temp-channel-${Date.now()}`;
    const now = new Date().toISOString();

    // Optimistic update - add channel to local DB immediately
    const optimisticChannel: LocalChannel = {
      id: tempId,
      name: newChannelName,
      description: null,
      createdBy: session?.user?.id || "unknown",
      createdAt: now,
      updatedAt: now,
      lastWriteServerVersion: 0,
      deleted: false,
      pendingSync: 1,
    };

    await dbService.saveChannel(optimisticChannel);
    setNewChannelName("");
    setShowNewChannel(false);
    navigate(`/chat/${tempId}`);

    // Let sync engine handle server sync when online
    // If offline, channel stays in pending state until connection restored
    sync();
  };

  const handleSignOut = async () => {
    // Clear cached session data
    localStorage.removeItem("sync5-session-cache");
    await signOut();
    navigate("/login");
  };

  return (
    <div className="flex h-screen bg-gray-900 text-white">
      {/* Mobile sidebar toggle */}
      <button
        className="lg:hidden fixed top-4 left-4 z-50 p-2 bg-gray-800 rounded-lg"
        onClick={() => setSidebarOpen(!sidebarOpen)}
      >
        {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {/* Sidebar */}
      <aside
        className={`
          fixed lg:static inset-y-0 left-0 z-40
          w-64 bg-gray-800 flex flex-col
          transform transition-transform duration-200 ease-in-out
          ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
      >
        {/* Header */}
        <div className="p-4 border-b border-gray-700">
          <h1 className="text-xl font-bold">Sync5 Chat</h1>
          <p className="text-sm text-gray-400 truncate">
            {session?.user?.email}
          </p>
        </div>

        {/* Channels list */}
        <div className="flex-1 overflow-y-auto p-2">
          <div className="flex items-center justify-between px-2 py-1 text-gray-400 text-sm">
            <span>Channels</span>
            <div className="flex gap-1">
              <button
                onClick={() => setShowDiscover(true)}
                className="hover:text-white"
                title="Discover channels"
              >
                <Compass size={16} />
              </button>
              <button
                onClick={() => setShowNewChannel(true)}
                className="hover:text-white"
                title="Create channel"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>

          {showNewChannel && (
            <div className="p-2">
              <input
                type="text"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateChannel()}
                placeholder="Channel name"
                className="w-full px-2 py-1 bg-gray-700 rounded text-sm"
                autoFocus
              />
              <div className="flex gap-1 mt-1">
                <button
                  onClick={handleCreateChannel}
                  className="flex-1 px-2 py-1 bg-blue-600 rounded text-sm hover:bg-blue-700"
                >
                  Create
                </button>
                <button
                  onClick={() => setShowNewChannel(false)}
                  className="px-2 py-1 bg-gray-700 rounded text-sm hover:bg-gray-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {channels?.map((channel) => (
            <button
              key={channel.id}
              onClick={() => {
                navigate(`/chat/${channel.id}`);
                setSidebarOpen(false);
              }}
              className={`
                w-full flex items-center gap-2 px-2 py-1.5 rounded text-sm
                ${channelId === channel.id ? "bg-gray-700 text-white" : "text-gray-400 hover:bg-gray-700 hover:text-white"}
              `}
            >
              <Hash size={16} />
              <span className="truncate">{channel.name}</span>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="p-2 border-t border-gray-700">
          <div className="flex items-center justify-between">
            <SyncIndicator />
            <button
              onClick={handleSignOut}
              className="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded"
              title="Sign out"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 flex flex-col min-w-0">
        <Outlet />
      </main>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 z-30"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Discover channels modal */}
      {showDiscover && (
        <DiscoverChannels
          onClose={() => setShowDiscover(false)}
          onJoined={(channelId) => {
            setShowDiscover(false);
            navigate(`/chat/${channelId}`);
          }}
        />
      )}
    </div>
  );
}
