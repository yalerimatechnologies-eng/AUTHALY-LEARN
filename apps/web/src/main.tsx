import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/index.css';
import './styles/glass.css';
import { startGlass } from './services/liquidGlass';
import { startLiquidNav } from './services/liquidNav';
import { startSiteConfig } from './services/siteConfig';
import './services/chatStyle';

startGlass();
startSiteConfig();
startLiquidNav();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// A newer release replaced the files an open tab was about to load.
window.addEventListener('vite:preloadError', () => window.location.reload());
