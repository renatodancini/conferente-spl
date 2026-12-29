const ConferenciaDevice = (() => {
  const standalone = matchMedia('(display-mode: standalone)');
  const installed = () => standalone.matches || navigator.standalone === true;
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // Some phones request a desktop user agent. Use the physical screen, not the window.
  const touchPhone = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches &&
    Math.min(screen.width, screen.height) <= 600;
  const mobile = apple || navigator.userAgentData?.mobile === true ||
    /Android|Mobile|Windows Phone|IEMobile|Opera Mini/i.test(ua) || touchPhone;
  const cameraAllowed = () => mobile || installed();
  let promptEvent;
  let added = false;
  const buttons = document.querySelectorAll('[data-install]');
  function syncInstall() {
    document.documentElement.classList.toggle('installed-app',installed());
    for (const button of buttons) button.hidden = added || installed();
  }
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    promptEvent = event;
    syncInstall();
  });
  window.addEventListener('appinstalled', () => {
    added = true;
    promptEvent = null;
    syncInstall();
  });
  standalone.addEventListener('change', syncInstall);
  syncInstall();
  async function install() {
    if (promptEvent) {
      const event = promptEvent;
      promptEvent = null;
      try {
        await event.prompt();
        return;
      } catch { /* Show browser-specific instructions below. */ }
    }
    document.querySelector('#install-steps').textContent = apple
      ? 'No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Se aparecer a opção Abrir como App da Web, ative-a e toque em Adicionar.'
      : mobile
        ? 'No Chrome, abra o menu ⋮ e procure Instalar aplicativo ou Adicionar à tela inicial. Selecione Instalar e confirme.'
        : 'No Chrome ou Edge, procure o ícone de instalação na barra de endereço ou a opção de instalar este site como aplicativo no menu do navegador.';
    document.querySelector('#install-help').showModal();
  }
  for (const button of buttons) button.addEventListener('click', install);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Registro do PWA',error.name));
  }
  return {mobile, standalone, cameraAllowed};
})();
