; (() => {
  const KEYS = {
    catalog: 'electro_services_catalog_v1',
    source: 'electro_services_url_v1',
    theme: 'electro_services_theme_v1',
    draft: 'electro_invoice_draft_v1',
    history: 'electro_invoice_history_v1',
  }
  const $ = (id) => document.getElementById(id)
  const setMessage = (text) => {
    $('message').textContent = text
    $('messageSettings').textContent = text
  }
  let toastTimer
  function showToast(text) {
    $('toastStatus').textContent = text
    $('toastStatus').classList.add('visible')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => $('toastStatus').classList.remove('visible'), 3500)
  }
  let services = []
  let chosen = []
  let documentNumber = ''
  let pdfFile = null
  let pdfObjectUrl = ''

  const money = (value) =>
    new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      maximumFractionDigits: 2,
    }).format(Number(value) || 0)
  const escapeHtml = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char],
    )

  function newNumber() {
    const now = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    documentNumber = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear()}${pad(now.getHours())}${pad(now.getMinutes())}`
    $('invoiceNumber').textContent = documentNumber
  }

  function readHistory() {
    try {
      return JSON.parse(localStorage.getItem(KEYS.history) || '[]').slice(0, 10)
    } catch {
      return []
    }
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
    }
  }

  function saveDraft() {
    try {
      localStorage.setItem(KEYS.draft, JSON.stringify(getDraft()))
    } catch {
      setMessage('Не удалось сохранить черновик: хранилище устройства заполнено.')
    }
  }

  function hydrate(data) {
    $('name').value = data.name || ''
    $('phone').value = data.phone || ''
    $('address').value = data.address || ''
    $('coordinates').value = data.coordinates || ''
    $('discount').value = data.discount ?? '0'
    chosen = Array.isArray(data.chosen)
      ? data.chosen.map((item) => ({
        name: String(item.name || ''),
        unit: String(item.unit || 'усл.'),
        price: Number(item.price) || 0,
        qty: Number(item.qty) || 1,
      }))
      : []
    documentNumber = data.number || ''
    if (!documentNumber) newNumber()
    else $('invoiceNumber').textContent = documentNumber
    renderChosen()
    saveDraft()
  }

  function getTotals() {
    const subtotal = chosen.reduce((sum, item) => sum + item.price * item.qty, 0)
    const discount = Math.min(subtotal, Math.max(0, Number($('discount').value) || 0))
    return { subtotal, discount, total: subtotal - discount }
  }

  function renderTotals() {
    const { subtotal, discount, total } = getTotals()
    $('subtotal').textContent = money(subtotal)
    $('discountValue').textContent = `− ${money(discount)}`
    $('total').textContent = money(total)
  }

  function renderChosen() {
    $('count').textContent = chosen.length
    $('chosen').innerHTML = chosen.length
      ? chosen
        .map(
          (item, index) => `
      <div class="service">
        <div class="service-top"><strong>Услуга ${index + 1}</strong><button class="btn danger small" data-remove="${index}">Удалить</button></div>
        <div class="field"><label>Наименование услуги</label><input data-field="name" data-index="${index}" value="${escapeHtml(item.name)}" placeholder="Например, монтаж розетки"></div>
        <div class="service-inputs" style="margin-top:9px">
          <div class="field"><label>Цена за ${escapeHtml(item.unit || 'усл.')}, ₽</label><input data-field="price" data-index="${index}" type="number" min="0" step="0.01" value="${item.price}" inputmode="decimal"></div>
          <div class="field"><label>Количество</label><input data-field="qty" data-index="${index}" type="number" min="0.01" step="0.01" value="${item.qty}" inputmode="decimal"></div>
        </div><div class="result">Сумма: ${money(item.price * item.qty)}</div>
      </div>`,
        )
        .join('')
      : '<div class="empty">Добавьте услуги из прайса или создайте свою</div>'
    renderTotals()
  }

  function renderCatalog() {
    const query = $('search').value.trim().toLocaleLowerCase('ru')
    if (!query) {
      $('catalog').innerHTML = '<div class="empty">Введите название, чтобы найти услугу в прайсе</div>'
      return
    }
    $('catalog').innerHTML =
      services
        .filter((item) => item.name.toLocaleLowerCase('ru').includes(query))
        .slice(0, 30)
        .map(
          (item) => `
      <button class="pick" data-pick="${escapeHtml(item.id)}"><span>${escapeHtml(item.name)} <span class="muted">/ ${escapeHtml(item.unit)}</span></span><strong>${money(item.price)}</strong></button>`,
        )
        .join('') || '<div class="empty">Услуги не найдены. Можно создать свою.</div>'
  }

  function normalizeService(item, index) {
    return {
      id: String(item.id ?? index),
      name: String(item.name ?? item.service ?? '').trim(),
      price: Number(item.price ?? item.retail ?? item.cost ?? 0),
      unit: String(item.unit ?? 'усл.'),
    }
  }
  async function refreshCatalog(returnHome = false) {
    const source = $('source').value.trim() || localStorage.getItem(KEYS.source) || ''
    if (!source) {
      showPage('settings')
      setMessage('Укажите ссылку на Apps Script.')
      showToast('Сначала укажите ссылку на прайс')
      return false
    }
    $('refresh').disabled = true
    $('refresh').classList.add('is-loading')
    $('catalogStatus').textContent = 'Загружаем прайс…'
    showToast('Обновляем прайс…')
    try {
      const requestUrl = new URL(source)
      requestUrl.searchParams.set('type', 'categories')
      const response = await fetch(requestUrl, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const rows = await response.json()
      if (!Array.isArray(rows)) throw new Error('Apps Script должен вернуть массив услуг в JSON')
      services = rows.map(normalizeService).filter((item) => item.name)
      localStorage.setItem(KEYS.catalog, JSON.stringify(services))
      localStorage.setItem(`${KEYS.catalog}_date`, new Date().toLocaleString('ru-RU'))
      localStorage.setItem(KEYS.source, source)
      $('source').value = source
      $('catalogStatus').textContent = `Обновлено: ${new Date().toLocaleString('ru-RU')} · услуг: ${services.length}`
      setMessage('Прайс обновлён и сохранён на устройстве.')
      renderCatalog()
      showToast(`Прайс обновлён · услуг: ${services.length}`)
      if (returnHome) showPage('home')
      return true
    } catch (error) {
      $('catalogStatus').textContent = services.length
        ? `Не удалось обновить; используется сохранённый прайс (${services.length} услуг).`
        : 'Не удалось загрузить прайс'
      setMessage(`Проверьте ссылку и доступ таблицы: ${error.message}`)
      showToast('Не удалось обновить прайс. Проверьте ссылку в настройках.')
      return false
    } finally {
      $('refresh').disabled = false
      $('refresh').classList.remove('is-loading')
    }
  }

  function getInvoiceData() {
    const { subtotal, discount, total } = getTotals()
    return {
      number: documentNumber,
      date: new Date().toLocaleDateString('ru-RU'),
      name: $('name').value.trim(),
      phone: formatPhone($('phone').value),
      address: $('address').value.trim(),
      coordinates: $('coordinates').value.trim(),
      services: chosen.map((item) => ({
        name: item.name.trim(),
        qty: item.qty,
        unit: item.unit || 'усл.',
        price: item.price,
      })),
      subtotal,
      discount,
      total,
      money,
    }
  }

  function validateAndSave() {
    if (!chosen.length) {
      setMessage('Добавьте хотя бы одну услугу.')
      return false
    }
    if (chosen.some((item) => !item.name.trim() || item.price < 0 || item.qty <= 0)) {
      setMessage('Заполните названия, цены и количество.')
      return false
    }
    const snapshot = { ...getDraft(), createdAt: new Date().toISOString(), total: getTotals().total }
    const history = readHistory().filter((item) => item.number !== documentNumber)
    history.unshift(snapshot)
    try {
      localStorage.setItem(KEYS.history, JSON.stringify(history.slice(0, 10)))
      localStorage.setItem(KEYS.draft, JSON.stringify(getDraft()))
    } catch {
      setMessage('Не удалось сохранить смету в памяти устройства.')
    }
    renderHistory()
    return true
  }

  async function preparePreview() {
    if (!validateAndSave()) return false

    $('preview').disabled = true
    $('preview').dataset.idleText = $('preview').textContent
    $('preview').textContent = 'Создаём PDF…'
    $('preview').classList.add('is-loading')
    setMessage('Формируем PDF…')
    showToast('Создаём PDF…')

    try {
      const blob = await window.InvoicePdf.create(getInvoiceData())
      const fileName = `Смета-${documentNumber.replaceAll(' ', '-').replace(':', '-')}.pdf`
      pdfFile = new File([blob], fileName, { type: 'application/pdf' })
      if (pdfObjectUrl) URL.revokeObjectURL(pdfObjectUrl)
      pdfObjectUrl = URL.createObjectURL(pdfFile)
      $('pdfFrame').src = pdfObjectUrl
      $('previewScreen').classList.add('active')
      document.body.classList.add('previewing')
      $('previewScreen').scrollTop = 0
      $('share').disabled = false
      $('savePdf').disabled = false
      setMessage('PDF готов. Его можно сохранить или отправить через системное меню.')
      showToast('PDF готов')
      return true
    } catch (error) {
      console.error('PDF generation failed', error)
      setMessage(error.message || 'Не удалось создать PDF.')
      showToast('Не удалось создать PDF')
      return false
    } finally {
      $('preview').disabled = false
      $('preview').textContent = $('preview').dataset.idleText || 'Создать PDF'
      $('preview').classList.remove('is-loading')
    }
  }

  function closePreview() {
    $('previewScreen').classList.remove('active')
    document.body.classList.remove('previewing')
  }

  function savePdf() {
    if (!pdfFile || !pdfObjectUrl) return
    const link = document.createElement('a')
    link.href = pdfObjectUrl
    link.download = pdfFile.name
    link.click()
  }

  function formatPhone(value) {
    let digits = String(value || '').replace(/\D/g, '')
    if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1)
    digits = digits.slice(0, 10)
    if (!digits) return ''
    const groups = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)]
    let result = '+7'
    if (groups[0]) result += ` (${groups[0]}`
    if (groups[0].length === 3) result += ')'
    if (groups[1]) result += ` ${groups[1]}`
    if (groups[2]) result += `-${groups[2]}`
    if (groups[3]) result += `-${groups[3]}`
    return result
  }
  async function shareDocument() {
    if (!pdfFile) {
      setMessage('Сначала создайте PDF сметы.')
      return
    }

    const files = [pdfFile]
    const shareData = { files, title: `Смета № ${documentNumber}` }
    let canShareFile = false
    try {
      canShareFile = window.isSecureContext
        && typeof navigator.share === 'function'
        && (!navigator.canShare || navigator.canShare({ files }))
    } catch {
      canShareFile = false
    }

    if (!canShareFile) {
      setMessage('Передача PDF через системное меню недоступна. Скачайте файл кнопкой «Сохранить PDF».')
      return
    }

    try {
      await navigator.share(shareData)
      setMessage('PDF передан в системное меню «Поделиться».')
    } catch (error) {
      if (error.name !== 'AbortError') {
        setMessage('Не удалось открыть меню обмена. Попробуйте сохранить PDF на устройство.')
      }
    }
  }

  function showPage(page) {
    $('homePage').classList.toggle('hidden', page !== 'home')
    $('settingsPage').classList.toggle('hidden', page !== 'settings')
    $('menuPanel').classList.remove('show')
    $('menuToggle').setAttribute('aria-expanded', 'false')
    if (page === 'settings') $('source').focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function renderHistory() {
    const history = readHistory()
    $('historyList').innerHTML = history.length
      ? history
        .map(
          (item) =>
            `<div class="history-row">
              <button class="history-item" type="button" data-history="${escapeHtml(item.number)}"><strong>Смета № ${escapeHtml(item.number)} · ${escapeHtml(item.name || 'Без заказчика')}</strong><span>${money(item.total)}</span></button>
              <button class="history-delete" type="button" data-history-delete="${escapeHtml(item.number)}" aria-label="Удалить смету № ${escapeHtml(item.number)}" title="Удалить смету">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"/></svg>
              </button>
            </div>`,
        )
        .join('')
      : '<div class="empty">Сохранённых смет пока нет</div>'
  }
  function deleteHistory(number) {
    const history = readHistory()
    const item = history.find((entry) => entry.number === number)
    if (!item || !window.confirm(`Удалить смету № ${number}${item.name ? ` (${item.name})` : ''}?`)) return
    try {
      localStorage.setItem(KEYS.history, JSON.stringify(history.filter((entry) => entry.number !== number)))
      renderHistory()
      showToast(`Смета № ${number} удалена`)
    } catch {
      showToast('Не удалось удалить смету из памяти устройства')
    }
  }
  function loadHistory(number) {
    const item = readHistory().find((entry) => entry.number === number)
    if (!item) return
    closePreview()
    hydrate(item)
    showPage('home')
    setMessage(`Открыта смета № ${number}. Изменения сохраняются автоматически.`)
  }
  function addService(item = { name: '', price: 0, qty: 1, unit: 'усл.' }) {
    chosen.push({ ...item, qty: Math.max(0.01, Number(item.qty) || 1), price: Number(item.price) || 0 })
    renderChosen()
    saveDraft()
  }
  function addManualService() {
    const name = $('search').value.trim()
    if (!name) return
    addService({ name, price: 0, qty: 1, unit: 'усл.' })
    $('search').value = ''
    $('picker').classList.add('hidden')
    renderCatalog()
  }
  function applyTheme(theme) {
    document.body.classList.toggle('dark', theme === 'dark')
    $('themeToggle').textContent = theme === 'dark' ? '☀' : '☾'
    $('themeToggle').setAttribute('aria-label', theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему')
  }
  function getCurrentLocation() {
    if (!window.isSecureContext) {
      $('geoStatus').textContent = 'Геолокация требует защищённого HTTPS-соединения.'
      return
    }
    if (!navigator.geolocation) {
      $('geoStatus').textContent = 'Safari не предоставил доступ к геолокации. Проверьте настройки сайта в iOS.'
      return
    }
    $('getLocation').disabled = true
    $('geoStatus').textContent = 'Определяем координаты…'
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        $('coordinates').value = `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`
        $('geoStatus').textContent = 'Координаты добавлены в смету.'
        $('getLocation').disabled = false
        saveDraft()
      },
      (error) => {
        const messages = {
          1: 'Доступ запрещён. Разрешите геолокацию для сайта в настройках iOS и Safari.',
          2: 'Местоположение недоступно. Проверьте службы геолокации и введите координаты вручную.',
          3: 'Геолокация не ответила вовремя. Попробуйте ещё раз.',
        }
        $('geoStatus').textContent = messages[error.code] || 'Не удалось получить координаты.'
        $('getLocation').disabled = false
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  $('themeToggle').onclick = () => {
    const theme = document.body.classList.contains('dark') ? 'light' : 'dark'
    localStorage.setItem(KEYS.theme, theme)
    applyTheme(theme)
  }
  $('settingsToggle').onclick = () => showPage('settings')
  $('settingsBack').onclick = () => showPage('home')
  $('saveSource').onclick = async () => {
    const source = $('source').value.trim()
    if (source) localStorage.setItem(KEYS.source, source)
    else localStorage.removeItem(KEYS.source)
    $('saveSource').disabled = true
    try {
      await refreshCatalog(true)
    } finally {
      $('saveSource').disabled = false
    }
  }
  $('refresh').onclick = () => refreshCatalog(false)
  $('menuToggle').onclick = () => {
    const open = $('menuPanel').classList.toggle('show')
    $('menuToggle').setAttribute('aria-expanded', String(open))
  }
  $('newInvoice').onclick = () => {
    newNumber()
    hydrate({ number: documentNumber, name: '', phone: '', address: '', coordinates: '', discount: '0', chosen: [] })
    showPage('home')
    setMessage('Создана новая смета.')
  }
  $('historyList').onclick = (event) => {
    const deleteButton = event.target.closest('[data-history-delete]')
    if (deleteButton) {
      deleteHistory(deleteButton.dataset.historyDelete)
      return
    }
    const button = event.target.closest('[data-history]')
    if (button) loadHistory(button.dataset.history)
  }
  $('add').onclick = () => {
    $('picker').classList.toggle('hidden')
    if (!$('picker').classList.contains('hidden')) {
      renderCatalog()
      $('search').focus()
    }
  }
  $('search').oninput = renderCatalog
  $('phone').oninput = (event) => {
    let digits = event.target.value.replace(/\D/g, '')
    if (digits.startsWith('7') || digits.startsWith('8')) digits = digits.slice(1)
    event.target.value = digits.slice(0, 10)
    saveDraft()
  }
  $('catalog').onclick = (event) => {
    const button = event.target.closest('[data-pick]')
    if (!button) return
    const item = services.find((service) => service.id === button.dataset.pick)
    if (item) {
      addService({ ...item })
      $('search').value = ''
      renderCatalog()
      $('search').focus()
    }
  }
  $('manual').onclick = addManualService
  $('chosen').oninput = (event) => {
    const index = Number(event.target.dataset.index)
    const field = event.target.dataset.field
    if (!field || !chosen[index]) return
    chosen[index][field] = field === 'name' ? event.target.value : Number(event.target.value) || 0
    event.target.closest('.service').querySelector('.result').textContent =
      `Сумма: ${money(chosen[index].price * chosen[index].qty)}`
    renderTotals()
    saveDraft()
  }
  $('chosen').onclick = (event) => {
    const button = event.target.closest('[data-remove]')
    if (button) {
      chosen.splice(Number(button.dataset.remove), 1)
      renderChosen()
      saveDraft()
    }
  }
  $('discount').oninput = () => {
    renderTotals()
    saveDraft()
  }
  $('getLocation').onclick = getCurrentLocation
    ;['name', 'address', 'coordinates'].forEach((id) => $(id).addEventListener('input', saveDraft))
  $('preview').onclick = preparePreview
  $('savePdf').onclick = savePdf
  $('share').onclick = shareDocument
  $('closePreview').onclick = closePreview
  $('previewScreen').addEventListener('click', (event) => {
    if (event.target === $('previewScreen')) closePreview()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePreview()
      $('menuPanel').classList.remove('show')
    }
  })

  try {
    services = JSON.parse(localStorage.getItem(KEYS.catalog) || '[]')
  } catch {
    services = []
  }
  $('source').value = localStorage.getItem(KEYS.source) || new URLSearchParams(location.search).get('source') || window.AMPER_CONFIG?.defaultPriceUrl || ''
  const savedAt = localStorage.getItem(`${KEYS.catalog}_date`)
  $('catalogStatus').textContent = services.length
    ? `Сохранено услуг: ${services.length} · ${savedAt || 'загружено ранее'}`
    : 'Прайс ещё не загружен'
  let draft = null
  try {
    draft = JSON.parse(localStorage.getItem(KEYS.draft) || 'null')
  } catch {
    draft = null
  }
  if (draft) hydrate(draft)
  else {
    newNumber()
    renderChosen()
  }
  applyTheme(localStorage.getItem(KEYS.theme) || 'light')
  renderCatalog()
  renderHistory()
  if (!$('source').value && !services.length) setMessage('Укажите ссылку на прайс в настройках, затем обновите данные.')
})()
