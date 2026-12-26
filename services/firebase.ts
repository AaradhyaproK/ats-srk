import { initializeApp } from 'firebase/app';
import { getAuth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyBR6kAR4w48OILsbCivRBwOK8FYCHMlWE8',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'srk-database-b8045.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'srk-database-b8045',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'srk-database-b8045.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '895474258187',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:895474258187:web:301b58d4c9dcf6416f920e',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-EGN2F5NHSG'
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn('Failed to set auth persistence:', err);
  });
}
let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch {
  firestoreInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true
  });
}
export const db = firestoreInstance;
export const storage = getStorage(app);

export default app;