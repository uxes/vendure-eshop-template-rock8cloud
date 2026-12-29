import { openEarly } from './starting';

// Open the port before the large libraries load. Loading alone takes over ten seconds on a small server.
openEarly().then(() => import('./main.js')).then(m => m.main()).catch(e => { console.error(e); process.exit(1); });
