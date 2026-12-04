(() => {
  'use strict';
  const form = document.querySelector('#proposal');
  if (!form) return;
  const text = JSON.parse(document.querySelector('#payment-copy').textContent);
  const configNode = document.querySelector('#payment-session');
  const config = configNode ? JSON.parse(configNode.textContent) : {};
  const token = config.token || new URLSearchParams(location.search).get('token') || '';
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  const currency = form.elements.currency;
  const status = document.querySelector('#payment-status');
  const checkout = document.querySelector('#redirect-payment');
  const country = document.querySelector('#billing-country');
  const countryList = document.querySelector('#billing-countries');
  const labels = new Map(), codes = new Map();
  const lang = document.documentElement.lang || 'en';
  const normalized = value => value.trim().normalize('NFKC').toLocaleLowerCase(lang);
  if (country && countryList && Array.isArray(config.countries)) {
    const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames([lang], { type: 'region' }) : null;
    const regions = config.countries.map(code => ({ code, name: names ? names.of(code) : code }));
    regions.sort((a, b) => a.name.localeCompare(b.name, lang));
    for (const { code, name } of regions) {
      const label = `${name} (${code})`, option = document.createElement('option');
      option.value = label; countryList.append(option); labels.set(code, label);
      for (const value of [label, name, code]) codes.set(normalized(value), code);
    }
    country.addEventListener('input', () => country.setCustomValidity(''));
  }
  let current, busy = false;
  const show = message => { status.textContent = message; };
  const renderTotal = () => { document.querySelector('#total').textContent = `${currency.selectedOptions[0].dataset.amount} ${currency.value}`; };
  currency.addEventListener('change', renderTotal); renderTotal();
  const request = async (action, fields = {}) => {
    const response = await fetch(`?action=${action}`, { method: 'POST', credentials: 'same-origin', body: new URLSearchParams({ token, csrf, ...fields }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.code || 'unavailable');
    return data;
  };
  async function refresh() {
    current = await request('pay-status');
    const paid = current.state === 'paid', accepted = !!current.accepted;
    if (accepted && current.currency) { currency.value = current.currency; renderTotal(); }
    form.hidden = current.expired || paid;
    const confirmation = document.querySelector('#payment-confirmation');
    document.querySelector('#payment-area').hidden = paid && !!confirmation;
    if (confirmation) confirmation.hidden = !paid;
    if (paid && confirmation) {
      document.querySelector('#paid-total').textContent = `${current.amount || currency.selectedOptions[0].dataset.amount} ${current.currency || currency.value}`;
      document.querySelector('#paid-next').textContent = current.preparing ? text.preparing : text.paidNext;
      if (document.activeElement !== confirmation) confirmation.focus({ preventScroll: true });
    }
    currency.disabled = accepted || paid;
    document.querySelector('#accept').checked = accepted;
    document.querySelector('#accept').disabled = accepted || paid;
    form.querySelector('button').hidden = accepted || paid;
    const legacy = document.querySelector('#paypal-buttons');
    if (legacy) legacy.hidden = true;
    if (checkout) checkout.hidden = !accepted || paid || current.expired || ['needs-review', 'payment-pending'].includes(current.state) || current.canStartFullPage === false;
    if (country) {
      country.disabled = !!current.checkoutStarted;
      if (current.checkoutStarted) country.value = labels.get(current.billingCountry) || '';
      if (checkout) for (const button of checkout.querySelectorAll('button')) button.hidden = !!current.checkoutStarted && !!current.checkoutMethod && button.value !== current.checkoutMethod;
    }
    if (paid) return show(text.paid);
    if (current.state === 'needs-review') return show(text.review);
    if (current.expired) return show(text.expired);
    if (!accepted) return show(text.before);
    if (current.state === 'payment-pending') return show(text.pending);
    if (current.canStartFullPage === false) return show(text.review);
    show(checkout ? text.accepted : (text.refreshPage || text.error));
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    busy = true; form.querySelector('button').disabled = true;
    try { await request('pay-accept', { currency: currency.value, accept: '1' }); await refresh(); }
    catch { show(text.error); }
    finally { busy = false; form.querySelector('button').disabled = false; }
  });
  if (checkout) checkout.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !current?.accepted || current.state === 'paid') return;
    const input = country.value.trim(), code = input ? codes.get(normalized(input)) : '';
    country.setCustomValidity(code === undefined ? text.countryInvalid : '');
    if (!checkout.reportValidity()) return;
    busy = true; const button = event.submitter || checkout.querySelector('button');
    for (const candidate of checkout.querySelectorAll('button')) candidate.disabled = true; show(text.loading);
    try {
      const result = await request('pay-start', { country: code, method: button.value || 'card' });
      if (result.state === 'paid') { await refresh(); return; }
      const url = new URL(result.redirectUrl);
      if (url.protocol !== 'https:' || !['www.paypal.com', 'www.sandbox.paypal.com'].includes(url.hostname)
          || url.pathname !== '/checkoutnow' || url.username || url.password || url.port || url.hash
          || url.searchParams.get('token') !== result.orderId) throw new Error('Invalid checkout destination');
      location.assign(url.href);
    } catch { try { await refresh(); } catch {} show(text.error); }
    finally { busy = false; for (const candidate of checkout.querySelectorAll('button')) candidate.disabled = false; }
  });
  document.querySelector('#payment-refresh').addEventListener('click', () => refresh().catch(() => show(text.unavailable)));
  (async () => {
    const returned = config.return || {};
    if (returned.state && !returned.cancelled) {
      show(text.returnChecking);
      await request('pay-finish', { state: returned.state, orderId: returned.orderId });
    }
    await refresh();
    if (returned.cancelled && !['paid', 'payment-pending', 'needs-review'].includes(current.state)) show(text.cancelled);
    if (returned.state && window.history?.replaceState) window.history.replaceState(null, '', `?action=pay-quote&token=${encodeURIComponent(token)}`);
  })().catch(() => show(text.unavailable));
})();
