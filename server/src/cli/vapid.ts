// Gera um par de chaves VAPID para as notificações push (necessário na Vercel, onde não há disco para guardá-las).
// Uso: npm run vapid -w server
import { generateVAPIDKeys } from 'web-push';

const keys = generateVAPIDKeys();
console.log('Cadastre estas duas variáveis de ambiente na Vercel (e guarde-as: trocar invalida os aparelhos já inscritos):\n');
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
