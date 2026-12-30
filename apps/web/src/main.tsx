import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ToastProvider } from './components/ui';
import { SessionProvider } from './lib/session';
import './styles.css';

/** If a screen crashes, show a way back instead of a blank app. Saved scans/reports are safe on the phone. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, color: '#fff', fontFamily: 'system-ui' }}>
        <h1 style={{ fontSize: 20, marginBottom: 8 }}>Something went wrong</h1>
        <p style={{ opacity: 0.8, marginBottom: 16 }}>Your saved scans and reports are safe on this phone.</p>
        <button type="button" onClick={() => (window.location.href = '/')} style={{ background: '#C8102E', color: '#fff', padding: '12px 20px', borderRadius: 6, border: 0, fontWeight: 700 }}>
          Back to home
        </button>
        <pre style={{ marginTop: 16, fontSize: 11, opacity: 0.5, whiteSpace: 'pre-wrap' }}>{String(this.state.error.message)}</pre>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
);
