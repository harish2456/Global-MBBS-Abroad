'use strict';

document.addEventListener('DOMContentLoaded', function () {
  const searchInput = document.getElementById('uniSearchInput');
  const filterBtns = document.querySelectorAll('.filter-btn');
  const cards = document.querySelectorAll('.university-card');
  const displayedCount = document.getElementById('displayedCount');
  const activeFilterLabel = document.getElementById('activeFilterLabel');
  const countryGuideLinkWrapper = document.getElementById('countryGuideLinkWrapper');
  const countryGuideLink = document.getElementById('countryGuideLink');
  const noResults = document.getElementById('noResultsMessage');
  const resetBtn = document.getElementById('resetFilterBtn');

  let currentCountry = 'all';
  let currentQuery = '';

  const countryPages = Object.freeze({
    Russia: 'mbbs-in-russia.html',
    Kazakhstan: 'mbbs-in-kazakhstan.html',
    Georgia: 'mbbs-in-georgia.html',
    Uzbekistan: 'mbbs-in-uzbekistan.html',
    Kyrgyzstan: 'mbbs-in-kyrgyzstan.html',
    Armenia: 'mbbs-in-armenia.html'
  });

  function setActiveCountryButton(selectedCountry) {
    filterBtns.forEach((btn) => {
      const isMatch = (btn.getAttribute('data-country') || '').toLowerCase() === selectedCountry.toLowerCase();
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
  }

  // Check URL parameters for ?country=... and ?q=... (defaults to "All Countries")
  const urlParams = new URLSearchParams(window.location.search);
  const urlCountry = urlParams.get('country');
  const urlQuery = urlParams.get('q');
  if (urlQuery && searchInput) {
    currentQuery = urlQuery.trim().slice(0, 100);
    searchInput.value = currentQuery;
  }
  if (urlCountry) {
    const matchingBtn = Array.from(filterBtns).find(
      (b) => (b.getAttribute('data-country') || '').toLowerCase() === urlCountry.toLowerCase()
    );
    if (matchingBtn) {
      currentCountry = matchingBtn.getAttribute('data-country');
      setActiveCountryButton(currentCountry);
    }
  } else {
    setActiveCountryButton('all');
  }

  function filterCards() {
    let visibleCount = 0;
    const q = currentQuery.trim().toLowerCase();
    const selectedCountryLower = currentCountry.toLowerCase();

    cards.forEach((card) => {
      const cardCountry = (card.getAttribute('data-country') || '').trim();
      const cardName = (card.getAttribute('data-name') || '').toLowerCase();
      const cardCity = (card.getAttribute('data-city') || '').toLowerCase();

      const matchesCountry = selectedCountryLower === 'all' || cardCountry.toLowerCase() === selectedCountryLower;
      const matchesQuery =
        !q || cardName.includes(q) || cardCity.includes(q) || cardCountry.toLowerCase().includes(q);

      if (matchesCountry && matchesQuery) {
        card.style.display = '';
        visibleCount++;
      } else {
        card.style.display = 'none';
      }
    });

    if (displayedCount) displayedCount.textContent = visibleCount;
    if (selectedCountryLower === 'all') {
      if (activeFilterLabel) activeFilterLabel.textContent = 'across all destinations';
      if (countryGuideLinkWrapper) countryGuideLinkWrapper.classList.add('hidden');
    } else {
      if (activeFilterLabel) activeFilterLabel.textContent = 'in ' + currentCountry;
      if (countryGuideLinkWrapper) countryGuideLinkWrapper.classList.remove('hidden');
      if (countryGuideLink) {
        countryGuideLink.href = Object.prototype.hasOwnProperty.call(countryPages, currentCountry)
          ? countryPages[currentCountry]
          : 'destinations.html';
        countryGuideLink.textContent = 'View Full ' + currentCountry + ' Guide & Admissions \u2192';
      }
    }

    if (noResults) {
      if (visibleCount === 0) {
        noResults.classList.remove('hidden');
      } else {
        noResults.classList.add('hidden');
      }
    }
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      currentCountry = this.getAttribute('data-country') || 'all';
      setActiveCountryButton(currentCountry);
      filterCards();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      currentQuery = this.value.slice(0, 100);
      filterCards();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (searchInput) searchInput.value = '';
      currentQuery = '';
      currentCountry = 'all';
      setActiveCountryButton('all');
      filterCards();
    });
  }

  filterCards();
});
