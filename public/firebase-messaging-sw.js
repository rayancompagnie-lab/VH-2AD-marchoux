/* public/firebase-messaging-sw.js */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "TA_CLE_API",
  authDomain: "vase-d-honneur-2ad.firebaseapp.com",
  databaseURL: "https://vase-d-honneur-2ad-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "vase-d-honneur-2ad",
  storageBucket: "vase-d-honneur-2ad.firebasestorage.app",
  messagingSenderId: "1061838462457",
  appId: "1:1061838462457:web:5638afa4c12ff239caf128"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const notificationTitle = payload.notification?.title || 'Vases d\'Honneur';
  const notificationOptions = {
    body: payload.notification?.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: payload.data || {}
  };
  self.registration.showNotification(notificationTitle, notificationOptions);
});