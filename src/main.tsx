import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { pwaController } from './lib/pwa';
import './index.css';

pwaController.init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
