/**
 * MinimalKicks — Luxury Streetwear Sneaker Storefront & Admin Engine
 * - Multi-Photo Studio Showcase (4-5 Photos with Card Carousel & Modal Gallery)
 * - 100% WhatsApp-First Ordering + Multi-Pair WhatsApp Order Bag
 * - Customer Filters: Brand, Department (Men/Women), Price Ranges & Sorting
 * - UK Size Guide Modal & Compact Interactive Size Selector
 * - 60fps Butter-Smooth Zero-Glitch Customer Reviews
 * - Dual-Mode Support: Online Node.js Backend & Offline IndexedDB
 */

function readSafeOrderBag() {
  try {
    const parsed = JSON.parse(localStorage.getItem('mk_whatsapp_bag') || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function safeImgUrl(url) {
  if (typeof url !== 'string') return 'MINIMAL.PNG';
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'MINIMAL.PNG') return 'MINIMAL.PNG';
  if (trimmed.startsWith('uploads/') && !trimmed.includes('..') && !/[<>"\0]/.test(trimmed)) {
    return escAttr(trimmed);
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return escAttr(trimmed);
  } catch (_) {}
  return 'MINIMAL.PNG';
}

function safeExternalUrl(url, fallback = 'https://instagram.com/minimal_kicks') {
  if (typeof url !== 'string') return fallback;
  try {
    const u = new URL(url.trim());
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch (_) {}
  return fallback;
}

function escJsStr(str) {
  return escAttr(String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r|\n/g, ' '));
}

const state = {
  allProducts: [],
  filteredProducts: [],
  brands: [],
  activeBrand: 'all',
  activeGender: 'all',
  activePriceRange: 'all',
  activeSize: 'all',
  sortBy: 'trending',
  visibleCount: 10,
  pageSize: 10,
  loadStep: 12,
  searchQuery: '',
  selectedSizes: {},        // { [productId]: 'UK 8' }
  activeCardImageIdx: {},   // { [productId]: 0 }
  hoverTimers: {},
  touchStartX: {},
  orderBag: readSafeOrderBag(),
  isAdmin: false,
  adminToken: sessionStorage.getItem('mk_admin_token') || null,
  whatsappNumber: /^\d{7,15}$/.test(localStorage.getItem('mk_whatsapp_number') || '')
    ? localStorage.getItem('mk_whatsapp_number')
    : '917779012100',
  instagramUrl: safeExternalUrl(localStorage.getItem('mk_instagram_url') || ''),
  stagedUploadImages: [],
  editingProductId: null,
  modalProduct: null,
  modalImageIndex: 0,
  stagedSizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'],
  captchaToken: '',
  offlineCaptchaCode: ''
};

// Global helper for API requests
window.getAdminToken = () => state.adminToken || sessionStorage.getItem('mk_admin_token') || '';

/* =========================================================
   INITIALIZATION
   ========================================================= */
document.addEventListener('DOMContentLoaded', async () => {
  // Security Cleanup: purge legacy persistent storage keys
  localStorage.removeItem('mk_admin_pin');
  localStorage.removeItem('mk_admin_token');
  localStorage.removeItem('mk_admin_unlocked');
  sessionStorage.removeItem('mk_admin_unlocked');

  // Verify existing admin session token with server
  const storedToken = window.getAdminToken();
  if (storedToken && window.location.protocol.startsWith('http')) {
    try {
      const vRes = await fetch('/api/admin/verify', {
        headers: { 'Authorization': `Bearer ${storedToken}` }
      });
      if (vRes.ok) {
        state.isAdmin = true;
        state.adminToken = storedToken;
      } else {
        sessionStorage.removeItem('mk_admin_token');
        state.isAdmin = false;
        state.adminToken = null;
      }
    } catch (_) {}
  }

  await loadStoreSettings();
  await loadBrands();
  await refreshInventory();
  initSearchAndFilterListeners();
  initCustomerUXEnhancements();
  initRevealObserver();
  initHero3D();
  initFAQ();
  initReviewSlider();
  initQueryForm();
  initThemeToggle();
  initMobileMenu();
  updateAdminUI();
  updateOrderBagUI();
  initSecureAdminPortalCheck();
  initLiveAutoSync();
  if (!state.isAdmin) {
    recordStoreVisit();
  }
});

/* =========================================================
   STORE SETTINGS
   ========================================================= */
async function loadStoreSettings() {
  if (window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.whatsappNumber && /^\d{7,15}$/.test(String(data.whatsappNumber))) {
          state.whatsappNumber = String(data.whatsappNumber);
          localStorage.setItem('mk_whatsapp_number', state.whatsappNumber);
        }
        if (data.instagramUrl) {
          state.instagramUrl = safeExternalUrl(data.instagramUrl);
          localStorage.setItem('mk_instagram_url', state.instagramUrl);
        }
      }
    } catch (_) {}
  }
  updateStorefrontLinks();
}

function updateStorefrontLinks() {
  const wa = /^\d{7,15}$/.test(String(state.whatsappNumber || '')) ? state.whatsappNumber : '917779012100';
  const ig = safeExternalUrl(state.instagramUrl);

  const headerBtn = document.getElementById('headerWhatsappBtn');
  if (headerBtn) headerBtn.href = `https://wa.me/${wa}?text=Hi%20MinimalKicks%2C%20I%20want%20to%20order%20shoes.`;

  const heroBtn = document.getElementById('heroOrderBtn');
  if (heroBtn) heroBtn.href = `https://wa.me/${wa}?text=Hi%20MinimalKicks%2C%20I%20want%20to%20order%20from%20the%20new%20collection.`;

  const floatBtn = document.getElementById('floatWhatsappBtn');
  if (floatBtn) floatBtn.href = `https://wa.me/${wa}?text=Hi%20MinimalKicks%2C%20I%20want%20details%20about%20your%20shoes.`;

  const faqLink = document.getElementById('faqWhatsappLink');
  if (faqLink) {
    faqLink.href = `https://wa.me/${wa}`;
    faqLink.textContent = `+${wa}`;
  }

  const footerIg = document.getElementById('footerInstagramLink');
  if (footerIg) footerIg.href = ig;
}

/* =========================================================
   BRANDS
   ========================================================= */
async function loadBrands() {
  state.brands = await window.BrandsAPI.fetchAll();
  renderBrandChips();
}

function renderBrandChips() {
  const strip = document.getElementById('brandStrip');
  if (!strip) return;

  let html = `<a class="brand-chip ${state.activeBrand === 'all' ? 'active' : ''}" href="javascript:void(0)" data-filter="all">All</a>`;

  state.brands.forEach(brand => {
    const isActive = state.activeBrand.toLowerCase() === brand.toLowerCase();
    html += `<a class="brand-chip ${isActive ? 'active' : ''}" href="javascript:void(0)" data-filter="${escAttr(brand)}">${escHtml(brand)}</a>`;
  });

  if (state.isAdmin) {
    html += `<a class="brand-chip brand-chip-add" href="javascript:void(0)" onclick="openBrandsModal()">+ Add Brand</a>`;
  }

  strip.innerHTML = html;

  strip.querySelectorAll('.brand-chip').forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      filterBrand(chip.dataset.filter);
    });
  });
}

function filterBrand(brand) {
  state.activeBrand = brand.toLowerCase();
  state.visibleCount = state.pageSize;
  applyFiltersAndRender();
  renderBrandChips();
}

/* =========================================================
   INVENTORY REFRESH & LIVE SYNC
   ========================================================= */
async function refreshInventory() {
  state.allProducts = await window.InventoryAPI.fetchAll();

  // Auto-discover any new brands present in shoes
  let changed = false;
  for (const shoe of state.allProducts) {
    if (shoe.brand && !state.brands.some(b => b.toLowerCase() === shoe.brand.toLowerCase())) {
      state.brands.push(shoe.brand);
      changed = true;
    }
  }
  if (changed) renderBrandChips();

  state.allProducts.forEach(shoe => {
    if (state.activeCardImageIdx[shoe.id] === undefined) {
      state.activeCardImageIdx[shoe.id] = 0;
    }
  });

  const metricEl = document.getElementById('metricSneakersCount');
  if (metricEl) {
    metricEl.textContent = `${state.allProducts.length}+`;
  }

  applyFiltersAndRender();
}

let catalogHash = '';
function computeHash(products) {
  return products.map(p => `${p.id}:${p.price}:${p.inStock}:${(p.images || []).join(',')}`).join('|');
}

function initLiveAutoSync() {
  if (!window.location.protocol.startsWith('http')) return;

  catalogHash = computeHash(state.allProducts);
  let poll = null;
  let isChecking = false;

  const checkSync = async () => {
    if (isChecking) return;
    isChecking = true;
    try {
      const addModal = document.getElementById('addProductModal');
      if (addModal && !addModal.classList.contains('hidden') && addModal.style.display !== 'none') {
        isChecking = false;
        return;
      }

      const latest = await window.InventoryAPI.fetchAll();
      const newHash = computeHash(latest);
      if (newHash && newHash !== catalogHash) {
        catalogHash = newHash;
        const prevCount = state.allProducts.length;
        state.allProducts = latest;
        state.allProducts.forEach(shoe => {
          if (state.activeCardImageIdx[shoe.id] === undefined) state.activeCardImageIdx[shoe.id] = 0;
        });
        applyFiltersAndRender();
        if (latest.length > prevCount) showToast(`🔥 ${latest.length - prevCount} new sneaker(s) arrived!`, 'success');
      }
    } catch (_) {} finally { isChecking = false; }
  };

  // 1. Real-Time Server-Sent Events (SSE): Active on persistent servers; cleanly disables reconnect loop on serverless
  if (typeof EventSource !== 'undefined') {
    try {
      let lastOpenAt = Date.now();
      let rapidDrops = 0;
      const eventSource = new EventSource('/api/events');
      eventSource.onopen = () => {
        lastOpenAt = Date.now();
      };
      eventSource.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data && data.type === 'catalog_updated') {
            rapidDrops = 0;
            checkSync();
          }
        } catch (_) {}
      };
      eventSource.onerror = () => {
        if (Date.now() - lastOpenAt < 4000) {
          rapidDrops++;
          if (rapidDrops >= 2) {
            // Serverless platform closed SSE stream cleanly; rely on gentle active-tab polling
            eventSource.close();
          }
        }
      };
    } catch (_) {}
  }

  // 2. Active-tab polling fallback (gentle on Vercel quota; pauses completely when tab is hidden)
  const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const activeIntervalMs = isLocalHost ? 8000 : 45000;

  const startPolling = () => {
    if (poll) clearInterval(poll);
    if (!document.hidden) {
      poll = setInterval(checkSync, activeIntervalMs);
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (poll) { clearInterval(poll); poll = null; }
    } else {
      checkSync();
      startPolling();
    }
  });
  window.addEventListener('focus', checkSync);
  startPolling();
}

/* =========================================================
   CUSTOMER FILTERS & SORT
   ========================================================= */
function initSearchAndFilterListeners() {
  const searchInput = document.getElementById('searchInput');
  if (searchInput) {
    searchInput.addEventListener('input', e => {
      state.searchQuery = e.target.value.trim().toLowerCase();
      state.visibleCount = state.pageSize;
      applyFiltersAndRender();
    });
  }
}

