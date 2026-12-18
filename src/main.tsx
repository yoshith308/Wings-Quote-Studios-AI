import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installBrowserExtensionGuard} from './utils/extensionErrorGuard';

installBrowserExtensionGuard();

createRoot(document.getElementById('root')!).render(<App />);
