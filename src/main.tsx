import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ReleaseUpdateBanner } from './components/ReleaseUpdateBanner';

createRoot(document.getElementById('root')!).render(<><ReleaseUpdateBanner /><App /></>);
