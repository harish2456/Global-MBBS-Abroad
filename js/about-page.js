'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Mobile Menu
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const mobileMenu = document.getElementById('mobileMenu');
  if (mobileBtn && mobileMenu) {
    mobileBtn.addEventListener('click', () => {
      const expanded = mobileBtn.getAttribute('aria-expanded') === 'true';
      mobileBtn.setAttribute('aria-expanded', String(!expanded));
      mobileMenu.classList.toggle('hidden');
    });
  }

  // Counselling Modal
  const modal = document.getElementById('counsellingModal');
  const closeBtn = document.getElementById('modalCloseBtn');
  const backdrop = document.getElementById('modalBackdrop');
  const triggers = document.querySelectorAll('.trigger-counselling-modal');

  function openModal(e) {
    if (e) e.preventDefault();
    if (modal) {
      modal.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    }
  }

  function closeModal() {
    if (modal) {
      modal.classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  triggers.forEach((btn) => btn.addEventListener('click', openModal));
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (backdrop) backdrop.addEventListener('click', closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeModal();
  });

  // Strict form validation for about.html counselling modal
  const form = document.getElementById('counsellingForm');
  if (form) {
    const abName = document.getElementById('abName');
    const abPhone = document.getElementById('abPhone');
    const abWebsite = document.getElementById('abWebsite');
    const abNameError = document.getElementById('abNameError');
    const abPhoneError = document.getElementById('abPhoneError');

    const isNameOk = (v) =>
      typeof v === 'string' &&
      /^[A-Za-z ]+$/.test(v) &&
      v.trim().replace(/ +/g, '').length >= 3 &&
      v.trim().length <= 100;
    const isPhoneOk = (v) => typeof v === 'string' && /^[0-9]{10}$/.test(v);

    const markInvalid = (el, errEl, msg) => {
      if (errEl) {
        errEl.textContent = msg;
        errEl.classList.remove('hidden');
      }
      if (el) {
        el.style.borderColor = '#dc2626';
        el.setAttribute('aria-invalid', 'true');
      }
    };
    const markValid = (el, errEl) => {
      if (errEl) {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
      if (el) {
        el.style.borderColor = '';
        el.removeAttribute('aria-invalid');
      }
    };

    const checkName = () => {
      if (!isNameOk(abName ? abName.value : '')) {
        markInvalid(abName, abNameError, 'Please enter a valid student name (minimum 3 letters).');
        return false;
      }
      markValid(abName, abNameError);
      return true;
    };
    const checkPhone = () => {
      if (!isPhoneOk(abPhone ? abPhone.value : '')) {
        markInvalid(abPhone, abPhoneError, 'Please enter a valid 10-digit mobile number.');
        return false;
      }
      markValid(abPhone, abPhoneError);
      return true;
    };

    abName?.addEventListener('input', checkName);
    abName?.addEventListener('blur', checkName);
    abPhone?.addEventListener('input', checkPhone);
    abPhone?.addEventListener('blur', checkPhone);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (abWebsite && abWebsite.value.trim().length > 0) return;
      const okN = checkName();
      const okP = checkPhone();
      if (!okN || !okP) {
        (!okN ? abName : abPhone)?.focus();
        return;
      }
      // Do not falsely claim submission when no backend delivery destination is configured
      alert(
        'Online counselling form delivery is currently unavailable, so your enquiry was not submitted automatically. Please contact our counselling desk directly at +91 77606 65912, WhatsApp, or info@globalmbbsabroad.com.'
      );
    });
  }
});
