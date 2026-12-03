const SPREADSHEET_ID = 'ВСТАВЬТЕ_ID_ТАБЛИЦЫ'
const SHEET_NAME = 'Прайс услуг'

function doGet() {
  if (!SPREADSHEET_ID || SPREADSHEET_ID === 'ВСТАВЬТЕ_ID_ТАБЛИЦЫ') {
    return jsonOutput({ error: 'Укажите ID Google Таблицы в переменной SPREADSHEET_ID' })
  }

  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID)
  const sheet = spreadsheet.getSheetByName(SHEET_NAME)

  if (!sheet) {
    return jsonOutput({ error: `Не найдена вкладка «${SHEET_NAME}»` })
  }

  const values = sheet.getDataRange().getValues()
  if (values.length < 2) {
    return jsonOutput([])
  }

  const headers = values[0].map((value) => String(value).trim().toLocaleLowerCase('ru'))
  const nameColumn = headers.indexOf('наименование услуги')
  const unitColumn = headers.indexOf('единица измерения')
  const priceColumn = headers.indexOf('цена')

  if (nameColumn === -1 || unitColumn === -1 || priceColumn === -1) {
    return jsonOutput({
      error: 'Нужны столбцы «Наименование услуги», «Единица измерения» и «Цена»',
    })
  }

  const services = values
    .slice(1)
    .map((row, index) => ({
      id: String(index + 1),
      name: String(row[nameColumn] ?? '').trim(),
      unit: String(row[unitColumn] ?? '').trim() || 'усл.',
      price: parsePrice(row[priceColumn]),
    }))
    .filter((service) => service.name && Number.isFinite(service.price))

  return jsonOutput(services)
}

function parsePrice(value) {
  if (typeof value === 'number') {
    return value
  }

  // Принимает и десятичную запятую из локали Google Таблиц.
  const text = String(value ?? '').trim()
  if (!text) {
    return Number.NaN
  }

  const normalized = text.replace(/[\s\u00a0₽]/g, '').replace(',', '.')
  return Number(normalized)
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)
}
