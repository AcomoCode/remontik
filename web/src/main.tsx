import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

// Self-hosted шрифты (кириллица, расширенная кириллица для ₽ и латиница).
// Подключаем только нужные подмножества, чтобы не тянуть лишние языки в офлайн-кэш.
import '@fontsource/comfortaa/cyrillic-500.css';
import '@fontsource/comfortaa/cyrillic-ext-500.css';
import '@fontsource/comfortaa/latin-500.css';
import '@fontsource/comfortaa/cyrillic-600.css';
import '@fontsource/comfortaa/cyrillic-ext-600.css';
import '@fontsource/comfortaa/latin-600.css';
import '@fontsource/comfortaa/cyrillic-700.css';
import '@fontsource/comfortaa/cyrillic-ext-700.css';
import '@fontsource/comfortaa/latin-700.css';
import '@fontsource/nunito/cyrillic-400.css';
import '@fontsource/nunito/cyrillic-ext-400.css';
import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/cyrillic-600.css';
import '@fontsource/nunito/cyrillic-ext-600.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/nunito/cyrillic-700.css';
import '@fontsource/nunito/cyrillic-ext-700.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/cyrillic-800.css';
import '@fontsource/nunito/cyrillic-ext-800.css';
import '@fontsource/nunito/latin-800.css';

import './styles/index.css';
import { App } from './App';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Не найден корневой элемент #root');

// На GitHub Pages приложение живёт в подпапке (/remontik/), поэтому роутеру нужен basename без хвостового слэша.
const basename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/';

createRoot(rootElement).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
