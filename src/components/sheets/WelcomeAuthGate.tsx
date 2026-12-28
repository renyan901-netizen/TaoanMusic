import React, { useEffect, useState } from 'react';
import { useLocalAuthStore } from '../../store/useLocalAuthStore';
import { loginWithCloudFallback, registerWithCloudCheck } from '../../core/cloudSync';
import { usePlayerStore } from '../../store/usePlayerStore';
import { APP_NAME, APP_VERSION } from '../../core/presets';

export const WelcomeAuthGate: React.FC = () => {
  const { accounts, currentUsername, hydrated } = useLocalAuthStore();
  const showToast = usePlayerStore((s) => s.showToast);

  const [tab, setTab] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // If local accounts already exist (e.g. after manual logout), default to Login tab; otherwise default to Register
  useEffect(() => {
    if (hydrated && !currentUsername) {
      setTab(accounts.length > 0 ? 'login' : 'register');
    }
  }, [hydrated, currentUsername, accounts.length]);

  // Once logged in, never prompt again
  if (!hydrated || currentUsername) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (tab === 'register') {
      if (password !== passwordConfirm) {
        setErrorMsg('两次输入的密码不一致');
        return;
      }
      const res = await registerWithCloudCheck(username, password, nickname);
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      showToast(`欢迎加入 ${APP_NAME}，登录状态已记住`);
    } else {
      const res = await loginWithCloudFallback(username, password);
      if (!res.ok) {
        setErrorMsg(res.message);
        return;
      }
      showToast(res.fromCloud ? res.message : '欢迎回来，登录状态已记住');
    }
  };

  return (
    <div
      style={{
        paddingTop: 'calc(24px + var(--safe-top))',
        paddingBottom: 'calc(24px + var(--safe-bottom))',
      }}
      className="fixed inset-0 z-[95] flex items-center justify-center px-5 bg-black/35 backdrop-blur-md"
    >
      <div className="w-full max-w-[360px] p-5 rounded-[30px] liquid-glass-dark space-y-4 shadow-2xl">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-2">
          <img
            src="/app-icon.png"
            alt={APP_NAME}
            className="w-16 h-16 rounded-[18px] shadow-lg border border-white/30"
          />
          <div>
            <h2 className="text-[20px] font-bold tracking-tight text-white">欢迎使用 {APP_NAME}</h2>
            <p className="text-[11px] text-white/60 mt-0.5">
              首次使用请先注册或登录本地账号 · 自动记住登录状态
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="p-1 rounded-full bg-white/8 border border-white/15 flex items-center">
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg('');
            }}
            className={`flex-1 py-2 rounded-full text-xs transition ${
              tab === 'register'
                ? 'bg-sky-500/30 border border-sky-300/50 font-semibold text-white'
                : 'font-medium text-white/65'
            }`}
          >
            注册账号
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setErrorMsg('');
            }}
            className={`flex-1 py-2 rounded-full text-xs transition ${
              tab === 'login'
                ? 'bg-sky-500/30 border border-sky-300/50 font-semibold text-white'
                : 'font-medium text-white/65'
            }`}
          >
            登录账号
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-2.5">
          <div>
            <label className="text-[11px] font-medium text-white/75 block mb-1">本地账号（2~24 位）</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="请输入账号名"
              autoComplete="username"
              className="w-full px-3.5 py-2.5 rounded-xl border text-[13px] outline-none focus:border-sky-400"
            />
          </div>

          {tab === 'register' && (
            <div>
              <label className="text-[11px] font-medium text-white/75 block mb-1">显示昵称（选填）</label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="例如：听歌达人"
                className="w-full px-3.5 py-2.5 rounded-xl border text-[13px] outline-none focus:border-sky-400"
              />
            </div>
          )}

          <div>
            <label className="text-[11px] font-medium text-white/75 block mb-1">密码（至少 4 位）</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
              className="w-full px-3.5 py-2.5 rounded-xl border text-[13px] outline-none focus:border-sky-400"
            />
          </div>

          {tab === 'register' && (
            <div>
              <label className="text-[11px] font-medium text-white/75 block mb-1">确认密码</label>
              <input
                type="password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                placeholder="请再次输入密码"
                autoComplete="new-password"
                className="w-full px-3.5 py-2.5 rounded-xl border text-[13px] outline-none focus:border-sky-400"
              />
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-[11px] text-rose-300">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 mt-1 rounded-2xl bg-sky-500/25 border border-sky-400/50 text-[13px] font-bold text-white tap-spring"
          >
            {tab === 'register' ? '注册并进入音乐世界' : '登录并记住状态'}
          </button>
        </form>

        <div className="text-center text-[10px] text-white/45">
          数据仅缓存在本机 · {APP_NAME} {APP_VERSION}
        </div>
      </div>
    </div>
  );
};