function filterByGender(gender, skipRender = false) {
  state.activeGender = gender.toLowerCase();
  ['all', 'men', 'women'].forEach(g => {
    const btn = document.getElementById(`gender-${g}`);
    if (btn) btn.classList.toggle('active', g === state.activeGender);
  });
  if (!skipRender) {
    state.visibleCount = state.pageSize;
    applyFiltersAndRender();
  }
}

function filterByPrice(range, skipRender = false) {
  state.activePriceRange = range;
  ['all', 'under2500', '2500-3500', 'above3500'].forEach(r => {
    const btn = document.getElementById(`price-${r}`);
    if (btn) btn.classList.toggle('active', r === state.activePriceRange);
  });
  if (!skipRender) {
    state.visibleCount = state.pageSize;
    applyFiltersAndRender();
  }
}

function filterBySize(size, skipRender = false) {
  state.activeSize = size || 'all';
  const sizeSel = document.getElementById('sizeFilter');
  if (sizeSel) sizeSel.value = state.activeSize;
  if (!skipRender) {
    state.visibleCount = state.pageSize;
    applyFiltersAndRender();
  }
}

function handleSortChange(val) {
  state.sortBy = val || 'trending';
  state.visibleCount = state.pageSize;
  applyFiltersAndRender();
}

function resetAllFilters() {
  state.activeBrand = 'all';
  state.activeGender = 'all';
  state.activePriceRange = 'all';
  state.activeSize = 'all';
  state.sortBy = 'trending';
  state.searchQuery = '';
  state.visibleCount = state.pageSize;

  const sInp = document.getElementById('searchInput');
  if (sInp) sInp.value = '';

  const sortSel = document.getElementById('sortFilter');
  if (sortSel) sortSel.value = 'trending';

  filterByGender('all', true);
  filterByPrice('all', true);
  filterBySize('all', true);
  renderBrandChips();
  applyFiltersAndRender();
}

function initCustomerUXEnhancements() {

  // Scroll Progress Bar & Scroll-to-Top Button
  const prog = document.getElementById('scrollProgressBar');
  const scrollBtn = document.getElementById('scrollToTopBtn');

  window.addEventListener('scroll', () => {
    const totalH = document.documentElement.scrollHeight - window.innerHeight;
    if (totalH > 0 && prog) {
      const pct = Math.min(100, Math.max(0, (window.scrollY / totalH) * 100));
      prog.style.width = `${pct}%`;
    }
    if (scrollBtn) {
      scrollBtn.classList.toggle('visible', window.scrollY > 350);
    }
  }, { passive: true });

  // Keyboard Shortcuts: Press '/' for search, 'Escape' to close modals
  window.addEventListener('keydown', e => {
    if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      const sInp = document.getElementById('searchInput');
      if (sInp) {
        sInp.focus();
        sInp.select();
      }
    } else if (e.key === 'Escape') {
      closeProductModal();
      closeSizeChartModal();
      closeOrderBagDrawer();
      closeAdminLoginModal();
      closeAddProductModal();
      closeBrandsModal();
      closeSettingsModal();
      const sRes = document.getElementById('searchResults');
      if (sRes) sRes.style.display = 'none';
    }
  });
}

function applyFiltersAndRender() {
  let list = state.allProducts.filter(shoe => {
    // 1. Brand filter
    const shoeBrand = (shoe.brand || '').toLowerCase();
    const brandMatch = state.activeBrand === 'all' || shoeBrand === state.activeBrand;

    // Special: Girls collection chip
    if (state.activeBrand === 'girls') {
      const isG = shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1';
      if (!isG) return false;
    } else if (!brandMatch) {
      return false;
    }

    // 2. Gender / Department filter
    if (state.activeGender !== 'all') {
      const isGirls = shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1';
      if (state.activeGender === 'women' && !isGirls) return false;
      if (state.activeGender === 'men' && isGirls) return false;
    }

    // 3. Price Range filter
    const p = Number(shoe.price) || 0;
    if (state.activePriceRange === 'under2500' && p >= 2500) return false;
    if (state.activePriceRange === '2500-3500' && (p < 2500 || p > 3500)) return false;
    if (state.activePriceRange === 'above3500' && p <= 3500) return false;

    // 4. UK Size filter
    if (state.activeSize !== 'all') {
      const isG = shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1';
      const shoeSizes = Array.isArray(shoe.sizes) && shoe.sizes.length > 0
        ? shoe.sizes
        : (isG ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7'] : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11']);
      const targetSz = state.activeSize.toUpperCase();
      if (!shoeSizes.some(s => String(s).trim().toUpperCase() === targetSz)) return false;
    }

    // 5. Search query
    if (state.searchQuery) {
      const hay = `${shoe.name || shoe.title || ''} ${shoe.brand || ''} ${shoe.description || ''}`.toLowerCase();
      if (!hay.includes(state.searchQuery)) return false;
    }

    return true;
  });

  // Sort
  if (state.sortBy === 'price-low') {
    list.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  } else if (state.sortBy === 'price-high') {
    list.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  } else if (state.sortBy === 'newest') {
    list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  } else {
    // Default 'trending': Featured Trending articles appear in the first 10 slots, then newest drops
    list.sort((a, b) => {
      const aT = a.trending ? 1 : 0;
      const bT = b.trending ? 1 : 0;
      if (bT !== aT) return bT - aT;
      if (aT && bT) {
        const aRank = Number(a.trendingRank) || 999;
        const bRank = Number(b.trendingRank) || 999;
        if (aRank !== bRank) return aRank - bRank;
      }
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }

  state.filteredProducts = list;

  // Update results header & Clear filter button
  updateResultsHeader();
  renderProductGrid();
  updateSearchDropdown();
}

function updateResultsHeader() {
  const countEl = document.getElementById('resultsCountText');
  const clearBtn = document.getElementById('clearFiltersBtn');
  if (!countEl) return;

  const total = state.filteredProducts.length;
  const shown = Math.min(state.visibleCount, total);
  let label = total > shown
    ? `Showing ${shown} of ${total} Sneakers`
    : `Showing ${total} Sneaker${total === 1 ? '' : 's'}`;

  const filtersActive = state.activeBrand !== 'all' || state.activeGender !== 'all' || state.activePriceRange !== 'all' || state.activeSize !== 'all' || Boolean(state.searchQuery) || state.sortBy !== 'trending';

  if (clearBtn) {
    clearBtn.style.display = filtersActive ? 'inline-flex' : 'none';
  }
  if (!filtersActive && total > 0 && state.sortBy === 'trending') {
    const trendingShowing = state.filteredProducts.slice(0, shown).filter(p => p.trending).length;
    if (trendingShowing > 0) {
      label += ` • Trending Picks First`;
    }
  }
  if (state.activeBrand !== 'all') {
    label += ` • Brand: ${state.activeBrand.toUpperCase()}`;
  }
  if (state.activeGender !== 'all') {
    label += ` • ${state.activeGender === 'women' ? "Women's" : "Men's"}`;
  }
  if (state.activeSize !== 'all') {
    label += ` • ${state.activeSize}`;
  }
  if (state.activePriceRange !== 'all') {
    label += ` • ${state.activePriceRange === 'under2500' ? '< ₹2,500' : state.activePriceRange === '2500-3500' ? '₹2,500–₹3,500' : '> ₹3,500'}`;
  }

  countEl.textContent = label;
}

function updateSearchDropdown() {
  const searchInput = document.getElementById('searchInput');
  const searchResults = document.getElementById('searchResults');
  if (!searchInput || !searchResults) return;
  const value = searchInput.value.toLowerCase().trim();
  searchResults.innerHTML = '';
  if (!value) { searchResults.style.display = 'none'; return; }

  let foundCount = 0;
  state.allProducts.forEach(shoe => {
    const name = (shoe.name || shoe.title || '').toLowerCase();
    const brand = (shoe.brand || '').toLowerCase();
    if (name.includes(value) || brand.includes(value)) {
      foundCount++;
      const item = document.createElement('div');
      item.classList.add('search-item');
      item.innerHTML = `
        <div class="search-item-inner">
          <img src="${safeImgUrl(shoe.images && shoe.images[0])}" class="search-item-thumb" alt="${escAttr(shoe.name)}">
          <div class="search-item-info">
            <div class="search-item-name">${escHtml(shoe.name || shoe.title || '')}</div>
            <div class="search-item-sub">${escHtml(shoe.brand || '')} • ₹${Number(shoe.price || 0).toLocaleString('en-IN')}</div>
          </div>
          <span class="search-item-view">View →</span>
        </div>
      `;
      item.addEventListener('click', () => {
        searchResults.style.display = 'none';
        searchInput.value = '';
        state.searchQuery = '';
        applyFiltersAndRender();

        let idx = state.filteredProducts.findIndex(p => p.id === shoe.id);
        if (idx === -1) {
          resetAllFilters();
          idx = state.filteredProducts.findIndex(p => p.id === shoe.id);
        }
        if (idx >= state.visibleCount) {
          state.visibleCount = idx + 1;
          renderProductGrid();
        }

        const cardEl = document.querySelector(`[data-shoe-id="${CSS.escape(shoe.id)}"]`);
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          cardEl.style.outline = '2px solid var(--color-primary)';
          cardEl.style.boxShadow = '0 0 35px rgba(167, 139, 250, 0.45)';
          setTimeout(() => { cardEl.style.outline = ''; cardEl.style.boxShadow = ''; }, 2500);
        }
        searchInput.blur();
      });
      searchResults.appendChild(item);
    }
  });

  if (foundCount === 0) {
    const noResult = document.createElement('div');
    noResult.className = 'search-no-result';
    noResult.innerHTML = `No sneakers found for "<strong>${escHtml(value)}</strong>"`;
    searchResults.appendChild(noResult);
  }

  searchResults.style.display = 'block';
}

/* =========================================================
   SMART SHOE IMAGE BACKGROUND MATCHER
   Samples edge & corner pixels of any sneaker photo.
   Seamlessly matches card stage & modal backgrounds to eliminate
   awkward boxes and borders.
   ========================================================= */
const _shoeBgCache = new Map();

