(function () {
  'use strict';

  const form = document.getElementById('admissionModalForm');
  if (!form) return;

  const nameEl = document.getElementById('admName');
  const phoneEl = document.getElementById('admPhone');
  const emailEl = document.getElementById('admEmail');
  const countryEl = document.getElementById('admCountry');
  const webEl = document.getElementById('admWebsite');
  const nameErr = document.getElementById('admNameError');
  const phoneErr = document.getElementById('admPhoneError');
  const emailErr = document.getElementById('admEmailError');
  const submitBtn = form.querySelector('button[type="submit"]');
  const formLoadedAt = Date.now();
  let isSubmitting = false;

  const okName = (v) =>
    typeof v === 'string' &&
    /^[A-Za-z ]+$/.test(v) &&
    v.trim().replace(/ +/g, '').length >= 3 &&
    v.trim().length <= 100;
  const okPhone = (v) => typeof v === 'string' && /^[0-9]{10}$/.test(v);
  const okEmail = (v) => {
    if (typeof v !== 'string' || !v || v.length > 254 || /\s/.test(v)) return false;
    const p = v.split('@');
    if (p.length !== 2 || !p[0] || p[0].length > 64 || !p[1] || p[1].length < 3) return false;
    if (!/^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/.test(p[0])) return false;
    const labels = p[1].split('.');
    if (labels.length < 2) return false;
    return (
      labels.every((l) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(l)) &&
      /^[A-Za-z]{2,63}$/.test(labels[labels.length - 1])
    );
  };

  const setErr = (el, errEl, msg) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    if (el) {
      el.style.borderColor = '#dc2626';
      el.setAttribute('aria-invalid', 'true');
    }
  };
  const clrErr = (el, errEl) => {
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    if (el) {
      el.style.borderColor = '';
      el.removeAttribute('aria-invalid');
    }
  };

  const vName = () =>
    okName(nameEl?.value || '')
      ? (clrErr(nameEl, nameErr), true)
      : (setErr(nameEl, nameErr, 'Please enter a valid student name (minimum 3 letters).'), false);
  const vPhone = () =>
    okPhone(phoneEl?.value || '')
      ? (clrErr(phoneEl, phoneErr), true)
      : (setErr(phoneEl, phoneErr, 'Please enter a valid 10-digit mobile number.'), false);
  const vEmail = () =>
    okEmail(emailEl?.value || '')
      ? (clrErr(emailEl, emailErr), true)
      : (setErr(emailEl, emailErr, 'Please enter a valid email address.'), false);

  nameEl?.addEventListener('input', vName);
  phoneEl?.addEventListener('input', vPhone);
  emailEl?.addEventListener('input', vEmail);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (webEl && webEl.value.trim()) return;

    const a = vName();
    const b = vPhone();
    const c = vEmail();
    if (!a || !b || !c) {
      (!a ? nameEl : !b ? phoneEl : emailEl)?.focus();
      return;
    }

    const unavailableMsg =
      'Online counselling form delivery is currently unavailable, so your enquiry was not submitted automatically. Please contact our counselling desk directly at +91 77606 65912, WhatsApp, or info@globalmbbsabroad.com.';
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
      alert(unavailableMsg);
      return;
    }

    isSubmitting = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch('/api/counselling', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify({
          name: nameEl.value,
          phone: phoneEl.value,
          email: emailEl.value,
          country: countryEl?.value || '',
          website: webEl?.value || '',
          _ts: formLoadedAt
        })
      });

      const d = await res.json().catch(() => null);
      if (res.ok && d && d.success === true && d.delivered === true) {
        alert(d.message || 'Thank you! Your admission counselling request has been received.');
        form.reset();
        clrErr(nameEl, nameErr);
        clrErr(phoneEl, phoneErr);
        clrErr(emailEl, emailErr);
        return;
      }

      if (res.status === 400 && d && d.errors) {
        if (d.errors.name) setErr(nameEl, nameErr, d.errors.name);
        if (d.errors.phone) setErr(phoneEl, phoneErr, d.errors.phone);
        if (d.errors.email) setErr(emailEl, emailErr, d.errors.email);
        return;
      }

      alert((d && d.message) || unavailableMsg);
    } catch (_) {
      alert('Network error while submitting your request. Your enquiry was not submitted. Please contact us directly at +91 77606 65912 or info@globalmbbsabroad.com.');
    } finally {
      isSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });
})();
