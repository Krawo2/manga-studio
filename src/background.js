// Hintergrund-Modus fürs Handy.
// Browser frieren minimierte Seiten nach kurzer Zeit ein – außer, sie spielen Audio ab.
// Solange Bilder gezeichnet werden, läuft deshalb ein unhörbarer Ton (20 Hz, sehr leise,
// Handylautsprecher geben das nicht wieder) mit einer Medien-Benachrichtigung.
// So fragt die App weiter bei AI Horde nach und behält ihren Platz in der Warteschlange.
import { loadSettings } from './store.js';

let audio = null;
let users = 0;
let lastTitle = '';

export const backgroundEnabled = () => loadSettings().background !== false;

function quietToneUrl() {
  const rate = 8000, seconds = 10, n = rate * seconds;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 20 * i) / rate) * 40), true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

// Muss aus einem Klick heraus aufgerufen werden (Browser erlauben Audio nur nach einer Berührung).
export function keepAlive(title) {
  if (!backgroundEnabled()) return () => {};
  users++;
  if (!audio) {
    audio = new Audio(quietToneUrl());
    audio.loop = true;
    audio.setAttribute('playsinline', '');
  }
  audio.play().catch(() => { /* ohne Berührung blockiert – dann eben ohne Hintergrund-Modus */ });
  setMedia(title, 'Zeichnet im Hintergrund…');
  askNotifications();
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    users = Math.max(0, users - 1);
    if (!users && audio) {
      audio.pause();
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    }
  };
}

function setMedia(title, text) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  lastTitle = title;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: text,
    artist: `Manga Studio – ${title}`,
    artwork: [{ src: './icon-192.png', sizes: '192x192', type: 'image/png' }, { src: './icon-512.png', sizes: '512x512', type: 'image/png' }],
  });
  // „Pause“ in der Benachrichtigung soll das Zeichnen nicht anhalten
  try { navigator.mediaSession.setActionHandler('pause', () => audio?.play().catch(() => {})); } catch { /* nicht unterstützt */ }
}

export function backgroundStatus(text) {
  if (users && text) setMedia(lastTitle, text);
}

function askNotifications() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
  Notification.requestPermission().catch(() => {});
}

// Benachrichtigung, wenn etwas fertig ist und die App gerade nicht sichtbar ist.
export async function notify(title, body) {
  if (!document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: './icon-192.png', badge: './icon-192.png', tag: 'manga-studio' });
    else new Notification(title, { body, icon: './icon-192.png' });
  } catch { /* Benachrichtigungen nicht möglich */ }
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