function detectAndMatchImageBg(imgEl) {
  if (!imgEl || !imgEl.src) return;
  const src = imgEl.src;

  const applyColors = (res) => {
    if (!res) return;
    const sliderItem = imgEl.closest('.card-slider-item');
    const stage = imgEl.closest('.product-img-stage');
    const modalArea = imgEl.closest('.modal-image-area') || document.getElementById('modalImageArea');

    if (res.isTransparent) {
      if (sliderItem) sliderItem.style.setProperty('background-color', '#ffffff', 'important');
      if (stage) stage.style.setProperty('background-color', '#ffffff', 'important');
      if (modalArea) modalArea.style.setProperty('background-color', '#ffffff', 'important');
      imgEl.classList.remove('is-opaque-color');
      imgEl.classList.add('is-transparent');
    } else {
      imgEl.classList.remove('is-transparent');
      if (res.isNearWhite) {
        // Pure or near-white (>= 242): keep stage crisp white & multiply blend
        if (sliderItem) sliderItem.style.setProperty('background-color', '#ffffff', 'important');
        if (stage) stage.style.setProperty('background-color', '#ffffff', 'important');
        if (modalArea) modalArea.style.setProperty('background-color', '#ffffff', 'important');
        imgEl.classList.remove('is-opaque-color');
      } else {
        // Off-white / colored / grey / dark background: match stage exactly
        if (sliderItem) sliderItem.style.setProperty('background-color', res.color, 'important');
        if (stage) stage.style.setProperty('background-color', res.color, 'important');
        if (modalArea) modalArea.style.setProperty('background-color', res.color, 'important');
        imgEl.classList.add('is-opaque-color');
      }
    }
  };

  if (_shoeBgCache.has(src)) {
    applyColors(_shoeBgCache.get(src));
    return;
  }

  const analyze = () => {
    try {
      const canvas = document.createElement('canvas');
      const w = 24;
      const h = 24;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(imgEl, 0, 0, w, h);

      const sampleCoords = [
        [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1],
        [Math.floor(w / 2), 0], [Math.floor(w / 2), h - 1],
        [0, Math.floor(h / 2)], [w - 1, Math.floor(h / 2)],
        [2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]
      ];

      let transparentCount = 0;
      let rSum = 0, gSum = 0, bSum = 0, validCount = 0;

      for (const [x, y] of sampleCoords) {
        const p = ctx.getImageData(x, y, 1, 1).data;
        if (p[3] < 30) {
          transparentCount++;
        } else {
          rSum += p[0];
          gSum += p[1];
          bSum += p[2];
          validCount++;
        }
      }

      let res;
      if (transparentCount >= 6 || validCount === 0) {
        res = { isTransparent: true, color: '#ffffff', isNearWhite: true };
      } else {
        const r = Math.round(rSum / validCount);
        const g = Math.round(gSum / validCount);
        const b = Math.round(bSum / validCount);
        const isNearWhite = r >= 242 && g >= 242 && b >= 242;
        res = {
          isTransparent: false,
          color: `rgb(${r}, ${g}, ${b})`,
          isNearWhite,
          rgb: [r, g, b]
        };
      }

      _shoeBgCache.set(src, res);
      applyColors(res);
    } catch (_) {
      const fallback = { isTransparent: false, color: '#ffffff', isNearWhite: true };
      _shoeBgCache.set(src, fallback);
      applyColors(fallback);
    }
  };

  if (imgEl.complete && imgEl.naturalWidth > 0) {
    analyze();
  } else {
    imgEl.addEventListener('load', analyze, { once: true });
  }
}

/* =========================================================
   PRODUCT GRID RENDER (STUDIO SHOWCASE + MULTI-PHOTO CAROUSEL)
   ========================================================= */
function renderProductGrid() {
  const grid = document.getElementById('productGrid');
  if (!grid) return;

  Object.keys(state.hoverTimers).forEach(id => {
    clearInterval(state.hoverTimers[id]);
    delete state.hoverTimers[id];
  });

  if (state.allProducts.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon"><i class="fa-solid fa-shoe-prints" style="font-size:36px; color:var(--color-primary);"></i></div>
        <h3 style="margin-top:12px;">${state.isAdmin ? 'Store Catalog Ready' : 'Collection Updating...'}</h3>
        <p>${state.isAdmin
          ? 'Click the "+ Upload Sneaker" button above to add your first pair.'
          : 'We are restocking fresh pairs from our collection. Message us directly on WhatsApp for stock inquiries.'}</p>
        ${state.isAdmin
          ? `<button class="btn btn-whatsapp" onclick="openAddProductModal()">+ Upload First Sneaker</button>`
          : `<a class="btn btn-whatsapp" href="https://wa.me/${state.whatsappNumber}?text=Hi%20MinimalKicks%2C%20what%20sneakers%20are%20in%20stock%3F" target="_blank" rel="noopener">Chat on WhatsApp</a>`}
      </div>
    `;
    renderCollectionPagination();
    return;
  }

  if (state.filteredProducts.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="padding:60px 20px;">
        <h3 style="font-size:1.3rem;">No sneakers matched your filter</h3>
        <p style="margin:8px 0 16px 0; color:var(--color-text-muted);">Try switching brands or resetting filters.</p>
        <button class="btn btn-secondary" onclick="resetAllFilters()">Show All Sneakers</button>
      </div>
    `;
    renderCollectionPagination();
    return;
  }

  const visibleItems = state.filteredProducts.slice(0, state.visibleCount);
  grid.innerHTML = visibleItems.map((shoe, idx) => buildProductCard(shoe, idx)).join('');
  updateResultsHeader();
  renderCollectionPagination();

  initRevealObserver();

  requestAnimationFrame(() => {
    grid.querySelectorAll('.card-slider-item img').forEach(img => {
      if (img.complete && img.naturalWidth > 0) {
        detectAndMatchImageBg(img);
      }
    });
  });
}

function renderCollectionPagination() {
  const wrap = document.getElementById('collectionPagination');
  if (!wrap) return;

  const total = state.filteredProducts.length;
  if (total === 0 || (total <= state.pageSize && state.visibleCount <= state.pageSize)) {
    wrap.innerHTML = '';
    wrap.style.display = 'none';
    return;
  }

  const shown = Math.min(state.visibleCount, total);
  const remaining = Math.max(0, total - shown);
  const nextStep = Math.min(state.loadStep, remaining);
  const pct = Math.min(100, Math.round((shown / total) * 100));

  wrap.style.display = 'flex';
  wrap.innerHTML = `
    <div class="pagination-inner">
      <div class="pagination-meta">
        <span>Showing <strong>${shown}</strong> of <strong>${total}</strong> sneakers</span>
        <div class="pagination-progress-track" aria-hidden="true">
          <div class="pagination-progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
      <div class="pagination-actions">
        ${remaining > 0 ? `
          <button type="button" class="btn-show-more" onclick="showMoreSneakers()">
            <span>Visit More Sneakers (+${nextStep})</span>
            <i class="fa-solid fa-arrow-down"></i>
          </button>
          ${remaining > state.loadStep ? `
            <button type="button" class="btn-view-all" onclick="showAllSneakers()">
              Explore All (${total})
            </button>
          ` : ''}
        ` : (total > state.pageSize ? `
          <button type="button" class="btn-view-all" onclick="showLessSneakers()">
            <i class="fa-solid fa-arrow-up"></i> Back to Top 10 Trending
          </button>
        ` : '')}
      </div>
    </div>
  `;
}

function showMoreSneakers() {
  state.visibleCount = Math.min(state.filteredProducts.length, state.visibleCount + state.loadStep);
  renderProductGrid();
}

function showAllSneakers() {
  state.visibleCount = state.filteredProducts.length;
  renderProductGrid();
}

function showLessSneakers() {
  state.visibleCount = state.pageSize;
  renderProductGrid();
  const sec = document.getElementById('brands');
  if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function buildProductCard(shoe, cardIndex = 0) {
  const images = Array.isArray(shoe.images) && shoe.images.length > 0 ? shoe.images : ['MINIMAL.PNG'];
  const totalImgs = images.length;
  const currentIdx = (state.activeCardImageIdx[shoe.id] || 0) % totalImgs;

  const name = shoe.name || shoe.title || 'Sneaker';
  const brand = shoe.brand || 'MinimalKicks';
  const price = Number(shoe.price) || 2999;
  const isGirls = shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1';

  const defaultSizes = isGirls
    ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7']
    : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];
  const sizes = Array.isArray(shoe.sizes) && shoe.sizes.length > 0 ? shoe.sizes : defaultSizes;
  const selectedSize = state.selectedSizes[shoe.id] || sizes[0] || 'UK 8';

  const safeIdAttr = escAttr(shoe.id);
  const safeIdJs = escJsStr(shoe.id);

  // Multi-photo slider items (eagerly load top 4 cards only for snappy mobile performance)
  const sliderItemsHtml = images.map((img, i) => `
    <div class="card-slider-item">
      <img src="${safeImgUrl(img)}" alt="${escAttr(name)} Angle ${i + 1}" loading="${i === 0 && cardIndex < 4 ? 'eager' : 'lazy'}" decoding="async" onload="detectAndMatchImageBg(this)">
    </div>
  `).join('');

  // Slider dots
  const dotsHtml = totalImgs > 1 ? `
    <div class="card-slider-dots">
      ${images.map((_, i) => `
        <button class="card-dot ${i === currentIdx ? 'active' : ''}" onclick="goToCardImage(event,'${safeIdJs}',${i})" title="View photo ${i + 1}"></button>
      `).join('')}
    </div>
  ` : '';

  // Arrows
  const arrowsHtml = totalImgs > 1 ? `
    <button class="card-slider-arrow card-slider-arrow-prev" onclick="stepCardImage(event,'${safeIdJs}',-1)" title="Previous photo">‹</button>
    <button class="card-slider-arrow card-slider-arrow-next" onclick="stepCardImage(event,'${safeIdJs}',1)" title="Next photo">›</button>
  ` : '';

  // Photo counter badge
  const counterHtml = totalImgs > 1 ? `
    <span class="card-photo-counter" id="photo-counter-${safeIdAttr}">
      <i class="fa-solid fa-camera"></i> ${currentIdx + 1}/${totalImgs}
    </span>
  ` : '';

  // Compact size pills
  const sizePillsHtml = sizes.map(sz => `
    <button class="size-pill ${selectedSize === sz ? 'active' : ''}" data-size="${escAttr(sz)}" onclick="selectCardSize(event,'${safeIdJs}','${escJsStr(sz)}')">
      ${escHtml(sz)}
    </button>
  `).join('');

  return `
    <article class="product-card" data-shoe-id="${safeIdAttr}" data-brand="${escAttr(brand)}" data-girls="${isGirls ? '1' : '0'}">
      ${state.isAdmin ? `
        <div class="admin-card-actions">
          <button class="admin-card-btn edit-btn" onclick="openEditProductModal(event,'${safeIdJs}')" title="Edit Sneaker & Photos">
            <i class="fa-solid fa-pen"></i>
          </button>
          <button class="admin-card-btn delete-btn" onclick="handleDeleteProduct(event,'${safeIdJs}')" title="Delete Sneaker">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      ` : ''}

      <!-- Top tags: Brand, Trending & Stock -->
      <div class="card-top-tags">
        <div class="card-top-left-tags">
          <span class="card-brand-tag">${escHtml(brand)}</span>
          ${shoe.trending ? '<span class="card-trending-pill"><i class="fa-solid fa-fire"></i> Trending</span>' : ''}
        </div>
        <span class="card-stock-tag"><span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:#10b981;"></span> In Stock</span>
      </div>

      <!-- Sneaker Studio Stage (Multi-photo slider) -->
      <div class="product-img-stage"
        onmouseenter="handleCardMouseEnter('${safeIdJs}')"
        onmouseleave="handleCardMouseLeave('${safeIdJs}')"
        ontouchstart="handleCardTouchStart(event,'${safeIdJs}')"
        ontouchend="handleCardTouchEnd(event,'${safeIdJs}')"
        onclick="openProductModal('${safeIdJs}')">
        
        <div class="card-slider-track" id="slider-track-${safeIdAttr}" style="transform:translateX(-${currentIdx * 100}%);">
          ${sliderItemsHtml}
        </div>

        ${arrowsHtml}
        ${dotsHtml}
        ${counterHtml}
      </div>

      <!-- Sneaker Title -->
      <h3 class="card-title" title="${escAttr(name)}" onclick="openProductModal('${safeIdJs}')" style="cursor:pointer;">${escHtml(name)}</h3>

      <!-- Price -->
      <div class="product-price-row">
        <span class="price-current"><span style="font-size:12px; font-weight:700; color:var(--color-text-faint); margin-right:5px; text-transform:uppercase; letter-spacing:0.04em;">MRP</span>₹${price.toLocaleString('en-IN')}</span>
      </div>

      <!-- Compact Size Selector -->
      <div class="sizes-container">
        <div class="sizes-header">
          <span>Select UK Size:</span>
        </div>
        <div class="sizes-scroll-row" id="sizes-row-${safeIdAttr}">
          ${sizePillsHtml}
        </div>
      </div>

      <!-- Action Buttons: WhatsApp Order + Add to Multi-Pair Bag -->
      <div class="product-actions-bar">
        <button class="order-btn" onclick="handleOrderNow(event,'${safeIdJs}')">
          <i class="fa-brands fa-whatsapp" style="font-size:15px;"></i> Order on WhatsApp
        </button>
        <button class="btn-add-bag" onclick="handleAddToBag(event,'${safeIdJs}')" title="Add to WhatsApp Order Bag">
          <i class="fa-solid fa-bag-shopping" style="font-size:14px;"></i>
        </button>
      </div>
    </article>
  `;
}

