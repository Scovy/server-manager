import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './components/ops.css';
import { startThemeWatcher } from './theme/theme';
import App from './App';

// Singleton sync so routes without a mounted theme consumer (login,
// dashboard) still follow OS scheme flips and other tabs' changes; the
// pre-paint state is already resolved by public/theme-init.js.
startThemeWatcher();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
