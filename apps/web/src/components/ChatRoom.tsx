import { useState, useEffect, useRef } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useParams } from "react-router-dom";
import { Send, Hash } from "lucide-react";
import { type LocalMessage } from "../lib/db";
import { dbService } from "../lib/dexie-db-service";
import { useSession } from "../lib/auth";
import { useSyncStore } from "../stores/sync";

export function ChatRoom() {
  const { channelId } = useParams<{ channelId: string }>();
  const { data: session } = useSession();
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const sync = useSyncStore((state) => state.sync);

  // Reactive queries
  const channel = useLiveQuery(
    () => (channelId ? dbService.getChannel(channelId) : undefined),
    [channelId]
  );

  const messages = useLiveQuery(
    () => (channelId ? dbService.getMessagesByChannel(channelId) : []),
    [channelId]
  );

  // Initial sync on mount / channel change
  useEffect(() => {
    if (channelId) {
      sync(channelId);
    }
  }, [channelId, sync]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async () => {
    if (!message.trim() || !channelId || !session?.user || isSending) return;

    setIsSending(true);
    const tempId = `temp-${Date.now()}`;
    const now = new Date().toISOString();

    // Optimistic update - add message to local DB immediately
    const optimisticMessage: LocalMessage = {
      id: tempId,
      channelId,
      userId: session.user.id,
      content: message,
      createdAt: now,
      updatedAt: now,
      lastWriteServerVersion: 0,
      deleted: false,
      pendingSync: 1,
      localId: tempId,
      user: {
        id: session.user.id,
        name: session.user.name,
      },
    };

    await dbService.saveMessage(optimisticMessage);
    setMessage("");

    try {
      // Let sync engine handle server sync when online
      // If offline, message stays in pending state until connection restored
      await sync();
    } catch (error) {
      console.error("[ChatRoom] Sync failed after sending message:", error);
      // Message stays in pending state for later sync
    } finally {
      setIsSending(false);
    }
  };

  if (!channelId) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-500">
        Select a channel to start chatting
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Channel header */}
      <div className="px-4 py-3 border-b border-gray-700 flex items-center gap-2">
        <Hash size={20} className="text-gray-400" />
        <h2 className="font-semibold">{channel?.name || "Loading..."}</h2>
        {channel?.description && (
          <span className="text-gray-500 text-sm ml-2">
            {channel.description}
          </span>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages?.map((msg) => (
          <MessageItem
            key={msg.id}
            message={msg}
            isOwn={msg.userId === session?.user?.id}
          />
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-4 border-t border-gray-700">
        <div className="flex gap-2">
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleSend()}
            placeholder={`Message #${channel?.name || "channel"}`}
            className="flex-1 px-4 py-2 bg-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            disabled={isSending}
          />
          <button
            onClick={handleSend}
            disabled={!message.trim() || isSending}
            className="px-4 py-2 bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Send size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageItem({
  message,
  isOwn,
}: {
  message: LocalMessage;
  isOwn: boolean;
}) {
  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
      <div
        className={`
          max-w-[70%] rounded-lg px-4 py-2
          ${isOwn ? "bg-blue-600" : "bg-gray-700"}
          ${message.pendingSync ? "opacity-70" : ""}
        `}
      >
        {!isOwn && (
          <div className="text-sm font-medium text-blue-400 mb-1">
            {message.user?.name || "Unknown"}
          </div>
        )}
        <p className="break-words">{message.content}</p>
        <div className="text-xs text-gray-400 mt-1 flex items-center gap-1">
          <span>{time}</span>
          {message.pendingSync === 1 && <span>• Sending...</span>}
        </div>
      </div>
    </div>
  );
}
