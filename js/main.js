// Entry point: everything above attached itself to window.Game. Bring up the
// 3D view, then start the game loop.
(function () {
  const overlay = document.getElementById('loadingOverlay');
  if (!window.Game.View.init()) {
    overlay.querySelector('p').textContent = 'Ship Happens needs WebGL 2 to set sail. Try a recent version of Chrome, Safari, Firefox or Edge, with hardware acceleration switched on.';
    return;
  }
  window.Game.Core.init();
  overlay.classList.add('hidden');
  // Sound may only start from a gesture; the first one of any kind will do.
  const wake = () => {
    ['pointerdown', 'keydown'].forEach((n) => window.removeEventListener(n, wake, true));
    window.Game.Audio.startMusic();
  };
  ['pointerdown', 'keydown'].forEach((n) => window.addEventListener(n, wake, true));
})();