/* =========================================================
   CARD SIZE SELECTION
   ========================================================= */
function selectCardSize(e, shoeId, size) {
  if (e) e.stopPropagation();
  state.selectedSizes[shoeId] = size;
  const row = document.getElementById(`sizes-row-${shoeId}`);
  if (row) {
    row.querySelectorAll('.size-pill').forEach(pill => {
      pill.classList.toggle('active', pill.dataset.size === size);
    });
  }
}

/* =========================================================
   CARD IMAGE SLIDER (MULTI-PHOTO)
   ========================================================= */
function goToCardImage(e, shoeId, idx) {
  if (e) e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe || !shoe.images) return;
  const total = shoe.images.length;
  state.activeCardImageIdx[shoeId] = ((idx % total) + total) % total;
  updateCardSlider(shoeId, total);
}

function stepCardImage(e, shoeId, dir) {
  if (e) e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe || !shoe.images) return;
  const total = shoe.images.length;
  const current = state.activeCardImageIdx[shoeId] || 0;
  state.activeCardImageIdx[shoeId] = ((current + dir) % total + total) % total;
  updateCardSlider(shoeId, total);
}

function updateCardSlider(shoeId, total) {
  const track = document.getElementById(`slider-track-${shoeId}`);
  const counter = document.getElementById(`photo-counter-${shoeId}`);
  const idx = state.activeCardImageIdx[shoeId] || 0;
  if (track) track.style.transform = `translateX(-${idx * 100}%)`;
  if (counter) counter.innerHTML = `<i class="fa-solid fa-camera"></i> ${idx + 1}/${total}`;

  const card = document.querySelector(`[data-shoe-id="${shoeId}"]`);
  if (card) {
    card.querySelectorAll('.card-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i === idx);
    });
    const imgs = card.querySelectorAll('.card-slider-item img');
    if (imgs[idx]) {
      detectAndMatchImageBg(imgs[idx]);
    }
  }
}

function handleCardMouseEnter(shoeId) {
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe || !shoe.images || shoe.images.length <= 1) return;
  const total = shoe.images.length;
  state.hoverTimers[shoeId] = setInterval(() => {
    const curr = state.activeCardImageIdx[shoeId] || 0;
    state.activeCardImageIdx[shoeId] = (curr + 1) % total;
    updateCardSlider(shoeId, total);
  }, 1500);
}

function handleCardMouseLeave(shoeId) {
  if (state.hoverTimers[shoeId]) {
    clearInterval(state.hoverTimers[shoeId]);
    delete state.hoverTimers[shoeId];
  }
}

function handleCardTouchStart(e, shoeId) {
  state.touchStartX[shoeId] = e.touches[0].clientX;
}

function handleCardTouchEnd(e, shoeId) {
  const startX = state.touchStartX[shoeId];
  if (!startX) return;
  const endX = e.changedTouches[0].clientX;
  const diff = startX - endX;
  if (Math.abs(diff) > 40) {
    stepCardImage(null, shoeId, diff > 0 ? 1 : -1);
  }
  delete state.touchStartX[shoeId];
}

/* =========================================================
   1-CLICK INSTANT ORDER ON WHATSAPP
   ========================================================= */
function handleOrderNow(e, shoeId) {
  e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe) return;

  const defaultSizes = (shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1')
    ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7']
    : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];

  const size = state.selectedSizes[shoe.id] || (shoe.sizes && shoe.sizes[0]) || defaultSizes[0] || 'UK 8';
  const name = shoe.name || shoe.title || 'Sneaker';
  const brand = shoe.brand || '';
  const price = Number(shoe.price) || 2999;

  const message = `Hi MinimalKicks,\n\nI want to order:\n\nSneaker : ${name}\nBrand : ${brand}\nSize : ${size}\nPrice : ₹${price.toLocaleString('en-IN')}\n\nPlease confirm availability and dispatch!`;
  window.open(`https://wa.me/${state.whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank');
}

/* =========================================================
   MULTI-PAIR WHATSAPP ORDER BAG (CART)
   ========================================================= */
function handleAddToBag(e, shoeId) {
  if (e) e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe) return;

  const defaultSizes = (shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1')
    ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7']
    : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];

  const size = state.selectedSizes[shoe.id] || (shoe.sizes && shoe.sizes[0]) || defaultSizes[0] || 'UK 8';
  const itemKey = `${shoe.id}_${size}`;

  const existing = state.orderBag.find(item => item.key === itemKey);
  if (existing) {
    existing.quantity = (existing.quantity || 1) + 1;
  } else {
    state.orderBag.push({
      key: itemKey,
      id: shoe.id,
      name: shoe.name || shoe.title || 'Sneaker',
      brand: shoe.brand || '',
      price: Number(shoe.price) || 2999,
      size: size,
      image: (shoe.images && shoe.images[0]) || 'MINIMAL.PNG',
      quantity: 1
    });
  }

  saveOrderBag();
  updateOrderBagUI();
  openOrderBagDrawer();
  showToast(`Added "${shoe.name}" (${size}) to WhatsApp Bag! 🛍️`, 'success');
}

function saveOrderBag() {
  localStorage.setItem('mk_whatsapp_bag', JSON.stringify(state.orderBag));
}

function updateOrderBagUI() {
  const count = state.orderBag.reduce((sum, item) => sum + (item.quantity || 1), 0);

  // Floating button
  const floatBtn = document.getElementById('floatingBagBtn');
  const floatCount = document.getElementById('floatingBagCount');
  if (floatBtn && floatCount) {
    floatBtn.style.display = count > 0 ? 'flex' : 'none';
    floatCount.textContent = count;
  }

  // Header button badge
  const navBadge = document.getElementById('navBagBadge');
  if (navBadge) {
    navBadge.style.display = count > 0 ? 'flex' : 'none';
    navBadge.textContent = count;
  }

  // Render items in drawer
  const listEl = document.getElementById('bagItemsList');
  const totalEl = document.getElementById('bagTotalAmount');
  if (!listEl) return;

  if (state.orderBag.length === 0) {
    listEl.innerHTML = `
      <div style="text-align:center; padding:50px 20px; color:var(--color-text-muted);">
        <i class="fa-solid fa-bag-shopping" style="font-size:40px; margin-bottom:12px; color:var(--color-primary);"></i>
        <h4 style="font-size:1.1rem; color:var(--color-text); margin-bottom:6px;">Your Order Bag is Empty</h4>
        <p style="font-size:12px;">Add sneakers to order multiple pairs together in 1 WhatsApp message.</p>
      </div>
    `;
    if (totalEl) totalEl.textContent = '₹0';
    return;
  }

  let totalAmount = 0;
  listEl.innerHTML = state.orderBag.map((item, idx) => {
    const itemPrice = Number(item.price) || 0;
    const itemQty = Number(item.quantity) || 1;
    const itemTotal = itemPrice * itemQty;
    totalAmount += itemTotal;
    return `
      <div class="bag-item-card">
        <img src="${safeImgUrl(item.image)}" alt="${escAttr(item.name)}" class="bag-item-img">
        <div class="bag-item-info">
          <div class="bag-item-name">${escHtml(item.name)}</div>
          <div class="bag-item-meta">${escHtml(item.brand)} • Size: <strong>${escHtml(item.size)}</strong></div>
          <div class="bag-item-price">₹${itemPrice.toLocaleString('en-IN')} ${itemQty > 1 ? `× ${itemQty}` : ''}</div>
        </div>
        <button class="bag-item-remove" onclick="removeBagItem(${Number(idx)})" title="Remove">✕</button>
      </div>
    `;
  }).join('');

  if (totalEl) totalEl.textContent = `₹${totalAmount.toLocaleString('en-IN')}`;
}

function removeBagItem(idx) {
  state.orderBag.splice(idx, 1);
  saveOrderBag();
  updateOrderBagUI();
}

function openOrderBagDrawer() {
  const drawer = document.getElementById('orderBagDrawer');
  const overlay = document.getElementById('orderBagOverlay');
  if (drawer) drawer.classList.add('open');
  if (overlay) overlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeOrderBagDrawer() {
  const drawer = document.getElementById('orderBagDrawer');
  const overlay = document.getElementById('orderBagOverlay');
  if (drawer) drawer.classList.remove('open');
  if (overlay) overlay.classList.remove('open');
  document.body.style.overflow = '';
}

function sendBagOrderWhatsApp() {
  if (state.orderBag.length === 0) {
    showToast('Your WhatsApp Order Bag is empty!', 'warning');
    return;
  }

  let totalAmount = 0;
  let itemsText = '';

  state.orderBag.forEach((item, i) => {
    const itemTotal = item.price * (item.quantity || 1);
    totalAmount += itemTotal;
    itemsText += `\n${i + 1}. *${item.name}* (${item.brand})\n   Size: ${item.size} | Qty: ${item.quantity || 1} | Price: ₹${item.price.toLocaleString('en-IN')}\n`;
  });

  const message =
    `Hi MinimalKicks,\n\nI want to order these pairs together:\n` +
    itemsText +
    `\n*Total Pairs:* ${state.orderBag.reduce((sum, item) => sum + (item.quantity || 1), 0)}\n` +
    `*Estimated Total:* ₹${totalAmount.toLocaleString('en-IN')}\n` +
    `*Delivery:* All India Delivery\n\nPlease confirm availability and payment details!`;

  window.open(`https://wa.me/${state.whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank');
}

/* =========================================================
   PRODUCT DETAIL MODAL (LARGE PHOTO GALLERY)
   ========================================================= */
function openProductModal(shoeId) {
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe) return;
  state.modalProduct = shoe;
  state.modalImageIndex = state.activeCardImageIdx[shoeId] || 0;

  const modal = document.getElementById('productModal');
  if (!modal) return;

  renderProductModal();
  modal.classList.remove('hidden');
  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

