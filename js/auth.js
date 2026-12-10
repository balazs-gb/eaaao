import { CONFIG } from './config.js';

const SCOPES = 'openid email https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';

let tokenClient = null;
let accessToken = null;
let expiresAt = 0;
let pending = null;

const waitForGoogle = () => new Promise((resolve) => {
  const check = () => (window.google?.accounts?.oauth2 ? resolve() : setTimeout(check, 50));
  check();
});

function ensureClient() {
  if (tokenClient) return;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID,
    scope: SCOPES,
    callback: (resp) => {
      if (resp.error) return pending?.reject(new Error(resp.error));
      accessToken = resp.access_token;
      expiresAt = Date.now() + (Number(resp.expires_in) - 60) * 1000;
      pending?.resolve(accessToken);
    },
    error_callback: (err) => pending?.reject(new Error(err.type || 'popup_failed')),
  });
}

function requestToken() {
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    tokenClient.requestAccessToken({
      prompt: '',
      hint: localStorage.getItem('eaaao_email') || undefined,
    });
  });
}

export async function signIn() {
  await waitForGoogle();
  ensureClient();
  await requestToken();
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const { email } = await res.json();
  if (!email || email.toLowerCase() !== CONFIG.ALLOWED_EMAIL.toLowerCase()) {
    signOut();
    throw new Error('not_allowed');
  }
  localStorage.setItem('eaaao_email', email);
  return email;
}

// Tokens last ~1 hour. When expired, try to get a new one quietly.
export async function getToken() {
  if (accessToken && Date.now() < expiresAt) return accessToken;
  await waitForGoogle();
  ensureClient();
  return requestToken();
}

export function signOut() {
  if (accessToken) google.accounts.oauth2.revoke(accessToken, () => {});
  accessToken = null;
  expiresAt = 0;
}
