import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import App from './App.tsx';
import './index.css';
import {
  applyThemeConfigToDocument,
  loadThemeConfigFromStorage,
} from './utils/themeManager';

applyThemeConfigToDocument(loadThemeConfigFromStorage());

const VITE_PRELOAD_RELOAD_KEY = 'meridian_vite_preload_reloaded_v1';

window.addEventListener('vite:preloadError', (event) => {
  try {
    const alreadyReloaded =
      window.sessionStorage.getItem(VITE_PRELOAD_RELOAD_KEY) === '1';
    if (!alreadyReloaded) {
      event.preventDefault();
      window.sessionStorage.setItem(VITE_PRELOAD_RELOAD_KEY, '1');
      window.location.reload();
    }
  } catch {
    event.preventDefault();
    window.location.reload();
  }
});

window.addEventListener(
  'load',
  () => {
    try {
      if (window.sessionStorage.getItem(VITE_PRELOAD_RELOAD_KEY) === '1') {
        window.setTimeout(() => {
          try {
            window.sessionStorage.removeItem(VITE_PRELOAD_RELOAD_KEY);
          } catch {
            // ignore storage errors
          }
        }, 10_000);
      }
    } catch {
      // ignore storage errors
    }
  },
  { once: true }
);

createRoot(document.getElementById('root')!).render(<App />);