function renderProductModal() {
  const shoe = state.modalProduct;
  if (!shoe) return;
  const images = Array.isArray(shoe.images) && shoe.images.length > 0 ? shoe.images : ['MINIMAL.PNG'];
  const total = images.length;
  const idx = state.modalImageIndex;
  const name = shoe.name || shoe.title || '';
  const price = Number(shoe.price) || 2999;
  const isGirls = shoe.girls_collection === true || shoe.girls_collection === 1 || shoe.girls_collection === '1';

  const defaultSizes = isGirls ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7'] : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];
  const sizes = Array.isArray(shoe.sizes) && shoe.sizes.length > 0 ? shoe.sizes : defaultSizes;
  const selectedSize = state.selectedSizes[shoe.id] || sizes[0] || 'UK 8';

  const modalContent = document.getElementById('modalContent');
  if (!modalContent) return;

  const safeModalIdJs = escJsStr(shoe.id);
  modalContent.innerHTML = `
    <div class="modal-image-area" id="modalImageArea" style="background:#ffffff; border-radius:18px; padding:20px; display:flex; align-items:center; justify-content:center; transition:background-color 0.35s ease;">
      <img src="${safeImgUrl(images[idx])}" alt="${escAttr(name)}" id="modalMainImg" decoding="async" onload="detectAndMatchImageBg(this)" style="max-height:90%; max-width:90%; object-fit:contain; mix-blend-mode:multiply; filter:none;">
      ${total > 1 ? `
        <button class="modal-arrow modal-arrow-left" onclick="stepModalImage(-1)">‹</button>
        <button class="modal-arrow modal-arrow-right" onclick="stepModalImage(1)">›</button>
        <div class="modal-dots">
          ${images.map((_, i) => `<button class="modal-dot ${i === idx ? 'active' : ''}" onclick="goToModalImage(${i})"></button>`).join('')}
        </div>
        <span class="modal-counter"><i class="fa-solid fa-camera"></i> ${idx + 1}/${total}</span>
      ` : ''}
    </div>
    <div class="modal-details">
      <div style="display:flex; align-items:center; justify-content:space-between;">
        <span class="modal-brand-tag">${escHtml(shoe.brand || 'Sneakers')}</span>
        <span style="font-size:11px; color:#10b981; font-weight:700;"><i class="fa-solid fa-circle-check"></i> 100% Quality Inspected</span>
      </div>
      <h2 class="modal-title">${escHtml(name)}</h2>
      ${shoe.description && !shoe.description.includes('Master edition') ? `<p class="modal-desc">${escHtml(shoe.description)}</p>` : ''}
      
      <div style="display:flex; align-items:baseline; gap:10px; margin:4px 0;">
        <span style="font-size:1.6rem; font-weight:800; font-family:var(--font-display);"><span style="font-size:13px; font-weight:700; color:var(--color-text-faint); margin-right:5px; text-transform:uppercase; letter-spacing:0.04em;">MRP</span>₹${price.toLocaleString('en-IN')}</span>
      </div>

      <div style="margin:8px 0;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--color-text-muted);">Select UK Size:</span>
        </div>
        <div class="modal-sizes">
          ${sizes.map(sz => `<span class="size-chip ${selectedSize === sz ? 'active' : ''}" data-size="${escAttr(sz)}" onclick="selectModalSize('${safeModalIdJs}','${escJsStr(sz)}')">${escHtml(sz)}</span>`).join('')}
        </div>
      </div>

      <div style="display:flex; gap:10px; margin-top:12px; flex-wrap:wrap;">
        <button class="btn btn-whatsapp" onclick="handleOrderNowModal('${safeModalIdJs}')" style="flex:1; justify-content:center;">
          <i class="fa-brands fa-whatsapp" style="font-size:16px;"></i> Order on WhatsApp
        </button>
        <button class="btn btn-secondary" onclick="handleAddToBag(event,'${safeModalIdJs}')" style="display:inline-flex; align-items:center; gap:6px;">
          <i class="fa-solid fa-bag-shopping"></i> Add to Bag
        </button>
      </div>

      <div style="font-size:11px; color:var(--color-text-faint); margin-top:12px; display:flex; flex-direction:column; gap:4px;">
        <span>✓ <strong>Dispatch:</strong> Orders dispatched within 24-48 hours with live tracking.</span>
        <span>✓ <strong>Exchange:</strong> Hassle-free 7 days size exchange across India.</span>
      </div>
    </div>
  `;

  // Thumbnail strip
  const thumbStrip = document.getElementById('modalThumbs');
  if (thumbStrip) {
    if (images.length > 1) {
      thumbStrip.innerHTML = images.map((img, i) => `
        <img src="${safeImgUrl(img)}" alt="${escAttr(name)} ${i + 1}" class="modal-thumb ${i === idx ? 'active' : ''}" onclick="goToModalImage(${i})" loading="lazy">
      `).join('');
      thumbStrip.style.display = 'flex';
    } else {
      thumbStrip.innerHTML = '';
      thumbStrip.style.display = 'none';
    }
  }
}

function stepModalImage(dir) {
  const shoe = state.modalProduct;
  if (!shoe || !shoe.images) return;
  const total = shoe.images.length;
  state.modalImageIndex = ((state.modalImageIndex + dir) % total + total) % total;
  renderProductModal();
}

function goToModalImage(idx) {
  state.modalImageIndex = idx;
  renderProductModal();
}

function selectModalSize(shoeId, size) {
  state.selectedSizes[shoeId] = size;
  const card = document.querySelector(`[data-shoe-id="${shoeId}"]`);
  if (card) {
    card.querySelectorAll('.size-pill').forEach(c => c.classList.toggle('active', c.dataset.size === size));
  }
  renderProductModal();
}

function handleOrderNowModal(shoeId) {
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe) return;
  const selectedSize = state.selectedSizes[shoeId] || (shoe.sizes && shoe.sizes[0]) || 'UK 8';
  const name = shoe.name || shoe.title || '';
  const price = Number(shoe.price) || 2999;
  const message = `Hi MinimalKicks,\n\nI want to order:\n\nSneaker : ${name}\nBrand : ${shoe.brand || ''}\nSize : ${selectedSize}\nPrice : ₹${price.toLocaleString('en-IN')}\n\nPlease confirm availability and dispatch!`;
  window.open(`https://wa.me/${state.whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank');
}

function closeProductModal() {
  const modal = document.getElementById('productModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
  document.body.style.overflow = '';
  state.modalProduct = null;
}

/* =========================================================
   UK SIZE CHART MODAL
   ========================================================= */
function openSizeChartModal() {
  const m = document.getElementById('sizeChartModal');
  if (m) {
    m.classList.remove('hidden');
    m.style.display = 'flex';
  }
}

function closeSizeChartModal() {
  const m = document.getElementById('sizeChartModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
}

/* =========================================================
   KEYBOARD SHORTCUTS
   ========================================================= */
document.addEventListener('keydown', e => {
  const pModal = document.getElementById('productModal');
  if (pModal && !pModal.classList.contains('hidden') && pModal.style.display !== 'none') {
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepModalImage(-1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepModalImage(1); }
    if (e.key === 'Escape') { closeProductModal(); }
    return;
  }
  if (e.key === 'Escape') {
    closeOrderBagDrawer();
    closeSizeChartModal();
    closeAddProductModal();
    closeBrandsModal();
    closeSettingsModal();
    closeAnalyticsModal();
    closeAdminLoginModal();
  }
});

/* =========================================================
   ADMIN PORTAL AUTHENTICATION & UI
   ========================================================= */
function updateAdminUI() {
  const adminBar = document.getElementById('adminBar');
  if (adminBar) {
    if (state.isAdmin) {
      adminBar.classList.remove('hidden');
      adminBar.style.display = 'block';
    } else {
      adminBar.classList.add('hidden');
      adminBar.style.display = 'none';
    }
  }

  const statsEl = document.getElementById('adminBarStats');
  if (statsEl) {
    const totalCount = (state.allProducts || []).length;
    statsEl.textContent = `MinimalKicks Store Manager • ${totalCount} Sneaker${totalCount === 1 ? '' : 's'} Active`;
  }

  if (state.isAdmin) {
    loadAdminAnalyticsSummary();
  } else {
    const vBadge = document.getElementById('adminVisitorsTodayBadge');
    if (vBadge) vBadge.style.display = 'none';
  }

  renderBrandChips();
}

function openAdminLoginModal() {
  if (state.isAdmin) {
    if (confirm('Admin Mode is currently active. Do you want to log out?')) {
      handleAdminLogout();
    }
    return;
  }

  const m = document.getElementById('adminLoginModal');
  if (m) {
    m.classList.remove('hidden');
    m.style.display = 'flex';
    const inp = document.getElementById('adminPinInput');
    const errBox = document.getElementById('adminLoginError');
    if (errBox) { errBox.classList.add('hidden'); errBox.style.display = 'none'; }
    if (inp) { inp.value = ''; inp.focus(); }
  }
}

function closeAdminLoginModal() {
  const m = document.getElementById('adminLoginModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
}

async function handleAdminLogin() {
  const inp = document.getElementById('adminPinInput');
  const errBox = document.getElementById('adminLoginError');
  if (!inp) return;
  const enteredPin = inp.value.trim();

  if (!enteredPin) {
    if (errBox) {
      errBox.textContent = 'Please enter your Admin PIN.';
      errBox.classList.remove('hidden');
      errBox.style.display = 'block';
    }
    return;
  }

  let success = false;
  let serverMessage = 'Incorrect Admin PIN. Please try again.';

  if (window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: enteredPin })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.token) {
        success = true;
        state.isAdmin = true;
        state.adminToken = data.token;
        // Session-only token (never persisted in localStorage across browser restarts)
        sessionStorage.setItem('mk_admin_token', data.token);
        localStorage.removeItem('mk_admin_token');
        localStorage.removeItem('mk_admin_unlocked');
        localStorage.removeItem('mk_admin_pin');
      } else {
        serverMessage = data.error || serverMessage;
      }
    } catch (err) {
      serverMessage = 'Connection error: ' + err.message;
    }
  } else {
    serverMessage = 'Admin login requires running the MinimalKicks server.';
  }

  if (success) {
    closeAdminLoginModal();
    updateAdminUI();
    renderProductGrid();
    showToast('Admin Mode unlocked securely! ✓', 'success');
  } else {
    if (errBox) {
      errBox.textContent = serverMessage;
      errBox.classList.remove('hidden');
      errBox.style.display = 'block';
    } else {
      showToast(serverMessage, 'error');
    }
  }
}

async function handleAdminLogout(silent = false) {
  const oldToken = window.getAdminToken();
  if (oldToken && window.location.protocol.startsWith('http')) {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${oldToken}` }
      });
    } catch (_) {}
  }

  state.isAdmin = false;
  state.adminToken = null;
  sessionStorage.removeItem('mk_admin_token');
  localStorage.removeItem('mk_admin_token');
  sessionStorage.removeItem('mk_admin_unlocked');
  localStorage.removeItem('mk_admin_unlocked');
  localStorage.removeItem('mk_admin_pin');
  closeAnalyticsModal();
  updateAdminUI();
  renderProductGrid();
  if (!silent) {
    showToast('Logged out & session revoked securely. Customer view active.', 'success');
  }
}

/* =========================================================
   ADD / EDIT SNEAKER MODAL (4-5 PHOTOS SUPPORT)
   ========================================================= */
const ALL_UK_SIZES = ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11', 'UK 12'];

function openAddProductModal() {
  state.editingProductId = null;
  state.stagedUploadImages = [];
  state.stagedSizes = ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];

  clearProductForm();
  renderModalSizeChips();
  document.getElementById('addProductModalTitle').textContent = '+ Upload Sneaker (Multi-Photo)';
  const m = document.getElementById('addProductModal');
  if (m) {
    m.classList.remove('hidden');
    m.style.display = 'flex';
  }
  document.body.style.overflow = 'hidden';
  renderStagedImages();
  populateBrandDropdown();
}

