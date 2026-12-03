(() => {
  'use strict';
  // Dated ECB reference snapshot. Convert the complete ILS total, then ceil once.
  const currencies = Object.freeze({he:'ILS',en:'GBP',de:'EUR',pl:'PLN',cs:'CZK'});
  const rates = Object.freeze({"USD": 108270, "JPY": 17361000, "CZK": 2433100, "DKK": 747330, "GBP": 83400, "HUF": 36948000, "PLN": 443250, "RON": 534200, "SEK": 1122250, "CHF": 91870, "ISK": 13700000, "NOK": 1067700, "TRY": 5509110, "AUD": 163630, "BRL": 608780, "CAD": 154390, "CNY": 720940, "HKD": 848070, "IDR": 1992661000, "ILS": 353700, "INR": 10066250, "KRW": 143079000, "MXN": 2127910, "MYR": 451320, "NZD": 200410, "PHP": 6939600, "SGD": 140070, "THB": 3661200, "ZAR": 1878060, "EUR": 100000});
  const source = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
  window.WROC_PERSONAL_PRICING = Object.freeze({
    version: "2026-12-03-50ils-total-v2", rateDate: "2026-12-03", source, baseDailyILS:50, currencies,
    quote(language, days) {
      if (!Object.hasOwn(currencies,language) || !Number.isInteger(days) || days<1 || days>10) return null;
      const currency=currencies[language], baseTotalILS=50*days;
      const numerator=baseTotalILS*rates[currency], denominator=rates.ILS;
      return {version:this.version,rateDate:this.rateDate,source,baseDailyILS:50,baseTotalILS,
        currency,days,total:Math.floor((numerator+denominator-1)/denominator),
        rateNumerator:rates[currency],rateDenominator:denominator,rounding:'ceil-total-whole-unit'};
    }
  });
})();
