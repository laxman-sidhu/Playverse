// Loads the official Firebase JS SDK (modular, ES modules) from Google's CDN.
// The SDK is only downloaded when multiplayer is actually used, which keeps
// the homepage fast and avoids opening database connections for visitors
// who are only browsing (Spark limits simultaneous connections).
import { CONFIG, FEATURES } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2';
let instance = null;
let loading = null;

export function loadFirebase() {
  if (instance) return Promise.resolve(instance);
  if (!FEATURES.firebase) return Promise.reject(new Error("Multiplayer isn't set up on this site yet."));
  if (!loading) {
    loading = Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-database.js`)
    ])
      .then(([appMod, authMod, dbMod]) => {
        const app = appMod.initializeApp(CONFIG.firebase);
        instance = { app, authMod, dbMod, auth: authMod.getAuth(app), db: dbMod.getDatabase(app) };
        return instance;
      })
      .catch(err => {
        console.error(err);
        loading = null;
        throw new Error("Couldn't load the multiplayer service. Check your connection and try again.");
      });
  }
  return loading;
}

export const getFB = () => instance;