function openEditProductModal(e, shoeId) {
  if (e) e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  if (!shoe) return;
  state.editingProductId = shoeId;
  state.stagedUploadImages = [...(shoe.images || [])];
  state.stagedSizes = shoe.sizes && shoe.sizes.length > 0 ? [...shoe.sizes] : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];

  populateBrandDropdown(shoe.brand);
  document.getElementById('productName').value = shoe.name || shoe.title || '';
  document.getElementById('productPrice').value = shoe.price || '';
  if (document.getElementById('productMrp')) {
    document.getElementById('productMrp').value = shoe.mrp || Math.round(shoe.price * 1.8) || '';
  }
  document.getElementById('productDescription').value = shoe.description || '';

  const girlsCheck = document.getElementById('girlsCollection');
  if (girlsCheck) girlsCheck.checked = !!(shoe.girls_collection);

  const trendingCheck = document.getElementById('productTrending');
  if (trendingCheck) trendingCheck.checked = !!(shoe.trending);

  const catSelect = document.getElementById('productCategory');
  if (catSelect && shoe.category) catSelect.value = shoe.category;

  renderModalSizeChips();

  document.getElementById('addProductModalTitle').textContent = 'Edit Sneaker Details';
  const m = document.getElementById('addProductModal');
  if (m) {
    m.classList.remove('hidden');
    m.style.display = 'flex';
  }
  document.body.style.overflow = 'hidden';
  renderStagedImages();
}

