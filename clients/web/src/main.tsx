import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './theme/tokens.css'; // before the app, so a page's own styles win over the shared ones
import './theme/controls.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
