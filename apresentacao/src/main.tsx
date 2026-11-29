import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Deck } from './Deck.tsx';
import './index.css';
import { SLIDES } from './slides/index.ts';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Deck slides={SLIDES} />
  </StrictMode>,
);
