// Мінімальний service worker, щоб сайт можна було "встановити" як додаток на телефон.
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => self.clients.claim());
self.addEventListener('fetch', () => {});
