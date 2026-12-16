// Фонова частина розширення: зберігає, з яким акаунтом воно з'єднане, і надсилає трек на сайт.
async function getPair() { return (await chrome.storage.local.get(['token', 'origin'])); }

async function sendTrack(track) {
  const { token, origin } = await getPair();
  if (!token || !origin) return;
  try {
    const r = await fetch(origin + '/api/nowplaying', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ track }),
    });
    await chrome.storage.local.set({ lastSend: Date.now(), lastOk: r.ok, lastTrack: track });
    if (r.status === 401) await chrome.storage.local.remove('token');   // людина вийшла з акаунта
  } catch { await chrome.storage.local.set({ lastSend: Date.now(), lastOk: false }); }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'pair') {
    getPair().then(({ token, origin }) => {
      if (msg.token && (msg.token !== token || msg.origin !== origin)) chrome.storage.local.set({ token: msg.token, origin: msg.origin });
      if (!msg.token && token && msg.origin === origin) chrome.storage.local.remove('token');
    });
  }
  if (msg.type === 'track') sendTrack(msg.track);
});
