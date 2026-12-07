// Temporary player identity via anonymous sign-in.
// No email, password, phone or social login. Clearing browser data gives a new identity.
import { loadFirebase, getFB } from './firebase.js';

let uid = null;

export async function ensureUser() {
  if (uid) return uid;
  const { auth, authMod } = await loadFirebase();
  if (!auth.currentUser) {
    // Wait for a saved session to restore before creating a new anonymous user.
    await new Promise(res => {
      const off = authMod.onAuthStateChanged(auth, () => { off(); res(); });
    });
  }
  if (!auth.currentUser) await authMod.signInAnonymously(auth);
  uid = auth.currentUser.uid;
  return uid;
}

export const currentUid = () => uid;

// Used only for the photo-cleanup request. The token is never logged or stored.
export async function getIdToken() {
  const f = getFB();
  return f?.auth.currentUser ? f.auth.currentUser.getIdToken() : null;
}
