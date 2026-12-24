import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/global.css';
import { installTauriBridge } from './bridge/tauriBridge';
import { App } from './App';

installTauriBridge();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
