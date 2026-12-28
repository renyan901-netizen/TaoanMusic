import React, { useEffect, useRef, useState } from 'react';
import { useListenTogetherStore } from '../../store/useListenTogetherStore';
import { usePlayerStore } from '../../store/usePlayerStore';

const MAX_REMARK_LEN = 16;

export const PartnerRemarkModal: React.FC = () => {
  const target = useListenTogetherStore((s) => s.editingRemarkTarget);
  const setPartnerRemark = useListenTogetherStore((s) => s.setPartnerRemark);
  const closeRemarkEditor = useListenTogetherStore((s) => s.closeRemarkEditor);
  const showToast = usePlayerStore((s) => s.showToast);

  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (target) {
      setInput(target.currentRemark || '');
      const t = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [target]);

  if (!target) return null;

  const trimmed = input.trim().slice(0, MAX_REMARK_LEN);

  const handleSave = (e?: React.FormEvent) => {
    e?.preventDefault();
    setPartnerRemark(target.key, trimmed, target.originalName);
    closeRemarkEditor();
    if (trimmed) {
      showToast(`已将「${target.originalName}」备注为「${trimmed}」`);
    } else if (target.currentRemark) {
      showToast(`已清除备注，恢复原昵称「${target.originalName}」`);
    }
  };

  const handleClear = () => {
    setPartnerRemark(target.key, '', target.originalName);
    closeRemarkEditor();
    showToast(`已恢复原昵称「${target.originalName}」`);
  };

  return (
    <div
      onClick={closeRemarkEditor}
      className="stage-dark-scope fixed inset-0 z-[98] bg-black/45 backdrop-blur-sm flex items-center justify-center px-5"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
        className="w-full max-w-[340px] rounded-[28px] liquid-glass-dark border border-white/25 p-5 shadow-2xl space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-white">修改好友备注</h3>
            <div className="text-[11px] text-white/55 truncate mt-0.5">
              原昵称：{target.originalName}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10.5px] font-mono text-white/45">
              {input.trim().length}/{MAX_REMARK_LEN}
            </span>
            <button
              type="button"
              onClick={closeRemarkEditor}
              aria-label="关闭"
              className="w-6 h-6 rounded-full bg-white/10 border border-white/15 text-[11px] text-white/75 flex items-center justify-center tap-spring-sm"
            >
              ✕
            </button>
          </div>
        </div>

        <input
          ref={inputRef}
          type="text"
          maxLength={MAX_REMARK_LEN}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="输入备注名（留空则恢复原昵称）"
          style={{ color: '#ffffff', backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
          className="w-full px-3.5 py-2.5 rounded-2xl border border-white/25 text-[13.5px] text-white placeholder-white/45 caret-sky-300 outline-none focus:border-sky-400"
        />

        <div className="text-[10.5px] text-white/50 leading-relaxed">
          备注仅保存在本机，不会修改对方账号昵称，也不影响在线状态与一键邀请。
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          {target.currentRemark ? (
            <button
              type="button"
              onClick={handleClear}
              className="px-3 py-2.5 rounded-2xl bg-rose-500/18 border border-rose-400/35 text-[12px] font-semibold text-rose-200 tap-spring-sm shrink-0"
            >
              恢复原名
            </button>
          ) : (
            <button
              type="button"
              onClick={closeRemarkEditor}
              className="flex-1 py-2.5 rounded-2xl liquid-glass border border-white/20 text-[12.5px] font-semibold text-white/80 tap-spring-sm"
            >
              取消
            </button>
          )}
          <button
            type="submit"
            className="flex-[1.4] py-2.5 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 text-[12.5px] font-bold text-white shadow-lg tap-spring"
          >
            保存备注
          </button>
        </div>
      </form>
    </div>
  );
};
