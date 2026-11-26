import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { PREVIEW } from './data/storage';
import App from './App';
import { StoreProvider } from './data/StoreProvider';
import './styles/tokens.css';
import './styles/components.css';
import './styles/app.css';

const Router = PREVIEW ? MemoryRouter : BrowserRouter;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <StoreProvider>
        <App />
      </StoreProvider>
    </Router>
  </StrictMode>,
);
