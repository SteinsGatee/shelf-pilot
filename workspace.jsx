import React from 'react';
import { createRoot } from 'react-dom/client';
import { startLanguage } from './page-language.jsx';
import { Desk } from './desk.jsx';
import { Lab } from './lab.jsx';

startLanguage();
const lab = new URLSearchParams(location.search).get('mode') === 'lab';
createRoot(document.getElementById('root')).render(lab ? <Lab /> : <Desk />);
