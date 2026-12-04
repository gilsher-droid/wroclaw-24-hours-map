(() => {
  'use strict';
  const form = document.querySelector('#proposal');
  if (!form) return;
  const text = JSON.parse(document.querySelector('#payment-copy').textContent);
  const token = new URLSearchParams(location.search).get('token') || '';
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  const currency = form.elements.currency;
  const status = document.querySelector('#payment-status');
  let current, busy = false, renderedCurrency, loadingPayment;
  const show = message => { status.textContent = message; };
  const renderTotal = () => { document.querySelector('#total').textContent = `${currency.selectedOptions[0].dataset.amount} ${currency.value}`; };
  currency.addEventListener('change', renderTotal); renderTotal();
  const request = async (action, fields = {}) => {
    const body = new URLSearchParams({ token, csrf, ...fields });
    const response = await fetch(`?action=${action}`, { method: 'POST', credentials: 'same-origin', body });
    const data = await response.json();
    if (!response.ok) throw new Error(data.code || 'unavailable');
    return data;
  };
  async function refresh() {
    current = await request('pay-status');
    const paid = current.state === 'paid';
    const accepted = !!current.accepted;
    // Keep the accepted total visible; a reload must retain its locked currency.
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
    document.querySelector('#paypal-buttons').hidden = !accepted || paid || current.expired || ['needs-review','payment-pending'].includes(current.state);
    if (paid) { show(text.paid); return; }
    if (current.state === 'needs-review') { show(text.review); return; }
    if (current.expired) { show(text.expired); return; }
    if (!accepted) { show(text.before); return; }
    show(current.state === 'payment-pending' ? text.pending : text.accepted);
    if (current.state === 'payment-pending') return;
    if (renderedCurrency === current.currency || loadingPayment) return;
    loadingPayment = true; show(text.loading);
    const script = document.createElement('script');
    const sdk = new URL('https://www.paypal.com/sdk/js');
    sdk.searchParams.set('client-id', current.clientId);
    sdk.searchParams.set('currency', current.currency);
    sdk.searchParams.set('intent', 'capture');
    sdk.searchParams.set('components', 'buttons');
    sdk.searchParams.set('locale', current.locale);
    script.src = sdk.href;
    script.nonce = document.querySelector('meta[name="csp-nonce"]').content;
    script.setAttribute('data-csp-nonce', script.nonce);
    await new Promise((resolve, reject) => { script.onload = resolve; script.onerror = reject; document.head.append(script); });
    await window.paypal.Buttons({
      style: { layout: 'vertical', shape: 'rect', height: 48, disableMaxWidth: true },
      createOrder: async () => (await request('pay-order')).orderId,
      onApprove: async data => { show(text.pending); await request('pay-capture', { orderId: data.orderID }); await refresh(); },
      onCancel: () => show(text.cancelled),
      onError: () => show(text.error)
    }).render('#paypal-buttons');
    renderedCurrency = current.currency; loadingPayment = false; show(text.accepted);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !form.reportValidity()) return;
    busy = true; form.querySelector('button').disabled = true;
    try { await request('pay-accept', { currency: currency.value, accept: '1' }); await refresh(); }
    catch { loadingPayment = false; show(text.error); }
    finally { busy = false; form.querySelector('button').disabled = false; }
  });
  document.querySelector('#payment-refresh').addEventListener('click', () => refresh().catch(() => { loadingPayment = false; show(text.error); }));
  refresh().catch(() => { loadingPayment = false; show(text.unavailable); });
})();
