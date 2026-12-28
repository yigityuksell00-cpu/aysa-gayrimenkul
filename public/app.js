// ===================================================
// AYSA GAYRİMENKUL - PORTFÖY & TALEP HAVUZU MOTORU
// ===================================================

const state = {
  token: null,
  currentUser: null,
  systemConfig: {
    siteTitle: 'AYSA GAYRİMENKUL',
    siteSubtitle: 'Ofis Portföy Havuzu',
    primaryColor: '#1b75bb',
    maintenanceMode: false,
    watermarkEnabled: true,
    clientShareEnabled: true,
    globalBannerText: '',
    customCss: ''
  },
  users: [],
  listings: [],
  demands: [],
  matches: [],
  notifications: [],
  lastNotifId: null,
  stats: null,
  backupStatus: null,
  activeTab: 'havuz',
  havuzViewMode: 'list',
  demandViewMode: 'list',
  filters: {
    search: '',
    type: 'all',
    status: 'all',
    district: 'all',
    neighborhood: '',
    minPrice: 0,
    maxPrice: 0,
    minM2: 0,
    maxM2: 0,
    rooms: [],
    onlyWithPhoto: false,
    onlyWithMap: false,
    consultantId: 'all',
    sort: 'newest'
  },
  lfRooms: ['2+1'],
  dfRooms: [],
  lfLocation: { lat: null, lng: null, parcelPolygon: null, tkgmInfo: null },
  listingPhotos: [],
  isUploading: false,
  serverInfo: null,
  notifTimer: null,
  toastTimer: null
};

// --- HELPERS ---
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTL(num) {
  if (num === null || num === undefined || isNaN(Number(num))) return '0 ₺';
  return Number(num).toLocaleString('tr-TR') + ' ₺';
}

function parseMoneyValue(val) {
  const digits = String(val || '').replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
}

function formatMoneyValue(num) {
  if (num === null || num === undefined || num === '' || Number(num) === 0) return '';
  const digits = String(num).replace(/[^0-9]/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('tr-TR');
}

function formatMoneyInput(el) {
  if (!el) return;
  const raw = el.value;
  const cursor = el.selectionStart || raw.length;
  const digitsBeforeCursor = raw.slice(0, cursor).replace(/[^0-9]/g, '').length;
  const digits = raw.replace(/[^0-9]/g, '');

  if (!digits) {
    el.value = '';
    return;
  }

  const formatted = Number(digits).toLocaleString('tr-TR');
  el.value = formatted;

  let seen = 0;
  let newPos = formatted.length;
  for (let i = 0; i < formatted.length; i++) {
    if (/[0-9]/.test(formatted[i])) {
      seen++;
      if (seen === digitsBeforeCursor) {
        newPos = i + 1;
        break;
      }
    }
  }
  if (digitsBeforeCursor === 0) newPos = 0;
  try {
    el.setSelectionRange(newPos, newPos);
  } catch {}
}

function trNormalize(str) {
  if (!str) return '';
  return String(str)
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

function cleanWaPhone(phone) {
  const digits = String(phone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^90/, '').replace(/^0/, '');
  return stripped ? '90' + stripped : '';
}

function togglePasswordVisibility(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  if (inp.type === 'password') {
    inp.type = 'text';
    if (btn) btn.innerText = '🙈';
  } else {
    inp.type = 'password';
    if (btn) btn.innerText = '👁️';
  }
}

function showToast(title, message, icon = '✅') {
  const toast = document.getElementById('toast-notification-banner');
  if (!toast) return;
  document.getElementById('toast-icon').innerText = icon;
  document.getElementById('toast-title').innerText = title || 'Bilgi';
  document.getElementById('toast-desc').innerText = message || '';
  toast.classList.add('show');

  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 4500);
}

function handleToastClick() {
  const toast = document.getElementById('toast-notification-banner');
  if (toast) toast.classList.remove('show');
}

// Authenticated Fetch Wrapper
async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    clearSessionAndShowLogin('Oturum süreniz doldu, lütfen tekrar giriş yapın.');
    throw new Error('Unauthorized');
  }
  if (res.status === 503) {
    clearSessionAndShowLogin('Sistem bakım çalışması nedeniyle geçici olarak kapalıdır.');
    throw new Error('Maintenance');
  }
  return res;
}

async function loadPublicConfig() {
  try {
    const res = await fetch('/api/config/public');
    if (!res.ok) return;
    const cfg = await res.json();
    applySystemConfig(cfg);
  } catch {}
}

function applySystemConfig(cfg) {
  if (!cfg) return;
  state.systemConfig = { ...state.systemConfig, ...cfg };

  const titleEl = document.getElementById('brand-site-title');
  if (titleEl && cfg.siteTitle) titleEl.innerText = cfg.siteTitle;

  const subEl = document.getElementById('brand-site-subtitle');
  if (subEl && cfg.siteSubtitle) subEl.innerText = cfg.siteSubtitle;

  const bannerEl = document.getElementById('global-system-banner');
  if (bannerEl) {
    if (cfg.globalBannerText && cfg.globalBannerText.trim()) {
      bannerEl.innerText = cfg.globalBannerText.trim();
      bannerEl.style.display = 'block';
    } else {
      bannerEl.style.display = 'none';
    }
  }

  const styleTag = document.getElementById('dev-custom-css');
  if (styleTag) {
    const colorCss = cfg.primaryColor ? `:root { --primary: ${cfg.primaryColor}; }` : '';
    styleTag.textContent = `${colorCss}\n${cfg.customCss || ''}`;
  }

  const slotEl = document.getElementById('custom-header-slot');
  if (slotEl) {
    if (cfg.customHeaderHtml && cfg.customHeaderHtml.trim()) {
      slotEl.innerHTML = cfg.customHeaderHtml;
      slotEl.style.display = 'flex';
    } else {
      slotEl.innerHTML = '';
      slotEl.style.display = 'none';
    }
  }

  updateLiveClockState(!!cfg.showLiveClock);
}

let liveClockTimer = null;
function updateLiveClockState(enabled) {
  const clockEl = document.getElementById('live-clock-pill');
  if (!clockEl) return;
  if (liveClockTimer) {
    clearInterval(liveClockTimer);
    liveClockTimer = null;
  }
  if (!enabled) {
    clockEl.style.display = 'none';
    return;
  }
  const tick = () => {
    const now = new Date();
    const isNarrow = window.innerWidth < 640;
    clockEl.innerText = isNarrow
      ? now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      : '🕒 ' + now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };
  tick();
  clockEl.style.display = 'inline-flex';
  liveClockTimer = setInterval(tick, 1000);
}

// --- INITIALIZATION ---
document.addEventListener('DOMContentLoaded', async () => {
  await loadPublicConfig();

  const urlParams = new URLSearchParams(window.location.search);
  const targetListingId = urlParams.get('listing');
  const isClientMode = urlParams.get('client') === '1';

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Public Client Presentation Mode (No login required, only shows that single listing safely)
  if (isClientMode && targetListingId) {
    await renderPublicClientPresentation(targetListingId);
    return;
  }

  // Try restoring session
  const savedToken = localStorage.getItem('aysa_auth_token');
  if (!savedToken) {
    showLoginScreen();
    return;
  }

  state.token = savedToken;
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${state.token}` }
    });
    if (!res.ok) {
      clearSessionAndShowLogin();
      return;
    }
    const data = await res.json();
    state.currentUser = data.user;
    await bootOfficeApp(targetListingId);
  } catch (err) {
    console.error('Session verify error:', err);
    showLoginScreen();
  }
});

function showLoginScreen(errorMsg = '') {
  document.getElementById('main-app-shell').style.display = 'none';
  document.getElementById('client-presentation-screen').style.display = 'none';
  document.getElementById('login-screen').style.display = 'flex';
  const errBox = document.getElementById('login-error-box');
  if (errorMsg) {
    errBox.innerText = errorMsg;
    errBox.style.display = 'block';
  } else {
    errBox.style.display = 'none';
  }
}

function clearSessionAndShowLogin(message = '') {
  state.token = null;
  state.currentUser = null;
  if (state.notifTimer) {
    clearInterval(state.notifTimer);
    state.notifTimer = null;
  }
  localStorage.removeItem('aysa_auth_token');
  showLoginScreen(message);
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errBox = document.getElementById('login-error-box');
  const btn = document.getElementById('btn-login-submit');

  errBox.style.display = 'none';
  btn.disabled = true;
  btn.innerText = 'Giriş yapılıyor...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      errBox.innerText = data.error || 'Kullanıcı adı veya şifre hatalı.';
      errBox.style.display = 'block';
      return;
    }

    state.token = data.token;
    state.currentUser = data.user;
    localStorage.setItem('aysa_auth_token', data.token);
    document.getElementById('login-password').value = '';

    await bootOfficeApp();
    showToast('Hoş Geldiniz', `${state.currentUser.name} olarak giriş yapıldı.`, '👋');
  } catch (err) {
    errBox.innerText = 'Sunucuya bağlanılamadı. Lütfen internetinizi kontrol edin.';
    errBox.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerText = 'Giriş Yap';
  }
}

async function handleLogout() {
  if (!confirm('Çıkış yapmak istediğinize emin misiniz?')) return;
  try {
    if (state.token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${state.token}` }
      });
    }
  } catch {}
  clearSessionAndShowLogin();
}

async function bootOfficeApp(openListingId = null) {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('client-presentation-screen').style.display = 'none';
  document.getElementById('main-app-shell').style.display = 'block';

  updateUserUI();
  await fetchServerInfo();
  await Promise.all([
    loadUsers(),
    loadListings(),
    loadDemands(),
    loadMatches(),
    loadStats(),
    loadNotifications()
  ]);

  if (state.currentUser && state.currentUser.isAdmin) {
    loadBackupStatus();
  }

  if (state.notifTimer) clearInterval(state.notifTimer);
  state.notifTimer = setInterval(checkNewNotifications, 10000);

  if (openListingId) {
    openListingDetail(openListingId);
  }
}

function updateUserUI() {
  if (!state.currentUser) return;
  const isAdmin = !!state.currentUser.isAdmin || !!state.currentUser.isSuperAdmin;
  const isSuperAdmin = !!state.currentUser.isSuperAdmin;

  const avatarEl = document.getElementById('current-user-avatar');
  if (avatarEl) avatarEl.innerText = state.currentUser.avatar || 'AY';

  const nameEl = document.getElementById('current-user-name');
  if (nameEl) {
    if (isSuperAdmin) nameEl.innerText = `${state.currentUser.name} (Dev)`;
    else if (isAdmin) nameEl.innerText = `${state.currentUser.name} (Yönetici)`;
    else nameEl.innerText = state.currentUser.name;
  }

  const tabAdmin = document.getElementById('tab-admin');
  const bnavAdmin = document.getElementById('bnav-admin');
  if (tabAdmin) tabAdmin.style.display = isAdmin ? 'flex' : 'none';
  if (bnavAdmin) bnavAdmin.style.display = isAdmin ? 'flex' : 'none';

  const tabDev = document.getElementById('tab-dev');
  const bnavDev = document.getElementById('bnav-dev');
  if (tabDev) tabDev.style.display = isSuperAdmin ? 'flex' : 'none';
  if (bnavDev) bnavDev.style.display = isSuperAdmin ? 'flex' : 'none';

  if (!isAdmin && state.activeTab === 'admin') switchTab('havuz');
  if (!isSuperAdmin && state.activeTab === 'dev') switchTab('havuz');
}

// --- PUBLIC CLIENT PRESENTATION MODE ---
async function renderPublicClientPresentation(listingId) {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('main-app-shell').style.display = 'none';
  document.getElementById('client-presentation-screen').style.display = 'block';

  const container = document.getElementById('client-presentation-content');
  try {
    const res = await fetch(`/api/public/listing/${encodeURIComponent(listingId)}`);
    if (!res.ok) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px 16px;">
          <div style="font-size: 2.5rem; margin-bottom: 10px;">🏢</div>
          <h2 style="color: #fff; margin-bottom: 8px;">İlan Bulunamadı</h2>
          <p style="color: #94a3b8;">Bu ilan yayından kaldırılmış veya link geçersiz olabilir.</p>
        </div>
      `;
      return;
    }

    const item = await res.json();
    const photos = Array.isArray(item.photos) ? item.photos : [];
    const hasPhotos = photos.length > 0;
    const isSatilik = trNormalize(item.status).includes('sat');
    const waPhone = cleanWaPhone(item.consultantPhone);
    const hasAdaParsel = item.ada || item.parsel;
    const hasMap = (item.lat !== null && item.lat !== undefined && item.lng !== null && item.lng !== undefined) || (Array.isArray(item.parcelPolygon) && item.parcelPolygon.length > 0);
    const m2Display = formatListingM2Detail(item);

    container.innerHTML = `
      ${hasPhotos ? `
        <div class="detail-gallery">
          <img id="client-main-img" src="${escapeHtml(photos[0])}" alt="${escapeHtml(item.title)}" onerror="this.onerror=null;this.src='/aysa_logo.png'">
        </div>
        ${photos.length > 1 ? `
          <div style="display: flex; gap: 8px; overflow-x: auto; padding: 10px 0 4px 0;">
            ${photos.map((p, idx) => `
              <img src="${escapeHtml(p)}" class="client-thumb" style="width: 66px; height: 66px; border-radius: 8px; object-fit: cover; cursor: pointer; border: 2px solid ${idx === 0 ? 'var(--primary)' : '#2e3540'};" onclick="document.getElementById('client-main-img').src='${escapeHtml(p)}'" onerror="this.onerror=null;this.src='/aysa_logo.png'">
            `).join('')}
          </div>
        ` : ''}
      ` : `
        <div class="detail-gallery" style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); display: flex; flex-direction: column; align-items: center; justify-content: center; height: 210px;">
          <img src="/aysa_logo.png" style="height: 60px; object-fit: contain; opacity: 0.9; margin-bottom: 8px;">
          <span style="color: #94a3b8; font-size: 0.85rem;">AYSA Gayrimenkul Portföy Sunumu</span>
        </div>
      `}

      <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 16px; flex-wrap: wrap; gap: 8px;">
        <h2 style="font-size: 1.8rem; font-weight: 800; color: #fff;">${formatTL(item.price)}</h2>
        <span class="badge-tag ${isSatilik ? 'satilik' : 'kiralik'}">${escapeHtml(item.status)} ${escapeHtml(item.type)}</span>
      </div>

      <h1 style="font-size: 1.25rem; font-weight: 700; color: #fff; margin-top: 6px; line-height: 1.35;">${escapeHtml(item.title)}</h1>
      <div style="color: #94a3b8; font-size: 0.92rem; margin-top: 6px;">
        📍 ${escapeHtml(item.city || 'Balıkesir')} / ${escapeHtml(item.district || 'Altıeylül')} ${item.neighborhood ? '• ' + escapeHtml(item.neighborhood) : ''}
      </div>

      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; background: #111316; padding: 14px; border-radius: 12px; border: 1px solid #2e3540; margin-top: 16px;">
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Alan</span><div style="font-weight: 700; color: #fff;">${escapeHtml(m2Display)}</div></div>
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Tür</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.type)}</div></div>
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Oda</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.rooms || '-')}</div></div>
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Kat</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.floor || '-')}</div></div>
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Ada / Parsel</span><div style="font-weight: 700; color: var(--primary-light);">${escapeHtml(item.ada || '-')} / ${escapeHtml(item.parsel || '-')}</div></div>
        <div><span style="font-size: 0.75rem; color: #94a3b8;">Tarih</span><div style="font-weight: 700; color: #fff;">${item.createdAt ? new Date(item.createdAt).toLocaleDateString('tr-TR') : '-'}</div></div>
      </div>

      ${hasMap ? `
        <div style="margin-top: 14px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <strong style="color: #fff; font-size: 0.9rem;">🗺️ Konum & Parsel Haritası</strong>
            ${item.lat && item.lng ? `<a href="https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}" target="_blank" style="color: var(--primary-light); font-size: 0.82rem; font-weight: 600; text-decoration: none;">🧭 Yol Tarifi Al →</a>` : ''}
          </div>
          <div id="client-map" class="aysa-map-box" style="height: 250px;"></div>
        </div>
      ` : ''}

      ${hasAdaParsel ? `
        <div style="margin-top: 12px;">
          <a href="https://parselsorgu.tkgm.gov.tr/" target="_blank" class="parsel-btn-tkgm">
            🔍 TKGM Parsel Sorgu Sayfasında İncele (Ada: ${escapeHtml(item.ada)} / Parsel: ${escapeHtml(item.parsel)})
          </a>
        </div>
      ` : ''}

      <div style="background: #111316; border: 1px solid #2e3540; border-radius: 12px; padding: 14px; display: flex; align-items: center; justify-content: space-between; margin-top: 16px; flex-wrap: wrap; gap: 12px;">
        <div>
          <span style="font-size: 0.72rem; color: #94a3b8; text-transform: uppercase;">Portföy Danışmanı</span>
          <div style="color: #fff; font-weight: 700; font-size: 1rem;">${escapeHtml(item.consultantName)}</div>
          ${item.consultantPhone ? `<div style="color: var(--primary-light); font-size: 0.88rem;">${escapeHtml(item.consultantPhone)}</div>` : ''}
        </div>
        ${item.consultantPhone ? `
          <div style="display: flex; gap: 8px;">
            <a href="tel:${escapeHtml(item.consultantPhone)}" class="btn-primary" style="text-decoration: none; padding: 10px 16px;">📞 Ara</a>
            ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" class="btn-primary" style="background: #10b981; text-decoration: none; padding: 10px 16px;">💬 WhatsApp</a>` : ''}
          </div>
        ` : ''}
      </div>
    `;

    if (hasMap) {
      setTimeout(() => renderDetailMap('client-map', item), 120);
    }
  } catch (err) {
    container.innerHTML = `<div style="text-align: center; padding: 40px; color: #ef4444;">Bağlantı hatası oluştu.</div>`;
  }
}

