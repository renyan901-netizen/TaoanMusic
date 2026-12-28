import React, { useEffect, useState } from 'react';
import { useListenTogetherStore } from '../../store/useListenTogetherStore';
import { listenTogether } from '../../core/listenTogether';
import { audioEngine } from '../../core/audioEngine';

const INVITE_TTL_SEC = 45;

export const ListenTogetherInviteModal: React.FC = () => {
  const incomingInvite = useListenTogetherStore((s) => s.incomingInvite);
  const connected = useListenTogetherStore((s) => s.connected);
  const currentRoomCode = useListenTogetherStore((s) => s.roomCode);
  const setIncomingInvite = useListenTogetherStore((s) => s.setIncomingInvite);
  useListenTogetherStore((s) => s.partnerRemarks);
  const getPartnerDisplayName = useListenTogetherStore((s) => s.getPartnerDisplayName);
  const [remainSec, setRemainSec] = useState(INVITE_TTL_SEC);

  useEffect(() => {
    if (!incomingInvite) return;
    const calcRemain = () => {
      const elapsed = Math.floor((Date.now() - incomingInvite.ts) / 1000);
      return Math.max(0, INVITE_TTL_SEC - elapsed);
    };
    setRemainSec(calcRemain());
    const timer = setInterval(() => {
      const left = calcRemain();
      setRemainSec(left);
      if (left <= 0) {
        clearInterval(timer);
        setIncomingInvite(null);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [incomingInvite, setIncomingInvite]);

  if (!incomingInvite) return null;

  const switchingRoom = connected && currentRoomCode && currentRoomCode !== incomingInvite.roomCode;
  const inviterDisplayName = getPartnerDisplayName({ name: incomingInvite.fromName });

  return (
    <div className="fixed inset-0 z-[97] bg-black/45 backdrop-blur-sm flex items-center justify-center px-5">
      <div className="w-full max-w-[350px] rounded-[30px] liquid-glass-dark border border-white/25 p-5 shadow-2xl space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-emerald-400 via-sky-500 to-indigo-500 p-[2px] shadow-lg shrink-0">
            {incomingInvite.fromAvatar ? (
              <img
                src={incomingInvite.fromAvatar}
                alt={inviterDisplayName}
                className="w-full h-full rounded-full object-cover"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-slate-950/75 flex items-center justify-center text-base font-bold text-white">
                {inviterDisplayName.slice(0, 1)}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-[11px] font-semibold text-emerald-400">一起听邀请</span>
              <span className="text-[10px] font-mono text-white/45 ml-auto">{remainSec}s</span>
            </div>
            <div className="text-[15px] font-bold text-white truncate mt-0.5">
              {inviterDisplayName} 邀请你一起听歌
            </div>
          </div>
        </div>

        <div className="p-3 rounded-[20px] bg-white/8 border border-white/15 space-y-1">
          <div className="text-[11px] text-white/60">
            房间码 <span className="font-mono font-bold text-white/90">{incomingInvite.roomCode}</span>
          </div>
          {incomingInvite.trackTitle && (
            <div className="text-[12px] font-medium text-white/90 truncate">
              正在播放：《{incomingInvite.trackTitle}》
              {incomingInvite.trackArtist ? ` · ${incomingInvite.trackArtist}` : ''}
            </div>
          )}
          {switchingRoom && (
            <div className="text-[10.5px] text-amber-400 pt-0.5">
              接受后将自动退出当前房间 {currentRoomCode} 并切换至新房间
            </div>
          )}
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => listenTogether.replyToInvite(incomingInvite, false)}
            className="flex-1 py-2.5 rounded-2xl liquid-glass border border-white/20 text-[12.5px] font-semibold text-white/80 tap-spring-sm"
          >
            婉拒
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.unlockForUserGesture();
              listenTogether.replyToInvite(incomingInvite, true);
            }}
            className="stage-dark-scope flex-[1.5] py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-[12.5px] font-bold text-white shadow-lg tap-spring"
          >
            接受并进入房间
          </button>
        </div>
      </div>
    </div>
  );
};
