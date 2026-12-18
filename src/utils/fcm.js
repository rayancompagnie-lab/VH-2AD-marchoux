import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import { app } from '../firebase'; // ton initializeApp existant
import { ref, set } from 'firebase/database';
import { db } from '../firebase';

const messaging = getMessaging(app);

export async function demanderPermissionEtEnregistrerToken(uid) {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return null;

    // Enregistrer le SW dédié FCM
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/'
    });

    const token = await getToken(messaging, {
      vapidKey: import.meta.env.VITE_VAPID_PUBLIC_KEY,
      serviceWorkerRegistration: registration
    });

    if (token) {
      // Sauvegarder le token dans le profil utilisateur
      await set(ref(db, `users/${uid}/fcmTokens/${token}`), true);
      console.log('✅ Token FCM enregistré');
    }
    return token;
  } catch (err) {
    console.error('Erreur FCM:', err);
    return null;
  }
}

export function ecouterMessagesForeground(callback) {
  return onMessage(messaging, (payload) => {
    callback(payload);
    // Afficher une notification même quand l'app est ouverte
    if (Notification.permission === 'granted') {
      new Notification(payload.notification?.title || 'Vases d\'Honneur', {
        body: payload.notification?.body || '',
        icon: '/icon-192.png'
      });
    }
  });
}