// --- SERVER INFO & DATA LOADERS ---
async function fetchServerInfo() {
  try {
    const res = await fetch('/api/info');
    state.serverInfo = await res.json();
  } catch {}
}

async function loadUsers() {
  try {
    const res = await apiFetch('/api/users');
    state.users = await res.json();
    populateConsultantDropdowns();
  } catch (e) {
    console.error('Failed to load users:', e);
  }
}

function populateConsultantDropdowns() {
  const filterSel = document.getElementById('filter-consultant');
  if (filterSel) {
    const prevVal = state.filters.consultantId || 'all';
    filterSel.innerHTML = '<option value="all">👤 Tüm Danışmanlar</option>' +
      state.users.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join('');
    filterSel.value = prevVal;
  }

  const dFilterSel = document.getElementById('demand-filter-consultant');
  if (dFilterSel) {
    const prevD = dFilterSel.value || 'all';
    dFilterSel.innerHTML = '<option value="all">👤 Tüm Danışmanlar</option>' +
      state.users.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join('');
    dFilterSel.value = prevD;
  }

  const lfSel = document.getElementById('lf-consultant');
  const lfGroup = document.getElementById('lf-consultant-group');
  if (lfSel && state.currentUser) {
    if (state.currentUser.isAdmin) {
      if (lfGroup) lfGroup.style.display = 'flex';
      lfSel.innerHTML = state.users.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join('');
    } else {
      if (lfGroup) lfGroup.style.display = 'none';
      lfSel.innerHTML = `<option value="${escapeHtml(state.currentUser.id)}">${escapeHtml(state.currentUser.name)}</option>`;
    }
  }

  const dfSel = document.getElementById('df-consultant');
  const dfGroup = document.getElementById('df-consultant-group');
  if (dfSel && state.currentUser) {
    if (state.currentUser.isAdmin) {
      if (dfGroup) dfGroup.style.display = 'flex';
      dfSel.innerHTML = state.users.map(u => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join('');
    } else {
      if (dfGroup) dfGroup.style.display = 'none';
      dfSel.innerHTML = `<option value="${escapeHtml(state.currentUser.id)}">${escapeHtml(state.currentUser.name)}</option>`;
    }
  }
}

async function loadListings() {
  try {
    const params = new URLSearchParams();
    if (state.filters.type !== 'all') params.set('type', state.filters.type);
    if (state.filters.status !== 'all') params.set('status', state.filters.status);
    if (state.filters.district && state.filters.district !== 'all') params.set('district', state.filters.district);
    if (state.filters.neighborhood) params.set('neighborhood', state.filters.neighborhood);
    if (state.filters.minPrice > 0) params.set('minPrice', String(state.filters.minPrice));
    if (state.filters.maxPrice > 0) params.set('maxPrice', String(state.filters.maxPrice));
    if (state.filters.minM2 > 0) params.set('minM2', String(state.filters.minM2));
    if (state.filters.maxM2 > 0) params.set('maxM2', String(state.filters.maxM2));
    if (Array.isArray(state.filters.rooms) && state.filters.rooms.length > 0) {
      params.set('rooms', state.filters.rooms.join(','));
    }
    if (state.filters.onlyWithPhoto) params.set('onlyWithPhoto', '1');
    if (state.filters.onlyWithMap) params.set('onlyWithMap', '1');
    if (state.filters.consultantId !== 'all') params.set('consultantId', state.filters.consultantId);
    if (state.filters.search) params.set('search', state.filters.search);
    if (state.filters.sort) params.set('sort', state.filters.sort);

    const res = await apiFetch('/api/listings?' + params.toString());
    state.listings = await res.json();
    renderListings();
    renderStories();
    updateBadges();
    renderActiveFilterPills();
    if (state.havuzViewMode === 'map') {
      renderHavuzMap();
    }
  } catch (e) {
    console.error('Failed to load listings:', e);
  }
}

async function loadDemands() {
  try {
    const res = await apiFetch('/api/demands');
    state.demands = await res.json();
    renderDemands();
    updateBadges();
  } catch (e) {
    console.error('Failed to load demands:', e);
  }
}

async function loadMatches() {
  try {
    const res = await apiFetch('/api/matches');
    state.matches = await res.json();
    renderMatches();
    renderDemands();
    updateBadges();
  } catch (e) {
    console.error('Failed to load matches:', e);
  }
}

async function loadStats() {
  try {
    const res = await apiFetch('/api/stats');
    state.stats = await res.json();
    renderAdminDashboard();
  } catch (e) {
    console.error('Failed to load stats:', e);
  }
}

function updateBadges() {
  const bList = document.getElementById('badge-listings-count');
  const bDem = document.getElementById('badge-demands-count');
  const bMat = document.getElementById('badge-matches-count');
  const lbl = document.getElementById('filtered-stats-label');

  if (bList) bList.innerText = state.listings.length;
  if (bDem) bDem.innerText = state.demands.length;
  if (bMat) bMat.innerText = state.matches.length;
  if (lbl) lbl.innerText = `${state.listings.length} İlan Listeleniyor`;
}

// --- NOTIFICATIONS ---
async function loadNotifications() {
  try {
    const res = await apiFetch('/api/notifications');
    state.notifications = await res.json();
    updateNotifBadge();
    if (state.notifications.length > 0) {
      state.lastNotifId = state.notifications[0].id;
    }
  } catch {}
}

async function checkNewNotifications() {
  if (!state.token) return;
  try {
    const res = await apiFetch('/api/notifications');
    const list = await res.json();
    if (!state.lastNotifId && list.length > 0) {
      state.lastNotifId = list[0].id;
      state.notifications = list;
      updateNotifBadge();
      return;
    }
    if (list.length > 0 && state.lastNotifId && list[0].id !== state.lastNotifId) {
      state.lastNotifId = list[0].id;
      state.notifications = list;
      updateNotifBadge();
      showToast(list[0].title, list[0].message, '📢');
    }
  } catch {}
}

function updateNotifBadge() {
  const badge = document.getElementById('notif-badge-count');
  if (badge) {
    badge.innerText = state.notifications.length;
    badge.style.display = state.notifications.length > 0 ? 'flex' : 'none';
  }
}

function openNotificationsModal() {
  const body = document.getElementById('notifications-body');
  const isAdmin = state.currentUser && state.currentUser.isAdmin;

  if (state.notifications.length === 0) {
    body.innerHTML = '<p style="color: #94a3b8; text-align: center; padding: 20px;">Henüz bildirim bulunmuyor.</p>';
  } else {
    body.innerHTML = state.notifications.map(n => `
      <div style="background: #111316; border: 1px solid #2e3540; border-radius: 10px; padding: 12px;">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px;">
          <strong style="color: #fff; font-size: 0.95rem;">${escapeHtml(n.title)}</strong>
          <div style="display: flex; align-items: center; gap: 8px;">
            <small style="color: var(--primary-light); font-size: 0.75rem;">${new Date(n.createdAt).toLocaleDateString('tr-TR')}</small>
            ${isAdmin ? `<button class="icon-btn" style="width: 26px; height: 26px; color: #ef4444;" onclick="deleteNotification('${escapeHtml(n.id)}')" title="Sil">✕</button>` : ''}
          </div>
        </div>
        <p style="color: #cbd5e1; font-size: 0.85rem; margin-bottom: 6px;">${escapeHtml(n.message)}</p>
        <div style="font-size: 0.75rem; color: #64748b;">Gönderen: ${escapeHtml(n.sender)}</div>
      </div>
    `).join('');
  }
  openModal('modal-notifications-list');
}

async function deleteNotification(id) {
  try {
    const res = await apiFetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      await loadNotifications();
      openNotificationsModal();
    }
  } catch {}
}

function openBroadcastModal() {
  if (!state.currentUser || !state.currentUser.isAdmin) return;
  document.getElementById('broadcast-title').value = '';
  document.getElementById('broadcast-msg').value = '';
  openModal('modal-broadcast-notif');
}

async function handleSendBroadcast(e) {
  e.preventDefault();
  const title = document.getElementById('broadcast-title').value.trim();
  const message = document.getElementById('broadcast-msg').value.trim();
  if (!title || !message) return;

  try {
    const res = await apiFetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, message })
    });
    if (res.ok) {
      closeModal('modal-broadcast-notif');
      await loadNotifications();
      showToast('Bildirim Gönderildi', 'Tüm ekip ekranında bildirim yayınlandı.', '📢');
    } else {
      const err = await res.json();
      showToast('Hata', err.error || 'Bildirim gönderilemedi.', '⚠️');
    }
  } catch {
    showToast('Hata', 'Sunucuya ulaşılamadı.', '⚠️');
  }
}

// --- TAB NAVIGATION ---
function switchTab(tabId) {
  if (tabId === 'admin' && (!state.currentUser || (!state.currentUser.isAdmin && !state.currentUser.isSuperAdmin))) {
    tabId = 'havuz';
  }
  if (tabId === 'dev' && (!state.currentUser || !state.currentUser.isSuperAdmin)) {
    tabId = 'havuz';
  }
  state.activeTab = tabId;
  const tabs = ['havuz', 'talepler', 'eslesmeler', 'admin', 'dev'];

  tabs.forEach(t => {
    const view = document.getElementById(`view-${t}`);
    const btn = document.getElementById(`tab-${t}`);
    const bnav = document.getElementById(`bnav-${t}`);
    const isActive = t === tabId;
    if (view) view.style.display = isActive ? 'block' : 'none';
    if (btn) btn.classList.toggle('active', isActive);
    if (bnav) bnav.classList.toggle('active', isActive);
  });

  const filterBox = document.getElementById('filter-container');
  const storiesBox = document.getElementById('new-listings-section');
  const fabLabel = document.getElementById('fab-label');

  if (tabId === 'havuz') {
    filterBox.style.display = 'flex';
    storiesBox.style.display = state.listings.length > 0 ? 'block' : 'none';
    fabLabel.innerText = 'Yeni İlan';
  } else if (tabId === 'talepler') {
    filterBox.style.display = 'none';
    storiesBox.style.display = 'none';
    fabLabel.innerText = 'Yeni Talep';
  } else {
    filterBox.style.display = 'none';
    storiesBox.style.display = 'none';
    fabLabel.innerText = 'Yeni İlan';
  }

  if (tabId === 'admin' && state.currentUser && (state.currentUser.isAdmin || state.currentUser.isSuperAdmin)) {
    loadStats();
    loadBackupStatus();
  }
  if (tabId === 'dev' && state.currentUser && state.currentUser.isSuperAdmin) {
    loadDevOverview();
    loadDevRawSection();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleFabClick() {
  if (state.activeTab === 'talepler') {
    openAddDemandModal();
  } else {
    openAddListingModal();
  }
}

// --- FILTERING & SEARCH ---
let searchDebounceTimer = null;
function handleSearchDebounced() {
  clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    state.filters.search = document.getElementById('search-input').value.trim();
    updateFilterResetButton();
    loadListings();
  }, 200);
}

function setChipFilter(key, value, el) {
  if (state.filters[key] === value) {
    state.filters[key] = 'all';
    if (el) el.classList.remove('active');
  } else {
    state.filters[key] = value;
    document.querySelectorAll(`.chip-item[data-${key}]`).forEach(chip => chip.classList.remove('active'));
    if (el) el.classList.add('active');
  }
  updateFilterResetButton();
  loadListings();
}

function toggleAdvancedFilterPanel(forceState) {
  const panel = document.getElementById('sahibinden-filter-panel');
  const btn = document.getElementById('btn-toggle-adv-filter');
  if (!panel) return;
  const shouldOpen = forceState !== undefined ? forceState : panel.style.display === 'none';
  panel.style.display = shouldOpen ? 'block' : 'none';
  if (btn) btn.classList.toggle('active', shouldOpen);
}

let advFilterTimer = null;
function handleFilterInputDebounced() {
  clearTimeout(advFilterTimer);
  advFilterTimer = setTimeout(() => {
    applyFilterControls();
  }, 240);
}

function toggleFilterRoomChip(roomVal, btn) {
  if (!Array.isArray(state.filters.rooms)) state.filters.rooms = [];
  const idx = state.filters.rooms.indexOf(roomVal);
  if (idx >= 0) {
    state.filters.rooms.splice(idx, 1);
    if (btn) btn.classList.remove('active');
  } else {
    state.filters.rooms.push(roomVal);
    if (btn) btn.classList.add('active');
  }
  updateFilterResetButton();
  loadListings();
}

function applyFilterControls() {
  const distEl = document.getElementById('filter-district');
  const neighEl = document.getElementById('filter-neighborhood');
  const minPEl = document.getElementById('filter-min-price');
  const maxPEl = document.getElementById('filter-max-price');
  const minM2El = document.getElementById('filter-min-m2');
  const maxM2El = document.getElementById('filter-max-m2');
  const photoEl = document.getElementById('filter-only-photo');
  const mapEl = document.getElementById('filter-only-map');

  state.filters.district = distEl ? distEl.value : 'all';
  state.filters.neighborhood = neighEl ? neighEl.value.trim() : '';
  state.filters.minPrice = minPEl ? parseMoneyValue(minPEl.value) : 0;
  state.filters.maxPrice = maxPEl ? parseMoneyValue(maxPEl.value) : 0;
  state.filters.minM2 = minM2El ? (Number(minM2El.value) || 0) : 0;
  state.filters.maxM2 = maxM2El ? (Number(maxM2El.value) || 0) : 0;
  state.filters.onlyWithPhoto = !!(photoEl && photoEl.checked);
  state.filters.onlyWithMap = !!(mapEl && mapEl.checked);

  updateFilterResetButton();
  loadListings();
}

function handleConsultantFilterChange() {
  state.filters.consultantId = document.getElementById('filter-consultant').value;
  updateFilterResetButton();
  loadListings();
}

function handleSortChange() {
  state.filters.sort = document.getElementById('filter-sort').value;
  loadListings();
}

function countAdvancedFilters() {
  let c = 0;
  if (state.filters.district && state.filters.district !== 'all') c++;
  if (state.filters.neighborhood) c++;
  if (state.filters.minPrice > 0 || state.filters.maxPrice > 0) c++;
  if (state.filters.minM2 > 0 || state.filters.maxM2 > 0) c++;
  if (Array.isArray(state.filters.rooms) && state.filters.rooms.length > 0) c++;
  if (state.filters.onlyWithPhoto) c++;
  if (state.filters.onlyWithMap) c++;
  return c;
}

function isAnyFilterActive() {
  return (
    state.filters.type !== 'all' ||
    state.filters.status !== 'all' ||
    state.filters.consultantId !== 'all' ||
    (state.filters.search && state.filters.search.length > 0) ||
    countAdvancedFilters() > 0
  );
}

function updateFilterResetButton() {
  const active = isAnyFilterActive();
  const chipAll = document.getElementById('chip-all');
  const btnClear = document.getElementById('btn-clear-filters');
  const advBadge = document.getElementById('adv-filter-badge');
  const advCount = countAdvancedFilters();

  if (chipAll) chipAll.classList.toggle('active', !active);
  if (btnClear) btnClear.style.display = active ? 'inline-block' : 'none';
  if (advBadge) {
    advBadge.innerText = advCount;
    advBadge.style.display = advCount > 0 ? 'inline-block' : 'none';
  }
}

function renderActiveFilterPills() {
  const wrap = document.getElementById('active-filter-pills');
  if (!wrap) return;
  const pills = [];
  if (state.filters.type !== 'all') pills.push({ key: 'type', label: `Kategori: ${state.filters.type}` });
  if (state.filters.status !== 'all') pills.push({ key: 'status', label: `Durum: ${state.filters.status}` });
  if (state.filters.district !== 'all') pills.push({ key: 'district', label: `İlçe: ${state.filters.district}` });
  if (state.filters.neighborhood) pills.push({ key: 'neighborhood', label: `Mahalle: ${state.filters.neighborhood}` });
  if (state.filters.minPrice > 0 || state.filters.maxPrice > 0) {
    const minTxt = state.filters.minPrice > 0 ? formatTL(state.filters.minPrice) : '0 ₺';
    const maxTxt = state.filters.maxPrice > 0 ? formatTL(state.filters.maxPrice) : '∞';
    pills.push({ key: 'price', label: `Fiyat: ${minTxt} - ${maxTxt}` });
  }
  if (state.filters.minM2 > 0 || state.filters.maxM2 > 0) {
    pills.push({ key: 'm2', label: `Alan: ${state.filters.minM2 || 0} - ${state.filters.maxM2 || '∞'} m²` });
  }
  if (Array.isArray(state.filters.rooms) && state.filters.rooms.length > 0) {
    pills.push({ key: 'rooms', label: `Oda: ${state.filters.rooms.join(', ')}` });
  }
  if (state.filters.onlyWithPhoto) pills.push({ key: 'photo', label: '📷 Fotoğraflı' });
  if (state.filters.onlyWithMap) pills.push({ key: 'map', label: '📍 Konumlu' });
  if (state.filters.consultantId !== 'all') {
    const u = state.users.find(x => x.id === state.filters.consultantId);
    pills.push({ key: 'consultant', label: `Danışman: ${u ? u.name : state.filters.consultantId}` });
  }

  if (pills.length === 0) {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }

  wrap.style.display = 'flex';
  wrap.innerHTML = pills.map(p => `
    <span class="active-pill" onclick="removeSingleFilter('${escapeHtml(p.key)}')">
      ${escapeHtml(p.label)} <strong>✕</strong>
    </span>
  `).join('');
}

