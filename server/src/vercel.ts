// Ponto de entrada da função da Vercel: o mesmo app Hono, exposto como handlers no padrão Web.
import { handle } from 'hono/vercel';
import { app } from './app.ts';

const handler = handle(app);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
