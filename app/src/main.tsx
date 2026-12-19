import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installSortableTables } from './ui/sortTables';
installSortableTables();
import App from './app/App';
import '@fontsource-variable/nunito'; // bundled, so the CSP (font-src 'self') needs no external font host
import './styles.css';
import './app/workspace.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
