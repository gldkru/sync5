import { useState, useEffect } from "react";
import { Hash, Users, UserPlus, Check, X } from "lucide-react";
import { useSyncStore } from "../stores/sync";

interface DiscoverChannel {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  isMember: boolean;
}

interface Props {
  onClose: () => void;
  onJoined: (channelId: string) => void;
}

export function DiscoverChannels({ onClose, onJoined }: Props) {
  const [channels, setChannels] = useState<DiscoverChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState<string | null>(null);
  const sync = useSyncStore((state) => state.sync);

  useEffect(() => {
    fetchChannels();
  }, []);

  const fetchChannels = async () => {
    try {
      const response = await fetch(
        "http://localhost:4000/api/channels/discover",
        {
          credentials: "include",
        }
      );
      if (response.ok) {
        const data = await response.json();
        setChannels(data.channels);
      }
    } catch (error) {
      console.error("Failed to fetch channels:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleJoin = async (channelId: string) => {
    setJoining(channelId);
    try {
      const response = await fetch(
        `http://localhost:4000/api/channels/${channelId}/join`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      if (response.ok) {
        // Update local state
        setChannels((prev) =>
          prev.map((ch) =>
            ch.id === channelId ? { ...ch, isMember: true } : ch
          )
        );
        // Sync to get channel data locally
        await sync();
        onJoined(channelId);
      }
    } catch (error) {
      console.error("Failed to join channel:", error);
    } finally {
      setJoining(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-lg w-full max-w-md max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-700">
          <h2 className="text-lg font-semibold">Discover Channels</h2>
          <button onClick={onClose} className="p-1 hover:bg-gray-700 rounded">
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-blue-500" />
            </div>
          ) : channels.length === 0 ? (
            <p className="text-center text-gray-400 py-8">
              No channels available
            </p>
          ) : (
            <div className="space-y-2">
              {channels.map((channel) => (
                <div
                  key={channel.id}
                  className="flex items-center justify-between p-3 bg-gray-700/50 rounded-lg"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 bg-gray-600 rounded-lg flex items-center justify-center flex-shrink-0">
                      <Hash size={20} className="text-gray-400" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-medium truncate">{channel.name}</h3>
                      <div className="flex items-center gap-2 text-sm text-gray-400">
                        <Users size={14} />
                        <span>{channel.memberCount} members</span>
                      </div>
                    </div>
                  </div>

                  {channel.isMember ? (
                    <span className="flex items-center gap-1 text-green-400 text-sm px-3 py-1">
                      <Check size={16} />
                      Joined
                    </span>
                  ) : (
                    <button
                      onClick={() => handleJoin(channel.id)}
                      disabled={joining === channel.id}
                      className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg text-sm transition-colors"
                    >
                      {joining === channel.id ? (
                        <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-white" />
                      ) : (
                        <>
                          <UserPlus size={16} />
                          Join
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
