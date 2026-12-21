import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { language, t, watchLanguage } from '../../src/language';
import './style.css';

const root = ReactDOM.createRoot(document.getElementById('root')!);
void watchLanguage((choice) => {
  document.documentElement.lang = language;
  document.title = t('阿咕邮局 · OwlPost');
  root.render(
    <React.StrictMode>
      <App choice={choice} />
    </React.StrictMode>,
  );
});
