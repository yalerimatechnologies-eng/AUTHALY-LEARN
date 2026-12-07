// Opens the Paystack payment window. Only the PUBLIC key is used here. The result is never trusted:
// the plan starts only when Paystack tells our webhook and the database agrees.
interface PaystackHandler { openIframe: () => void }
declare global { interface Window { PaystackPop?: { setup: (o: Record<string, unknown>) => PaystackHandler } } }

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  if (window.PaystackPop) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://js.paystack.co/v1/inline.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error('Could not load the payment window. Check your internet and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export async function openPaystack(o: { key: string; email: string; amountKobo: number; reference: string }): Promise<'closed' | 'done'> {
  await loadScript();
  if (!window.PaystackPop) throw new Error('The payment window is not available.');
  return new Promise((resolve) => {
    window.PaystackPop?.setup({
      key: o.key, email: o.email, amount: o.amountKobo, currency: 'NGN', ref: o.reference,
      callback: () => resolve('done'),
      onClose: () => resolve('closed'),
    }).openIframe();
  });
}
