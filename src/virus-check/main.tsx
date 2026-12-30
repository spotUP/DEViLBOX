import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { VirusCheckPage } from './VirusCheckPage';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <VirusCheckPage />
  </React.StrictMode>,
);