function removeSingleFilter(key) {
  if (key === 'type') {
    state.filters.type = 'all';
    document.querySelectorAll('.chip-item[data-type]').forEach(c => c.classList.remove('active'));
  } else if (key === 'status') {
    state.filters.status = 'all';
    document.querySelectorAll('.chip-item[data-status]').forEach(c => c.classList.remove('active'));
  } else if (key === 'district') {
    state.filters.district = 'all';
    const el = document.getElementById('filter-district');
    if (el) el.value = 'all';
  } else if (key === 'neighborhood') {
    state.filters.neighborhood = '';
    const el = document.getElementById('filter-neighborhood');
    if (el) el.value = '';
  } else if (key === 'price') {
    state.filters.minPrice = 0;
    state.filters.maxPrice = 0;
    const minP = document.getElementById('filter-min-price');
    const maxP = document.getElementById('filter-max-price');
    if (minP) minP.value = '';
    if (maxP) maxP.value = '';
  } else if (key === 'm2') {
    state.filters.minM2 = 0;
    state.filters.maxM2 = 0;
    const minM = document.getElementById('filter-min-m2');
    const maxM = document.getElementById('filter-max-m2');
    if (minM) minM.value = '';
    if (maxM) maxM.value = '';
  } else if (key === 'rooms') {
    state.filters.rooms = [];
    document.querySelectorAll('#filter-rooms-chips .room-chip').forEach(c => c.classList.remove('active'));
  } else if (key === 'photo') {
    state.filters.onlyWithPhoto = false;
    const el = document.getElementById('filter-only-photo');
    if (el) el.checked = false;
  } else if (key === 'map') {
    state.filters.onlyWithMap = false;
    const el = document.getElementById('filter-only-map');
    if (el) el.checked = false;
  } else if (key === 'consultant') {
    state.filters.consultantId = 'all';
    const el = document.getElementById('filter-consultant');
    if (el) el.value = 'all';
  }
  updateFilterResetButton();
  loadListings();
}

function clearAllFilters() {
  state.filters.type = 'all';
  state.filters.status = 'all';
  state.filters.search = '';
  state.filters.district = 'all';
  state.filters.neighborhood = '';
  state.filters.minPrice = 0;
  state.filters.maxPrice = 0;
  state.filters.minM2 = 0;
  state.filters.maxM2 = 0;
  state.filters.rooms = [];
  state.filters.onlyWithPhoto = false;
  state.filters.onlyWithMap = false;
  state.filters.consultantId = 'all';

  const idsToClear = ['search-input', 'filter-neighborhood', 'filter-min-price', 'filter-max-price', 'filter-min-m2', 'filter-max-m2'];
  idsToClear.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const distSel = document.getElementById('filter-district');
  if (distSel) distSel.value = 'all';
  const consSel = document.getElementById('filter-consultant');
  if (consSel) consSel.value = 'all';
  const pChk = document.getElementById('filter-only-photo');
  if (pChk) pChk.checked = false;
  const mChk = document.getElementById('filter-only-map');
  if (mChk) mChk.checked = false;

  document.querySelectorAll('.chip-item').forEach(c => c.classList.remove('active'));
  document.querySelectorAll('#filter-rooms-chips .room-chip').forEach(c => c.classList.remove('active'));
  const chipAll = document.getElementById('chip-all');
  if (chipAll) chipAll.classList.add('active');
  updateFilterResetButton();

  loadListings();
}

// --- RENDER STORIES ---
function renderStories() {
  const section = document.getElementById('new-listings-section');
  const container = document.getElementById('stories-strip');
  if (!container || !section) return;

  if (state.listings.length === 0 || state.activeTab !== 'havuz') {
    section.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  const newest = state.listings.slice(0, 6);

  container.innerHTML = newest.map(item => {
    const hasPhoto = item.photos && item.photos.length > 0;
    return `
      <div class="story-card" onclick="openListingDetail('${escapeHtml(item.id)}')">
        <div class="story-badge">YENİ</div>
        ${hasPhoto ? `
          <img src="${escapeHtml(item.photos[0])}" class="story-img" alt="${escapeHtml(item.title)}" onerror="this.onerror=null;this.src='/aysa_logo.png'">
        ` : `
          <div class="story-img" style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); display: flex; align-items: center; justify-content: center;">
            <img src="/aysa_logo.png" style="width: 36px; height: 36px; object-fit: contain; opacity: 0.85;">
          </div>
        `}
        <div class="story-info">
          <div class="story-price">${formatTL(item.price)}</div>
          <div class="story-title">${escapeHtml(item.title)}</div>
        </div>
      </div>
    `;
  }).join('');
}

// --- RENDER LISTINGS ---
function canModifyItem(item) {
  if (!state.currentUser || !item) return false;
  if (state.currentUser.isAdmin || state.currentUser.isSuperAdmin) return true;
  return item.createdByUserId === state.currentUser.id || item.consultantId === state.currentUser.id;
}

