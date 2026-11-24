import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/editor.css';
import './styles/chrome.css';
import './styles/mobile.css';
import './styles/desktop.css';
import App from './App';
import { installTooltips } from './lib/tooltips';

installTooltips();

createRoot(document.getElementById('root')!).render(<App />);
