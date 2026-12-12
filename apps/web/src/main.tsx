import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const rootElement = document.querySelector('#root');

if (!rootElement) {
  throw new Error('Root element was not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <main>
      <h1>ReachInbox Scheduler</h1>
      <p>Application setup is complete.</p>
    </main>
  </StrictMode>,
);
