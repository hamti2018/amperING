(() => {
  const KEYS = {
    catalog: 'electro_services_catalog_v1',
    source: 'electro_services_url_v1',
    theme: 'electro_services_theme_v1',
    draft: 'electro_invoice_draft_v1',
    history: 'electro_invoice_history_v1',
  };
  const $ = (id) => document.getElementById(id);
  const setMessage = (text) => { $('message').textContent = text; $('messageSettings').textContent = text; }
  let toastTimer;
  function showToast(text) {
    $('toastStatus').textContent = text;
    $('toastStatus').classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toastStatus').classList.remove('visible'), 3500);
  }
  let services = [];
  let chosen = [];
  let documentNumber = '';

  const money = (value) => new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', maximumFractionDigits: 2,
  }).format(Number(value) || 0);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);

  function newNumber() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    documentNumber = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    $('invoiceNumber').textContent = documentNumber;
  }

  function readHistory() {
    try { return JSON.parse(localStorage.getItem(KEYS.history) || '[]').slice(0, 10); }
    catch { return []; }
  }

  function getDraft() {
    return {
      number: documentNumber,
      name: $('name').value,
      phone: $('phone').value,
      address: $('address').value,
      coordinates: $('coordinates').value,
      discount: $('discount').value,
      chosen: chosen.map((item) => ({ ...item })),
    };
  }

  function saveDraft() {
    try { localStorage.setItem(KEYS.draft, JSON.stringify(getDraft())); }
    catch { setMessage('Не удалось сохранить черновик: хранилище устройства заполнено.'); }
  }

  function hydrate(data) {
    $('name').value = data.name || '';
    $('phone').value = data.phone || '';
    $('address').value = data.address || '';
    $('coordinates').value = data.coordinates || '';
    $('discount').value = data.discount ?? '0';
    chosen = Array.isArray(data.chosen) ? data.chosen.map((item) => ({
      name: String(item.name || ''), unit: String(item.unit || 'усл.'),
      price: Number(item.price) || 0, qty: Number(item.qty) || 1,
    })) : [];
    documentNumber = data.number || '';
    if (!documentNumber) newNumber();
    else $('invoiceNumber').textContent = documentNumber;
    renderChosen();
    saveDraft();
  }

  function getTotals() {
    const subtotal = chosen.reduce((sum, item) => sum + item.price * item.qty, 0);
    const discount = Math.min(subtotal, Math.max(0, Number($('discount').value) || 0));
    return { subtotal, discount, total: subtotal - discount };
  }

  function renderTotals() {
    const { subtotal, discount, total } = getTotals();
    $('subtotal').textContent = money(subtotal);
    $('discountValue').textContent = `− ${money(discount)}`;
    $('total').textContent = money(total);
  }

  function renderChosen() {
    $('count').textContent = chosen.length;
    $('chosen').innerHTML = chosen.length ? chosen.map((item, index) => `
      <div class="service">
        <div class="service-top"><strong>Услуга ${index + 1}</strong><button class="btn danger small" data-remove="${index}">Удалить</button></div>
        <div class="field"><label>Наименование услуги</label><input data-field="name" data-index="${index}" value="${escapeHtml(item.name)}" placeholder="Например, монтаж розетки"></div>
        <div class="service-inputs" style="margin-top:9px">
          <div class="field"><label>Цена за ${escapeHtml(item.unit || 'усл.')}, ₽</label><input data-field="price" data-index="${index}" type="number" min="0" step="0.01" value="${item.price}" inputmode="decimal"></div>
          <div class="field"><label>Количество</label><input data-field="qty" data-index="${index}" type="number" min="0.01" step="0.01" value="${item.qty}" inputmode="decimal"></div>
        </div><div class="result">Сумма: ${money(item.price * item.qty)}</div>
      </div>`).join('') : '<div class="empty">Добавьте услуги из прайса или создайте свою</div>';
    renderTotals();
  }

  function renderCatalog() {
    const query = $('search').value.trim().toLocaleLowerCase('ru');
    if (!query) { $('catalog').innerHTML = '<div class="empty">Введите название, чтобы найти услугу в прайсе</div>'; return; }
    $('catalog').innerHTML = services.filter((item) => item.name.toLocaleLowerCase('ru').includes(query)).slice(0, 30).map((item) => `
      <button class="pick" data-pick="${escapeHtml(item.id)}"><span>${escapeHtml(item.name)} <span class="muted">/ ${escapeHtml(item.unit)}</span></span><strong>${money(item.price)}</strong></button>`).join('') || '<div class="empty">Услуги не найдены. Можно создать свою.</div>';
  }

  function normalizeService(item, index) {
    return { id: String(item.id ?? index), name: String(item.name ?? item.service ?? '').trim(), price: Number(item.price ?? item.retail ?? item.cost ?? 0), unit: String(item.unit ?? 'усл.') };
  }
  function parsePrice(value) { return Number(String(value ?? '').replace(/[\s\u00a0₽]/g, '').replace(',', '.')); }
  function sheetCsvUrl(source) {
    const url = new URL(source);
    if (url.hostname !== 'docs.google.com') return null;
    const pub = url.pathname.match(/^\/spreadsheets\/d\/e\/([^/]+)\/(?:pub|pubhtml)?/);
    const id = url.pathname.match(/^\/spreadsheets\/d\/([^/]+)/);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const gid = url.searchParams.get('gid') || hash.get('gid') || '0';
    if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?gid=${encodeURIComponent(gid)}&single=true&output=csv`;
    return id ? `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=csv&gid=${encodeURIComponent(gid)}` : null;
  }
  function parseCsv(text) {
    const rows = []; let row = []; let field = ''; let quoted = false;
    const csv = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < csv.length; i += 1) {
      const c = csv[i];
      if (quoted) { if (c === '"' && csv[i + 1] === '"') { field += '"'; i += 1; } else if (c === '"') quoted = false; else field += c; }
      else if (c === '"' && !field) quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && csv[i + 1] === '\n') i += 1; row.push(field); if (row.some((cell) => cell.trim())) rows.push(row); row = []; field = ''; }
      else field += c;
    }
    row.push(field); if (row.some((cell) => cell.trim())) rows.push(row); return rows;
  }
  function csvServices(text) {
    const [head = [], ...rows] = parseCsv(text);
    const headers = head.map((cell) => cell.trim().toLocaleLowerCase('ru'));
    const name = headers.indexOf('наименование услуги'); const unit = headers.indexOf('единица измерения'); const price = headers.indexOf('цена');
    if ([name, unit, price].includes(-1)) throw new Error('В таблице нужны столбцы «Наименование услуги», «Единица измерения», «Цена»');
    return rows.map((row, i) => ({ id: String(i + 1), name: (row[name] || '').trim(), unit: (row[unit] || 'усл.').trim(), price: parsePrice(row[price]) })).filter((item) => item.name && Number.isFinite(item.price));
  }

  async function refreshCatalog(returnHome = false) {
    const source = $('source').value.trim() || localStorage.getItem(KEYS.source) || '';
    if (!source) { showPage('settings'); setMessage( 'Укажите ссылку на таблицу или Apps Script.'); showToast('Сначала укажите ссылку на прайс'); return false; }
    $('refresh').disabled = true; $('refresh').classList.add('is-loading'); $('catalogStatus').textContent = 'Загружаем прайс…';
    showToast('Обновляем прайс…');
    try {
      const csvUrl = sheetCsvUrl(source);
      const response = await fetch(csvUrl || `${source}${source.includes('?') ? '&' : '?'}type=categories`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      const rows = csvUrl ? csvServices(body) : JSON.parse(body);
      if (!Array.isArray(rows)) throw new Error('Источник должен вернуть список услуг в JSON или CSV');
      services = csvUrl ? rows : rows.map(normalizeService).filter((item) => item.name);
      localStorage.setItem(KEYS.catalog, JSON.stringify(services));
      localStorage.setItem(`${KEYS.catalog}_date`, new Date().toLocaleString('ru-RU'));
      localStorage.setItem(KEYS.source, source); $('source').value = source;
      $('catalogStatus').textContent = `Обновлено: ${new Date().toLocaleString('ru-RU')} · услуг: ${services.length}`;
      setMessage( 'Прайс обновлён и сохранён на устройстве.'); renderCatalog();
      showToast(`Прайс обновлён · услуг: ${services.length}`);
      if (returnHome) showPage('home');
      return true;
    } catch (error) {
      $('catalogStatus').textContent = services.length ? `Не удалось обновить; используется сохранённый прайс (${services.length} услуг).` : 'Не удалось загрузить прайс';
      setMessage( `Проверьте ссылку и доступ таблицы: ${error.message}`); showToast('Не удалось обновить прайс. Проверьте ссылку в настройках.'); return false;
    } finally { $('refresh').disabled = false; $('refresh').classList.remove('is-loading'); }
  }

  function createDocumentHtml() {
    const { subtotal, discount, total } = getTotals();
    const rows = chosen.map((item, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(item.name)}</td><td class="num">${item.qty}</td><td>${escapeHtml(item.unit || 'усл.')}</td><td class="num">${money(item.price)}</td><td class="num">${money(item.price * item.qty)}</td></tr>`).join('');
    const coords = $('coordinates').value.trim();
    return `<div class="print-brand"><img src="${new URL('./logo.svg', location.href).href}" alt="Логотип AMPER ING"><div><strong>AMPER ING</strong><span>Электрика любой сложности</span></div></div>
      <h1>СМЕТА № ${escapeHtml(documentNumber)}</h1><div class="doc-sub">Электромонтажные услуги · ${new Date().toLocaleDateString('ru-RU')}</div>
      <div class="client"><b>Заказчик:</b> ${escapeHtml($('name').value || '________________')}<br><b>Телефон:</b> ${escapeHtml(formatPhone($('phone').value) || '________________')}<br><b>Адрес работ:</b> ${escapeHtml($('address').value || '________________')}${coords ? `<br><b>GPS-координаты:</b> ${escapeHtml(coords)}` : ''}</div>
      <table><thead><tr><th>№</th><th>Наименование услуги</th><th class="num">Кол-во</th><th>Ед.</th><th class="num">Цена, ₽</th><th class="num">Сумма, ₽</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals"><div><span>Стоимость услуг</span><b>${money(subtotal)}</b></div><div><span>Общая скидка</span><b>− ${money(discount)}</b></div><div class="grand"><span>Итого</span><b>${money(total)}</b></div></div><div class="sign"><span>Исполнитель / подпись</span><span>Заказчик / подпись</span></div>`;
  }

  function validateAndSave() {
    if (!chosen.length) { setMessage( 'Добавьте хотя бы одну услугу.'); return false; }
    if (chosen.some((item) => !item.name.trim() || item.price < 0 || item.qty <= 0)) { setMessage( 'Заполните названия, цены и количество.'); return false; }
    const snapshot = { ...getDraft(), createdAt: new Date().toISOString(), total: getTotals().total };
    const history = readHistory().filter((item) => item.number !== documentNumber);
    history.unshift(snapshot);
    try { localStorage.setItem(KEYS.history, JSON.stringify(history.slice(0, 10))); localStorage.setItem(KEYS.draft, JSON.stringify(getDraft())); }
    catch { setMessage( 'Не удалось сохранить смету в памяти устройства.'); }
    renderHistory(); return true;
  }

  function preparePreview() {
    if (!validateAndSave()) return false;
    $('document').innerHTML = createDocumentHtml();
    $('previewScreen').classList.add('active'); document.body.classList.add('previewing');
    $('previewScreen').scrollTop = 0; return true;
  }
  function printDocument() {
    if (!preparePreview()) return;
    // Must run in this tap handler; iOS blocks delayed print calls.
    window.print();
  }
  function closePreview() { $('previewScreen').classList.remove('active'); document.body.classList.remove('previewing'); }

  function formatPhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1);
    digits = digits.slice(0, 10); if (!digits) return '';
    const groups = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)];
    let result = '+7'; if (groups[0]) result += ` (${groups[0]}`; if (groups[0].length === 3) result += ')';
    if (groups[1]) result += ` ${groups[1]}`; if (groups[2]) result += `-${groups[2]}`; if (groups[3]) result += `-${groups[3]}`; return result;
  }
  function shareText() {
    const { subtotal, discount, total } = getTotals();
    return [`СМЕТА № ${documentNumber}`, 'AMPER ING · Электрика любой сложности', `Заказчик: ${$('name').value || '—'}`, `Телефон: ${formatPhone($('phone').value) || '—'}`, `Адрес: ${$('address').value || '—'}`, $('coordinates').value ? `Координаты: ${$('coordinates').value}` : '', '', ...chosen.map((item, i) => `${i + 1}. ${item.name} — ${item.qty} ${item.unit}; ${money(item.price * item.qty)}`), '', `Стоимость услуг: ${money(subtotal)}`, `Скидка: ${money(discount)}`, `Итого: ${money(total)}`].filter((line) => line !== undefined).join('\n');
  }
  async function shareDocument() {
    const data = { title: `Смета № ${documentNumber}`, text: shareText() };
    if (navigator.share) {
      try { await navigator.share(data); setMessage( 'Открыто системное меню «Поделиться».'); return; }
      catch (error) { if (error.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(data.text); setMessage( 'Системное меню недоступно. Текст сметы скопирован.'); }
    catch { setMessage( 'Поделиться недоступно в этом режиме. Откройте смету в Safari и повторите.'); }
  }

  function showPage(page) {
    $('homePage').classList.toggle('hidden', page !== 'home');
    $('settingsPage').classList.toggle('hidden', page !== 'settings');
    $('menuPanel').classList.remove('show'); $('menuToggle').setAttribute('aria-expanded', 'false');
    if (page === 'settings') $('source').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function renderHistory() {
    const history = readHistory();
    $('historyList').innerHTML = history.length ? history.map((item) => `<button class="history-item" data-history="${escapeHtml(item.number)}"><strong>Смета № ${escapeHtml(item.number)} · ${escapeHtml(item.name || 'Без заказчика')}</strong><span>${money(item.total)}</span></button>`).join('') : '<div class="empty">Сохранённых смет пока нет</div>';
  }
  function loadHistory(number) {
    const item = readHistory().find((entry) => entry.number === number); if (!item) return;
    closePreview(); hydrate(item); showPage('home'); setMessage( `Открыта смета № ${number}. Изменения сохраняются автоматически.`);
  }
  function addService(item = { name: '', price: 0, qty: 1, unit: 'усл.' }) {
    chosen.push({ ...item, qty: Math.max(0.01, Number(item.qty) || 1), price: Number(item.price) || 0 }); renderChosen(); saveDraft();
  }
  function addManualService() {
    const name = $('search').value.trim(); if (!name) return;
    addService({ name, price: 0, qty: 1, unit: 'усл.' }); $('search').value = ''; $('picker').classList.add('hidden'); renderCatalog();
  }
  function applyTheme(theme) {
    document.body.classList.toggle('dark', theme === 'dark'); $('themeToggle').textContent = theme === 'dark' ? '☀' : '☾';
    $('themeToggle').setAttribute('aria-label', theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
  }
  function getCurrentLocation() {
    if (!window.isSecureContext) { $('geoStatus').textContent = 'Геолокация требует защищённого HTTPS-соединения.'; return; }
    if (!navigator.geolocation) { $('geoStatus').textContent = 'Safari не предоставил доступ к геолокации. Проверьте настройки сайта в iOS.'; return; }
    $('getLocation').disabled = true; $('geoStatus').textContent = 'Определяем координаты…';
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      $('coordinates').value = `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`;
      $('geoStatus').textContent = 'Координаты добавлены в смету.'; $('getLocation').disabled = false; saveDraft();
    }, (error) => {
      const messages = { 1: 'Доступ запрещён. Разрешите геолокацию для сайта в настройках iOS и Safari.', 2: 'Местоположение недоступно. Проверьте службы геолокации и введите координаты вручную.', 3: 'Геолокация не ответила вовремя. Попробуйте ещё раз.' };
      $('geoStatus').textContent = messages[error.code] || 'Не удалось получить координаты.'; $('getLocation').disabled = false;
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  $('themeToggle').onclick = () => { const theme = document.body.classList.contains('dark') ? 'light' : 'dark'; localStorage.setItem(KEYS.theme, theme); applyTheme(theme); };
  $('settingsToggle').onclick = () => showPage('settings');
  $('settingsBack').onclick = () => showPage('home');
  $('saveSource').onclick = async () => {
    const source = $('source').value.trim();
    if (source) localStorage.setItem(KEYS.source, source); else localStorage.removeItem(KEYS.source);
    $('saveSource').disabled = true;
    try { await refreshCatalog(true); } finally { $('saveSource').disabled = false; }
  };
  $('refresh').onclick = () => refreshCatalog(false);
  $('menuToggle').onclick = () => { const open = $('menuPanel').classList.toggle('show'); $('menuToggle').setAttribute('aria-expanded', String(open)); };
  $('newInvoice').onclick = () => { newNumber(); hydrate({ number: documentNumber, name: '', phone: '', address: '', coordinates: '', discount: '0', chosen: [] }); showPage('home'); setMessage( 'Создана новая смета.'); };
  $('historyList').onclick = (event) => { const button = event.target.closest('[data-history]'); if (button) loadHistory(button.dataset.history); };
  $('add').onclick = () => { $('picker').classList.toggle('hidden'); if (!$('picker').classList.contains('hidden')) { renderCatalog(); $('search').focus(); } };
  $('search').oninput = renderCatalog;
  $('phone').oninput = (event) => { let digits = event.target.value.replace(/\D/g, ''); if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1); event.target.value = digits.slice(0, 10); saveDraft(); };
  $('catalog').onclick = (event) => { const button = event.target.closest('[data-pick]'); if (!button) return; const item = services.find((service) => service.id === button.dataset.pick); if (item) { addService({ ...item }); $('search').value = ''; renderCatalog(); $('search').focus(); } };
  $('manual').onclick = addManualService;
  $('chosen').oninput = (event) => {
    const index = Number(event.target.dataset.index); const field = event.target.dataset.field; if (!field || !chosen[index]) return;
    chosen[index][field] = field === 'name' ? event.target.value : Number(event.target.value) || 0;
    event.target.closest('.service').querySelector('.result').textContent = `Сумма: ${money(chosen[index].price * chosen[index].qty)}`;
    renderTotals(); saveDraft();
  };
  $('chosen').onclick = (event) => { const button = event.target.closest('[data-remove]'); if (button) { chosen.splice(Number(button.dataset.remove), 1); renderChosen(); saveDraft(); } };
  $('discount').oninput = () => { renderTotals(); saveDraft(); };
  $('getLocation').onclick = getCurrentLocation;
  ['name', 'address', 'coordinates'].forEach((id) => $(id).addEventListener('input', saveDraft));
  $('print').onclick = printDocument;
  $('preview').onclick = preparePreview;
  $('previewPrint').onclick = () => window.print();
  $('share').onclick = shareDocument;
  $('closePreview').onclick = closePreview;
  $('previewScreen').addEventListener('click', (event) => { if (event.target === $('previewScreen')) closePreview(); });
  window.addEventListener('afterprint', closePreview);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { closePreview(); $('menuPanel').classList.remove('show'); } });

  try { services = JSON.parse(localStorage.getItem(KEYS.catalog) || '[]'); } catch { services = []; }
  $('source').value = localStorage.getItem(KEYS.source) || new URLSearchParams(location.search).get('source') || '';
  const savedAt = localStorage.getItem(`${KEYS.catalog}_date`);
  $('catalogStatus').textContent = services.length ? `Сохранено услуг: ${services.length} · ${savedAt || 'загружено ранее'}` : 'Прайс ещё не загружен';
  let draft = null; try { draft = JSON.parse(localStorage.getItem(KEYS.draft) || 'null'); } catch { draft = null; }
  if (draft) hydrate(draft); else { newNumber(); renderChosen(); }
  applyTheme(localStorage.getItem(KEYS.theme) || 'light'); renderCatalog(); renderHistory();
  if (!$('source').value && !services.length) setMessage( 'Укажите ссылку на прайс в настройках, затем обновите данные.');
})();
