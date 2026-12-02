(() => {
  'use strict';
  const copies = {"he": ["המפות המוכנות שלנו", "אין צורך בתשלום למפות המוכנות", "המפות והמסלולים המוכנים זמינים ללא תשלום. תכנון מפה תפורה אישית הוא שירות בתשלום לפי הצעת מחיר, לאחר אישורה.", "בקשת הצעת מחיר למפה אישית"], "en": ["Our ready-made maps", "Ready-made maps are free", "Our ready-made maps and routes are free. Bespoke personal-map planning is paid separately after you accept an individual proposal.", "Request a personal map proposal"], "pl": ["Nasze gotowe mapy", "Gotowe mapy są bezpłatne", "Nasze gotowe mapy i trasy są bezpłatne. Indywidualne planowanie osobistej mapy jest płatne po zaakceptowaniu oferty.", "Poproś o ofertę osobistej mapy"], "de": ["Unsere fertigen Karten", "Fertige Karten sind kostenlos", "Unsere fertigen Karten und Routen sind kostenlos. Die Planung einer maßgeschneiderten persönlichen Karte ist nach Annahme eines individuellen Angebots kostenpflichtig.", "Angebot für eine persönliche Karte anfordern"], "cs": ["Naše hotové mapy", "Hotové mapy jsou zdarma", "Naše hotové mapy a trasy jsou zdarma. Individuální plánování osobní mapy je placená služba po přijetí nabídky.", "Požádat o nabídku osobní mapy"]};
  const lang = new URLSearchParams(location.search).get('lang');
  const language = copies[lang] ? lang : 'he';
  const copy = copies[language];
  document.documentElement.lang = language; document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr';
  document.querySelector('.eyebrow').textContent = copy[0];
  document.querySelector('h1').textContent = copy[1];
  document.querySelector('.checkout-card > p').textContent = copy[2];
  const payment = document.querySelector('.personal-map-payment'); payment.textContent = {"he": "תשלום למפה אישית", "en": "Pay for a personal map", "pl": "Płatność za osobistą mapę", "de": "Persönliche Karte bezahlen", "cs": "Platba za osobní mapu"}[language]; payment.href = `/personal-map-payment.html?lang=${language}`;
  const link = document.querySelector('.personal-map-request'); link.textContent = copy[3]; link.href = `/personal-trip.html?lang=${language}`;
})();
