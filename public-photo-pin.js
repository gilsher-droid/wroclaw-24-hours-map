(() => {
  'use strict';
  // Public catalog imagery only; no album state or private account dependencies.
  function create({ photo, number, title }) {
    const face = document.createElement('div');
    face.className = 'wroc-photo-pin';
    if (photo) {
      const image = document.createElement('img');
      image.alt = '';
      image.decoding = 'async';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = photo;
      face.append(image);
    }
    const badge = document.createElement('b');
    badge.className = 'wroc-photo-pin-number';
    badge.textContent = String(number);
    face.append(badge);
    return L.marker([0, 0], {
      title,
      alt: title,
      keyboard: true,
      icon: L.divIcon({
        html: face,
        className: 'wroc-photo-marker',
        iconSize: [56, 64],
        iconAnchor: [28, 63],
        popupAnchor: [0, -62]
      })
    });
  }
  window.WROC_PHOTO_PIN = { create };
})();
