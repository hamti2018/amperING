; (() => {
  const LIBRARIES = [
    'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js',
    'https://cdn.jsdelivr.net/npm/svg2pdf.js@2.9.0/dist/svg2pdf.umd.min.js',
    'https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/dist/jspdf.plugin.autotable.min.js',
  ]
  const scriptUrl = new URL(document.currentScript.src)
  const ASSETS_URL = new URL('./pdf-assets.js', scriptUrl)
  if (scriptUrl.searchParams.has('v')) ASSETS_URL.searchParams.set('v', scriptUrl.searchParams.get('v'))
  const ASSETS_SCRIPT = ASSETS_URL.href
  let loadPromise

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`)
      if (existing?.dataset.loaded === 'true') return resolve()
      if (existing) {
        existing.addEventListener('load', resolve, { once: true })
        existing.addEventListener('error', reject, { once: true })
        return
      }

      const script = document.createElement('script')
      script.src = src
      script.async = true
      script.onload = () => {
        script.dataset.loaded = 'true'
        resolve()
      }
      script.onerror = () => reject(new Error('Не удалось загрузить библиотеку PDF. Проверьте подключение к интернету.'))
      document.head.append(script)
    })
  }

  function ensureLibraries() {
    if (!loadPromise) {
      loadPromise = [...LIBRARIES, ASSETS_SCRIPT]
        .reduce((chain, src) => chain.then(() => loadScript(src)), Promise.resolve())
        .catch((error) => {
          loadPromise = null
          throw error
        })
    }
    return loadPromise
  }

  function addText(doc, label, value, x, y, width = 182) {
    const text = `${label}: ${value || '—'}`
    const lines = doc.splitTextToSize(text, width)
    doc.text(lines, x, y)
    return y + Math.max(1, lines.length) * 4.5
  }

  async function create(invoice) {
    await ensureLibraries()
    const { jsPDF } = window.jspdf || {}
    if (!jsPDF) throw new Error('Библиотека PDF не загрузилась.')

    const { regularFont, boldFont, logoSvg } = window.AMPER_PDF_ASSETS

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    doc.addFileToVFS('Roboto-Regular.ttf', regularFont)
    doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal')
    doc.addFileToVFS('Roboto-Bold.ttf', boldFont)
    doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold')
    doc.setProperties({ title: `Смета № ${invoice.number}`, subject: 'Электромонтажные услуги', author: 'AMPER ING' })

    const svgMarkup = new TextDecoder().decode(Uint8Array.from(atob(logoSvg), (char) => char.charCodeAt(0)))
    const svgDocument = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml')
    const logoElement = svgDocument.documentElement
    if (svgDocument.querySelector('parsererror')) throw new Error('Не удалось прочитать SVG-логотип.')
    if (typeof doc.svg !== 'function') throw new Error('Модуль SVG для PDF не загрузился.')
    await doc.svg(logoElement, { x: 14, y: 12, width: 24, height: 24 })
    doc.setFont('Roboto', 'bold')
    doc.setFontSize(15)
    doc.setTextColor(24, 59, 53)
    doc.text('AMPER ING', 43, 19)
    doc.setFont('Roboto', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(15, 20, 18)
    doc.text('Электрика любой сложности', 43, 25)
    const companyPhones = window.AMPER_CONFIG?.companyPhones || []
    if (companyPhones.length) {
      doc.setFont('Roboto', 'bold')
      doc.setFontSize(9)
      doc.setTextColor(35, 40, 37)
      doc.text(`Тел.: ${companyPhones.join('     ·     ')}`, 43, 30)
    }
    doc.setFont('Roboto', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(15, 20, 18)
    doc.text(`СМЕТА № ${invoice.number}`, 43, 38)

    let y = 48
    doc.setFont('Roboto', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(30, 35, 32)
    y = addText(doc, 'Дата', invoice.date, 14, y)
    y = addText(doc, 'Заказчик', invoice.name, 14, y)
    y = addText(doc, 'Телефон', invoice.phone, 14, y)
    y = addText(doc, 'Адрес работ', invoice.address, 14, y)
    if (invoice.coordinates) y = addText(doc, 'GPS-координаты', invoice.coordinates, 14, y)

    doc.autoTable({
      startY: y + 2,
      margin: { left: 14, right: 14, top: 14, bottom: 14 },
      head: [['№', 'Наименование услуги', 'Кол-во', 'Ед.', 'Цена, ₽', 'Сумма, ₽']],
      body: invoice.services.map((service, index) => [
        String(index + 1), service.name, String(service.qty), service.unit,
        invoice.money(service.price), invoice.money(service.price * service.qty),
      ]),
      foot: [
        ['', '', '', '', 'Стоимость услуг', invoice.money(invoice.subtotal)],
        ['', '', '', '', 'Общая скидка', `− ${invoice.money(invoice.discount)}`],
        ['', '', '', '', 'ИТОГО', invoice.money(invoice.total)],
      ],
      showFoot: 'lastPage',
      theme: 'grid',
      styles: { font: 'Roboto', fontSize: 8, cellPadding: 2.5, overflow: 'linebreak', textColor: [30, 35, 32], lineColor: [205, 215, 210] },
      headStyles: { font: 'Roboto', fontStyle: 'bold', fillColor: [24, 59, 53], textColor: [255, 255, 255], halign: 'center' },
      footStyles: { font: 'Roboto', fontStyle: 'normal', fillColor: [245, 248, 246], textColor: [30, 35, 32], halign: 'right' },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center' },
        1: { cellWidth: 'auto' },
        2: { cellWidth: 18, halign: 'right' },
        3: { cellWidth: 14, halign: 'center' },
        4: { cellWidth: 28, halign: 'right' },
        5: { cellWidth: 29, halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'foot' && data.row.index === 2) {
          data.cell.styles.fontStyle = 'bold'
          data.cell.styles.lineWidth = { top: 0.6 }
          data.cell.styles.lineColor = [24, 59, 53]
        }
      },
    })

    let signatureY = doc.lastAutoTable.finalY + 18
    if (signatureY > 265) {
      doc.addPage()
      signatureY = 30
    }
    doc.setFont('Roboto', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(70, 75, 72)
    return doc.output('blob')
  }

  window.InvoicePdf = { create }
})()
