import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { initPosApi } from './adapters/shared/posApiClient';
import { isAndroidPlatform } from './adapters/shared/platform';
import './styles/app.css';

async function bootstrap() {
  if (isAndroidPlatform()) {
    document.documentElement.classList.add('platform-android');
  }
  await initPosApi();

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
