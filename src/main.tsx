import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import { purgeOutputs } from './handlers/video/shared/output-target';
import { useJobs } from './store/jobs';
import { registerServiceWorker } from './sw/register';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// Large conversions stream into the Origin Private File System; clear leftovers from earlier sessions.
void purgeOutputs();

// Offline after first use (D32). Production only: the dev server has no sw.js and no need for one.
if (import.meta.env.PROD) {
  registerServiceWorker((message) => useJobs.getState().addNotice(message));
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
