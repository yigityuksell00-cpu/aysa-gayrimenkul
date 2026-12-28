const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

// Run tests in isolated temp DATA_DIR so production data/database.json stays completely clean
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aysa-test-'));
process.env.DATA_DIR = tempDir;
process.env.SESSION_SECRET = 'test-secret-key-aysa';

const { app, initStorage, extractTkgmFeatureData, normalizeTkgmPlace } = require('./server');

function request(baseUrl, method, urlPath, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl + urlPath);
    const headers = {};
    let payload = null;
    if (body !== null) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text: data, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  await initStorage();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  let passed = 0;
  function check(name, cond) {
    assert(cond, `FAILED: ${name}`);
    passed++;
    console.log(`  ✓ ${name}`);
  }

  try {
    console.log('Running AYSA Gayrimenkul Test Suite...\n');

    // 1. Health & Unauthenticated Protection
    const pingRes = await request(baseUrl, 'GET', '/ping');
    check('Lightweight /ping keep-alive endpoint returns 200 ok', pingRes.status === 200 && pingRes.text === 'ok');

    const health = await request(baseUrl, 'GET', '/api/health');
    check('Health endpoint returns 200', health.status === 200 && health.json.ok === true);

    for (const ep of ['/api/listings', '/api/demands', '/api/users', '/api/stats', '/api/notifications', '/api/admin/backup-status']) {
      const r = await request(baseUrl, 'GET', ep);
      check(`Unauthenticated GET ${ep} blocked with 401`, r.status === 401);
    }

    // 2. Login tests for muratozcan (1919) and 1..8 (12345)
    const badLogin = await request(baseUrl, 'POST', '/api/auth/login', { username: 'muratozcan', password: 'wrong' });
    check('Wrong password rejected with 401', badLogin.status === 401);

    const adminLogin = await request(baseUrl, 'POST', '/api/auth/login', { username: 'muratozcan', password: '1919' });
    check('muratozcan logs in with 1919 as admin', adminLogin.status === 200 && adminLogin.json.user.isAdmin === true);
    const adminToken = adminLogin.json.token;

    const userTokens = {};
    for (let i = 1; i <= 8; i++) {
      const uLogin = await request(baseUrl, 'POST', '/api/auth/login', { username: String(i), password: '12345' });
      check(`User ${i} logs in with 12345 (non-admin)`, uLogin.status === 200 && uLogin.json.user.isAdmin === false);
      userTokens[i] = uLogin.json.token;
    }

    // 3. Admin creates & edits custom user (e.g. Yiğit Yüksel)
    const nonAdminCreateUser = await request(baseUrl, 'POST', '/api/users', { name: 'Hacker', username: 'h1', password: '123' }, userTokens[1]);
    check('Non-admin cannot create users (403)', nonAdminCreateUser.status === 403);

    const createYigit = await request(
      baseUrl,
      'POST',
      '/api/users',
      { name: 'Yiğit Yüksel', username: 'yigityuksel', password: 'yy2026', phone: '0530 111 22 33', role: 'Gayrimenkul Danışmanı' },
      adminToken
    );
    check('Admin creates Yiğit Yüksel with custom username & password', createYigit.status === 201 && createYigit.json.username === 'yigityuksel');
    const yigitId = createYigit.json.id;

    const yigitLogin = await request(baseUrl, 'POST', '/api/auth/login', { username: 'yigityuksel', password: 'yy2026' });
    check('Yiğit Yüksel logs in with assigned credentials', yigitLogin.status === 200 && yigitLogin.json.user.name === 'Yiğit Yüksel');
    const yigitToken = yigitLogin.json.token;

    // Deactivate & reactivate & password change
    const deactivateYigit = await request(baseUrl, 'PUT', `/api/users/${yigitId}`, { active: false }, adminToken);
    check('Admin deactivates Yiğit Yüksel', deactivateYigit.status === 200 && deactivateYigit.json.active === false);

    const yigitBlocked = await request(baseUrl, 'GET', '/api/auth/me', null, yigitToken);
    check('Deactivated user token is rejected immediately (401)', yigitBlocked.status === 401);

    const reactivateYigit = await request(baseUrl, 'PUT', `/api/users/${yigitId}`, { active: true, password: 'newpass77' }, adminToken);
    check('Admin reactivates Yiğit Yüksel and resets password', reactivateYigit.status === 200);

    const yigitRelogin = await request(baseUrl, 'POST', '/api/auth/login', { username: 'yigityuksel', password: 'newpass77' });
    check('Yiğit Yüksel logs in with new password', yigitRelogin.status === 200);

    // 4. Listings CRUD, creator attribution, permissions, and filters
    const onePxPngB64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const createListing1 = await request(
      baseUrl,
      'POST',
      '/api/listings',
      {
        title: 'Köseler Yatırımlık Arsa',
        type: 'Arsa',
        status: 'Satılık',
        price: 3000000,
        m2: 650,
        district: 'Altıeylül',
        neighborhood: 'Köseler Mh.',
        ada: '113',
        parsel: '5',
        internalNotes: 'GİZLİ TABAN FİYAT: 2.7M',
        photos: [onePxPngB64]
      },
      userTokens[1]
    );
    check('Consultant 1 creates listing with base64 photo', createListing1.status === 201 && createListing1.json.createdByName === 'Danışman 1');
    check('Uploaded photo saved to /uploads/', createListing1.json.photos[0].startsWith('/uploads/aysa_'));
    const uploadedPhotoRes = await request(baseUrl, 'GET', createListing1.json.photos[0]);
    check('Uploaded photo is served via GET /uploads/:filename', uploadedPhotoRes.status === 200);
    const lst1Id = createListing1.json.id;

    // Permission check: Consultant 2 cannot edit/delete Consultant 1's listing
    const u2Edit = await request(baseUrl, 'PUT', `/api/listings/${lst1Id}`, { price: 1 }, userTokens[2]);
    check('Consultant 2 blocked from editing Consultant 1 listing (403)', u2Edit.status === 403);

    const u2Del = await request(baseUrl, 'DELETE', `/api/listings/${lst1Id}`, null, userTokens[2]);
    check('Consultant 2 blocked from deleting Consultant 1 listing (403)', u2Del.status === 403);

    // Owner (Consultant 1) can edit their own listing
    const u1Edit = await request(baseUrl, 'PUT', `/api/listings/${lst1Id}`, { price: 3100000 }, userTokens[1]);
    check('Consultant 1 can edit own listing', u1Edit.status === 200 && u1Edit.json.price === 3100000);

    // Public client presentation endpoint hides internalNotes
    const publicView = await request(baseUrl, 'GET', `/api/public/listing/${lst1Id}`);
    check(
      'Public client endpoint returns listing without internalNotes',
      publicView.status === 200 &&
        publicView.json.title === 'Köseler Yatırımlık Arsa' &&
        publicView.json.internalNotes === undefined &&
        publicView.json.createdByUsername === undefined
    );

    // Search & Turkish normalization & consultantId filter
    const searchRes = await request(baseUrl, 'GET', '/api/listings?search=koseler', null, userTokens[2]);
    check('Turkish normalized search finds Köseler via koseler', searchRes.status === 200 && searchRes.json.length === 1);

    const consFilterHit = await request(baseUrl, 'GET', `/api/listings?consultantId=${encodeURIComponent(createListing1.json.consultantId)}`, null, adminToken);
    const consFilterMiss = await request(baseUrl, 'GET', '/api/listings?consultantId=u-d2', null, adminToken);
    check('consultantId filter works accurately', consFilterHit.json.length === 1 && consFilterMiss.json.length === 0);

    // Admin can edit any listing
    const adminEdit = await request(baseUrl, 'PUT', `/api/listings/${lst1Id}`, { price: 3200000 }, adminToken);
    check('Admin muratozcan can edit any listing', adminEdit.status === 200 && adminEdit.json.price === 3200000);

    // 5. Demands & Smart Matching
    const demandRes = await request(
      baseUrl,
      'POST',
      '/api/demands',
      {
        clientName: 'Ahmet Bey',
        clientPhone: '0532 555 44 33',
        type: 'Arsa',
        status: 'Satılık',
        district: 'Altıeylül',
        budgetMin: 2000000,
        budgetMax: 4000000,
        notes: 'Yatırımlık arsa'
      },
      userTokens[3]
    );
    check('Consultant 3 creates demand', demandRes.status === 201 && demandRes.json.createdByName === 'Danışman 3');
    const dmdId = demandRes.json.id;

    const matchesRes = await request(baseUrl, 'GET', '/api/matches', null, userTokens[3]);
    check('Smart matching links Ahmet Bey demand to Köseler Arsa', matchesRes.status === 200 && matchesRes.json.length === 1 && matchesRes.json[0].matchedCount === 1);

    const editDemandRes = await request(baseUrl, 'PUT', `/api/demands/${dmdId}`, { budgetMax: 4500000 }, userTokens[3]);
    check('Owner can edit demand', editDemandRes.status === 200 && editDemandRes.json.budgetMax === 4500000);

    // 6. Notifications & Backup Download/Restore
    const nonAdminNotif = await request(baseUrl, 'POST', '/api/notifications', { title: 'Test', message: 'Hi' }, userTokens[1]);
    check('Non-admin cannot send broadcast notification (403)', nonAdminNotif.status === 403);

    const adminNotif = await request(baseUrl, 'POST', '/api/notifications', { title: 'Toplantı', message: 'Saat 15:00' }, adminToken);
    check('Admin sends broadcast notification', adminNotif.status === 201);

    const backupManual = await request(baseUrl, 'POST', '/api/admin/backup-now', {}, adminToken);
    check('Admin creates manual backup snapshot', backupManual.status === 200 && backupManual.json.success === true);

    const backupStatus = await request(baseUrl, 'GET', '/api/admin/backup-status', null, adminToken);
    check('Admin backup-status reports storage capabilities', backupStatus.status === 200 && typeof backupStatus.json.hasPostgres === 'boolean');

    const backupDownload = await request(baseUrl, 'GET', '/api/admin/backup-download', null, adminToken);
    check('Admin downloads full portable backup JSON including uploads', backupDownload.status === 200 && backupDownload.json.database.listings.length === 1 && Object.keys(backupDownload.json.uploads).length >= 1);

    // Admin deletes listing & restores from backup
    await request(baseUrl, 'DELETE', `/api/listings/${lst1Id}`, null, adminToken);
    const afterDel = await request(baseUrl, 'GET', '/api/listings', null, adminToken);
    check('Listing deleted by admin', afterDel.json.length === 0);

    const restoreRes = await request(baseUrl, 'POST', '/api/admin/backup-restore', backupDownload.json, adminToken);
    check('Backup restore succeeds', restoreRes.status === 200 && restoreRes.json.listingsCount === 1);

    const afterRestore = await request(baseUrl, 'GET', '/api/listings', null, adminToken);
    check('Restored listing is back in database', afterRestore.json.length === 1 && afterRestore.json[0].id === lst1Id);

    // 7. Super Admin / Developer Console tests (dev-yigit / 1010)
    const devLogin = await request(baseUrl, 'POST', '/api/auth/login', { username: 'dev-yigit', password: '1010' });
    check('dev-yigit logs in with 1010 as Super Admin', devLogin.status === 200 && devLogin.json.user.isSuperAdmin === true);
    const devToken = devLogin.json.token;

    const muratBlockedFromDev = await request(baseUrl, 'GET', '/api/dev/overview', null, adminToken);
    check('muratozcan blocked from Developer Console (403)', muratBlockedFromDev.status === 403);

    const muratUsersList = await request(baseUrl, 'GET', '/api/users', null, adminToken);
    check('dev-yigit is hidden from regular admin user management list', !muratUsersList.json.some(u => u.username === 'dev-yigit'));

    const muratEditDev = await request(baseUrl, 'PUT', '/api/users/u-dev-yigit', { active: false }, adminToken);
    check('muratozcan cannot deactivate dev-yigit (403)', muratEditDev.status === 403);

    const devOverview = await request(baseUrl, 'GET', '/api/dev/overview', null, devToken);
    check('dev-yigit gets overview with active sessions and audit logs', devOverview.status === 200 && devOverview.json.sessions.length >= 2 && devOverview.json.auditLogs.length >= 1);

    // Revoke Consultant 1's session
    const c1Session = devOverview.json.sessions.find(s => s.username === '1');
    check('Consultant 1 session appears in device monitor', !!c1Session && !!c1Session.device);

    const revokeRes = await request(baseUrl, 'POST', `/api/dev/sessions/${c1Session.sid}/revoke`, {}, devToken);
    check('dev-yigit revokes Consultant 1 session', revokeRes.status === 200);

    const c1AfterKick = await request(baseUrl, 'GET', '/api/listings', null, userTokens[1]);
    check('Kicked session is immediately rejected (401)', c1AfterKick.status === 401);

    // Live config & Maintenance mode
    const cfgOn = await request(baseUrl, 'PUT', '/api/dev/config', { maintenanceMode: true, showLiveClock: true, siteTitle: 'AYSA TEST', customCss: 'body { opacity: 1; }' }, devToken);
    check('dev-yigit activates maintenance mode, live clock and custom CSS live', cfgOn.status === 200 && cfgOn.json.systemConfig.maintenanceMode === true && cfgOn.json.systemConfig.showLiveClock === true);

    const muratDuringMaint = await request(baseUrl, 'GET', '/api/listings', null, adminToken);
    check('muratozcan blocked during maintenance mode (503)', muratDuringMaint.status === 503);

    const devDuringMaint = await request(baseUrl, 'GET', '/api/listings', null, devToken);
    check('dev-yigit still has full access during maintenance mode', devDuringMaint.status === 200);

    await request(baseUrl, 'PUT', '/api/dev/config', { maintenanceMode: false, showLiveClock: false, siteTitle: 'AYSA GAYRİMENKUL', customCss: '' }, devToken);
    const pubCfg = await request(baseUrl, 'GET', '/api/config/public');
    check('Public config reflects restored live settings', pubCfg.status === 200 && pubCfg.json.maintenanceMode === false && pubCfg.json.showLiveClock === false && pubCfg.json.siteTitle === 'AYSA GAYRİMENKUL');

    // Live Raw DB editor
    const rawNotifs = await request(baseUrl, 'PUT', '/api/dev/raw-db', { section: 'notifications', data: [{ id: 'n-dev', sender: 'dev-yigit', title: 'Live Edit', message: 'OK', createdAt: new Date().toISOString() }] }, devToken);
    check('dev-yigit edits raw database section live', rawNotifs.status === 200);

    // Dev AI Assistant & Requests Queue
    const muratAiBlocked = await request(baseUrl, 'POST', '/api/dev/ai-assist', { prompt: 'test' }, adminToken);
    check('muratozcan blocked from dev AI assistant (403)', muratAiBlocked.status === 403);

    const aiFallback = await request(baseUrl, 'POST', '/api/dev/ai-assist', { prompt: 'Harita özelliği eklensin' }, devToken);
    check('AI assistant queues request gracefully when no Gemini key is set', aiFallback.status === 200 && aiFallback.json.mode === 'queued_no_key' && aiFallback.json.devRequests.length === 1);

    const reqId = aiFallback.json.devRequests[0].id;
    const reqDone = await request(baseUrl, 'PUT', `/api/dev/requests/${reqId}`, { status: 'done' }, devToken);
    check('dev-yigit marks dev request as done', reqDone.status === 200 && reqDone.json.devRequests[0].status === 'done');

    const saveGemKey = await request(baseUrl, 'PUT', '/api/dev/gemini-key', { apiKey: 'AIza-dummy-test-key' }, devToken);
    check('dev-yigit saves Gemini API key securely', saveGemKey.status === 200 && saveGemKey.json.hasGeminiKey === true);

    const ovWithKey = await request(baseUrl, 'GET', '/api/dev/overview', null, devToken);
    check('Overview confirms Gemini key exists without exposing raw secret', ovWithKey.json.hasGeminiKey === true && !JSON.stringify(ovWithKey.json).includes('AIza-dummy-test-key'));

    await request(baseUrl, 'PUT', '/api/dev/gemini-key', { apiKey: '' }, devToken);
    await request(baseUrl, 'DELETE', `/api/dev/requests/${reqId}`, null, devToken);

    // 8. Customer Feedback Features: Net/Brut m2, Multi-Room Matching, Coordinates & TKGM
    const konut21 = await request(
      baseUrl,
      'POST',
      '/api/listings',
      {
        title: 'GOP 2+1 Daire',
        type: 'Konut',
        status: 'Satılık',
        price: 3800000,
        m2Net: 85,
        m2Brut: 105,
        roomsList: ['2+1'],
        district: 'Altıeylül',
        neighborhood: 'GOP Mh.',
        lat: 39.6484,
        lng: 27.8826,
        parcelPolygon: [[39.648, 27.882], [39.649, 27.882], [39.649, 27.883], [39.648, 27.883]]
      },
      userTokens[2]
    );
    check(
      'Konut listing stores m2Net, m2Brut, roomsList, lat/lng and parcelPolygon',
      konut21.status === 201 &&
        konut21.json.m2Net === 85 &&
        konut21.json.m2Brut === 105 &&
        konut21.json.m2 === 105 &&
        konut21.json.lat === 39.6484 &&
        konut21.json.parcelPolygon.length === 4
    );

    const konut11 = await request(
      baseUrl,
      'POST',
      '/api/listings',
      {
        title: 'GOP 1+1 Daire',
        type: 'Konut',
        status: 'Satılık',
        price: 2500000,
        m2Net: 45,
        m2Brut: 55,
        roomsList: ['1+1'],
        district: 'Altıeylül',
        neighborhood: 'GOP Mh.'
      },
      userTokens[2]
    );
    check('1+1 Konut listing created', konut11.status === 201);

    const multiRoomDemand = await request(
      baseUrl,
      'POST',
      '/api/demands',
      {
        clientName: 'Ayşe Hanım',
        type: 'Konut',
        status: 'Satılık',
        district: 'Altıeylül',
        roomsList: ['2+1', '3+1'],
        budgetMin: 0,
        budgetMax: 4500000
      },
      userTokens[2]
    );
    check(
      'Multi-room demand created without min budget',
      multiRoomDemand.status === 201 &&
        multiRoomDemand.json.roomsList.length === 2 &&
        multiRoomDemand.json.budgetMin === 0
    );

    const multiMatches = await request(baseUrl, 'GET', '/api/matches', null, userTokens[2]);
    const ayseMatch = multiMatches.json.find((m) => m.demandId === multiRoomDemand.json.id);
    check(
      'Multi-room demand matches 2+1 listing and excludes 1+1 listing',
      !!ayseMatch && ayseMatch.matchedCount === 1 && ayseMatch.matchedListings[0].id === konut21.json.id
    );

    const pubKonut = await request(baseUrl, 'GET', `/api/public/listing/${konut21.json.id}`);
    check(
      'Public client view exposes m2Net, m2Brut and map coordinates safely',
      pubKonut.status === 200 && pubKonut.json.m2Net === 85 && pubKonut.json.m2Brut === 105 && pubKonut.json.lat === 39.6484
    );

    check(
      'TKGM place normalizer maps Köseler Mh. and GOP Mh.',
      normalizeTkgmPlace('Köseler Mh.') === 'koseler' && normalizeTkgmPlace('GOP Mh.') === 'gaziosmanpasa'
    );

    const mockFeature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [[[27.951, 39.659], [27.952, 39.659], [27.952, 39.660], [27.951, 39.660], [27.951, 39.659]]]
      },
      properties: { ilAd: 'Balıkesir', ilceAd: 'Altıeylül', mahalleAd: 'Köseler', adaNo: '113', parselNo: '5', alan: '876,48', nitelik: 'Arsa' }
    };
    const tkgmParsed = extractTkgmFeatureData(mockFeature);
    check(
      'TKGM GeoJSON parser computes center lat/lng, Leaflet polygon and numeric alan',
      tkgmParsed && Math.abs(tkgmParsed.lat - 39.6595) < 0.001 && Math.abs(tkgmParsed.lng - 27.9515) < 0.001 && tkgmParsed.tkgmInfo.alanNum === 876
    );

    // 9. Sahibinden-style Advanced Filter API Tests
    const filterByRooms = await request(baseUrl, 'GET', '/api/listings?rooms=2%2B1,3%2B1', null, userTokens[2]);
    check('Advanced filter by multi-room returns only matching Konut listings', filterByRooms.status === 200 && filterByRooms.json.length === 1 && filterByRooms.json[0].id === konut21.json.id);

    const filterByM2 = await request(baseUrl, 'GET', '/api/listings?minM2=80&maxM2=120', null, userTokens[2]);
    check('Advanced filter by minM2/maxM2 narrows listings accurately', filterByM2.status === 200 && filterByM2.json.length === 1 && filterByM2.json[0].id === konut21.json.id);

    const filterByMap = await request(baseUrl, 'GET', '/api/listings?onlyWithMap=1', null, userTokens[2]);
    check('Advanced filter onlyWithMap returns only mapped listings', filterByMap.status === 200 && filterByMap.json.length === 1 && filterByMap.json[0].id === konut21.json.id);

    const filterByPhoto = await request(baseUrl, 'GET', '/api/listings?onlyWithPhoto=1', null, userTokens[2]);
    check('Advanced filter onlyWithPhoto returns only listings with photos', filterByPhoto.status === 200 && filterByPhoto.json.length === 1 && filterByPhoto.json[0].id === lst1Id);

    const filterByDistrictNeigh = await request(baseUrl, 'GET', '/api/listings?district=Alt%C4%B1eyl%C3%BCl&neighborhood=gop&sort=m2_asc', null, userTokens[2]);
    check('Advanced filter by district + neighborhood + m2_asc sorts ascending', filterByDistrictNeigh.status === 200 && filterByDistrictNeigh.json.length === 2 && filterByDistrictNeigh.json[0].id === konut11.json.id);

    // 10. Static HTML-JS DOM ID consistency check (excluding dynamically injected innerHTML IDs)
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, 'public', 'app.js'), 'utf8');
    const dynamicIds = new Set(['detail-main-img', 'client-main-img', 'detail-map', 'client-map']);
    const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
    const jsIds = [...new Set([...js.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]))];
    const missingIds = jsIds.filter(id => !htmlIds.has(id) && !dynamicIds.has(id));
    check(`All ${jsIds.length} static DOM IDs in app.js exist in index.html (missing: ${missingIds.join(',') || 'none'})`, missingIds.length === 0);

    const fnDefs = new Set([...js.matchAll(/(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(/g)].map(m => m[1]));
    const htmlCalls = [...new Set([...html.matchAll(/on(?:click|submit|change|input|blur)="([a-zA-Z0-9_]+)\(/g)].map(m => m[1]))];
    const missingHandlers = htmlCalls.filter(f => !fnDefs.has(f));
    check(`All ${htmlCalls.length} inline HTML handlers exist in app.js (missing: ${missingHandlers.join(',') || 'none'})`, missingHandlers.length === 0);

    console.log(`\nALL ${passed} TESTS PASSED!`);
  } finally {
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
