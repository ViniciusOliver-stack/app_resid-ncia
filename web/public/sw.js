// Service worker: só recebe notificações push. Não guarda nada em cache de propósito,
// para o app nunca mostrar uma versão velha das telas ou dos valores.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Casa', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Casa';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag, // o mesmo alerta não empilha duas vezes
      data: { link: data.link || null },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data && event.notification.data.link;
  const url = link ? `/?go=${encodeURIComponent(link)}` : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if ('focus' in w) {
          // Já há uma janela aberta: foca e manda ir para a aba certa.
          w.postMessage({ type: 'navigate', link });
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
