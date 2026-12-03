(() => {
  const CATALOG_KEY = 'electro_services_catalog_v1';
  const SOURCE_KEY = 'electro_services_url_v1';
  const THEME_KEY = 'electro_services_theme_v1';
  const $ = (id) => document.getElementById(id);

  let services = [];
  let chosen = [];
  let documentNumber = '';
  let preparedPdfFile = null;
  let pdfGeneration = 0;

  const money = (value) =>
    new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);

  const escapeHtml = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (character) => {
      const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[character];
    });

  function formatPhone(value) {
    let digits = String(value ?? '').replace(/\D/g, '');
    if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1);
    digits = digits.slice(0, 10);
    if (!digits) return '';

    const groups = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)];
    let formatted = '+7';
    if (groups[0]) formatted += ` (${groups[0]}`;
    if (groups[0]?.length === 3) formatted += ')';
    if (groups[1]) formatted += ` ${groups[1]}`;
    if (groups[2]) formatted += `-${groups[2]}`;
    if (groups[3]) formatted += `-${groups[3]}`;
    return formatted;
  }

  function renderCatalog() {
    const query = $('search').value.trim().toLocaleLowerCase('ru');
    if (!query) {
      $('catalog').innerHTML = '<div class="empty">Введите название, чтобы найти услугу в прайсе</div>';
      return;
    }

    const filteredServices = services
      .filter((service) => service.name.toLocaleLowerCase('ru').includes(query))
      .slice(0, 30);

    $('catalog').innerHTML =
      filteredServices
        .map(
          (service) => `
            <button class="pick" data-pick="${escapeHtml(service.id)}">
              <span>
                ${escapeHtml(service.name)}
                <span class="muted">/ ${escapeHtml(service.unit)}</span>
              </span>
              <strong>${money(service.price)}</strong>
            </button>
          `,
        )
        .join('') || '<div class="empty">Услуги не найдены. Можно создать свою.</div>';
  }

  function readSavedData() {
    try {
      services = JSON.parse(localStorage.getItem(CATALOG_KEY) || '[]');
    } catch {
      services = [];
    }

    const savedSource = localStorage.getItem(SOURCE_KEY);
    const sourceFromUrl = new URLSearchParams(location.search).get('source');
    $('source').value = savedSource || sourceFromUrl || '';

    const savedAt = localStorage.getItem(`${CATALOG_KEY}_date`);
    $('catalogStatus').textContent = services.length
      ? `Сохранено услуг: ${services.length} · ${savedAt || 'загружено ранее'}`
      : 'Прайс ещё не загружен';

    renderCatalog();
  }

  function normalizeService(service, index) {
    return {
      id: String(service.id ?? index),
      name: String(service.name ?? service.service ?? '').trim(),
      price: Number(service.price ?? service.retail ?? service.cost ?? 0),
      unit: String(service.unit ?? 'усл.'),
    };
  }

  function parsePrice(value) {
    return Number(
      String(value ?? '')
        .replace(/[\s\u00a0₽]/g, '')
        .replace(',', '.'),
    );
  }

  function getSheetCsvUrl(source) {
    const url = new URL(source);
    if (url.hostname !== 'docs.google.com') return null;

    const publishedMatch = url.pathname.match(
      /^\/spreadsheets\/d\/e\/([^/]+)\/(?:pub|pubhtml)?/,
    );
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const gid = url.searchParams.get('gid') || hashParams.get('gid') || '0';

    if (publishedMatch) {
      url.pathname = `/spreadsheets/d/e/${publishedMatch[1]}/pub`;
      url.search = '';
      url.searchParams.set('gid', gid);
      url.searchParams.set('single', 'true');
      url.searchParams.set('output', 'csv');
      url.hash = '';
      return url.toString();
    }

    const sheetMatch = url.pathname.match(/^\/spreadsheets\/d\/([^/]+)/);
    if (!sheetMatch) return null;

    return `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv&gid=${encodeURIComponent(gid)}`;
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let insideQuotes = false;
    const csv = text.replace(/^\uFEFF/, '');

    for (let index = 0; index < csv.length; index += 1) {
      const character = csv[index];

      if (insideQuotes) {
        if (character === '"' && csv[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') {
          insideQuotes = false;
        } else {
          field += character;
        }
        continue;
      }

      if (character === '"' && field.length === 0) {
        insideQuotes = true;
      } else if (character === ',') {
        row.push(field);
        field = '';
      } else if (character === '\n' || character === '\r') {
        if (character === '\r' && csv[index + 1] === '\n') index += 1;
        row.push(field);
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = [];
        field = '';
      } else {
        field += character;
      }
    }

    row.push(field);
    if (row.some((cell) => cell.trim())) rows.push(row);
    return rows;
  }

  function csvToServices(csv) {
    const [headerRow, ...dataRows] = parseCsv(csv);
    const headers = (headerRow || []).map((value) => value.trim().toLocaleLowerCase('ru'));
    const nameColumn = headers.indexOf('наименование услуги');
    const unitColumn = headers.indexOf('единица измерения');
    const priceColumn = headers.indexOf('цена');

    if (nameColumn === -1 || unitColumn === -1 || priceColumn === -1) {
      throw new Error('В таблице нужны столбцы «Наименование услуги», «Единица измерения», «Цена»');
    }

    return dataRows
      .map((row, index) => ({
        id: String(index + 1),
        name: String(row[nameColumn] ?? '').trim(),
        unit: String(row[unitColumn] ?? '').trim() || 'усл.',
        price: parsePrice(row[priceColumn]),
      }))
      .filter((service) => service.name && Number.isFinite(service.price));
  }

  async function refreshCatalog() {
    const source = $('source').value.trim() || localStorage.getItem(SOURCE_KEY) || '';

    if (!source) {
      $('settingsPanel').classList.add('show');
      $('settingsToggle').setAttribute('aria-expanded', 'true');
      $('message').textContent = 'Укажите ссылку на таблицу или Apps Script в настройках.';
      return;
    }

    $('refresh').disabled = true;
    $('catalogStatus').textContent = 'Загружаем прайс…';

    try {
      const csvUrl = getSheetCsvUrl(source);
      const requestUrl = csvUrl || `${source}${source.includes('?') ? '&' : '?'}type=categories`;
      const response = await fetch(requestUrl, { cache: 'no-store' });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const responseBody = await response.text();
      const rows = csvUrl
        ? csvToServices(responseBody)
        : JSON.parse(responseBody);

      if (!Array.isArray(rows)) {
        throw new Error('Источник должен вернуть список услуг в JSON или CSV');
      }

      services = csvUrl
        ? rows
        : rows.map(normalizeService).filter((service) => service.name);
      localStorage.setItem(CATALOG_KEY, JSON.stringify(services));
      localStorage.setItem(`${CATALOG_KEY}_date`, new Date().toLocaleString('ru-RU'));

      if ($('source').value.trim()) {
        localStorage.setItem(SOURCE_KEY, $('source').value.trim());
      }

      $('catalogStatus').textContent =
        `Обновлено: ${new Date().toLocaleString('ru-RU')} · услуг: ${services.length}`;
      $('message').textContent = 'Прайс обновлён и сохранён на устройстве.';
      renderCatalog();
    } catch (error) {
      $('catalogStatus').textContent = services.length
        ? `Не удалось обновить; используется сохранённый прайс (${services.length} услуг).`
        : 'Не удалось загрузить прайс';
      $('message').textContent = `Проверьте ссылку и доступ таблицы: ${error.message}`;
    } finally {
      $('refresh').disabled = false;
    }
  }

  function getTotals() {
    const subtotal = chosen.reduce(
      (sum, service) => sum + service.price * service.qty,
      0,
    );
    const discount = Math.min(
      subtotal,
      Math.max(0, Number($('discount').value) || 0),
    );

    return { subtotal, discount, total: subtotal - discount };
  }

  function renderTotals() {
    const { subtotal, discount, total } = getTotals();
    $('subtotal').textContent = money(subtotal);
    $('discountValue').textContent = `− ${money(discount)}`;
    $('total').textContent = money(total);
  }

  function renderChosenServices() {
    const host = $('chosen');
    $('count').textContent = chosen.length;

    if (!chosen.length) {
      host.innerHTML = '<div class="empty">Добавьте услуги из прайса или вручную</div>';
      renderTotals();
      return;
    }

    host.innerHTML = chosen
      .map(
        (service, index) => `
          <div class="service">
            <div class="service-top">
              <strong>Услуга ${index + 1}</strong>
              <button class="btn danger small" data-remove="${index}">Удалить</button>
            </div>
            <div class="field">
              <label>Наименование услуги</label>
              <input
                data-field="name"
                data-index="${index}"
                value="${escapeHtml(service.name)}"
                placeholder="Например, монтаж розетки"
              >
            </div>
            <div class="service-inputs" style="margin-top:9px">
              <div class="field">
                <label>Цена за ${escapeHtml(service.unit || 'усл.')}, ₽</label>
                <input
                  data-field="price"
                  data-index="${index}"
                  type="number"
                  min="0"
                  step="0.01"
                  value="${service.price}"
                  inputmode="decimal"
                >
              </div>
              <div class="field">
                <label>Количество</label>
                <input
                  data-field="qty"
                  data-index="${index}"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value="${service.qty}"
                  inputmode="decimal"
                >
              </div>
            </div>
            <div class="result">Сумма: ${money(service.price * service.qty)}</div>
          </div>
        `,
      )
      .join('');

    renderTotals();
  }

  function addService(service = { name: '', price: 0, qty: 1, unit: 'усл.' }) {
    chosen.push({
      ...service,
      qty: Math.max(0.01, Number(service.qty) || 1),
      price: Number(service.price) || 0,
    });
    renderChosenServices();
  }

  function createDocumentHtml() {
    const { subtotal, discount, total } = getTotals();
    const date = new Date().toLocaleDateString('ru-RU');
    const logoUrl = new URL('./logo.svg', location.href).href;
    const coordinates = $('coordinates').value.trim();
    const rows = chosen
      .map(
        (service, index) => `
          <tr>
            <td>${index + 1}</td>
            <td>${escapeHtml(service.name)}</td>
            <td class="num">${service.qty}</td>
            <td>${escapeHtml(service.unit || 'усл.')}</td>
            <td class="num">${money(service.price)}</td>
            <td class="num">${money(service.price * service.qty)}</td>
          </tr>
        `,
      )
      .join('');

    return `
      <div class="print-brand">
        <img src="${logoUrl}" alt="Логотип AMPER ING">
        <div>
          <strong>AMPER ING</strong>
          <span>Электрика любой сложности</span>
        </div>
      </div>
      <h1>СМЕТА № ${documentNumber}</h1>
      <div class="doc-sub">Электромонтажные услуги · ${date}</div>
      <div class="client">
        <b>Заказчик:</b> ${escapeHtml($('name').value || '________________')}<br>
        <b>Телефон:</b> ${escapeHtml(formatPhone($('phone').value) || '________________')}<br>
        <b>Адрес работ:</b> ${escapeHtml($('address').value || '________________')}
        ${coordinates ? `<br><b>GPS-координаты:</b> ${escapeHtml(coordinates)}` : ''}
      </div>
      <table>
        <thead>
          <tr>
            <th>№</th>
            <th>Наименование услуги</th>
            <th class="num">Кол-во</th>
            <th>Ед.</th>
            <th class="num">Цена, ₽</th>
            <th class="num">Сумма, ₽</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="totals">
        <div><span>Стоимость услуг</span><b>${money(subtotal)}</b></div>
        <div><span>Общая скидка</span><b>− ${money(discount)}</b></div>
        <div class="grand"><span>Итого</span><b>${money(total)}</b></div>
      </div>
      <div class="sign">
        <span>Исполнитель / подпись</span>
        <span>Заказчик / подпись</span>
      </div>
    `;
  }

  function updateDocumentNumber() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const date = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear()}`;
    const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    documentNumber = `${date}_${time}`;
    $('invoiceNumber').textContent = documentNumber;
  }

  function prepareDocumentPreview() {
    if (!chosen.length) {
      $('message').textContent = 'Добавьте хотя бы одну услугу.';
      return false;
    }

    const hasInvalidService = chosen.some(
      (service) => !service.name.trim() || service.price < 0 || service.qty <= 0,
    );
    if (hasInvalidService) {
      $('message').textContent = 'Заполните названия, цены и количество.';
      return false;
    }

    updateDocumentNumber();
    $('document').innerHTML = createDocumentHtml();
    $('previewScreen').classList.add('active');
    document.body.classList.add('previewing');
    preparePdfFile();
    return true;
  }

  function printDocument() {
    prepareDocumentPreview();
  }

  function previewDocument() {
    prepareDocumentPreview();
  }

  function closeDocumentPreview() {
    $('previewScreen').classList.remove('active');
    document.body.classList.remove('previewing');
  }

  async function preparePdfFile() {
    const requestId = ++pdfGeneration;
    const button = $('previewPrint');
    preparedPdfFile = null;
    button.disabled = true;
    button.textContent = 'Подготовка PDF…';
    $('pdfStatus').textContent = 'Формируем PDF…';

    const { subtotal, discount, total } = getTotals();
    const invoice = {
      number: documentNumber,
      date: new Date().toLocaleDateString('ru-RU'),
      name: $('name').value.trim(),
      phone: formatPhone($('phone').value),
      address: $('address').value.trim(),
      coordinates: $('coordinates').value.trim(),
      services: chosen.map((service) => ({
        name: service.name,
        qty: service.qty,
        unit: service.unit || 'усл.',
        priceText: money(service.price),
        totalText: money(service.price * service.qty),
      })),
      subtotalText: money(subtotal),
      discountText: money(discount),
      totalText: money(total),
    };

    try {
      const pdf = await window.InvoicePdf.create(invoice);
      if (requestId !== pdfGeneration) return;
      preparedPdfFile = new File([pdf], `Смета-${documentNumber}.pdf`, { type: 'application/pdf' });
      button.disabled = false;
      button.textContent = 'Поделиться / сохранить PDF';
      $('pdfStatus').textContent = 'PDF готов. Нажмите кнопку и выберите «Сохранить в Файлы» или приложение для отправки.';
    } catch (error) {
      if (requestId !== pdfGeneration) return;
      console.error('PDF generation failed', error);
      button.disabled = false;
      button.textContent = 'Открыть печать';
      $('pdfStatus').textContent = 'Не удалось сформировать PDF. Можно попробовать системную печать.';
    }
  }

  async function sharePdfDocument() {
    if (!preparedPdfFile) {
      window.print();
      return;
    }

    if (navigator.share && navigator.canShare?.({ files: [preparedPdfFile] })) {
      try {
        await navigator.share({
          files: [preparedPdfFile],
          title: `Смета № ${documentNumber}`,
        });
        $('pdfStatus').textContent = 'PDF отправлен или сохранён.';
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
        $('pdfStatus').textContent = 'Системное меню не открылось. Нажмите «Скачать PDF» ниже.';
      }
    } else {
      $('pdfStatus').textContent = 'Системное меню обмена недоступно. Скачайте PDF ниже.';
    }

    let downloadLink = $('pdfDownload');
    if (!downloadLink) {
      downloadLink = document.createElement('a');
      downloadLink.id = 'pdfDownload';
      downloadLink.className = 'btn primary';
      downloadLink.textContent = 'Скачать PDF';
      downloadLink.download = preparedPdfFile.name;
      $('previewScreen').querySelector('.preview-toolbar').append(downloadLink);
    }
    if (downloadLink.href) URL.revokeObjectURL(downloadLink.href);
    downloadLink.href = URL.createObjectURL(preparedPdfFile);
  }

  function applyTheme(theme) {
    document.body.classList.toggle('dark', theme === 'dark');
    $('themeToggle').textContent = theme === 'dark' ? '☀' : '☾';
    $('themeToggle').setAttribute(
      'aria-label',
      theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему',
    );
  }

  function toggleSettings() {
    const isOpen = $('settingsPanel').classList.toggle('show');
    $('settingsToggle').setAttribute('aria-expanded', String(isOpen));
  }

  function addManualService() {
    const name = $('search').value.trim();
    addService({ name, price: 0, qty: 1, unit: 'усл.' });
    $('search').value = '';
    $('picker').classList.add('hidden');
    renderCatalog();
  }

  function getCurrentLocation() {
    if (!navigator.geolocation) {
      $('geoStatus').textContent = 'Этот браузер не поддерживает геолокацию.';
      return;
    }

    $('getLocation').disabled = true;
    $('geoStatus').textContent = 'Определяем координаты…';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        $('coordinates').value = `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`;
        $('geoStatus').textContent = 'Координаты добавлены в смету.';
        $('getLocation').disabled = false;
      },
      (error) => {
        const messages = {
          1: 'Разрешите доступ к геолокации в браузере.',
          2: 'Не удалось определить местоположение. Введите координаты вручную.',
          3: 'Геолокация не ответила вовремя. Попробуйте ещё раз.',
        };
        $('geoStatus').textContent = messages[error.code] || 'Не удалось получить координаты.';
        $('getLocation').disabled = false;
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  $('settingsToggle').onclick = toggleSettings;
  $('themeToggle').onclick = () => {
    const theme = document.body.classList.contains('dark') ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
  };
  $('refresh').onclick = refreshCatalog;
  $('saveSource').onclick = () => {
    const source = $('source').value.trim();
    if (source) {
      localStorage.setItem(SOURCE_KEY, source);
    } else {
      localStorage.removeItem(SOURCE_KEY);
    }
    $('message').textContent = 'Ссылка сохранена. Для загрузки нажмите «Обновить прайс».';
  };
  $('add').onclick = () => {
    $('picker').classList.toggle('hidden');
    if (!$('picker').classList.contains('hidden')) {
      $('search').focus();
      renderCatalog();
    }
  };
  $('search').oninput = renderCatalog;
  $('phone').oninput = (event) => {
    let digits = event.target.value.replace(/\D/g, '');
    if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1);
    event.target.value = digits.slice(0, 10);
  };
  $('catalog').onclick = (event) => {
    const button = event.target.closest('[data-pick]');
    if (!button) return;

    const service = services.find((item) => item.id === button.dataset.pick);
    if (service) {
      addService({ ...service });
      $('search').value = '';
      renderCatalog();
      $('search').focus();
    }
  };
  $('manual').onclick = addManualService;
  $('chosen').oninput = (event) => {
    const index = Number(event.target.dataset.index);
    const field = event.target.dataset.field;
    if (!field || !chosen[index]) return;

    chosen[index][field] =
      field === 'name' ? event.target.value : Number(event.target.value) || 0;

    const lineTotal = chosen[index].price * chosen[index].qty;
    event.target.closest('.service').querySelector('.result').textContent =
      `Сумма: ${money(lineTotal)}`;
    renderTotals();
  };
  $('chosen').onclick = (event) => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;

    chosen.splice(Number(button.dataset.remove), 1);
    renderChosenServices();
  };
  $('discount').oninput = renderTotals;
  $('getLocation').onclick = getCurrentLocation;
  $('print').onclick = printDocument;
  $('preview').onclick = previewDocument;
  $('previewPrint').onclick = sharePdfDocument;
  $('closePreview').onclick = closeDocumentPreview;

  updateDocumentNumber();
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');
  readSavedData();
  if (!services.length && localStorage.getItem(SOURCE_KEY)) {
    refreshCatalog();
  }
})();
