import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { installGlobalEvents } from './app/globalEvents';
import { start, wireServices } from './controllers/session';
import './styles/app.css';

wireServices();
installGlobalEvents();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
void start();
