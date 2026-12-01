(function () {
  'use strict';

  const form = document.getElementById('contactPageForm');
  if (!form) return;

  const cpName = document.getElementById('cpName');
  const cpPhone = document.getElementById('cpPhone');
  const cpEmail = document.getElementById('cpEmail');
  const cpCountry = document.getElementById('cpCountry');
  const cpNeet = document.getElementById('cpNeet');
  const cpPcb = document.getElementById('cpPcb');
  const cpMessage = document.getElementById('cpMessage');
  const cpWebsite = document.getElementById('cpWebsite');
  const submitBtn = form.querySelector('button[type="submit"]');
  const formLoadedAt = Date.now();

  const cpNameError = document.getElementById('cpNameError');
  const cpPhoneError = document.getElementById('cpPhoneError');
  const cpEmailError = document.getElementById('cpEmailError');

  const ERROR_MESSAGES = Object.freeze({
    name: 'Please enter a valid student name (minimum 3 letters).',
    phone: 'Please enter a valid 10-digit mobile number.',
    email: 'Please enter a valid email address.'
  });

  const NORMAL_BORDER_CLASSES = ['border-slate-300', 'focus:border-teal-600', 'focus:ring-teal-100'];
  const INVALID_BORDER_CLASSES = ['border-red-500', 'focus:border-red-500', 'focus:ring-red-100'];

  let isSubmitting = false;

  function isValidStudentName(value) {
    if (typeof value !== 'string') return false;
    if (!/^[A-Za-z ]+$/.test(value)) return false;

    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > 100) return false;

    const lettersOnly = trimmed.replace(/ +/g, '');
    return lettersOnly.length >= 3;
  }

  function isValidPhoneNumber(value) {
    if (typeof value !== 'string') return false;
    return /^[0-9]{10}$/.test(value);
  }

  function isValidEmailAddress(value) {
    if (typeof value !== 'string') return false;
    if (value.length === 0 || value.length > 254) return false;
    if (/\s/.test(value)) return false;

    const parts = value.split('@');
    if (parts.length !== 2) return false;

    const localPart = parts[0];
    const domainPart = parts[1];
    if (!localPart || localPart.length > 64) return false;
    if (!domainPart || domainPart.length < 3 || domainPart.length > 253) return false;

    if (!/^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/.test(localPart)) return false;

    const domainLabels = domainPart.split('.');
    if (domainLabels.length < 2) return false;

    const labelRegex = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
    for (let i = 0; i < domainLabels.length; i++) {
      if (!labelRegex.test(domainLabels[i])) return false;
    }

    const tld = domainLabels[domainLabels.length - 1];
    return /^[A-Za-z]{2,63}$/.test(tld);
  }

  function setFieldInvalid(inputEl, errorEl, message) {
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.classList.remove('hidden');
      errorEl.style.display = 'block';
    }
    if (inputEl) {
      inputEl.classList.remove(...NORMAL_BORDER_CLASSES);
      inputEl.classList.add(...INVALID_BORDER_CLASSES);
      inputEl.style.borderColor = '#dc2626';
      inputEl.setAttribute('aria-invalid', 'true');
    }
  }

  function setFieldValid(inputEl, errorEl) {
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.classList.add('hidden');
      errorEl.style.display = 'none';
    }
    if (inputEl) {
      inputEl.classList.remove(...INVALID_BORDER_CLASSES);
      inputEl.classList.add(...NORMAL_BORDER_CLASSES);
      inputEl.style.borderColor = '';
      inputEl.removeAttribute('aria-invalid');
    }
  }

  function validateName() {
    const val = cpName ? cpName.value : '';
    if (!isValidStudentName(val)) {
      setFieldInvalid(cpName, cpNameError, ERROR_MESSAGES.name);
      return false;
    }
    setFieldValid(cpName, cpNameError);
    return true;
  }

  function validatePhone() {
    const val = cpPhone ? cpPhone.value : '';
    if (!isValidPhoneNumber(val)) {
      setFieldInvalid(cpPhone, cpPhoneError, ERROR_MESSAGES.phone);
      return false;
    }
    setFieldValid(cpPhone, cpPhoneError);
    return true;
  }

  function validateEmail() {
    const val = cpEmail ? cpEmail.value : '';
    if (!isValidEmailAddress(val)) {
      setFieldInvalid(cpEmail, cpEmailError, ERROR_MESSAGES.email);
      return false;
    }
    setFieldValid(cpEmail, cpEmailError);
    return true;
  }

  function validateAllFields() {
    const isNameValid = validateName();
    const isPhoneValid = validatePhone();
    const isEmailValid = validateEmail();

    if (!isNameValid || !isPhoneValid || !isEmailValid) {
      if (!isNameValid) {
        cpName?.focus();
      } else if (!isPhoneValid) {
        cpPhone?.focus();
      } else if (!isEmailValid) {
        cpEmail?.focus();
      }
      return false;
    }
    return true;
  }

  function clearAllFieldStates() {
    setFieldValid(cpName, cpNameError);
    setFieldValid(cpPhone, cpPhoneError);
    setFieldValid(cpEmail, cpEmailError);
  }

  function applyServerErrors(errors) {
    let firstInvalid = null;
    if (errors && errors.name) {
      setFieldInvalid(cpName, cpNameError, errors.name);
      firstInvalid = firstInvalid || cpName;
    }
    if (errors && errors.phone) {
      setFieldInvalid(cpPhone, cpPhoneError, errors.phone);
      firstInvalid = firstInvalid || cpPhone;
    }
    if (errors && errors.email) {
      setFieldInvalid(cpEmail, cpEmailError, errors.email);
      firstInvalid = firstInvalid || cpEmail;
    }
    firstInvalid?.focus();
  }

  function completeSubmission(confirmationMessage) {
    alert(confirmationMessage);
    form.reset();
    clearAllFieldStates();
  }

  cpName?.addEventListener('input', validateName);
  cpName?.addEventListener('blur', validateName);

  cpPhone?.addEventListener('input', validatePhone);
  cpPhone?.addEventListener('blur', validatePhone);

  cpEmail?.addEventListener('input', validateEmail);
  cpEmail?.addEventListener('blur', validateEmail);

  // Guard against programmatic form.submit() calls from browser DevTools
  try {
    Object.defineProperty(form, 'submit', {
      value: function () {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      },
      writable: false,
      configurable: false
    });
  } catch (_) {
    // Ignore if environment prevents redefining submit
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!validateAllFields()) {
      return;
    }

    const payload = {
      name: cpName ? cpName.value : '',
      phone: cpPhone ? cpPhone.value : '',
      email: cpEmail ? cpEmail.value : '',
      country: cpCountry ? cpCountry.value : '',
      neet: cpNeet ? cpNeet.value : '',
      pcb: cpPcb ? cpPcb.value : '',
      message: cpMessage ? cpMessage.value : '',
      website: cpWebsite ? cpWebsite.value : '',
      _ts: formLoadedAt
    };

    if (payload.website && payload.website.trim().length > 0) {
      return;
    }

    if (
      !isValidStudentName(payload.name) ||
      !isValidPhoneNumber(payload.phone) ||
      !isValidEmailAddress(payload.email)
    ) {
      validateAllFields();
      return;
    }

    const unavailableMessage =
      'Online counselling form delivery is currently unavailable, so your enquiry was not submitted automatically. Please contact our counselling desk directly at +91 77606 65912, WhatsApp, or info@globalmbbsabroad.com.';

    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
      alert(unavailableMessage);
      return;
    }

    isSubmitting = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
      const response = await fetch('/api/counselling', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest'
        },
        body: JSON.stringify(payload)
      });

      let result = null;
      try {
        result = await response.json();
      } catch (_) {
        result = null;
      }

      if (response.ok && result && result.success === true && result.delivered === true) {
        completeSubmission(result.message || 'Thank you! Your admission counselling request has been received.');
        return;
      }

      if (response.status === 400 && result && result.errors) {
        applyServerErrors(result.errors);
        return;
      }

      alert((result && result.message) || unavailableMessage);
    } catch (_) {
      alert('Network error while submitting your request. Your enquiry was not submitted. Please contact us directly at +91 77606 65912 or info@globalmbbsabroad.com.');
    } finally {
      isSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });
})();
