import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { isDesktopMode, isTvMode } from './desktop/desktopBridge';
import './index.css';

const MobileApp = lazy(() => import('./App'));
const DesktopApp = lazy(() =>
  import('./desktop/DesktopApp').then((m) => ({ default: m.DesktopApp }))
);
const TvApp = lazy(() =>
  import('./tv/TvApp').then((m) => ({ default: m.TvApp }))
);

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || String(error) };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#060811',
            color: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            textAlign: 'center',
            fontFamily: 'sans-serif',
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>TAMusic 启动异常</h2>
          <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.65)', maxWidth: '320px', wordBreak: 'break-word' }}>
            {this.state.message}
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: '16px',
              padding: '8px 18px',
              borderRadius: '999px',
              background: 'rgba(255,255,255,0.16)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.28)',
              fontSize: '12px',
            }}
          >
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <Suspense fallback={<div style={{ minHeight: '100vh', background: '#0b0f1a' }} />}>
        {isTvMode() ? <TvApp /> : isDesktopMode() ? <DesktopApp /> : <MobileApp />}
      </Suspense>
    </AppErrorBoundary>
  </React.StrictMode>
);
