(() => {
  'use strict';
  // Fixed published daily tariffs, converted from ILS 50 and rounded up per day.
  const daily = Object.freeze({
    he: Object.freeze({ currency: 'ILS', amount: 50 }),
    en: Object.freeze({ currency: 'GBP', amount: 12 }),
    de: Object.freeze({ currency: 'EUR', amount: 15 }),
    pl: Object.freeze({ currency: 'PLN', amount: 63 }),
    cs: Object.freeze({ currency: 'CZK', amount: 344 })
  });
  window.WROC_PERSONAL_PRICING = Object.freeze({
    version: '2026-12-02-50ils-v1', rateDate: '2026-12-02', daily,
    quote(language, days) {
      const rate = daily[language];
      if (!rate || !Number.isInteger(days) || days < 1 || days > 10) return null;
      return { currency: rate.currency, dailyAmount: rate.amount, days, total: rate.amount * days };
    }
  });
})();
