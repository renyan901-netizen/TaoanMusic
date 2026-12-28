import React, { useEffect, useRef, useState } from 'react';
import { useListenTogetherStore, type RoomChatMessage } from '../../store/useListenTogetherStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { listenTogether } from '../../core/listenTogether';

interface FlyingDanmaku {
  id: string;
  sender: string;
  text: string;
  isHost: boolean;
  lane: number; // 0 | 1 | 2
  durationSec: number;
}

export const ListenTogetherDanmaku: React.FC = () => {
  const connected = useListenTogetherStore((s) => s.connected);
  const danmakuEnabled = useListenTogetherStore((s) => s.danmakuEnabled);
  const chatMessages = useListenTogetherStore((s) => s.chatMessages);
  useListenTogetherStore((s) => s.partnerRemarks);
  const getPartnerDisplayName = useListenTogetherStore((s) => s.getPartnerDisplayName);
  const openSheet = usePlayerStore((s) => s.openSheet);

  const [flying, setFlying] = useState<FlyingDanmaku[]>([]);
  const [replyTarget, setReplyTarget] = useState<{ sender: string; text: string } | null>(null);
  const [replyInput, setReplyInput] = useState('');

  const seenIdsRef = useRef<Set<string>>(new Set());
  const laneCursorRef = useRef(0);
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const clearAllTimers = () => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current.clear();
  };

  // Cleanup timers on unmount
  useEffect(() => () => clearAllTimers(), []);

  // Reset seen history on room disconnect so reconnecting never replays stale history as danmaku
  useEffect(() => {
    if (!connected) {
      clearAllTimers();
      seenIdsRef.current.clear();
      setFlying([]);
      setReplyTarget(null);
    }
  }, [connected]);

  // Spawn flying danmaku ONLY for newly received real-time messages (< 10s old)
  useEffect(() => {
    if (!connected || !danmakuEnabled || !chatMessages.length) {
      for (const m of chatMessages) seenIdsRef.current.add(m.id);
      return;
    }

    const now = Date.now();
    const fresh: RoomChatMessage[] = [];
    for (const m of chatMessages) {
      if (seenIdsRef.current.has(m.id)) continue;
      seenIdsRef.current.add(m.id);
      // Skip old history messages replayed on join/reconnect
      if (now - m.ts <= 10000) {
        fresh.push(m);
      }
    }
    if (!fresh.length) return;

    const spawned: FlyingDanmaku[] = fresh.map((m) => {
      const lane = laneCursorRef.current % 3;
      laneCursorRef.current += 1;
      const displaySender = getPartnerDisplayName({ name: m.sender });
      const len = m.text.length + displaySender.length;
      const durationSec = Math.min(10.5, Math.max(6.8, 6.2 + len * 0.11));
      return {
        id: m.id,
        sender: displaySender,
        text: m.text,
        isHost: m.isHost,
        lane,
        durationSec,
      };
    });

    setFlying((prev) => [...prev, ...spawned].slice(-12));

    // Independent fallback cleanup timers (not cancelled when subsequent messages arrive)
    for (const item of spawned) {
      const t = setTimeout(() => {
        timersRef.current.delete(t);
        setFlying((prev) => prev.filter((x) => x.id !== item.id));
      }, Math.ceil(item.durationSec * 1000) + 600);
      timersRef.current.add(t);
    }
  }, [connected, danmakuEnabled, chatMessages]);

  // Auto-focus reply input when user taps a danmaku
  useEffect(() => {
    if (replyTarget) {
      const t = setTimeout(() => replyInputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [replyTarget]);

  const handleSendReply = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = replyInput.trim();
    if (!trimmed) return;
    const content = replyTarget ? `@${replyTarget.sender} ${trimmed}` : trimmed;
    listenTogether.emitChat(content);
    setReplyInput('');
    setReplyTarget(null);
  };

  if (!connected) return null;

  return (
    <>
      {/* Flying Danmaku Lanes (pointer-events-none wrapper; stage-dark-scope keeps text crisp in Pure White theme) */}
      {danmakuEnabled && flying.length > 0 && (
        <div className="stage-dark-scope fixed inset-x-0 top-0 z-[85] pointer-events-none overflow-hidden" style={{ height: '240px' }}>
          {flying.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setReplyTarget({ sender: item.sender, text: item.text });
                setReplyInput('');
              }}
              onAnimationEnd={() => {
                setFlying((prev) => prev.filter((x) => x.id !== item.id));
              }}
              style={{
                top: `calc(70px + var(--safe-top) + ${item.lane * 42}px)`,
                animationDuration: `${item.durationSec}s`,
              }}
              className="danmaku-fly-pill pointer-events-auto absolute left-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/78 backdrop-blur-md border border-white/30 shadow-lg max-w-[82vw] tap-spring-sm"
            >
              <span
                className={`text-[10.5px] font-bold shrink-0 ${
                  item.isHost ? 'text-amber-300' : 'text-sky-300'
                }`}
              >
                {item.sender}:
              </span>
              <span className="text-[12px] font-medium text-white truncate">{item.text}</span>
              <span className="text-[9px] text-white/60 shrink-0 pl-0.5">回复</span>
            </button>
          ))}
        </div>
      )}

      {/* Quick Reply Bar (opens when tapping any flying danmaku) */}
      {replyTarget && (
        <div
          onClick={() => setReplyTarget(null)}
          className="fixed inset-0 z-[92] bg-black/25 backdrop-blur-[2px] flex flex-col justify-end px-3.5"
          style={{ paddingBottom: 'calc(18px + var(--safe-bottom))' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSendReply}
            className="w-full max-w-[440px] mx-auto p-3 rounded-[26px] liquid-glass-dark border border-white/25 shadow-2xl space-y-2"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="text-[11px] text-white/75 truncate">
                回复 <span className="font-semibold text-sky-400">@{replyTarget.sender}</span>：
                <span className="text-white/55">{replyTarget.text}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(null);
                  openSheet('listenTogether');
                }}
                className="text-[10.5px] text-emerald-500 font-semibold shrink-0 tap-spring-sm"
              >
                聊天记录 →
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={replyInputRef}
                type="text"
                value={replyInput}
                onChange={(e) => setReplyInput(e.target.value)}
                placeholder={`发弹幕回复 @${replyTarget.sender}...`}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-full border text-[12.5px] outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                className="stage-dark-scope px-4 py-2.5 rounded-full bg-sky-500/85 border border-sky-300/60 text-xs font-semibold text-white shrink-0 tap-spring-sm"
              >
                发送
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
