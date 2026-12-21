import React from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import '@astryxdesign/theme-neutral/theme.css';
import { dropTheme } from './theme';
import App from './App';

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <Theme theme={dropTheme} mode="system">
      <App />
    </Theme>
  </React.StrictMode>,
);