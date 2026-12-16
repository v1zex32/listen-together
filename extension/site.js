// На сайті Listen Together: підхоплюємо вхід користувача, щоб розширення знало, від чийого імені надсилати.
// Додатково ставимо позначку на сторінці, щоб сайт бачив, що розширення встановлене.
(function () {
  if (!document.querySelector('meta[name="listen-together"]')) return;   // це не наш сайт
  document.documentElement.dataset.ltExtension = '1';
  const sync = () => {
    const token = localStorage.getItem('lt-token');
    chrome.runtime.sendMessage({ type: 'pair', token: token || null, origin: location.origin }).catch(() => {});
  };
  sync();
  setInterval(sync, 5000);   // якщо людина увійшла чи вийшла
})();
