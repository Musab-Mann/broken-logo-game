import { createRoot } from 'react-dom/client';
import './index.css';
import Host from './Host';
import Player from './Player';
import Admin from './Admin';

const path = location.pathname.replace(/\/+$/, '');
const App = path === '/host' ? Host : path === '/admin' ? Admin : Player;
createRoot(document.getElementById('root')!).render(<App />);