function renderListings() {
  const container = document.getElementById('listings-grid');
  if (!container) return;

  if (state.listings.length === 0) {
    const filtered = isAnyFilterActive();
    container.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 54px 20px; background: #1a1e24; border-radius: 16px; border: 1px dashed #2e3540;">
        <div style="font-size: 3rem; margin-bottom: 12px;">${filtered ? '🔍' : '🏢'}</div>
        <h3 style="color: #fff; margin-bottom: 8px; font-size: 1.2rem;">
          ${filtered ? 'Aramanıza Uygun İlan Bulunamadı' : 'Henüz İlan Eklenmedi'}
        </h3>
        <p style="color: #94a3b8; font-size: 0.92rem; margin-bottom: 20px; max-width: 420px; margin-left: auto; margin-right: auto;">
          ${filtered ? 'Filtreleri temizleyerek tüm portföyü tekrar görebilirsiniz.' : 'Sağ alttaki "Yeni İlan" butonuna dokunarak ilk portföyünüzü hemen ekleyebilirsiniz.'}
        </p>
        ${filtered
          ? '<button class="btn-primary" onclick="clearAllFilters()">Filtreleri Temizle</button>'
          : '<button class="btn-primary" onclick="openAddListingModal()">➕ İlk İlanı Ekle</button>'}
      </div>
    `;
    return;
  }

  container.innerHTML = state.listings.map(item => {
    const hasPhoto = item.photos && item.photos.length > 0;
    const hasAdaParsel = item.ada || item.parsel;
    const parselText = hasAdaParsel ? `Ada: ${escapeHtml(item.ada || '-')} / Parsel: ${escapeHtml(item.parsel || '-')}` : null;
    const isSatilik = trNormalize(item.status).includes('sat');
    const editable = canModifyItem(item);

    return `
      <div class="property-card" onclick="openListingDetail('${escapeHtml(item.id)}')">
        ${hasPhoto ? `
          <div class="card-image-box">
            <img src="${escapeHtml(item.photos[0])}" class="card-image" alt="${escapeHtml(item.title)}" loading="lazy" onerror="this.onerror=null;this.src='/aysa_logo.png'">
            <div class="card-overlay-badges">
              <span class="badge-tag ${isSatilik ? 'satilik' : 'kiralik'}">${escapeHtml(item.status)}</span>
              <span class="badge-tag">${escapeHtml(item.type)}</span>
            </div>
            ${parselText ? `<div class="parsel-badge">📐 ${parselText}</div>` : ''}
          </div>
        ` : `
          <div class="card-image-box" style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); display: flex; flex-direction: column; align-items: center; justify-content: center; height: 180px; position: relative;">
            <img src="/aysa_logo.png" style="height: 48px; object-fit: contain; opacity: 0.85; margin-bottom: 6px;">
            <span style="font-size: 0.72rem; color: #94a3b8; background: rgba(0,0,0,0.5); padding: 3px 8px; border-radius: 6px;">📷 Fotoğraf Yok</span>
            <div class="card-overlay-badges">
              <span class="badge-tag ${isSatilik ? 'satilik' : 'kiralik'}">${escapeHtml(item.status)}</span>
              <span class="badge-tag">${escapeHtml(item.type)}</span>
            </div>
            ${parselText ? `<div class="parsel-badge">📐 ${parselText}</div>` : ''}
          </div>
        `}

        <div class="card-body">
          <div class="card-price-row">
            <div class="card-price">${formatTL(item.price)}</div>
            <span style="font-size: 0.74rem; color: #64748b;">${item.createdAt ? new Date(item.createdAt).toLocaleDateString('tr-TR') : ''}</span>
          </div>

          <div class="card-location">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
            ${escapeHtml(item.district || 'Altıeylül')} • <strong>${escapeHtml(item.neighborhood || '')}</strong>
          </div>

          <h3 class="card-title">${escapeHtml(item.title)}</h3>

          <div class="card-specs-row">
            <div class="spec-item"><span>📐</span><strong>${escapeHtml(formatListingM2Short(item))}</strong></div>
            ${item.rooms && item.rooms !== '-' ? `<div class="spec-item"><span>🛏️</span><strong>${escapeHtml(item.rooms)}</strong></div>` : ''}
            ${item.floor && item.floor !== '-' ? `<div class="spec-item"><span>🏢</span><strong>${escapeHtml(item.floor)}</strong></div>` : ''}
            ${item.lat && item.lng ? `<div class="spec-item" title="Konumlu"><span>📍</span><strong>Harita</strong></div>` : ''}
          </div>

          <div class="card-footer-row">
            <div class="consultant-pill" title="Ekleyen / Sorumlu">
              <span class="consultant-dot"></span>
              <span>${escapeHtml(item.consultantName || item.createdByName)}</span>
            </div>

            <div class="card-quick-actions" onclick="event.stopPropagation()">
              <button class="icon-btn" title="WhatsApp ile Gönder" style="color: #10b981;" onclick="shareListingWhatsApp('${escapeHtml(item.id)}')">💬</button>
              <button class="icon-btn" title="Müşteri Linkini Kopyala" onclick="copyListingLink('${escapeHtml(item.id)}')">🔗</button>
              ${editable ? `<button class="icon-btn" title="Düzenle" style="color: #f59e0b;" onclick="openEditListingModal('${escapeHtml(item.id)}')">✏️</button>` : ''}
              <button class="icon-btn" title="PDF Yazdır" onclick="printSingleListingPDF('${escapeHtml(item.id)}')">🖨️</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// --- RENDER DEMANDS (LIST & CARD VIEW) ---
function setDemandViewMode(mode) {
  state.demandViewMode = mode;
  const btnList = document.getElementById('demand-view-list');
  const btnCard = document.getElementById('demand-view-card');
  if (btnList) btnList.classList.toggle('active', mode === 'list');
  if (btnCard) btnCard.classList.toggle('active', mode === 'card');
  renderDemands();
}

function getFilteredDemands() {
  const qEl = document.getElementById('demand-search-input');
  const tEl = document.getElementById('demand-filter-type');
  const sEl = document.getElementById('demand-filter-status');
  const cEl = document.getElementById('demand-filter-consultant');

  const q = trNormalize(qEl ? qEl.value : '');
  const fType = tEl ? tEl.value : 'all';
  const fStatus = sEl ? sEl.value : 'all';
  const fCons = cEl ? cEl.value : 'all';

  return (state.demands || []).filter((d) => {
    if (fType !== 'all') {
      const dt = trNormalize(d.type);
      const ft = trNormalize(fType);
      if (ft === 'arsa') {
        if (dt !== 'arsa' && dt !== 'tarla') return false;
      } else if (dt !== ft) {
        return false;
      }
    }
    if (fStatus !== 'all' && trNormalize(d.status) !== trNormalize(fStatus)) return false;
    if (fCons !== 'all' && d.consultantId !== fCons && d.createdByUserId !== fCons) return false;
    if (q) {
      const hay = trNormalize(`${d.clientName || ''} ${d.clientPhone || ''} ${d.district || ''} ${d.notes || ''} ${d.consultantName || ''} ${d.rooms || ''}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderDemands() {
  const container = document.getElementById('demands-container');
  if (!container) return;

  if (state.demands.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 50px 20px; background: #1a1e24; border-radius: 16px; border: 1px dashed #2e3540;">
        <div style="font-size: 2.8rem; margin-bottom: 12px;">📋</div>
        <h3 style="color: #fff; margin-bottom: 8px; font-size: 1.15rem;">Henüz Müşteri Talebi Yok</h3>
        <p style="color: #94a3b8; font-size: 0.9rem; margin-bottom: 18px; max-width: 420px; margin-left: auto; margin-right: auto;">
          Alıcı veya kiracı arayan müşterilerin bütçe ve bölge bilgilerini ekleyin; sistem uygun ilanlarla otomatik eşleştirsin.
        </p>
        <button class="btn-primary" onclick="openAddDemandModal()">➕ İlk Talebi Ekle</button>
      </div>
    `;
    return;
  }

  const filtered = getFilteredDemands();
  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 40px 20px; background: #1a1e24; border-radius: 16px; border: 1px dashed #2e3540;">
        <div style="font-size: 2.2rem; margin-bottom: 8px;">🔍</div>
        <h4 style="color: #fff; margin-bottom: 6px;">Filtreye Uygun Talep Bulunamadı</h4>
        <button class="btn-secondary-outline" onclick="clearDemandFilters()">Filtreleri Temizle</button>
      </div>
    `;
    return;
  }

  if (state.demandViewMode === 'list') {
    container.innerHTML = `
      <div class="demands-table-wrap">
        <table class="demands-table">
          <thead>
            <tr>
              <th>Müşteri</th>
              <th>Tür / Durum</th>
              <th>Bölge</th>
              <th>Oda</th>
              <th>Maks Bütçe</th>
              <th>Eşleşme</th>
              <th>Danışman</th>
              <th>Tarih</th>
              <th>İşlem</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(demand => {
              const matchInfo = state.matches.find(m => m.demandId === demand.id);
              const hasMatch = matchInfo && matchInfo.matchedCount > 0;
              const editable = canModifyItem(demand);
              const waPhone = cleanWaPhone(demand.clientPhone);

              return `
                <tr>
                  <td>
                    <div style="font-weight: 700; color: #fff;">${escapeHtml(demand.clientName)}</div>
                    <div style="font-size: 0.76rem; color: #94a3b8;">${escapeHtml(demand.clientPhone || 'Tel yok')}</div>
                    ${demand.notes ? `<div style="font-size: 0.74rem; color: #cbd5e1; max-width: 240px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(demand.notes)}">📝 ${escapeHtml(demand.notes)}</div>` : ''}
                  </td>
                  <td>
                    <span class="status-pill active" style="background: rgba(27,117,187,0.18); color: var(--primary-light); border-color: rgba(27,117,187,0.4);">
                      ${escapeHtml(demand.status)} ${escapeHtml(demand.type)}
                    </span>
                  </td>
                  <td style="color: #e2e8f0;">${escapeHtml(demand.district || 'Altıeylül')}</td>
                  <td style="color: #e2e8f0;">${escapeHtml(demand.rooms || '-')}</td>
                  <td style="font-weight: 700; color: #10b981; white-space: nowrap;">
                    ${demand.budgetMax > 0 ? formatTL(demand.budgetMax) : 'Belirtilmedi'}
                  </td>
                  <td>
                    ${hasMatch
                      ? `<button type="button" class="status-pill active" style="cursor: pointer;" onclick="switchTab('eslesmeler')">🎯 ${matchInfo.matchedCount} İlan</button>`
                      : `<span class="status-pill passive" style="background: rgba(245,158,11,0.14); color: #fbbf24; border-color: rgba(245,158,11,0.4);">Aranıyor</span>`
                    }
                  </td>
                  <td style="color: #94a3b8;">${escapeHtml(demand.consultantName || demand.createdByName)}</td>
                  <td style="color: #94a3b8; white-space: nowrap;">${new Date(demand.createdAt).toLocaleDateString('tr-TR')}</td>
                  <td>
                    <div style="display: flex; gap: 5px;">
                      ${demand.clientPhone ? `<a href="tel:${escapeHtml(demand.clientPhone)}" class="icon-btn" style="width: 28px; height: 28px;" title="Ara">📞</a>` : ''}
                      ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" class="icon-btn" style="width: 28px; height: 28px; color: #10b981;" title="WhatsApp">💬</a>` : ''}
                      ${editable ? `<button class="icon-btn" style="width: 28px; height: 28px; color: #f59e0b;" title="Düzenle" onclick="openEditDemandModal('${escapeHtml(demand.id)}')">✏️</button>` : ''}
                      ${editable ? `<button class="icon-btn" style="width: 28px; height: 28px; color: #ef4444;" title="Sil" onclick="deleteDemand('${escapeHtml(demand.id)}')">🗑️</button>` : ''}
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(demand => {
    const matchInfo = state.matches.find(m => m.demandId === demand.id);
    const hasMatch = matchInfo && matchInfo.matchedCount > 0;
    const editable = canModifyItem(demand);
    const waPhone = cleanWaPhone(demand.clientPhone);

    return `
      <div class="demand-card">
        <div class="demand-header">
          <div class="client-info">
            <h4>${escapeHtml(demand.clientName)}</h4>
            <div class="client-phone">📞 ${escapeHtml(demand.clientPhone || 'Telefon belirtilmedi')}</div>
          </div>
          <div>
            ${hasMatch
              ? `<div class="match-status-badge matched" style="cursor: pointer;" onclick="switchTab('eslesmeler')">✓ ${matchInfo.matchedCount} Uygun İlan</div>`
              : `<div class="match-status-badge searching">🔍 Eşleşme Aranıyor</div>`
            }
          </div>
        </div>

        <div class="demand-tags">
          <span class="demand-tag" style="background: rgba(27, 117, 187, 0.2); color: var(--primary-light); font-weight: 700;">
            ${escapeHtml(demand.status)} ${escapeHtml(demand.type)}
          </span>
          <span class="demand-tag">📍 ${escapeHtml(demand.district || 'Altıeylül')}</span>
          ${demand.rooms && demand.rooms !== '-' ? `<span class="demand-tag">🛏️ ${escapeHtml(demand.rooms)}</span>` : ''}
          <span class="demand-tag" style="color: #10b981; font-weight: 700;">
            💰 ${demand.budgetMax > 0 ? 'Maks Bütçe: ' + formatTL(demand.budgetMax) : 'Bütçe Belirtilmedi'}
          </span>
          <span class="demand-tag" style="margin-left: auto; color: #94a3b8;">
            👤 ${escapeHtml(demand.consultantName || demand.createdByName)}
          </span>
        </div>

        ${demand.notes ? `<div class="demand-notes"><strong>Not:</strong> ${escapeHtml(demand.notes)}</div>` : ''}

        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 4px;">
          <small style="color: #64748b;">Tarih: ${new Date(demand.createdAt).toLocaleDateString('tr-TR')}</small>
          <div style="display: flex; gap: 8px;">
            ${demand.clientPhone ? `<a href="tel:${escapeHtml(demand.clientPhone)}" class="icon-btn" title="Ara">📞</a>` : ''}
            ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" class="icon-btn" title="WhatsApp" style="color: #10b981;">💬</a>` : ''}
            ${editable ? `<button class="icon-btn" style="color: #f59e0b;" title="Düzenle" onclick="openEditDemandModal('${escapeHtml(demand.id)}')">✏️</button>` : ''}
            ${editable ? `<button class="icon-btn" style="color: #ef4444;" title="Sil" onclick="deleteDemand('${escapeHtml(demand.id)}')">🗑️</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function clearDemandFilters() {
  const qEl = document.getElementById('demand-search-input');
  const tEl = document.getElementById('demand-filter-type');
  const sEl = document.getElementById('demand-filter-status');
  const cEl = document.getElementById('demand-filter-consultant');
  if (qEl) qEl.value = '';
  if (tEl) tEl.value = 'all';
  if (sEl) sEl.value = 'all';
  if (cEl) cEl.value = 'all';
  renderDemands();
}

// --- RENDER MATCHES ---
function renderMatches() {
  const container = document.getElementById('matches-container');
  if (!container) return;

  if (state.matches.length === 0) {
    container.innerHTML = `
      <div style="text-align: center; padding: 50px 20px; background: #1a1e24; border-radius: 16px; border: 1px dashed #2e3540;">
        <div style="font-size: 2.8rem; margin-bottom: 12px;">🎯</div>
        <h4 style="color: #fff; margin-bottom: 8px; font-size: 1.15rem;">Henüz Eşleşme Yok</h4>
        <p style="color: #94a3b8; font-size: 0.9rem; max-width: 440px; margin: 0 auto;">
          Müşteri talepleri ve portföyler eklendikçe bütçe, bölge ve türe göre uyumlu eşleşmeler otomatik burada görünür.
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = state.matches.map(m => `
    <div style="background: #1a1e24; border: 1px solid #2e3540; border-radius: 14px; padding: 18px;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid #2e3540; padding-bottom: 10px; flex-wrap: wrap; gap: 8px;">
        <div>
          <span style="font-size: 0.75rem; color: #10b981; font-weight: 700; text-transform: uppercase;">Müşteri Talebi</span>
          <h4 style="color: #fff; font-size: 1.08rem; font-weight: 700;">${escapeHtml(m.demandClient)} (${escapeHtml(m.demandDistrict)})</h4>
          <span style="font-size: 0.8rem; color: #94a3b8;">Danışman: ${escapeHtml(m.demandConsultant)} ${m.demandNotes ? '• ' + escapeHtml(m.demandNotes) : ''}</span>
        </div>
        <span style="background: rgba(16, 185, 129, 0.15); border: 1px solid #10b981; color: #10b981; font-weight: 700; padding: 6px 14px; border-radius: 9999px; font-size: 0.85rem;">
          🎯 ${m.matchedCount} Uygun İlan
        </span>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 10px;">
        ${m.matchedListings.map(l => `
          <div style="background: #111316; border: 1px solid #2e3540; border-radius: 10px; padding: 10px; display: flex; gap: 10px; align-items: center; cursor: pointer;" onclick="openListingDetail('${escapeHtml(l.id)}')">
            <img src="${escapeHtml(l.photo || '/aysa_logo.png')}" style="width: 58px; height: 58px; border-radius: 8px; object-fit: cover;">
            <div style="overflow: hidden;">
              <div style="font-size: 0.88rem; font-weight: 700; color: #fff;">${formatTL(l.price)}</div>
              <div style="font-size: 0.78rem; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(l.title)}</div>
              <div style="font-size: 0.72rem; color: var(--primary-light);">${escapeHtml(l.neighborhood || l.district)} • ${l.m2} m²</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `).join('');
}

// --- ADMIN DASHBOARD & USER MANAGEMENT ---
function renderAdminDashboard() {
  if (!state.stats || !state.currentUser || !state.currentUser.isAdmin) return;

  const statsContainer = document.getElementById('stats-grid');
  if (statsContainer) {
    statsContainer.innerHTML = `
      <div class="stat-card">
        <span class="stat-label">Toplam Aktif İlan</span>
        <span class="stat-num">${state.stats.totalListings} Adet</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Toplam Portföy Hacmi</span>
        <span class="stat-num" style="color: #10b981; font-size: 1.4rem;">${formatTL(state.stats.totalPortfolioValue)}</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Müşteri Talepleri</span>
        <span class="stat-num" style="color: var(--primary-light);">${state.stats.totalDemands} Talep</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Eşleşen Fırsatlar</span>
        <span class="stat-num" style="color: var(--accent-gold);">${state.stats.totalMatches} Eşleşme</span>
      </div>
    `;
  }

  const tbody = document.getElementById('consultant-table-body');
  if (tbody && state.stats.consultantBreakdown) {
    tbody.innerHTML = state.stats.consultantBreakdown.map(c => {
      const isPrimaryAdmin = c.userId === 'u1' || c.username === 'muratozcan';
      return `
        <tr>
          <td>
            <div style="font-weight: 700; color: #fff;">${escapeHtml(c.name)} ${c.isAdmin ? '<span style="color: var(--accent-gold); font-size: 0.75rem;">(Admin)</span>' : ''}</div>
            <div style="font-size: 0.75rem; color: #94a3b8;">${escapeHtml(c.role)} ${c.phone ? '• ' + escapeHtml(c.phone) : ''}</div>
          </td>
          <td><code style="background: #111316; padding: 3px 8px; border-radius: 6px; color: var(--primary-light);">${escapeHtml(c.username || '-')}</code></td>
          <td>
            <span class="status-pill ${c.active ? 'active' : 'passive'}">${c.active ? 'Aktif' : 'Pasif'}</span>
          </td>
          <td><strong style="color: var(--primary-light);">${c.listingCount}</strong></td>
          <td><strong style="color: var(--accent-gold);">${c.demandCount}</strong></td>
          <td style="font-weight: 700; color: #10b981;">${formatTL(c.totalVolume)}</td>
          <td>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button class="btn-primary" style="padding: 5px 10px; font-size: 0.75rem;" onclick="filterByConsultant('${escapeHtml(c.userId)}')">İlanlar</button>
              <button class="btn-secondary-outline" style="padding: 5px 10px; font-size: 0.75rem;" onclick="openUserFormModal('${escapeHtml(c.userId)}')">✏️ Düzenle</button>
              ${!isPrimaryAdmin ? `<button class="icon-btn" style="width: 30px; height: 30px; color: #ef4444;" title="Kullanıcıyı Sil" onclick="deleteUserAccount('${escapeHtml(c.userId)}')">🗑️</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }
}

function filterByConsultant(userId) {
  state.filters.consultantId = userId;
  const sel = document.getElementById('filter-consultant');
  if (sel) sel.value = userId;
  updateFilterResetButton();
  switchTab('havuz');
  loadListings();
}

function openUserFormModal(userId = null) {
  if (!state.currentUser || !state.currentUser.isAdmin) return;
  const existing = userId ? state.users.find(u => u.id === userId) : null;

  document.getElementById('uf-id').value = existing ? existing.id : '';
  document.getElementById('uf-name').value = existing ? existing.name : '';
  document.getElementById('uf-username').value = existing ? (existing.username || '') : '';
  document.getElementById('uf-password').value = '';
  document.getElementById('uf-phone').value = existing ? (existing.phone || '') : '';
  document.getElementById('uf-role').value = existing ? (existing.role || 'Gayrimenkul Danışmanı') : 'Gayrimenkul Danışmanı';
  document.getElementById('uf-active').checked = existing ? existing.active !== false : true;
  document.getElementById('uf-is-admin').checked = existing ? !!existing.isAdmin : false;

  const isPrimaryAdmin = existing && (existing.id === 'u1' || existing.username === 'muratozcan');
  document.getElementById('uf-active').disabled = !!isPrimaryAdmin;
  document.getElementById('uf-is-admin').disabled = !!isPrimaryAdmin;

  const passInput = document.getElementById('uf-password');
  const passLabel = document.getElementById('uf-password-label');
  const titleEl = document.getElementById('user-form-modal-title');

  if (existing) {
    titleEl.innerText = `✏️ Kullanıcı Düzenle: ${existing.name}`;
    passLabel.innerText = 'Yeni Şifre (Boş bırakılırsa değişmez)';
    passInput.required = false;
    passInput.placeholder = 'Değiştirmek için yazın';
  } else {
    titleEl.innerText = '➕ Yeni Kullanıcı / Danışman Ekle';
    passLabel.innerText = 'Şifre *';
    passInput.required = true;
    passInput.placeholder = 'En az 3 karakter';
  }

  openModal('modal-user-form');
}

async function handleUserFormSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('uf-id').value;
  const payload = {
    name: document.getElementById('uf-name').value.trim(),
    username: document.getElementById('uf-username').value.trim(),
    phone: document.getElementById('uf-phone').value.trim(),
    role: document.getElementById('uf-role').value.trim(),
    active: document.getElementById('uf-active').checked,
    isAdmin: document.getElementById('uf-is-admin').checked
  };
  const password = document.getElementById('uf-password').value.trim();
  if (password) payload.password = password;

  const btn = document.getElementById('uf-submit-btn');
  btn.disabled = true;

  try {
    const res = await apiFetch(id ? `/api/users/${encodeURIComponent(id)}` : '/api/users', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'İşlem başarısız.', '⚠️');
      return;
    }

    closeModal('modal-user-form');
    await loadUsers();
    await loadStats();
    showToast('Başarılı', id ? `${data.name} güncellendi.` : `${data.name} eklendi (Giriş ID: ${data.username}).`);
  } catch {
    showToast('Hata', 'Sunucu hatası oluştu.', '⚠️');
  } finally {
    btn.disabled = false;
  }
}

async function deleteUserAccount(userId) {
  const user = state.users.find(u => u.id === userId);
  if (!confirm(`"${user ? user.name : 'Bu kullanıcı'}" hesabını silmek istediğinize emin misiniz?\n(Not: Sadece erişimi kapatmak isterseniz Düzenle > Pasif yapabilirsiniz.)`)) {
    return;
  }
  try {
    const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'Kullanıcı silinemedi.', '⚠️');
      return;
    }
    await loadUsers();
    await loadStats();
    showToast('Silindi', 'Kullanıcı hesabı kaldırıldı.', '🗑️');
  } catch {}
}

// --- BACKUP MANAGEMENT (ADMIN) ---
async function loadBackupStatus() {
  try {
    const res = await apiFetch('/api/admin/backup-status');
    state.backupStatus = await res.json();
    const statusEl = document.getElementById('backup-status-text');
    const warnEl = document.getElementById('backup-warning-box');
    if (statusEl) {
      const lastTxt = state.backupStatus.lastWeeklyBackupAt
        ? new Date(state.backupStatus.lastWeeklyBackupAt).toLocaleString('tr-TR')
        : 'Henüz alınmadı';
      statusEl.innerText = `Son Otomatik Yedek: ${lastTxt} • Kayıtlı Anlık Yedek: ${state.backupStatus.backupFiles.length} adet`;
    }
    if (warnEl) {
      if (state.backupStatus.hasPostgres) {
        warnEl.style.display = 'block';
        warnEl.className = 'backup-success-box';
        warnEl.innerHTML = '✅ <strong>Kalıcı Bulut Veritabanı (PostgreSQL) Aktif:</strong> Tüm ilanlar, kullanıcılar ve yüklenen fotoğraflar sunucu yeniden başlasa bile kalıcı olarak korunur.';
      } else if (state.backupStatus.isRender && !state.backupStatus.hasPersistentDisk) {
        warnEl.style.display = 'block';
        warnEl.className = 'backup-warning-box';
        warnEl.innerHTML = '⚠️ <strong>Önemli Bulut Uyarısı:</strong> Render ücretsiz planında <code>DATABASE_URL</code> tanımlı değilse veriler geçici diskte tutulur ve yeniden başlatmada silinir. Kalıcı koruma için Render paneline <code>DATABASE_URL</code> ekleyin veya düzenli olarak <strong>"Tam Yedek İndir"</strong> kullanın.';
      } else {
        warnEl.style.display = 'none';
      }
    }
  } catch {}
}

function downloadFullBackup() {
  if (!state.token) return;
  window.location.href = `/api/admin/backup-download?token=${encodeURIComponent(state.token)}`;
  showToast('Yedek İndiriliyor', 'Tüm ilanlar, kullanıcılar ve fotoğraflar indiriliyor.', '💾');
}

async function triggerManualBackupNow() {
  try {
    const res = await apiFetch('/api/admin/backup-now', { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.success) {
      await loadBackupStatus();
      showToast('Yedek Alındı', `${data.fileName} başarıyla oluşturuldu.`, '💾');
    }
  } catch {
    showToast('Hata', 'Yedek alınırken hata oluştu.', '⚠️');
  }
}

async function handleBackupRestoreFile(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;

  if (!confirm('Seçtiğiniz yedek dosyası mevcut verilerin üzerine yazılacaktır. Devam etmek istiyor musunuz?')) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await apiFetch('/api/admin/backup-restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'Yedek geri yüklenemedi.', '⚠️');
      return;
    }
    await Promise.all([loadUsers(), loadListings(), loadDemands(), loadMatches(), loadStats(), loadBackupStatus()]);
    showToast('Geri Yüklendi', `${data.listingsCount} ilan ve ${data.usersCount} kullanıcı geri yüklendi.`, '✅');
  } catch {
    showToast('Hata', 'Geçersiz veya bozuk yedek dosyası.', '⚠️');
  }
}

// --- MODAL CONTROLS ---
function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add('open');
}

function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove('open');
}

// --- LISTING FORM (ADD & EDIT) ---
function openAddListingModal() {
  document.getElementById('lf-id').value = '';
  document.getElementById('listing-form-title').innerText = '🏢 Yeni İlan Ekle';
  document.getElementById('btn-submit-listing').innerText = 'İlanı Havuza Kaydet';
  document.getElementById('form-listing').reset();
  document.getElementById('lf-district').value = 'Altıeylül';
  document.getElementById('lf-m2-net').value = '';
  document.getElementById('lf-m2-brut').value = '';
  document.getElementById('lf-m2').value = '';
  document.getElementById('lf-coords-input').value = '';
  const tkgmBox = document.getElementById('lf-tkgm-result');
  if (tkgmBox) tkgmBox.style.display = 'none';

  state.listingPhotos = [];
  state.lfLocation = { lat: null, lng: null, parcelPolygon: null, tkgmInfo: null };
  setRoomChips('lf', ['2+1']);

  populateConsultantDropdowns();
  if (state.currentUser) {
    document.getElementById('lf-consultant').value = state.currentUser.id;
  }
  handleListingTypeChange();
  renderListingPhotoPreviews();
  loadTkgmMahalleDatalist();
  openModal('modal-listing-form');
  setTimeout(() => initFormMapPicker(), 180);
}

function openEditListingModal(id) {
  const item = state.listings.find(l => l.id === id) || (state.lastOpenedListing && state.lastOpenedListing.id === id ? state.lastOpenedListing : null);
  if (!item) return;

  closeModal('modal-listing-detail');
  document.getElementById('lf-id').value = item.id;
  document.getElementById('listing-form-title').innerText = '✏️ İlanı Düzenle';
  document.getElementById('btn-submit-listing').innerText = '💾 Değişiklikleri Kaydet';

  document.getElementById('lf-type').value = item.type || 'Konut';
  document.getElementById('lf-status').value = item.status || 'Satılık';
  document.getElementById('lf-title').value = item.title || '';
  document.getElementById('lf-price').value = formatMoneyValue(item.price);
  document.getElementById('lf-m2').value = item.m2 || '';
  document.getElementById('lf-m2-net').value = item.m2Net || '';
  document.getElementById('lf-m2-brut').value = item.m2Brut || item.m2 || '';
  document.getElementById('lf-floor').value = item.floor === '-' ? '' : (item.floor || '');
  document.getElementById('lf-district').value = item.district || 'Altıeylül';
  document.getElementById('lf-neighborhood').value = item.neighborhood || '';
  document.getElementById('lf-ada').value = item.ada || '';
  document.getElementById('lf-parsel').value = item.parsel || '';
  document.getElementById('lf-internal-notes').value = item.internalNotes || '';
  document.getElementById('lf-coords-input').value = (item.lat && item.lng) ? `${item.lat}, ${item.lng}` : '';

  const parsedRooms = Array.isArray(item.roomsList) && item.roomsList.length > 0
    ? item.roomsList
    : (item.rooms && item.rooms !== '-' ? item.rooms.split(',').map(s => s.trim()).filter(Boolean) : []);
  setRoomChips('lf', parsedRooms);

  state.lfLocation = {
    lat: item.lat ?? null,
    lng: item.lng ?? null,
    parcelPolygon: item.parcelPolygon || null,
    tkgmInfo: item.tkgmInfo || null
  };

  const tkgmBox = document.getElementById('lf-tkgm-result');
  if (tkgmBox) {
    if (item.tkgmInfo && item.tkgmInfo.mahalleAd) {
      tkgmBox.style.display = 'block';
      tkgmBox.innerHTML = `✅ <strong>TKGM Eşleşti:</strong> ${escapeHtml(item.tkgmInfo.mahalleAd)} • ${escapeHtml(item.tkgmInfo.nitelik || '')} • ${escapeHtml(item.tkgmInfo.alan || '')} m²`;
    } else {
      tkgmBox.style.display = 'none';
    }
  }

  populateConsultantDropdowns();
  if (item.consultantId) {
    document.getElementById('lf-consultant').value = item.consultantId;
  }

  handleListingTypeChange();
  state.listingPhotos = Array.isArray(item.photos) ? [...item.photos] : [];
  renderListingPhotoPreviews();
  loadTkgmMahalleDatalist();
  openModal('modal-listing-form');
  setTimeout(() => initFormMapPicker(), 180);
}

function handleListingTypeChange() {
  const type = document.getElementById('lf-type').value;
  const isLand = type === 'Arsa' || type === 'Tarla';
  const rowRooms = document.getElementById('lf-rooms-floor-row');
  const landGroup = document.getElementById('lf-m2-land-group');
  const netBrutGroup = document.getElementById('lf-m2-netbrut-group');

  if (rowRooms) rowRooms.style.display = isLand ? 'none' : 'flex';
  if (landGroup) landGroup.style.display = isLand ? 'flex' : 'none';
  if (netBrutGroup) netBrutGroup.style.display = isLand ? 'none' : 'flex';
}

// Client-Side Image Compression + Automatic AYSA Watermark
let cachedWatermarkLogo = null;
function loadWatermarkLogo() {
  if (cachedWatermarkLogo) return Promise.resolve(cachedWatermarkLogo);
  return new Promise((resolve) => {
    const logo = new Image();
    logo.onload = () => {
      cachedWatermarkLogo = logo;
      resolve(logo);
    };
    logo.onerror = () => resolve(null);
    logo.src = '/aysa_logo.png';
  });
}

async function compressImageFile(file) {
  if (!file.type || !file.type.startsWith('image/')) {
    return file;
  }
  const logoImg = await loadWatermarkLogo();

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // Watermarks (if enabled in systemConfig)
        if (state.systemConfig.watermarkEnabled !== false) {
          const minSide = Math.min(width, height);
          ctx.save();
          ctx.translate(width / 2, height / 2);
          ctx.rotate(-Math.PI / 10);
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
          ctx.lineWidth = Math.max(2, Math.round(minSide * 0.004));
          const centerFontSize = Math.max(20, Math.round(minSide * 0.065));
          ctx.font = `800 ${centerFontSize}px Inter, Arial, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.strokeText('AYSA GAYRİMENKUL', 0, 0);
          ctx.fillText('AYSA GAYRİMENKUL', 0, 0);
          ctx.restore();

          const pad = Math.max(12, Math.round(minSide * 0.028));
          const logoSize = Math.max(32, Math.round(minSide * 0.085));
          const fontSize = Math.max(12, Math.round(logoSize * 0.36));
          ctx.save();
          ctx.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
          const label = 'AYSA GAYRİMENKUL';
          const textWidth = ctx.measureText(label).width;
          const boxPadX = Math.max(8, Math.round(logoSize * 0.22));
          const boxPadY = Math.max(6, Math.round(logoSize * 0.16));
          const boxW = (logoImg ? logoSize + 8 : 0) + textWidth + boxPadX * 2;
          const boxH = logoSize + boxPadY * 2;
          const boxX = width - boxW - pad;
          const boxY = height - boxH - pad;

          ctx.globalAlpha = 0.62;
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, boxH, 10);
          else ctx.rect(boxX, boxY, boxW, boxH);
          ctx.fill();

          ctx.globalAlpha = 0.85;
          if (logoImg) ctx.drawImage(logoImg, boxX + boxPadX, boxY + boxPadY, logoSize, logoSize);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const textX = boxX + boxPadX + (logoImg ? logoSize + 8 : 0);
          ctx.fillText(label, textX, boxY + boxH / 2);
          ctx.restore();
        }

        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name.replace(/\.[^/.]+$/, '') + '.jpg', { type: 'image/jpeg' }));
          } else {
            resolve(file);
          }
        }, 'image/jpeg', 0.85);
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

async function handleListingPhotoSelect(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;

  state.isUploading = true;
  const pill = document.getElementById('lf-photo-count-pill');
  if (pill) pill.innerText = 'Yükleniyor... ⏳';

  try {
    const formData = new FormData();
    for (let i = 0; i < files.length; i++) {
      const compressed = await compressImageFile(files[i]);
      formData.append('photos', compressed);
    }

    const res = await apiFetch('/api/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (res.ok && data.urls && data.urls.length > 0) {
      state.listingPhotos = [...state.listingPhotos, ...data.urls];
      renderListingPhotoPreviews();
    } else {
      showToast('Fotoğraf Hatası', data.error || 'Fotoğraf yüklenemedi.', '⚠️');
    }
  } catch {
    showToast('Hata', 'Fotoğraf yüklenirken bağlantı hatası oluştu.', '⚠️');
  } finally {
    state.isUploading = false;
    updateListingPhotoPill();
    event.target.value = '';
  }
}

function removeListingPhoto(index) {
  state.listingPhotos.splice(index, 1);
  renderListingPhotoPreviews();
}

function makeCoverPhoto(index) {
  if (index <= 0 || index >= state.listingPhotos.length) return;
  const [selected] = state.listingPhotos.splice(index, 1);
  state.listingPhotos.unshift(selected);
  renderListingPhotoPreviews();
}

function updateListingPhotoPill() {
  const pill = document.getElementById('lf-photo-count-pill');
  if (pill) pill.innerText = `${state.listingPhotos.length} Fotoğraf`;
}

function renderListingPhotoPreviews() {
  updateListingPhotoPill();
  const container = document.getElementById('lf-upload-preview-strip');
  if (!container) return;

  if (state.listingPhotos.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = state.listingPhotos.map((url, idx) => `
    <div class="photo-preview-card ${idx === 0 ? 'cover' : ''}">
      <img src="${escapeHtml(url)}" alt="Fotoğraf ${idx + 1}" onerror="this.onerror=null;this.src='/aysa_logo.png'">
      ${idx === 0
        ? '<div class="photo-cover-badge">Kapak</div>'
        : `<button type="button" class="photo-cover-btn" onclick="makeCoverPhoto(${idx})">Kapak Yap</button>`
      }
      <button type="button" class="photo-remove-btn" onclick="removeListingPhoto(${idx})" title="Sil">✕</button>
    </div>
  `).join('');
}

async function submitListingForm(e) {
  e.preventDefault();
  if (state.isUploading) {
    showToast('Bekleyin', 'Fotoğraflar yükleniyor...', '⏳');
    return;
  }

  const id = document.getElementById('lf-id').value;
  const btn = document.getElementById('btn-submit-listing');
  const origText = btn.innerText;
  btn.disabled = true;
  btn.innerText = 'Kaydediliyor...';

  const type = document.getElementById('lf-type').value;
  const isLand = type === 'Arsa' || type === 'Tarla';
  const m2Net = isLand ? 0 : (Number(document.getElementById('lf-m2-net').value) || 0);
  const m2Brut = isLand ? 0 : (Number(document.getElementById('lf-m2-brut').value) || 0);
  const landM2 = isLand ? (Number(document.getElementById('lf-m2').value) || 0) : (m2Brut || m2Net);

  if (landM2 <= 0) {
    btn.disabled = false;
    btn.innerText = origText;
    showToast('Eksik Alan', isLand ? 'Lütfen alan (m²) bilgisini girin.' : 'Lütfen en az Net veya Brüt m² bilgisini girin.', '⚠️');
    return;
  }

  const roomsList = isLand ? [] : getSelectedRooms('lf');

  const payload = {
    title: document.getElementById('lf-title').value.trim(),
    type,
    status: document.getElementById('lf-status').value,
    price: parseMoneyValue(document.getElementById('lf-price').value),
    m2: landM2,
    m2Net,
    m2Brut,
    roomsList,
    rooms: roomsList.length > 0 ? roomsList.join(', ') : '-',
    floor: isLand ? '-' : (document.getElementById('lf-floor').value.trim() || '-'),
    city: 'Balıkesir',
    district: document.getElementById('lf-district').value.trim() || 'Altıeylül',
    neighborhood: document.getElementById('lf-neighborhood').value.trim(),
    ada: document.getElementById('lf-ada').value.trim(),
    parsel: document.getElementById('lf-parsel').value.trim(),
    lat: state.lfLocation.lat,
    lng: state.lfLocation.lng,
    parcelPolygon: state.lfLocation.parcelPolygon,
    tkgmInfo: state.lfLocation.tkgmInfo,
    consultantId: document.getElementById('lf-consultant').value,
    internalNotes: document.getElementById('lf-internal-notes').value.trim(),
    photos: state.listingPhotos
  };

  try {
    const res = await apiFetch(id ? `/api/listings/${encodeURIComponent(id)}` : '/api/listings', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'İlan kaydedilemedi.', '⚠️');
      return;
    }

    closeModal('modal-listing-form');
    await Promise.all([loadListings(), loadMatches(), loadStats()]);
    if (id) openListingDetail(id);
    showToast(id ? 'İlan Güncellendi' : 'İlan Eklendi', payload.title);
  } catch {
    showToast('Hata', 'Sunucu bağlantı hatası.', '⚠️');
  } finally {
    btn.disabled = false;
    btn.innerText = origText;
  }
}

async function deleteListing(id) {
  if (!confirm('Bu ilanı kalıcı olarak silmek istediğinize emin misiniz?')) return;
  try {
    const res = await apiFetch(`/api/listings/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'İlan silinemedi.', '⚠️');
      return;
    }
    closeModal('modal-listing-detail');
    await Promise.all([loadListings(), loadMatches(), loadStats()]);
    showToast('İlan Silindi', 'Portföy havuzdan kaldırıldı.', '🗑️');
  } catch {}
}

// --- DEMAND FORM (ADD & EDIT) ---
function openAddDemandModal() {
  document.getElementById('df-id').value = '';
  document.getElementById('demand-form-title').innerText = '📋 Yeni Müşteri Talebi';
  document.getElementById('btn-submit-demand').innerText = 'Talebi Kaydet';
  document.getElementById('form-demand').reset();
  document.getElementById('df-district').value = 'Altıeylül';
  document.getElementById('df-bmax').value = '';
  setRoomChips('df', []);
  handleDemandTypeChange();
  populateConsultantDropdowns();
  if (state.currentUser) {
    document.getElementById('df-consultant').value = state.currentUser.id;
  }
  openModal('modal-demand-form');
}

function openEditDemandModal(id) {
  const d = state.demands.find(x => x.id === id);
  if (!d) return;
  document.getElementById('df-id').value = d.id;
  document.getElementById('demand-form-title').innerText = '✏️ Müşteri Talebini Düzenle';
  document.getElementById('btn-submit-demand').innerText = '💾 Değişiklikleri Kaydet';

  document.getElementById('df-client').value = d.clientName || '';
  document.getElementById('df-phone').value = d.clientPhone || '';
  document.getElementById('df-type').value = d.type || 'Arsa';
  document.getElementById('df-status').value = d.status || 'Satılık';
  document.getElementById('df-district').value = d.district || 'Altıeylül';
  document.getElementById('df-bmax').value = formatMoneyValue(d.budgetMax);
  document.getElementById('df-notes').value = d.notes || '';

  const parsedRooms = Array.isArray(d.roomsList) && d.roomsList.length > 0
    ? d.roomsList
    : (d.rooms && d.rooms !== '-' ? d.rooms.split(',').map(s => s.trim()).filter(Boolean) : []);
  setRoomChips('df', parsedRooms);
  handleDemandTypeChange();

  populateConsultantDropdowns();
  if (d.consultantId) document.getElementById('df-consultant').value = d.consultantId;
  openModal('modal-demand-form');
}

function handleDemandTypeChange() {
  const type = document.getElementById('df-type').value;
  const grp = document.getElementById('df-rooms-group');
  if (grp) {
    grp.style.display = type === 'Arsa' ? 'none' : 'flex';
  }
}

async function submitDemandForm(e) {
  e.preventDefault();
  const id = document.getElementById('df-id').value;
  const type = document.getElementById('df-type').value;
  const roomsList = type === 'Arsa' ? [] : getSelectedRooms('df');
  const payload = {
    clientName: document.getElementById('df-client').value.trim(),
    clientPhone: document.getElementById('df-phone').value.trim(),
    type,
    status: document.getElementById('df-status').value,
    district: document.getElementById('df-district').value.trim(),
    roomsList,
    rooms: roomsList.length > 0 ? roomsList.join(', ') : '-',
    budgetMin: 0,
    budgetMax: parseMoneyValue(document.getElementById('df-bmax').value),
    consultantId: document.getElementById('df-consultant').value,
    notes: document.getElementById('df-notes').value.trim()
  };

  try {
    const res = await apiFetch(id ? `/api/demands/${encodeURIComponent(id)}` : '/api/demands', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      showToast('Hata', data.error || 'Talep kaydedilemedi.', '⚠️');
      return;
    }

    closeModal('modal-demand-form');
    await Promise.all([loadDemands(), loadMatches(), loadStats()]);
    switchTab('talepler');
    showToast(id ? 'Talep Güncellendi' : 'Talep Kaydedildi', `${payload.clientName} talebi işlendi.`);
  } catch {
    showToast('Hata', 'Sunucu bağlantı hatası.', '⚠️');
  }
}

async function deleteDemand(id) {
  if (!confirm('Bu müşteri talebini silmek istediğinize emin misiniz?')) return;
  try {
    const res = await apiFetch(`/api/demands/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      await Promise.all([loadDemands(), loadMatches(), loadStats()]);
      showToast('Silindi', 'Müşteri talebi silindi.', '🗑️');
    }
  } catch {}
}

// --- LISTING DETAIL MODAL ---
async function openListingDetail(id) {
  let item = state.listings.find(l => l.id === id);
  if (!item) {
    try {
      const res = await apiFetch(`/api/listings/${encodeURIComponent(id)}`);
      if (res.ok) item = await res.json();
    } catch {}
  }
  if (!item) {
    showToast('Bulunamadı', 'İlan bulunamadı veya yayından kaldırıldı.', '⚠️');
    return;
  }
  state.lastOpenedListing = item;

  const content = document.getElementById('detail-modal-content');
  const photos = Array.isArray(item.photos) ? item.photos : [];
  const hasPhotos = photos.length > 0;
  const hasAdaParsel = item.ada || item.parsel;
  const isSatilik = trNormalize(item.status).includes('sat');
  const editable = canModifyItem(item);
  const waPhone = cleanWaPhone(item.consultantPhone);
  const hasMap = (item.lat !== null && item.lat !== undefined && item.lng !== null && item.lng !== undefined) || (Array.isArray(item.parcelPolygon) && item.parcelPolygon.length > 0);
  const m2Display = formatListingM2Detail(item);

  content.innerHTML = `
    ${hasPhotos ? `
      <div class="detail-gallery">
        <img id="detail-main-img" src="${escapeHtml(photos[0])}" alt="${escapeHtml(item.title)}" onerror="this.onerror=null;this.src='/aysa_logo.png'">
      </div>
      ${photos.length > 1 ? `
        <div style="display: flex; gap: 8px; overflow-x: auto; padding: 6px 0;">
          ${photos.map((p, idx) => `
            <img src="${escapeHtml(p)}" style="width: 60px; height: 60px; border-radius: 8px; object-fit: cover; cursor: pointer; border: 2px solid ${idx === 0 ? 'var(--primary)' : '#2e3540'};" onclick="document.getElementById('detail-main-img').src='${escapeHtml(p)}'" onerror="this.onerror=null;this.src='/aysa_logo.png'">
          `).join('')}
        </div>
      ` : ''}
    ` : `
      <div class="detail-gallery" style="background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%); display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 190px; border-radius: 12px; border: 1px dashed #334155; padding: 20px; text-align: center;">
        <img src="/aysa_logo.png" style="height: 50px; object-fit: contain; opacity: 0.9; margin-bottom: 10px;">
        <div style="font-weight: 700; color: #fff; font-size: 1rem;">Henüz Fotoğraf Eklenmedi</div>
        ${editable ? `
          <button class="btn-primary" onclick="openEditListingModal('${escapeHtml(item.id)}')" style="font-size: 0.85rem; padding: 8px 16px; margin-top: 10px;">
            📷 Fotoğraf Ekle
          </button>
        ` : ''}
      </div>
    `}

    <div style="display: flex; justify-content: space-between; align-items: baseline; margin-top: 10px;">
      <h2 style="font-size: 1.65rem; font-weight: 800; color: #fff;">${formatTL(item.price)}</h2>
      <span class="badge-tag ${isSatilik ? 'satilik' : 'kiralik'}">${escapeHtml(item.status)} ${escapeHtml(item.type)}</span>
    </div>

    <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--text-main); line-height: 1.35;">${escapeHtml(item.title)}</h3>
    <div style="color: #94a3b8; font-size: 0.9rem;">
      📍 ${escapeHtml(item.city || 'Balıkesir')} / ${escapeHtml(item.district || 'Altıeylül')} • <strong>${escapeHtml(item.neighborhood || '')}</strong>
    </div>

    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; background: #111316; padding: 14px; border-radius: 12px; border: 1px solid #2e3540;">
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Alan</span><div style="font-weight: 700; color: #fff;">${escapeHtml(m2Display)}</div></div>
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Cinsi</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.type)}</div></div>
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Oda</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.rooms || '-')}</div></div>
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Ada / Parsel</span><div style="font-weight: 700; color: var(--primary-light);">${escapeHtml(item.ada || '-')} / ${escapeHtml(item.parsel || '-')}</div></div>
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Kat</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.floor || '-')}</div></div>
      <div><span style="font-size: 0.75rem; color: #94a3b8;">Ekleyen</span><div style="font-weight: 700; color: #fff;">${escapeHtml(item.createdByName || item.consultantName)}</div></div>
    </div>

    ${item.tkgmInfo && item.tkgmInfo.mahalleAd ? `
      <div class="tkgm-result-badge">
        📐 <strong>TKGM Doğrulandı:</strong> ${escapeHtml(item.tkgmInfo.ilAd)} / ${escapeHtml(item.tkgmInfo.ilceAd)} / ${escapeHtml(item.tkgmInfo.mahalleAd)}
        ${item.tkgmInfo.nitelik ? '• ' + escapeHtml(item.tkgmInfo.nitelik) : ''}
        ${item.tkgmInfo.alan ? '• Resmi Alan: ' + escapeHtml(item.tkgmInfo.alan) + ' m²' : ''}
        ${item.tkgmInfo.pafta ? '• Pafta: ' + escapeHtml(item.tkgmInfo.pafta) : ''}
      </div>
    ` : ''}

    ${hasMap ? `
      <div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
          <strong style="color: #fff; font-size: 0.88rem;">🗺️ Konum & Parsel Haritası</strong>
          ${item.lat && item.lng ? `<a href="https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}" target="_blank" style="color: var(--primary-light); font-size: 0.8rem; font-weight: 600; text-decoration: none;">🧭 Yol Tarifi Al (Google Maps) →</a>` : ''}
        </div>
        <div id="detail-map" class="aysa-map-box" style="height: 240px;"></div>
      </div>
    ` : ''}

    <div class="detail-actions-suite">
      <button class="btn-action-suite" style="background: #2563eb; color: #fff;" onclick="openListingQrModal('${escapeHtml(item.id)}')">
        📱 Müşteri QR Kodu
      </button>
      <button class="btn-action-suite btn-whatsapp-suite" onclick="shareListingWhatsApp('${escapeHtml(item.id)}')">
        💬 WhatsApp Paylaş
      </button>
      <button class="btn-action-suite btn-copy-suite" onclick="copyListingLink('${escapeHtml(item.id)}')">
        🔗 Müşteri Linki Kopyala
      </button>
      <button class="btn-action-suite btn-pdf-suite" onclick="printSingleListingPDF('${escapeHtml(item.id)}')">
        🖨️ PDF Yazdır
      </button>
      ${editable ? `
        <button class="btn-action-suite btn-edit-suite" onclick="openEditListingModal('${escapeHtml(item.id)}')">
          ✏️ İlanı Düzenle
        </button>
        <button class="btn-action-suite" style="background: rgba(239, 68, 68, 0.16); color: #fca5a5; border-color: rgba(239, 68, 68, 0.4);" onclick="deleteListing('${escapeHtml(item.id)}')">
          🗑️ İlanı Sil
        </button>
      ` : ''}
    </div>

    ${hasAdaParsel ? `
      <a href="https://parselsorgu.tkgm.gov.tr/" target="_blank" class="parsel-btn-tkgm" onclick="copyTkgmSummary('${escapeHtml(item.neighborhood || '')}', '${escapeHtml(item.ada || '')}', '${escapeHtml(item.parsel || '')}')">
        🔍 Resmi TKGM Sitesinde Aç (Ada: ${escapeHtml(item.ada)} / Parsel: ${escapeHtml(item.parsel)})
      </a>
    ` : ''}

    ${item.internalNotes ? `
      <div class="detail-notes-box">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
          <h5 style="color: var(--accent-gold); font-size: 0.85rem; font-weight: 700;">🔒 Ofis İçi Gizli Notlar</h5>
          <small style="color: #64748b; font-size: 0.72rem;">Müşteriye gönderilmez</small>
        </div>
        <p style="color: #cbd5e1; font-size: 0.88rem; margin: 0;">${escapeHtml(item.internalNotes)}</p>
      </div>
    ` : ''}

    <div style="background: #111316; border: 1px solid #2e3540; border-radius: 12px; padding: 14px; display: flex; align-items: center; justify-content: space-between;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="user-avatar-circle" style="width: 40px; height: 40px;">${escapeHtml((item.consultantName || 'AY').substring(0, 2).toUpperCase())}</div>
        <div>
          <span style="font-size: 0.72rem; color: #94a3b8; text-transform: uppercase;">Portföy Sorumlusu</span>
          <div style="color: #fff; font-weight: 700; font-size: 0.95rem;">${escapeHtml(item.consultantName)}</div>
          ${item.consultantPhone ? `<div style="color: var(--primary-light); font-size: 0.82rem;">${escapeHtml(item.consultantPhone)}</div>` : ''}
        </div>
      </div>
      <div style="display: flex; gap: 8px;">
        ${item.consultantPhone ? `<a href="tel:${escapeHtml(item.consultantPhone)}" class="icon-btn" title="Ara">📞</a>` : ''}
        ${waPhone ? `<a href="https://wa.me/${waPhone}" target="_blank" class="icon-btn" title="WhatsApp" style="color: #10b981;">💬</a>` : ''}
      </div>
    </div>
  `;

  openModal('modal-listing-detail');
  if (hasMap) {
    setTimeout(() => renderDetailMap('detail-map', item), 180);
  }
}

// --- CLIENT SHARING & QR ---
let activeClientQrInfo = null;

async function openListingQrModal(listingId) {
  try {
    const res = await apiFetch(`/api/listings/${encodeURIComponent(listingId)}/qr`);
    const data = await res.json();
    if (res.ok && data.success && data.qrData) {
      activeClientQrInfo = data;
      document.getElementById('listing-qr-image').src = data.qrData;
      document.getElementById('listing-qr-modal-title').innerText = `📲 ${data.title.substring(0, 26)}`;
      openModal('modal-listing-qr');
    }
  } catch {
    showToast('Hata', 'QR kod oluşturulamadı.', '⚠️');
  }
}

function getListingShareUrl(listingId) {
  const isCloud = window.location.origin && !window.location.origin.includes('localhost') && !window.location.origin.includes('127.0.0.1');
  const origin = isCloud ? window.location.origin : ((state.serverInfo && state.serverInfo.networkUrl) ? state.serverInfo.networkUrl : window.location.origin);
  return `${origin}/?listing=${encodeURIComponent(listingId)}&client=1`;
}

function copyClientLinkFromQR() {
  if (!activeClientQrInfo || !activeClientQrInfo.clientUrl) return;
  copyTextToClipboard(activeClientQrInfo.clientUrl);
}

function shareWhatsAppFromQR() {
  if (!activeClientQrInfo || !activeClientQrInfo.clientUrl) return;
  const msg =
    `🏢 *AYSA GAYRİMENKUL PORTFÖY SUNUMU*\n\n` +
    `📍 *${activeClientQrInfo.title}*\n` +
    `💰 *Fiyat:* ${formatTL(activeClientQrInfo.price)}\n` +
    `👤 *Danışman:* ${activeClientQrInfo.consultantName || ''} ${activeClientQrInfo.consultantPhone ? '(' + activeClientQrInfo.consultantPhone + ')' : ''}\n\n` +
    `🔗 *Detaylar ve Fotoğraflar:*\n${activeClientQrInfo.clientUrl}`;
  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
}

function shareListingWhatsApp(id) {
  const item = state.listings.find(l => l.id === id);
  if (!item) return;

  const shareUrl = getListingShareUrl(id);
  const specs = [];
  if (item.m2) specs.push(`${item.m2} m²`);
  if (item.rooms && item.rooms !== '-') specs.push(item.rooms);
  if (item.floor && item.floor !== '-') specs.push(item.floor);
  if (item.ada || item.parsel) specs.push(`Ada: ${item.ada || '-'}/Parsel: ${item.parsel || '-'}`);

  const msg =
    `🏢 *AYSA GAYRİMENKUL*\n` +
    `📍 *${item.city || 'Balıkesir'} / ${item.district || 'Altıeylül'} - ${item.neighborhood || ''}*\n\n` +
    `🌟 *${item.title}*\n` +
    `🏷️ *Durum:* ${item.status} ${item.type}\n` +
    `💰 *Fiyat:* ${formatTL(item.price)}\n` +
    `📐 *Özellikler:* ${specs.join(' • ')}\n\n` +
    `👤 *Danışman:* ${item.consultantName}\n` +
    `${item.consultantPhone ? '📞 *İletişim:* ' + item.consultantPhone + '\n\n' : '\n'}` +
    `🔗 *Fotoğraflar ve Detaylar:*\n${shareUrl}`;

  window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
}

function copyListingLink(id) {
  copyTextToClipboard(getListingShareUrl(id));
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const inp = document.createElement('input');
      inp.value = text;
      document.body.appendChild(inp);
      inp.select();
      document.execCommand('copy');
      document.body.removeChild(inp);
    }
    showToast('Link Kopyalandı', 'Müşteri sunum linki panoya kopyalandı.', '📋');
  } catch {
    prompt('Müşteri linkini kopyalayın:', text);
  }
}

// --- PDF PRINTING ---
function printSingleListingPDF(listingId) {
  const item = state.listings.find(l => l.id === listingId) || (state.lastOpenedListing && state.lastOpenedListing.id === listingId ? state.lastOpenedListing : null);
  if (!item) return;

  const printDiv = document.getElementById('print-container');
  const photos = item.photos && item.photos.length > 0 ? item.photos : ['/aysa_logo.png'];

  printDiv.innerHTML = `
    <div class="print-header">
      <div style="display: flex; align-items: center; gap: 15px;">
        <img src="/aysa_logo.png" alt="AYSA Logo">
        <div>
          <h1 style="font-size: 20pt; margin: 0; color: #1b75bb;">AYSA GAYRİMENKUL</h1>
          <p style="margin: 0; font-size: 9pt; color: #666;">Portföy & Gayrimenkul Danışmanlığı</p>
        </div>
      </div>
      <div class="print-header-info">
        <h2>PORTFÖY BROŞÜRÜ</h2>
        <p>Tarih: ${new Date().toLocaleDateString('tr-TR')}</p>
        <p>Portföy No: #${escapeHtml(item.sira || item.id)}</p>
      </div>
    </div>

    <div class="print-title">${escapeHtml(item.title)}</div>
    <div class="print-price">${formatTL(item.price)} <span style="font-size: 12pt; color: #666;">(${escapeHtml(item.status)})</span></div>

    <div class="print-photos-grid">
      <img src="${escapeHtml(photos[0])}" alt="Fotoğraf">
      ${photos[1] ? `<img src="${escapeHtml(photos[1])}" alt="İkinci Fotoğraf">` : ''}
    </div>

    <table class="print-specs-table">
      <tr>
        <td style="width: 25%;"><strong>Gayrimenkul Türü:</strong></td>
        <td style="width: 25%;">${escapeHtml(item.type)} (${escapeHtml(item.status)})</td>
        <td style="width: 25%;"><strong>Alan:</strong></td>
        <td style="width: 25%;">${escapeHtml(formatListingM2Detail(item))}</td>
      </tr>
      <tr>
        <td><strong>Oda Sayısı:</strong></td>
        <td>${escapeHtml(item.rooms || '-')}</td>
        <td><strong>Kat:</strong></td>
        <td>${escapeHtml(item.floor || '-')}</td>
      </tr>
      <tr>
        <td><strong>Konum:</strong></td>
        <td>${escapeHtml(item.city || 'Balıkesir')} / ${escapeHtml(item.district)} • ${escapeHtml(item.neighborhood || '-')}</td>
        <td><strong>Ada / Parsel:</strong></td>
        <td>${escapeHtml(item.ada || '-')}/${escapeHtml(item.parsel || '-')}</td>
      </tr>
    </table>

    <div class="print-footer-card">
      <div>
        <div style="font-weight: bold; color: #1b75bb; font-size: 12pt;">AYSA GAYRİMENKUL</div>
        <div style="color: #666; font-size: 9pt;">Balıkesir Merkez Ofis</div>
      </div>
      <div style="text-align: right;">
        <div style="font-weight: bold; font-size: 11pt;">Portföy Danışmanı: ${escapeHtml(item.consultantName)}</div>
        ${item.consultantPhone ? `<div style="color: #1b75bb; font-size: 10pt;">Tel: ${escapeHtml(item.consultantPhone)}</div>` : ''}
      </div>
    </div>
  `;

  setTimeout(() => window.print(), 150);
}

async function printAllPortfolioPDF() {
  let allListings = state.listings;
  try {
    const res = await apiFetch('/api/listings');
    if (res.ok) allListings = await res.json();
  } catch {}

  const printDiv = document.getElementById('print-container');
  const now = new Date().toLocaleDateString('tr-TR');

  printDiv.innerHTML = `
    <div class="print-header">
      <div style="display: flex; align-items: center; gap: 15px;">
        <img src="/aysa_logo.png" alt="AYSA Logo">
        <div>
          <h1 style="font-size: 20pt; margin: 0; color: #1b75bb;">AYSA GAYRİMENKUL</h1>
          <p style="margin: 0; font-size: 9pt; color: #666;">Güncel Portföy Listesi</p>
        </div>
      </div>
      <div class="print-header-info">
        <h2>OFİS PORTFÖY RAPORU</h2>
        <p>Rapor Alan: ${escapeHtml(state.currentUser ? state.currentUser.name : 'Yönetici')}</p>
        <p>Tarih: ${now}</p>
      </div>
    </div>

    <div style="margin-bottom: 15px; font-size: 10pt;">
      <strong>Toplam İlan:</strong> ${allListings.length} Adet |
      <strong>Toplam Portföy Değeri:</strong> ${formatTL(allListings.reduce((s, l) => s + (l.price || 0), 0))}
    </div>

    <table class="print-batch-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Cinsi</th>
          <th>Durum</th>
          <th>Mahalle</th>
          <th>Ada/Parsel</th>
          <th>m²</th>
          <th>Fiyat</th>
          <th>Danışman</th>
        </tr>
      </thead>
      <tbody>
        ${allListings.map((l, i) => `
          <tr>
            <td>${i + 1}</td>
            <td style="font-weight: bold;">${escapeHtml(l.type)} ${l.rooms && l.rooms !== '-' ? `(${escapeHtml(l.rooms)})` : ''}</td>
            <td>${escapeHtml(l.status)}</td>
            <td>${escapeHtml(l.neighborhood)}</td>
            <td>${escapeHtml(l.ada || '-')}/${escapeHtml(l.parsel || '-')}</td>
            <td>${escapeHtml(formatListingM2Short(l))}</td>
            <td style="font-weight: bold; color: #1b75bb;">${formatTL(l.price)}</td>
            <td>${escapeHtml(l.consultantName)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <div style="margin-top: 24px; font-size: 9pt; color: #666; border-top: 1px solid #ccc; padding-top: 10px;">
      AYSA Gayrimenkul Ofis İçi Portföy Listesi • ${now}
    </div>
  `;

  setTimeout(() => window.print(), 150);
}

// ===================================================
// SUPER ADMIN / DEVELOPER CONSOLE (dev-yigit)
// ===================================================
async function loadDevOverview() {
  if (!state.currentUser || !state.currentUser.isSuperAdmin) return;
  try {
    const res = await apiFetch('/api/dev/overview');
    const data = await res.json();
    if (!res.ok) return;

    const sys = data.system;
    const metricsEl = document.getElementById('dev-metrics-grid');
    if (metricsEl) {
      const mins = Math.floor(sys.uptimeSeconds / 60);
      metricsEl.innerHTML = `
        <div class="stat-card">
          <span class="stat-label">Depolama Motoru</span>
          <span class="stat-num" style="font-size: 1.05rem; color: #34d399;">${escapeHtml(sys.storageMode)}</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Aktif Cihaz / Oturum</span>
          <span class="stat-num" style="color: var(--primary-light);">${sys.counts.activeSessions} Cihaz</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Sunucu Çalışma / RAM</span>
          <span class="stat-num" style="font-size: 1.15rem;">${mins} dk • ${sys.memoryRssMB} MB</span>
        </div>
        <div class="stat-card">
          <span class="stat-label">Veritabanı Boyutu</span>
          <span class="stat-num" style="font-size: 1.15rem; color: var(--accent-gold);">${sys.dbSizeKB} KB (${sys.counts.listings} İlan)</span>
        </div>
      `;
    }

    const sesBody = document.getElementById('dev-sessions-tbody');
    if (sesBody) {
      if (!data.sessions || data.sessions.length === 0) {
        sesBody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #94a3b8;">Aktif oturum bulunmuyor.</td></tr>';
      } else {
        sesBody.innerHTML = data.sessions.map(s => `
          <tr>
            <td>
              <div style="font-weight: 700; color: #fff;">${escapeHtml(s.name)} ${s.isCurrent ? '<span style="color: #34d399; font-size: 0.72rem;">(Bu Cihaz)</span>' : ''}</div>
              <div style="font-size: 0.75rem; color: #94a3b8;">@${escapeHtml(s.username)} • ${escapeHtml(s.role || '')}</div>
            </td>
            <td style="color: #e2e8f0; font-size: 0.85rem;">${escapeHtml(s.device)}</td>
            <td><code style="background: #111316; padding: 2px 7px; border-radius: 5px; color: var(--primary-light);">${escapeHtml(s.ip)}</code></td>
            <td>
              <span class="status-pill ${s.isOnline ? 'active' : 'passive'}">${s.isOnline ? '🟢 Çevrimiçi' : `🟡 ${s.idleMinutes} dk önce`}</span>
              <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 4px;">${escapeHtml(s.lastAction || '')}</div>
            </td>
            <td>
              ${!s.isCurrent
                ? `<button class="btn-secondary-outline" style="border-color: rgba(239,68,68,0.45); color: #fca5a5; padding: 5px 10px; font-size: 0.76rem;" onclick="revokeSession('${escapeHtml(s.sid)}')">Oturumu Kapat</button>`
                : '<span style="font-size: 0.75rem; color: #64748b;">Aktif Geliştirici</span>'}
            </td>
          </tr>
        `).join('');
      }
    }

    // Populate Live Config form
    const cfg = data.systemConfig;
    if (cfg) {
      applySystemConfig(cfg);
      document.getElementById('dev-cfg-title').value = cfg.siteTitle || '';
      document.getElementById('dev-cfg-subtitle').value = cfg.siteSubtitle || '';
      document.getElementById('dev-cfg-color').value = cfg.primaryColor || '#1b75bb';
      document.getElementById('dev-cfg-banner').value = cfg.globalBannerText || '';
      document.getElementById('dev-cfg-maintenance').checked = !!cfg.maintenanceMode;
      document.getElementById('dev-cfg-watermark').checked = cfg.watermarkEnabled !== false;
      document.getElementById('dev-cfg-client-share').checked = cfg.clientShareEnabled !== false;
      document.getElementById('dev-cfg-clock').checked = !!cfg.showLiveClock;
      document.getElementById('dev-cfg-css').value = cfg.customCss || '';
      const hdrInp = document.getElementById('dev-cfg-header-html');
      if (hdrInp) hdrInp.value = cfg.customHeaderHtml || '';
    }

    // Gemini Key Status & Dev Requests Queue
    const gemPill = document.getElementById('dev-gemini-status-pill');
    if (gemPill) {
      if (data.hasGeminiKey) {
        gemPill.className = 'status-pill active';
        gemPill.innerText = data.geminiSource === 'env' ? '🟢 Gemini Bağlı (Render Env)' : '🟢 Gemini Bağlı (Panel)';
      } else {
        gemPill.className = 'status-pill passive';
        gemPill.innerText = '⚪ Gemini Key Bekleniyor';
      }
    }
    state.devRequests = data.devRequests || [];
    renderDevRequests(state.devRequests);

    // Audit Logs
    const auditBody = document.getElementById('dev-audit-tbody');
    if (auditBody) {
      if (!data.auditLogs || data.auditLogs.length === 0) {
        auditBody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #94a3b8;">Kayıt bulunmuyor.</td></tr>';
      } else {
        auditBody.innerHTML = data.auditLogs.map(log => `
          <tr>
            <td style="font-size: 0.78rem; color: #94a3b8; white-space: nowrap;">${new Date(log.time).toLocaleString('tr-TR')}</td>
            <td style="font-weight: 600; color: #fff;">${escapeHtml(log.userName)}</td>
            <td><span style="color: var(--primary-light); font-weight: 600;">${escapeHtml(log.action)}</span></td>
            <td style="font-size: 0.82rem; color: #cbd5e1;">${escapeHtml(log.detail || '-')}</td>
            <td style="font-size: 0.76rem; color: #94a3b8;">${escapeHtml(log.device)} • ${escapeHtml(log.ip)}</td>
          </tr>
        `).join('');
      }
    }
  } catch (err) {
    console.error('Dev overview error:', err);
  }
}

async function revokeSession(sid) {
  if (!confirm('Bu cihazın oturumunu anında kapatmak istiyor musunuz?')) return;
  try {
    const res = await apiFetch(`/api/dev/sessions/${encodeURIComponent(sid)}/revoke`, { method: 'POST' });
    if (res.ok) {
      showToast('Oturum Kapatıldı', 'Cihaz sistemden çıkarıldı.', '🚫');
      loadDevOverview();
    }
  } catch {}
}

async function revokeAllOtherSessions() {
  if (!confirm('Kendi oturumunuz hariç diğer TÜM cihazları sistemden çıkarmak istiyor musunuz?')) return;
  try {
    const res = await apiFetch('/api/dev/sessions/revoke-all', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      showToast('Tamamlandı', `${data.revokedCount} cihaz oturumu kapatıldı.`, '🚫');
      loadDevOverview();
    }
  } catch {}
}

async function saveDevConfig(e) {
  e.preventDefault();
  const payload = {
    siteTitle: document.getElementById('dev-cfg-title').value.trim(),
    siteSubtitle: document.getElementById('dev-cfg-subtitle').value.trim(),
    primaryColor: document.getElementById('dev-cfg-color').value,
    globalBannerText: document.getElementById('dev-cfg-banner').value.trim(),
    maintenanceMode: document.getElementById('dev-cfg-maintenance').checked,
    watermarkEnabled: document.getElementById('dev-cfg-watermark').checked,
    clientShareEnabled: document.getElementById('dev-cfg-client-share').checked,
    showLiveClock: document.getElementById('dev-cfg-clock').checked,
    customHeaderHtml: (document.getElementById('dev-cfg-header-html') ? document.getElementById('dev-cfg-header-html').value : ''),
    customCss: document.getElementById('dev-cfg-css').value
  };

  try {
    const res = await apiFetch('/api/dev/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      applySystemConfig(data.systemConfig);
      showToast('Canlı Ayarlar Uygulandı', 'Değişiklikler anında yayına alındı.', '⚡');
      loadDevOverview();
    } else {
      showToast('Hata', data.error || 'Ayarlar kaydedilemedi.', '⚠️');
    }
  } catch {}
}

async function resetDevVisualCustomizations() {
  if (!confirm('Özel CSS, özel üst bar HTML ve duyuru bannerı sıfırlansın mı?')) return;
  try {
    const res = await apiFetch('/api/dev/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customCss: '',
        customHeaderHtml: '',
        globalBannerText: '',
        primaryColor: '#1b75bb'
      })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      applySystemConfig(data.systemConfig);
      showToast('Sıfırlandı', 'Tema ve üst bar varsayılan düzene döndü.', '🧹');
      loadDevOverview();
    }
  } catch {}
}

async function loadDevRawSection() {
  const section = document.getElementById('dev-raw-section').value;
  try {
    const res = await apiFetch(`/api/dev/raw-db?section=${encodeURIComponent(section)}`);
    const payload = await res.json();
    if (res.ok) {
      document.getElementById('dev-raw-json').value = JSON.stringify(payload.data, null, 2);
    }
  } catch {}
}

async function saveDevRawSection() {
  const section = document.getElementById('dev-raw-section').value;
  const rawText = document.getElementById('dev-raw-json').value;
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    showToast('JSON Hatası', 'Geçersiz JSON formatı: ' + err.message, '⚠️');
    return;
  }

  if (!confirm(`"${section}" verisini doğrudan güncellemek istediğinize emin misiniz?`)) return;
  try {
    const res = await apiFetch('/api/dev/raw-db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section, data: parsed })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showToast('Veritabanı Güncellendi', `${section} bölümü canlı olarak kaydedildi.`, '🧬');
      await Promise.all([loadListings(), loadDemands(), loadMatches(), loadNotifications(), loadPublicConfig(), loadDevOverview()]);
    } else {
      showToast('Hata', data.error || 'Kaydedilemedi.', '⚠️');
    }
  } catch {}
}

async function clearDevAuditLogs() {
  if (!confirm('Tüm güvenlik ve işlem kayıtlarını temizlemek istiyor musunuz?')) return;
  try {
    const res = await apiFetch('/api/dev/audit', { method: 'DELETE' });
    if (res.ok) {
      showToast('Temizlendi', 'Audit kayıtları sıfırlandı.', '🗑️');
      loadDevOverview();
    }
  } catch {}
}

// --- LIVE AI ASSISTANT & DEV REQUESTS QUEUE ---
function toggleGeminiKeyBox() {
  const box = document.getElementById('dev-gemini-key-box');
  if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

async function saveGeminiKey() {
  const input = document.getElementById('dev-gemini-key-input');
  const apiKey = input ? input.value.trim() : '';
  try {
    const res = await apiFetch('/api/dev/gemini-key', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      if (input) input.value = '';
      document.getElementById('dev-gemini-key-box').style.display = 'none';
      showToast('Kaydedildi', apiKey ? 'Gemini API Key güvenli şekilde kaydedildi.' : 'Gemini API Key kaldırıldı.', '🔑');
      loadDevOverview();
    }
  } catch {}
}

function fillAiPrompt(text) {
  const el = document.getElementById('dev-ai-prompt');
  if (el) el.value = text;
}

async function runDevAiAssist() {
  const promptEl = document.getElementById('dev-ai-prompt');
  const respBox = document.getElementById('dev-ai-response-box');
  const btn = document.getElementById('btn-dev-ai-run');
  const prompt = promptEl ? promptEl.value.trim() : '';
  if (!prompt) {
    showToast('Uyarı', 'Lütfen yapmak istediğiniz değişikliği yazın.', '⚠️');
    return;
  }

  btn.disabled = true;
  btn.innerText = '⏳ AI Çalışıyor...';
  if (respBox) respBox.style.display = 'none';

  try {
    const res = await apiFetch('/api/dev/ai-assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt })
    });
    const data = await res.json();
    if (!res.ok) {
      if (respBox) {
        respBox.style.display = 'block';
        respBox.innerText = '⚠️ ' + (data.error || 'AI isteği başarısız oldu.');
      }
      return;
    }

    if (data.systemConfig) applySystemConfig(data.systemConfig);
    if (data.devRequests) {
      state.devRequests = data.devRequests;
      renderDevRequests(state.devRequests);
    }

    if (respBox) {
      respBox.style.display = 'block';
      const tags = (data.appliedChanges && data.appliedChanges.length > 0)
        ? `<div style="margin-top: 6px; font-size: 0.78rem; color: #38bdf8;">Uygulananlar: ${escapeHtml(data.appliedChanges.join(', '))}</div>`
        : '';
      respBox.innerHTML = `<strong>🤖 Asistan:</strong> ${escapeHtml(data.reply)}${tags}`;
    }

    await Promise.all([loadListings(), loadStats(), loadDevOverview()]);
    showToast('AI İşlemi Tamam', data.reply.slice(0, 70), '✨');
  } catch {
    showToast('Hata', 'AI isteği sırasında bağlantı hatası oluştu.', '⚠️');
  } finally {
    btn.disabled = false;
    btn.innerText = '✨ AI ile Anında Uygula / Analiz Et';
  }
}

async function addDevRequestManual() {
  const promptEl = document.getElementById('dev-ai-prompt');
  const text = promptEl ? promptEl.value.trim() : '';
  if (!text) {
    showToast('Uyarı', 'Kaydedilecek talebi yazın.', '⚠️');
    return;
  }
  try {
    const res = await apiFetch('/api/dev/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      promptEl.value = '';
      state.devRequests = data.devRequests;
      renderDevRequests(state.devRequests);
      showToast('Kuyruğa Eklendi', 'Geliştirme talebi kaydedildi.', '📝');
    }
  } catch {}
}

function renderDevRequests(list) {
  const container = document.getElementById('dev-requests-list');
  if (!container) return;
  if (!list || list.length === 0) {
    container.innerHTML = '<div style="color: #64748b; font-size: 0.84rem; padding: 8px 0;">Henüz bekleyen geliştirme veya müşteri talebi yok.</div>';
    return;
  }

  container.innerHTML = list.map(r => `
    <div class="dev-req-item ${r.status === 'done' ? 'done' : ''}">
      <div style="flex: 1; min-width: 220px;">
        <div style="color: #fff; font-weight: 600; font-size: 0.88rem; ${r.status === 'done' ? 'text-decoration: line-through;' : ''}">
          ${escapeHtml(r.text)}
        </div>
        <div style="font-size: 0.74rem; color: #94a3b8; margin-top: 2px;">
          ${new Date(r.createdAt).toLocaleString('tr-TR')} ${r.aiSummary ? '• ' + escapeHtml(r.aiSummary) : ''}
        </div>
      </div>
      <div style="display: flex; gap: 6px; align-items: center;">
        <span class="status-pill ${r.status === 'done' ? 'active' : 'passive'}">${r.status === 'done' ? 'Yapıldı' : 'Bekliyor'}</span>
        <button type="button" class="btn-secondary-outline" style="padding: 4px 8px; font-size: 0.74rem;" onclick="toggleDevRequestStatus('${escapeHtml(r.id)}', '${r.status === 'done' ? 'pending' : 'done'}')">
          ${r.status === 'done' ? '↩️ Aç' : '✓ Yapıldı'}
        </button>
        <button type="button" class="icon-btn" style="width: 28px; height: 28px; color: #ef4444;" onclick="deleteDevRequest('${escapeHtml(r.id)}')">🗑️</button>
      </div>
    </div>
  `).join('');
}

async function toggleDevRequestStatus(id, status) {
  try {
    const res = await apiFetch(`/api/dev/requests/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      state.devRequests = data.devRequests;
      renderDevRequests(state.devRequests);
    }
  } catch {}
}

async function deleteDevRequest(id) {
  try {
    const res = await apiFetch(`/api/dev/requests/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok && data.success) {
      state.devRequests = data.devRequests;
      renderDevRequests(state.devRequests);
    }
  } catch {}
}

function copyPendingDevRequests() {
  const pending = (state.devRequests || []).filter(r => r.status !== 'done');
  if (pending.length === 0) {
    showToast('Bilgi', 'Bekleyen talep bulunmuyor.', 'ℹ️');
    return;
  }
  const text = 'AYSA Gayrimenkul - Canlı Panelden Toplanan Geliştirme Talepleri:\n\n' +
    pending.map((r, i) => `${i + 1}. ${r.text}`).join('\n') +
    '\n\nLütfen bu maddeleri sırayla projeye uygula ve test et.';
  copyTextToClipboard(text);
}

// ===================================================
// NET/BRÜT M2, ÇOKLU ODA & İNTERAKTİF HARİTA + TKGM
// ===================================================
function formatListingM2Short(item) {
  if (!item) return '0 m²';
  if (item.m2Net > 0 && item.m2Brut > 0) {
    return `${item.m2Net} / ${item.m2Brut} m²`;
  }
  if (item.m2Net > 0) return `${item.m2Net} m² Net`;
  if (item.m2Brut > 0) return `${item.m2Brut} m² Brüt`;
  return `${item.m2 || 0} m²`;
}

function formatListingM2Detail(item) {
  if (!item) return '0 m²';
  if (item.m2Net > 0 && item.m2Brut > 0) {
    return `${item.m2Net} m² Net / ${item.m2Brut} m² Brüt`;
  }
  if (item.m2Net > 0) return `${item.m2Net} m² Net`;
  if (item.m2Brut > 0) return `${item.m2Brut} m² Brüt`;
  return `${item.m2 || 0} m²`;
}

function toggleRoomChip(prefix, roomValue, btn) {
  const container = document.getElementById(`${prefix}-rooms-chips`);
  if (!container) return;

  if (roomValue === '-') {
    container.querySelectorAll('.room-chip').forEach((el) => el.classList.remove('active'));
    if (btn) btn.classList.add('active');
    return;
  }

  const anyBtn = container.querySelector('.room-chip[data-room="-"]');
  if (anyBtn) anyBtn.classList.remove('active');

  if (btn) btn.classList.toggle('active');

  const activeSpecific = container.querySelectorAll('.room-chip.active:not([data-room="-"])');
  if (activeSpecific.length === 0 && anyBtn) {
    anyBtn.classList.add('active');
  }
}

function setRoomChips(prefix, roomsArr) {
  const container = document.getElementById(`${prefix}-rooms-chips`);
  if (!container) return;
  const normalizedSet = new Set((roomsArr || []).map((r) => trNormalize(r)));
  container.querySelectorAll('.room-chip').forEach((el) => el.classList.remove('active'));

  if (normalizedSet.size === 0) {
    const anyBtn = container.querySelector('.room-chip[data-room="-"]');
    if (anyBtn) anyBtn.classList.add('active');
    return;
  }

  let matchedAny = false;
  container.querySelectorAll('.room-chip').forEach((el) => {
    const val = el.getAttribute('data-room');
    if (val && val !== '-' && normalizedSet.has(trNormalize(val))) {
      el.classList.add('active');
      matchedAny = true;
    }
  });

  if (!matchedAny) {
    const anyBtn = container.querySelector('.room-chip[data-room="-"]');
    if (anyBtn) anyBtn.classList.add('active');
  }
}

function getSelectedRooms(prefix) {
  const container = document.getElementById(`${prefix}-rooms-chips`);
  if (!container) return [];
  const list = [];
  container.querySelectorAll('.room-chip.active').forEach((el) => {
    const val = el.getAttribute('data-room');
    if (val && val !== '-') list.push(val);
  });
  return list;
}

// --- LEAFLET MAP HELPERS ---
const BALIKESIR_CENTER = [39.6484, 27.8826];
let havuzMapInstance = null;
let lfMapInstance = null;
let lfMapMarker = null;
let lfMapPolygon = null;
const detailMapInstances = {};

function createAysaLeafletMap(containerId, centerLat, centerLng, zoom = 13) {
  if (typeof L === 'undefined') return null;
  const el = document.getElementById(containerId);
  if (!el) return null;

  const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  });
  const satelliteLayer = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 19,
      attribution: '© Esri Uydu'
    }
  );

  const map = L.map(el, {
    center: [centerLat, centerLng],
    zoom,
    layers: [streetLayer]
  });

  L.control.layers(
    { '🗺️ Sokak': streetLayer, '🛰️ Uydu': satelliteLayer },
    null,
    { position: 'topright' }
  ).addTo(map);

  return map;
}

function setHavuzViewMode(mode) {
  state.havuzViewMode = mode;
  const gridEl = document.getElementById('listings-grid');
  const mapWrap = document.getElementById('havuz-map-wrapper');
  const btnList = document.getElementById('view-mode-list');
  const btnMap = document.getElementById('view-mode-map');

  if (btnList) btnList.classList.toggle('active', mode === 'list');
  if (btnMap) btnMap.classList.toggle('active', mode === 'map');

  if (mode === 'map') {
    if (gridEl) gridEl.style.display = 'none';
    if (mapWrap) mapWrap.style.display = 'block';
    setTimeout(() => renderHavuzMap(), 80);
  } else {
    if (mapWrap) mapWrap.style.display = 'none';
    if (gridEl) gridEl.style.display = 'grid';
  }
}

function renderHavuzMap() {
  if (typeof L === 'undefined') {
    const hint = document.getElementById('havuz-map-hint');
    if (hint) hint.innerText = 'Harita kütüphanesi yüklenemedi (internet bağlantınızı kontrol edin).';
    return;
  }

  if (havuzMapInstance) {
    havuzMapInstance.remove();
    havuzMapInstance = null;
  }

  havuzMapInstance = createAysaLeafletMap('havuz-map', BALIKESIR_CENTER[0], BALIKESIR_CENTER[1], 12);
  if (!havuzMapInstance) return;

  const bounds = [];
  let locatedCount = 0;

  state.listings.forEach((item) => {
    const hasPoly = Array.isArray(item.parcelPolygon) && item.parcelPolygon.length > 0;
    const hasCoords = item.lat !== null && item.lat !== undefined && item.lng !== null && item.lng !== undefined;
    if (!hasPoly && !hasCoords) return;
    locatedCount++;

    const popupHtml = `
      <div style="min-width: 200px; font-family: Inter, sans-serif;">
        <div style="font-weight: 800; color: #38bdf8; font-size: 14px; margin-bottom: 3px;">${formatTL(item.price)}</div>
        <div style="font-weight: 700; color: #fff; font-size: 12px; margin-bottom: 4px;">${escapeHtml(item.title)}</div>
        <div style="color: #94a3b8; font-size: 11px; margin-bottom: 8px;">${escapeHtml(item.district || '')} • ${escapeHtml(item.neighborhood || '')} • ${escapeHtml(formatListingM2Short(item))}</div>
        <button type="button" onclick="openListingDetail('${escapeHtml(item.id)}')" style="width: 100%; background: #1b75bb; color: #fff; border: none; border-radius: 6px; padding: 6px 10px; font-weight: 700; cursor: pointer;">İlanı İncele →</button>
      </div>
    `;

    if (hasPoly) {
      const poly = L.polygon(item.parcelPolygon, {
        color: '#f59e0b',
        weight: 2,
        fillColor: '#f59e0b',
        fillOpacity: 0.25
      }).addTo(havuzMapInstance);
      poly.bindPopup(popupHtml);
      item.parcelPolygon.forEach((pt) => bounds.push(pt));
    }

    if (hasCoords) {
      const priceIcon = L.divIcon({
        className: 'aysa-pin-wrap',
        html: `<div class="aysa-price-pin">${formatTL(item.price)}</div>`,
        iconSize: null
      });
      const marker = L.marker([item.lat, item.lng], { icon: priceIcon }).addTo(havuzMapInstance);
      marker.bindPopup(popupHtml);
      bounds.push([item.lat, item.lng]);
    }
  });

  if (bounds.length > 0) {
    havuzMapInstance.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
  }

  const hintEl = document.getElementById('havuz-map-hint');
  if (hintEl) {
    hintEl.innerText = locatedCount > 0
      ? `📍 Toplam ${state.listings.length} ilandan ${locatedCount} tanesi haritada konumlandırıldı.`
      : 'Henüz harita konumu girilmiş ilan yok. İlan eklerken haritadan konum seçebilir veya TKGM Ada/Parsel ile eşleştirebilirsiniz.';
  }

  setTimeout(() => havuzMapInstance && havuzMapInstance.invalidateSize(), 150);
}

function initFormMapPicker() {
  if (typeof L === 'undefined') return;
  if (lfMapInstance) {
    lfMapInstance.remove();
    lfMapInstance = null;
    lfMapMarker = null;
    lfMapPolygon = null;
  }

  const hasCoords = state.lfLocation.lat !== null && state.lfLocation.lng !== null;
  const startLat = hasCoords ? state.lfLocation.lat : BALIKESIR_CENTER[0];
  const startLng = hasCoords ? state.lfLocation.lng : BALIKESIR_CENTER[1];
  const startZoom = hasCoords ? 16 : 12;

  lfMapInstance = createAysaLeafletMap('lf-map', startLat, startLng, startZoom);
  if (!lfMapInstance) return;

  lfMapInstance.on('click', (e) => {
    state.lfLocation.lat = Number(e.latlng.lat.toFixed(6));
    state.lfLocation.lng = Number(e.latlng.lng.toFixed(6));
    document.getElementById('lf-coords-input').value = `${state.lfLocation.lat}, ${state.lfLocation.lng}`;
    updateFormMapVisual();
  });

  updateFormMapVisual();
  setTimeout(() => lfMapInstance && lfMapInstance.invalidateSize(), 180);
}

function updateFormMapVisual() {
  const statusEl = document.getElementById('lf-location-status');
  const hasCoords = state.lfLocation.lat !== null && state.lfLocation.lng !== null;
  const hasPoly = Array.isArray(state.lfLocation.parcelPolygon) && state.lfLocation.parcelPolygon.length > 0;

  if (statusEl) {
    statusEl.innerText = hasCoords
      ? `📍 Seçili Konum: ${state.lfLocation.lat}, ${state.lfLocation.lng}${hasPoly ? ' (TKGM parsel sınırı çizildi)' : ''}`
      : 'Haritaya dokunarak konum işaretleyebilir veya Ada/Parsel girip TKGM\'den çekebilirsiniz.';
  }

  if (!lfMapInstance || typeof L === 'undefined') return;

  if (lfMapMarker) {
    lfMapInstance.removeLayer(lfMapMarker);
    lfMapMarker = null;
  }
  if (lfMapPolygon) {
    lfMapInstance.removeLayer(lfMapPolygon);
    lfMapPolygon = null;
  }

  if (hasPoly) {
    lfMapPolygon = L.polygon(state.lfLocation.parcelPolygon, {
      color: '#f59e0b',
      weight: 3,
      fillColor: '#f59e0b',
      fillOpacity: 0.25
    }).addTo(lfMapInstance);
  }

  if (hasCoords) {
    lfMapMarker = L.marker([state.lfLocation.lat, state.lfLocation.lng]).addTo(lfMapInstance);
    if (hasPoly && lfMapPolygon) {
      lfMapInstance.fitBounds(lfMapPolygon.getBounds(), { padding: [25, 25], maxZoom: 17 });
    } else {
      lfMapInstance.setView([state.lfLocation.lat, state.lfLocation.lng], 16);
    }
  }
}

function useMyLocationForListing() {
  if (!navigator.geolocation) {
    showToast('Uyarı', 'Cihazınız konum servisini desteklemiyor.', '⚠️');
    return;
  }
  showToast('Konum Alınıyor', 'GPS konumu bekleniyor...', '📍');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.lfLocation.lat = Number(pos.coords.latitude.toFixed(6));
      state.lfLocation.lng = Number(pos.coords.longitude.toFixed(6));
      document.getElementById('lf-coords-input').value = `${state.lfLocation.lat}, ${state.lfLocation.lng}`;
      updateFormMapVisual();
      showToast('Konum Alındı', 'Mevcut konumunuz haritaya işaretlendi.', '📍');
    },
    () => {
      showToast('Konum İzni', 'Konum izni verilmedi veya GPS alınamadı.', '⚠️');
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

function applyManualCoords() {
  const raw = (document.getElementById('lf-coords-input').value || '').trim();
  if (!raw) return;

  const match = raw.match(/(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/);
  if (!match) {
    showToast('Geçersiz Format', 'Örnek: 39.65909, 27.95108 veya Google Maps linki yapıştırın.', '⚠️');
    return;
  }

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    showToast('Geçersiz Koordinat', 'Enlem/boylam değerleri geçerli değil.', '⚠️');
    return;
  }

  state.lfLocation.lat = Number(lat.toFixed(6));
  state.lfLocation.lng = Number(lng.toFixed(6));
  document.getElementById('lf-coords-input').value = `${state.lfLocation.lat}, ${state.lfLocation.lng}`;
  updateFormMapVisual();
}

function clearListingLocation() {
  state.lfLocation = { lat: null, lng: null, parcelPolygon: null, tkgmInfo: null };
  document.getElementById('lf-coords-input').value = '';
  const tkgmBox = document.getElementById('lf-tkgm-result');
  if (tkgmBox) tkgmBox.style.display = 'none';
  updateFormMapVisual();
}

async function loadTkgmMahalleDatalist() {
  const district = (document.getElementById('lf-district') ? document.getElementById('lf-district').value : 'Altıeylül').trim();
  const dl = document.getElementById('tkgm-mahalle-datalist');
  if (!dl) return;
  try {
    const res = await apiFetch('/api/tkgm/mahalleler?city=Balıkesir&district=' + encodeURIComponent(district || 'Altıeylül'));
    const data = await res.json();
    if (res.ok && Array.isArray(data.mahalleler)) {
      dl.innerHTML = data.mahalleler.map((m) => `<option value="${escapeHtml(m.text)}">`).join('');
    }
  } catch {}
}

function autoLookupTkgmIfReady() {
  const ada = (document.getElementById('lf-ada').value || '').trim();
  const parsel = (document.getElementById('lf-parsel').value || '').trim();
  if (ada && parsel && state.lfLocation.lat === null) {
    lookupTkgmInForm(true);
  }
}

async function lookupTkgmInForm(silent = false) {
  const district = (document.getElementById('lf-district').value || 'Altıeylül').trim();
  const neighborhood = (document.getElementById('lf-neighborhood').value || '').trim();
  const ada = (document.getElementById('lf-ada').value || '').trim();
  const parsel = (document.getElementById('lf-parsel').value || '').trim();
  const btn = document.getElementById('btn-tkgm-lookup');
  const resultBox = document.getElementById('lf-tkgm-result');

  if (!ada || !parsel) {
    if (!silent) {
      showToast('Eksik Bilgi', 'TKGM eşleştirmesi için Ada No ve Parsel No giriniz.', '⚠️');
    }
    return;
  }

  const origText = btn.innerText;
  btn.disabled = true;
  btn.innerText = '⏳ TKGM Sorgulanıyor...';
  if (resultBox && !silent) resultBox.style.display = 'none';

  try {
    const params = new URLSearchParams({
      city: 'Balıkesir',
      district,
      neighborhood,
      ada,
      parsel
    });
    const res = await apiFetch('/api/tkgm/parsel?' + params.toString());
    const data = await res.json();
    if (!res.ok || !data.success) {
      if (!silent) {
        showToast('TKGM Eşleşmedi', data.error || 'Parsel bulunamadı.', '⚠️');
      }
      return;
    }

    state.lfLocation.lat = data.lat;
    state.lfLocation.lng = data.lng;
    state.lfLocation.parcelPolygon = data.parcelPolygon;
    state.lfLocation.tkgmInfo = data.tkgmInfo;
    document.getElementById('lf-coords-input').value = `${data.lat}, ${data.lng}`;

    // Auto-fill District & Neighborhood from official TKGM record if empty or auto-matched
    if (data.tkgmInfo) {
      if (data.tkgmInfo.ilceAd && (data.autoMatched || !district)) {
        document.getElementById('lf-district').value = data.tkgmInfo.ilceAd;
      }
      if (data.tkgmInfo.mahalleAd && (data.autoMatched || !neighborhood)) {
        document.getElementById('lf-neighborhood').value = data.tkgmInfo.mahalleAd;
      }
    }

    // Auto-fill m2 for Arsa/Tarla when empty
    const type = document.getElementById('lf-type').value;
    if ((type === 'Arsa' || type === 'Tarla') && data.tkgmInfo && data.tkgmInfo.alanNum > 0) {
      const m2Input = document.getElementById('lf-m2');
      if (m2Input && !m2Input.value) {
        m2Input.value = data.tkgmInfo.alanNum;
      }
    }

    if (resultBox && data.tkgmInfo) {
      resultBox.style.display = 'block';
      resultBox.innerHTML = `✅ <strong>TKGM Eşleşti:</strong> ${escapeHtml(data.tkgmInfo.ilAd)} / ${escapeHtml(data.tkgmInfo.ilceAd)} / ${escapeHtml(data.tkgmInfo.mahalleAd)} • ${escapeHtml(data.tkgmInfo.nitelik || '')} • ${escapeHtml(data.tkgmInfo.alan || '')} m²`;
    }

    updateFormMapVisual();
    showToast('TKGM Eşleşti', `${data.tkgmInfo ? data.tkgmInfo.mahalleAd : ''} parsel haritaya çizildi.`, '📐');
  } catch {
    if (!silent) {
      showToast('Bağlantı Hatası', 'TKGM sorgusu sırasında hata oluştu.', '⚠️');
    }
  } finally {
    btn.disabled = false;
    btn.innerText = origText;
  }
}

function renderDetailMap(containerId, item) {
  if (typeof L === 'undefined') return;
  if (detailMapInstances[containerId]) {
    detailMapInstances[containerId].remove();
    delete detailMapInstances[containerId];
  }

  const hasCoords = item.lat !== null && item.lat !== undefined && item.lng !== null && item.lng !== undefined;
  const hasPoly = Array.isArray(item.parcelPolygon) && item.parcelPolygon.length > 0;
  if (!hasCoords && !hasPoly) return;

  const startLat = hasCoords ? item.lat : item.parcelPolygon[0][0];
  const startLng = hasCoords ? item.lng : item.parcelPolygon[0][1];
  const map = createAysaLeafletMap(containerId, startLat, startLng, 16);
  if (!map) return;

  detailMapInstances[containerId] = map;

  if (hasPoly) {
    const poly = L.polygon(item.parcelPolygon, {
      color: '#f59e0b',
      weight: 3,
      fillColor: '#f59e0b',
      fillOpacity: 0.25
    }).addTo(map);
    map.fitBounds(poly.getBounds(), { padding: [24, 24], maxZoom: 17 });
  }
  if (hasCoords) {
    L.marker([item.lat, item.lng]).addTo(map).bindPopup(`<strong>${escapeHtml(item.title)}</strong>`);
  }
  setTimeout(() => map.invalidateSize(), 180);
}

function copyTkgmSummary(neighborhood, ada, parsel) {
  const txt = `${neighborhood ? neighborhood + ' - ' : ''}Ada: ${ada} / Parsel: ${parsel}`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt);
      showToast('Bilgi Kopyalandı', `${txt} panoya kopyalandı.`, '📐');
    }
  } catch {}
}
