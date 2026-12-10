import './services/liveDesign';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/index.css';
import { startSiteConfig } from './services/siteConfig';
import './services/chatStyle';

startSiteConfig();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// A newer release replaced the files an open tab was about to load.
window.addEventListener('vite:preloadError', () => window.location.reload());