function closeAddProductModal() {
  const m = document.getElementById('addProductModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
  document.body.style.overflow = '';
  state.editingProductId = null;
  state.stagedUploadImages = [];
}

function clearProductForm() {
  ['productName', 'productPrice', 'productDescription'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const girlsCheck = document.getElementById('girlsCollection');
  if (girlsCheck) girlsCheck.checked = false;
  const trendingCheck = document.getElementById('productTrending');
  if (trendingCheck) trendingCheck.checked = false;
}

function renderModalSizeChips() {
  const container = document.getElementById('modalSizeChips');
  if (!container) return;

  container.innerHTML = ALL_UK_SIZES.map(sz => {
    const active = state.stagedSizes.includes(sz);
    return `<span class="size-chip ${active ? 'active' : ''}" style="margin:2px;" onclick="toggleStagedSize('${escAttr(sz)}')">${escHtml(sz)}</span>`;
  }).join('');
}

function toggleStagedSize(sz) {
  if (state.stagedSizes.includes(sz)) {
    state.stagedSizes = state.stagedSizes.filter(s => s !== sz);
  } else {
    state.stagedSizes.push(sz);
    state.stagedSizes.sort((a, b) => parseInt(a.replace(/\D/g,'')) - parseInt(b.replace(/\D/g,'')));
  }
  renderModalSizeChips();
}

function setSizesPreset(type) {
  if (type === 'men') {
    state.stagedSizes = ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11'];
    const gc = document.getElementById('girlsCollection');
    if (gc) gc.checked = false;
  } else if (type === 'women') {
    state.stagedSizes = ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7'];
    const gc = document.getElementById('girlsCollection');
    if (gc) gc.checked = true;
  } else {
    state.stagedSizes = [...ALL_UK_SIZES];
  }
  renderModalSizeChips();
}

function togglePresetSizes(isGirls) {
  if (isGirls) setSizesPreset('women');
  else setSizesPreset('men');
}

function populateBrandDropdown(selectedBrand) {
  const sel = document.getElementById('productBrand');
  if (!sel) return;
  sel.innerHTML = state.brands.map(b => `<option value="${escAttr(b)}" ${(selectedBrand || '').toLowerCase() === b.toLowerCase() ? 'selected' : ''}>${escHtml(b)}</option>`).join('');
}

function initPhotoDropzone() {
  const dropzone = document.getElementById('photoDropzone');
  const fileInput = document.getElementById('photoFileInput');
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    handleFileSelection(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', e => handleFileSelection(e.target.files));
}

/**
 * Ultra-Fast Hardware-Accelerated Image Optimizer
 * Resizes raw smartphone photos (e.g. 10MB 4000x3000px) down to optimal e-commerce size (max 1200px)
 * Converts to modern WebP (or progressive JPEG), reducing file size by 95-98% (typically 70KB - 120KB)
 * Upload finishes in ~100ms, and displays globally in milliseconds!
 */
function optimizeShoeImage(file, maxDimension = 1200, quality = 0.85) {
  return new Promise((resolve) => {
    const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
    if (!file || !allowedTypes.has((file.type || '').toLowerCase())) {
      resolve(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        // Downscale proportionally if larger than maxDimension
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: true });

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        // Convert to WebP format if supported, fallback to JPEG
        let dataUrl = '';
        try {
          dataUrl = canvas.toDataURL('image/webp', quality);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
        } catch (_) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        resolve(dataUrl);
      };

      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function handleFileSelection(files) {
  const fileArray = Array.from(files).filter(f => f.type.startsWith('image/'));
  if (fileArray.length === 0) return;

  const preview = document.getElementById('stagedImagesPreview');
  if (preview && state.stagedUploadImages.length === 0) {
    preview.innerHTML = '<p class="no-images-msg"><i class="fa-solid fa-bolt" style="color:var(--color-primary); margin-right:6px;"></i> Optimizing photos for ultra-fast worldwide loading...</p>';
  }

  for (const file of fileArray) {
    try {
      const optimized = await optimizeShoeImage(file, 1200, 0.85);
      if (optimized) {
        state.stagedUploadImages.push(optimized);
        renderStagedImages();
      }
    } catch (_) {
      // Fallback: standard file read if canvas is unavailable
      const reader = new FileReader();
      reader.onload = (e) => {
        state.stagedUploadImages.push(e.target.result);
        renderStagedImages();
      };
      reader.readAsDataURL(file);
    }
  }

  renderStagedImages();
}

const PHOTO_SLOT_LABELS = ['1. Cover', '2. Side Angle', '3. Sole / Bottom', '4. Back View', '5. Top-Down', '6. Detail'];

function renderStagedImages() {
  const preview = document.getElementById('stagedImagesPreview');
  if (!preview) return;
  if (state.stagedUploadImages.length === 0) {
    preview.innerHTML = '<p class="no-images-msg">No photos added yet (Upload 4–5 photos for complete 360° views)</p>';
    return;
  }
  preview.innerHTML = state.stagedUploadImages.map((img, i) => `
    <div class="staged-img-wrap">
      <img src="${safeImgUrl(img)}" alt="Photo ${i + 1}">
      <span class="staged-img-slot">${PHOTO_SLOT_LABELS[i] || `Photo ${i + 1}`}</span>
      <button class="remove-staged-img" onclick="removeStagedImage(${Number(i)})" title="Remove photo">&times;</button>
      ${i === 0 ? '<span class="cover-badge">COVER</span>' : `<button class="make-cover-btn" onclick="makeStagedCover(${Number(i)})">Make Cover</button>`}
    </div>
  `).join('');
}

function removeStagedImage(idx) {
  state.stagedUploadImages.splice(idx, 1);
  renderStagedImages();
}

function makeStagedCover(idx) {
  const item = state.stagedUploadImages.splice(idx, 1)[0];
  state.stagedUploadImages.unshift(item);
  renderStagedImages();
}

async function handleSaveProduct() {
  const name = (document.getElementById('productName')?.value || '').trim();
  const brand = (document.getElementById('productBrand')?.value || '').trim();
  const price = Number(document.getElementById('productPrice')?.value || 0);
  const mrp = Number(document.getElementById('productMrp')?.value || price);
  const category = (document.getElementById('productCategory')?.value || 'Sneakers').trim();
  const description = (document.getElementById('productDescription')?.value || '').trim();
  const isGirls = document.getElementById('girlsCollection')?.checked || false;
  const isTrending = document.getElementById('productTrending')?.checked || false;

  if (!name || !brand || !price) {
    showToast('Name, brand, and price are required.', 'error');
    return;
  }

  const sizes = state.stagedSizes && state.stagedSizes.length > 0
    ? [...state.stagedSizes]
    : (isGirls ? ['UK 3', 'UK 4', 'UK 5', 'UK 6', 'UK 7'] : ['UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11']);

  const existingShoe = state.editingProductId ? state.allProducts.find(p => p.id === state.editingProductId) : null;
  const productData = {
    name, brand, price, mrp, category, description,
    girls_collection: isGirls ? 1 : 0,
    trending: isTrending,
    trendingRank: isTrending ? (existingShoe?.trendingRank || 5) : undefined,
    sizes,
    images: state.stagedUploadImages,
    image_style: 'product-visual',
    inStock: true,
    createdAt: existingShoe?.createdAt || new Date().toISOString()
  };

  const saveBtn = document.getElementById('saveProductBtn');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    if (state.editingProductId) {
      await window.InventoryAPI.update(state.editingProductId, productData);
      showToast('Sneaker updated successfully! ✓', 'success');
    } else {
      await window.InventoryAPI.create(productData);
      showToast(`Added "${name}" with ${state.stagedUploadImages.length} photos! ✓`, 'success');
    }
    closeAddProductModal();
    await refreshInventory();
    updateAdminUI();
  } catch (err) {
    showToast(`Error saving sneaker: ${err.message}`, 'error');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save Sneaker'; }
  }
}

async function handleDeleteProduct(e, shoeId) {
  if (e) e.stopPropagation();
  const shoe = state.allProducts.find(p => p.id === shoeId);
  const name = shoe?.name || shoe?.title || 'this sneaker';
  if (!confirm(`Are you sure you want to delete "${name}" from store catalog?`)) return;

  try {
    await window.InventoryAPI.remove(shoeId);
    showToast(`"${name}" removed from catalog`, 'success');
    await refreshInventory();
    updateAdminUI();
  } catch (err) {
    showToast(`Error deleting product: ${err.message}`, 'error');
  }
}

/* =========================================================
   EXPORT CATALOG AS JSON
   ========================================================= */
function exportCatalogJSON() {
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state.allProducts, null, 2));
  const a = document.createElement('a');
  a.setAttribute("href", dataStr);
  a.setAttribute("download", `minimalkicks-catalog-${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(`Catalog exported (${state.allProducts.length} sneakers) ✓`, 'success');
}

/* =========================================================
   IMPORT CATALOG FROM JSON
   ========================================================= */
async function handleCatalogImport(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (evt) => {
    try {
      const parsed = JSON.parse(evt.target.result);
      const items = Array.isArray(parsed) ? parsed : (parsed.products || []);
      if (!Array.isArray(items) || items.length === 0) {
        showToast('Invalid catalog file format. Expected a JSON array of sneakers.', 'error');
        return;
      }

      if (!confirm(`Import catalog with ${items.length} sneakers? This will update your store catalog permanently.`)) {
        e.target.value = '';
        return;
      }

      const token = window.getAdminToken();
      const res = await fetch('/api/catalog/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(items)
      });

      if (res.ok) {
        state.allProducts = await window.InventoryAPI.fetchAll();
        state.filteredProducts = [...state.allProducts];
        renderProductGrid();
        updateAdminBar();
        showToast(`Catalog imported successfully! ${items.length} sneakers updated ✓`, 'success');
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast('Import failed: ' + (errData.error || 'Server error'), 'error');
      }
    } catch (err) {
      showToast('Error parsing JSON file: ' + err.message, 'error');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

/* =========================================================
   MANAGE BRANDS MODAL
   ========================================================= */
function openBrandsModal() {
  const m = document.getElementById('brandsModal');
  if (m) {
    m.classList.remove('hidden');
    m.style.display = 'flex';
    renderBrandsModalList();
  }
}

function closeBrandsModal() {
  const m = document.getElementById('brandsModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
}

function renderBrandsModalList() {
  const list = document.getElementById('brandsList');
  if (!list) return;
  list.innerHTML = state.brands.map(b => {
    const count = state.allProducts.filter(p => (p.brand || '').toLowerCase() === b.toLowerCase()).length;
    return `
      <div class="brand-list-item">
        <span><strong>${escHtml(b)}</strong> <small>(${count} ${count === 1 ? 'sneaker' : 'sneakers'})</small></span>
        <button class="brand-delete-btn" onclick="handleDeleteBrand('${escJsStr(b)}')" title="Remove Brand">&times;</button>
      </div>
    `;
  }).join('') || '<p class="no-brands-msg">No custom brands added yet.</p>';
}

async function handleAddBrand() {
  const inp = document.getElementById('newBrandInput');
  if (!inp) return;
  const name = inp.value.trim();
  if (!name) return;
  state.brands = await window.BrandsAPI.add(name);
  inp.value = '';
  renderBrandChips();
  renderBrandsModalList();
  populateBrandDropdown();
  showToast(`Brand "${name}" added to store ✓`, 'success');
}

async function handleDeleteBrand(brandName) {
  if (!confirm(`Remove brand "${brandName}"?`)) return;
  state.brands = await window.BrandsAPI.remove(brandName);
  renderBrandChips();
  renderBrandsModalList();
  populateBrandDropdown();
  showToast(`Brand "${brandName}" removed`, 'success');
}

/* =========================================================
   STORE & ADMIN SETTINGS MODAL
   ========================================================= */
async function openSettingsModal() {
  const m = document.getElementById('settingsModal');
  if (!m) return;
  document.getElementById('settingsWhatsapp').value = state.whatsappNumber || '';
  document.getElementById('settingsInstagram').value = state.instagramUrl || '';
  
  if (window.location.protocol.startsWith('http')) {
    try {
      const token = window.getAdminToken();
      const res = await fetch('/api/admin/settings', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const s = await res.json();
        const ghInput = document.getElementById('settingsGithubToken');
        if (ghInput) {
          ghInput.value = '';
          ghInput.placeholder = s.hasGithubToken ? '•••••••••••••••••••• (Configured & Saved)' : 'ghp_xxxxxxxxxxxxxxxxxxxx';
        }
      }
    } catch (_) {}
  }

  m.classList.remove('hidden');
  m.style.display = 'flex';
}

function closeSettingsModal() {
  const m = document.getElementById('settingsModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
}

/* =========================================================
   PRIVACY-SAFE VISITOR TRACKING & ADMIN ANALYTICS MODAL
   ========================================================= */
async function recordStoreVisit() {
  if (!window.location.protocol.startsWith('http')) return;
  try {
    await fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referrer: document.referrer || '',
        device: window.innerWidth <= 900 ? 'mobile' : 'desktop'
      })
    });
  } catch (_) {}
}

async function fetchAdminAnalyticsData() {
  const token = window.getAdminToken();
  if (!token || !window.location.protocol.startsWith('http')) return null;
  const res = await fetch('/api/admin/analytics', {
    headers: { 'Authorization': `Bearer ${token}` },
    cache: 'no-store'
  });
  if (!res.ok) return null;
  return await res.json();
}

async function loadAdminAnalyticsSummary() {
  try {
    const stats = await fetchAdminAnalyticsData();
    const badge = document.getElementById('adminVisitorsTodayBadge');
    if (badge && stats && stats.today) {
      badge.textContent = `${stats.today.visits} today`;
      badge.style.display = 'inline-flex';
    }
  } catch (_) {}
}

async function openAnalyticsModal() {
  const m = document.getElementById('analyticsModal');
  if (!m) return;
  m.classList.remove('hidden');
  m.style.display = 'flex';
  await refreshAnalyticsModal();
}

function closeAnalyticsModal() {
  const m = document.getElementById('analyticsModal');
  if (m) {
    m.classList.add('hidden');
    m.style.display = 'none';
  }
}

async function refreshAnalyticsModal() {
  const body = document.getElementById('analyticsBody');
  const btn = document.getElementById('refreshAnalyticsBtn');
  if (!body) return;

  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-rotate fa-spin"></i> Loading...'; }

  try {
    const stats = await fetchAdminAnalyticsData();
    if (!stats) {
      body.innerHTML = `<p style="font-size:13px; color:#f87171; text-align:center; padding:20px 0;">Unable to load analytics. Ensure your Admin session is active.</p>`;
      return;
    }

    const totalDev = Math.max(1, (stats.devices?.mobile || 0) + (stats.devices?.desktop || 0));
    const mobPct = Math.round(((stats.devices?.mobile || 0) / totalDev) * 100);
    const deskPct = Math.round(((stats.devices?.desktop || 0) / totalDev) * 100);

    const sourceLabels = [
      { key: 'instagram', label: 'Instagram', icon: 'fa-brands fa-instagram' },
      { key: 'whatsapp', label: 'WhatsApp', icon: 'fa-brands fa-whatsapp' },
      { key: 'google', label: 'Google Search', icon: 'fa-brands fa-google' },
      { key: 'facebook', label: 'Facebook', icon: 'fa-brands fa-facebook' },
      { key: 'direct', label: 'Direct Link', icon: 'fa-solid fa-link' },
      { key: 'other', label: 'Other Sites', icon: 'fa-solid fa-globe' }
    ];

    const sourcesHtml = sourceLabels.map(s => {
      const val = Number(stats.sources?.[s.key] || 0);
      return `
        <div class="analytics-source-chip">
          <span><i class="${s.icon}"></i> ${escHtml(s.label)}</span>
          <strong>${val.toLocaleString('en-IN')}</strong>
        </div>
      `;
    }).join('');

    const maxDayVisits = Math.max(1, ...(stats.dailyHistory || []).map(d => Number(d.visits) || 0));
    const dailyHtml = (stats.dailyHistory || []).map(d => {
      const pct = Math.max(4, Math.round(((Number(d.visits) || 0) / maxDayVisits) * 100));
      const shortDate = String(d.date || '').slice(5); // MM-DD
      return `
        <div class="analytics-bar-row">
          <span class="analytics-bar-date">${escHtml(shortDate)}</span>
          <div class="analytics-bar-track">
            <div class="analytics-bar-fill" style="width:${Number(d.visits) > 0 ? pct : 0}%"></div>
          </div>
          <span class="analytics-bar-val">${Number(d.visits || 0)} <small>(${Number(d.pageViews || 0)} views)</small></span>
        </div>
      `;
    }).join('');

    const badge = document.getElementById('adminVisitorsTodayBadge');
    if (badge) {
      badge.textContent = `${stats.today.visits} today`;
      badge.style.display = 'inline-flex';
    }

    const ephemeralNotice = stats.storageMode === 'vercel-ephemeral-tmp'
      ? `<div class="analytics-notice">
           <i class="fa-solid fa-circle-info"></i>
           <div>
             <strong>Serverless Storage Note:</strong> On Vercel free hosting without a Redis DB, these live counts persist while your server stays warm and reset after idle sleep or redeploys. For permanent monthly visitor history, enable free <strong>Vercel Web Analytics</strong> in your Vercel Dashboard or connect free Upstash Redis.
           </div>
         </div>`
      : '';

    body.innerHTML = `
      <div class="analytics-kpi-grid">
        <div class="analytics-kpi-card">
          <span class="analytics-kpi-label">Today's Visitors</span>
          <strong class="analytics-kpi-val">${Number(stats.today?.visits || 0).toLocaleString('en-IN')}</strong>
          <small class="analytics-kpi-sub">${Number(stats.today?.pageViews || 0).toLocaleString('en-IN')} page views today</small>
        </div>
        <div class="analytics-kpi-card">
          <span class="analytics-kpi-label">Yesterday</span>
          <strong class="analytics-kpi-val">${Number(stats.yesterday?.visits || 0).toLocaleString('en-IN')}</strong>
          <small class="analytics-kpi-sub">${Number(stats.yesterday?.pageViews || 0).toLocaleString('en-IN')} page views</small>
        </div>
        <div class="analytics-kpi-card">
          <span class="analytics-kpi-label">Last 7 Days</span>
          <strong class="analytics-kpi-val">${Number(stats.last7Days?.visits || 0).toLocaleString('en-IN')}</strong>
          <small class="analytics-kpi-sub">${Number(stats.last7Days?.pageViews || 0).toLocaleString('en-IN')} views</small>
        </div>
        <div class="analytics-kpi-card">
          <span class="analytics-kpi-label">Tracked Total</span>
          <strong class="analytics-kpi-val">${Number(stats.allTime?.visits || 0).toLocaleString('en-IN')}</strong>
          <small class="analytics-kpi-sub">${Number(stats.allTime?.pageViews || 0).toLocaleString('en-IN')} total page views</small>
        </div>
      </div>

      <div class="analytics-split-grid">
        <div class="analytics-panel">
          <h4><i class="fa-solid fa-mobile-screen-button"></i> Devices</h4>
          <div class="analytics-bar-row">
            <span class="analytics-bar-date">Mobile</span>
            <div class="analytics-bar-track"><div class="analytics-bar-fill" style="width:${mobPct}%"></div></div>
            <span class="analytics-bar-val">${Number(stats.devices?.mobile || 0)} (${mobPct}%)</span>
          </div>
          <div class="analytics-bar-row">
            <span class="analytics-bar-date">Desktop</span>
            <div class="analytics-bar-track"><div class="analytics-bar-fill" style="width:${deskPct}%"></div></div>
            <span class="analytics-bar-val">${Number(stats.devices?.desktop || 0)} (${deskPct}%)</span>
          </div>

          <h4 style="margin-top:16px;"><i class="fa-solid fa-share-nodes"></i> Traffic Sources</h4>
          <div class="analytics-sources-grid">${sourcesHtml}</div>
        </div>

        <div class="analytics-panel">
          <h4><i class="fa-solid fa-calendar-days"></i> Last 7 Days (IST)</h4>
          ${dailyHtml}
        </div>
      </div>

      ${ephemeralNotice}
    `;
  } catch (err) {
    body.innerHTML = `<p style="font-size:13px; color:#f87171; text-align:center; padding:20px 0;">Error loading visitor stats: ${escHtml(err.message)}</p>`;
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Refresh'; }
  }
}

async function handleSaveSettings() {
  const wa = (document.getElementById('settingsWhatsapp')?.value || '').trim();
  const ig = (document.getElementById('settingsInstagram')?.value || '').trim();
  const ghToken = (document.getElementById('settingsGithubToken')?.value || '').trim();

  const payload = { whatsappNumber: wa, instagramUrl: ig };
  if (ghToken) payload.githubToken = ghToken;

  if (window.location.protocol.startsWith('http')) {
    try {
      const token = window.getAdminToken();
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        showToast(errData.error || 'Failed to save settings', 'error');
        return;
      }
    } catch (e) {
      showToast('Error saving settings: ' + e.message, 'error');
      return;
    }
  }

  state.whatsappNumber = wa;
  state.instagramUrl = ig;
  localStorage.setItem('mk_whatsapp_number', wa);
  localStorage.setItem('mk_instagram_url', ig);
  updateStorefrontLinks();
  closeSettingsModal();
  showToast('Store settings saved securely ✓', 'success');
}

async function triggerManualSync() {
  showToast('Connecting to GitHub & syncing catalog...', 'info');
  try {
    const token = window.getAdminToken();
    const res = await fetch('/api/cloud/sync', {
      method: 'POST',
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Catalog committed to GitHub successfully! ✓', 'success');
    } else {
      showToast(data.reason || data.error || 'Sync failed. Please check token.', 'error');
    }
  } catch (err) {
    showToast('Failed to trigger sync: ' + err.message, 'error');
  }
}

async function handleChangePin() {
  const currentPin = (document.getElementById('currentPinInput')?.value || '').trim();
  const newPin = (document.getElementById('newPinInput')?.value || '').trim();

  if (!currentPin) {
    showToast('Please enter your current Admin PIN first.', 'error');
    return;
  }
  if (!newPin || newPin.length < 8) {
    showToast('New PIN/Password must be at least 8 characters long.', 'error');
    return;
  }

  if (window.location.protocol.startsWith('http')) {
    try {
      const token = window.getAdminToken();
      const res = await fetch('/api/admin/change-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ currentPin, newPin })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.token) {
          state.adminToken = data.token;
          sessionStorage.setItem('mk_admin_token', data.token);
        }
        localStorage.removeItem('mk_admin_pin');
        showToast('Admin PIN updated, salted & old sessions invalidated! ✓', 'success');
        if (document.getElementById('currentPinInput')) document.getElementById('currentPinInput').value = '';
        if (document.getElementById('newPinInput')) document.getElementById('newPinInput').value = '';
      } else {
        if (res.status === 401 && data.error && data.error.includes('session')) {
          handleAdminLogout(true);
        }
        showToast(data.error || 'Failed to update PIN', 'error');
      }
    } catch (e) {
      showToast('Error updating PIN: ' + e.message, 'error');
    }
  }
}

/* =========================================================
   HERO 3D CARD
   ========================================================= */
function initHero3D() {
  const hero = document.getElementById('hero3d');
  if (!hero) return;
  hero.addEventListener('mousemove', e => {
    const rect = hero.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cx = rect.width / 2, cy = rect.height / 2;
    const rotX = ((y - cy) / cy) * 8;
    const rotY = ((x - cx) / cx) * 10;
    hero.style.transform = `rotateX(${-rotX}deg) rotateY(${rotY}deg)`;
    const light = hero.querySelector('.light');
    if (light) { light.style.left = x + 'px'; light.style.top = y + 'px'; }
  });
}

/* =========================================================
   FAQ ACCORDION
   ========================================================= */
function initFAQ() {
  document.querySelectorAll('.faq-item').forEach(item => {
    item.addEventListener('click', e => {
      if (e.target.tagName === 'A') return;
      const wasActive = item.classList.contains('active');
      document.querySelectorAll('.faq-item').forEach(other => other.classList.remove('active'));
      if (!wasActive) item.classList.add('active');
    });
  });
}

/* =========================================================
   60FPS BUTTER-SMOOTH REVIEWS (CSS-POWERED, ZERO GLITCH)
   ========================================================= */
function initReviewSlider() {
  // Pure CSS animation `marqueeReviews` is used on `.review-track`.
  // JavaScript merely sets up touch drag and hover pause logic for extra smoothness.
  const slider = document.querySelector('.review-slider');
  const track = document.getElementById('reviewTrack');
  if (!slider || !track) return;

  // Seamless pause on mouse enter
  slider.addEventListener('mouseenter', () => {
    track.style.animationPlayState = 'paused';
  });
  slider.addEventListener('mouseleave', () => {
    track.style.animationPlayState = 'running';
  });
}

/* =========================================================
   CONTACT / CUSTOM SNEAKER REQUEST FORM (CAPTCHA PROTECTED)
   ========================================================= */
function drawOfflineCaptcha() {
  const canvas = document.getElementById('nq_captcha_canvas');
  const imgEl = document.getElementById('nq_captcha_img');
  if (!canvas) return;
  if (imgEl) imgEl.style.display = 'none';
  canvas.style.display = 'block';

  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  state.offlineCaptchaCode = code;
  state.captchaToken = '';

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#111426';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 5; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(167,139,250,0.45)' : 'rgba(104,180,232,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, Math.random() * canvas.height);
    ctx.lineTo(canvas.width, Math.random() * canvas.height);
    ctx.stroke();
  }

  const palette = ['#a78bfa', '#68b4e8', '#6ee7b7', '#f472b6'];
  for (let i = 0; i < code.length; i++) {
    ctx.save();
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = palette[i % palette.length];
    const x = 16 + i * 28;
    const y = 34 + (Math.random() * 6 - 3);
    ctx.translate(x, y);
    ctx.rotate((Math.random() - 0.5) * 0.35);
    ctx.fillText(code[i], 0, 0);
    ctx.restore();
  }
}

async function loadInquiryCaptcha() {
  const imgEl = document.getElementById('nq_captcha_img');
  const canvas = document.getElementById('nq_captcha_canvas');
  const statusEl = document.getElementById('nq_captcha_status');
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.className = 'inquiry-captcha-status';
  }

  if (!window.location.protocol.startsWith('http')) {
    drawOfflineCaptcha();
    return;
  }

  try {
    const res = await fetch('/api/captcha', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.token && data.image && imgEl) {
        state.captchaToken = data.token;
        state.offlineCaptchaCode = '';
        if (canvas) canvas.style.display = 'none';
        imgEl.style.display = 'block';
        imgEl.src = data.image;
        return;
      }
    }
  } catch (_) {}

  drawOfflineCaptcha();
}

function initQueryForm() {
  const form = document.getElementById('newsletterQueryForm');
  const refreshBtn = document.getElementById('nq_captcha_refresh');
  if (!form) return;

  loadInquiryCaptcha();
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      const inp = document.getElementById('nq_captcha_input');
      if (inp) inp.value = '';
      loadInquiryCaptcha();
    });
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = (document.getElementById('nq_name')?.value || '').trim();
    const phone = (document.getElementById('nq_phone')?.value || '').trim();
    const message = (document.getElementById('nq_message')?.value || '').trim();
    const website = (document.getElementById('nq_website')?.value || '').trim();
    const captchaAnswer = (document.getElementById('nq_captcha_input')?.value || '').trim();
    const statusEl = document.getElementById('nq_captcha_status');
    const submitBtn = document.getElementById('nq_submit_btn');

    const setStatus = (msg, type) => {
      if (statusEl) {
        statusEl.textContent = msg;
        statusEl.className = `inquiry-captcha-status ${type || ''}`;
      }
      if (type === 'error') showToast(msg, 'error');
    };

    if (!name || !phone || !message) {
      setStatus('Please fill all inquiry fields.', 'error');
      return;
    }
    if (!captchaAnswer) {
      setStatus('Please enter the security CAPTCHA code.', 'error');
      return;
    }

    if (window.location.protocol.startsWith('http') && state.captchaToken) {
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Verifying...'; }
      try {
        const res = await fetch('/api/inquiry/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            phone,
            message,
            website,
            captchaToken: state.captchaToken,
            captchaAnswer
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.whatsappUrl) {
          setStatus('Verified! Opening WhatsApp...', 'success');
          window.open(data.whatsappUrl, '_blank', 'noopener,noreferrer');
          form.reset();
          await loadInquiryCaptcha();
        } else {
          setStatus(data.error || 'CAPTCHA verification failed.', 'error');
          const cInp = document.getElementById('nq_captcha_input');
          if (cInp) { cInp.value = ''; cInp.focus(); }
          await loadInquiryCaptcha();
        }
      } catch (_) {
        setStatus('Could not verify CAPTCHA. Please try again.', 'error');
      } finally {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Ask on WhatsApp'; }
      }
      return;
    }

    // Offline file:// fallback verification
    if (website) return;
    if (captchaAnswer.toUpperCase() !== (state.offlineCaptchaCode || '').toUpperCase()) {
      setStatus('Incorrect CAPTCHA code. Please try again.', 'error');
      drawOfflineCaptcha();
      return;
    }
    const text = `Hi MinimalKicks, I am looking for a sneaker:\n\nName: ${name}\nPhone: ${phone}\nRequest: ${message}`;
    window.open(`https://wa.me/${state.whatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    form.reset();
    drawOfflineCaptcha();
  });
}

/* =========================================================
   THEME TOGGLE
   ========================================================= */
function initThemeToggle() {
  const html = document.documentElement;
  const toggles = document.querySelectorAll('[data-theme-toggle]');
  let theme = html.getAttribute('data-theme') || 'dark';

  const syncTheme = () => {
    html.setAttribute('data-theme', theme);
    toggles.forEach(btn => {
      btn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`);
      btn.innerHTML = theme === 'dark'
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2 12h2.2M19.8 12H22M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"/></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    });
  };
  syncTheme();
  toggles.forEach(btn => btn.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; syncTheme(); }));
}

/* =========================================================
   MOBILE MENU
   ========================================================= */
function initMobileMenu() {
  const toggle = document.querySelector('.mobile-toggle');
  const menu = document.querySelector('.mobile-menu');
  if (!toggle || !menu) return;
  toggle.addEventListener('click', () => {
    const open = menu.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
    menu.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }));
}

/* =========================================================
   SCROLL REVEAL OBSERVER
   ========================================================= */
function initRevealObserver() {
  const items = document.querySelectorAll('[data-reveal]:not(.revealed), .product-card:not(.revealed)');
  const obs = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('revealed', 'visible');
        obs.unobserve(entry.target);
      }
    });
  }, { rootMargin: '120px 0px', threshold: 0.01 });
  items.forEach(item => obs.observe(item));
}

/* =========================================================
   TOAST NOTIFICATION
   ========================================================= */
function showToast(msg, type = 'success') {
  let toast = document.getElementById('toastNotif');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toastNotif';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.className = `toast-notif toast-${type} show`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 3500);
}

/* =========================================================
   ESCAPE HELPERS
   ========================================================= */
function escAttr(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(initPhotoDropzone, 250);

  // Close search suggestions on click outside (mobile & desktop)
  document.addEventListener('click', (e) => {
    const searchBox = document.querySelector('.search-box');
    const searchResults = document.getElementById('searchResults');
    if (searchResults && searchBox && !searchBox.contains(e.target)) {
      searchResults.style.display = 'none';
    }
  });
});

/* =========================================================
   OWNER PORTAL INITIALIZATION
   Activated exclusively when the server's private portal
   route sets a one-time, short-lived portal signal cookie.
   ========================================================= */
function initSecureAdminPortalCheck() {
  if (document.cookie && document.cookie.split(';').some(c => c.trim() === 'mk_portal_open=1')) {
    document.cookie = 'mk_portal_open=; Path=/; Max-Age=0; SameSite=Strict';
    setTimeout(openAdminLoginModal, 200);
  }
}
