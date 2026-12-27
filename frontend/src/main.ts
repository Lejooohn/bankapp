import { mount } from 'svelte';
import App from './App.svelte';
import { clearSession, endsSession } from './lib/api.js';
// Fonts are bundled: the app loads nothing from another host.
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/global.css';

// Every call to the API carries the app header (the server refuses a cookie-authenticated change without it),
// and a session that is over sends the user back to the sign-in screen.
const _fetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (new URL(url, location.origin).origin === location.origin) {
    init.headers = { 'X-Bankapp-Request': '1', ...(init.headers ?? {}) };
  }
  return _fetch(input, init).then((res) => {
    if (endsSession(res.status, url)) {
      clearSession();
      window.dispatchEvent(new CustomEvent('bankapp:unauthorized'));
    }
    return res;
  });
};

const app = mount(App, {
  target: document.getElementById('app')!
});
