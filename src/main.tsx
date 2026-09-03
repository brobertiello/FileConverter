import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import { purgeOutputs } from './handlers/video/shared/output-target';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Large conversions stream into the Origin Private File System; clear leftovers from earlier sessions.
void purgeOutputs();

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
