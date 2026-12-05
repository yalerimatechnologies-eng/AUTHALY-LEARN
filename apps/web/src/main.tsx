import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/index.css';
import { loadPublishedTheme } from './services/loadTheme';

// The Owner portal keeps its fixed look.
if (!window.location.pathname.startsWith('/owner')) void loadPublishedTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
