// Data import (FR-13). Checks a CSV file against the agreed templates. Everything here is pure: it parses,
// validates and reports, and never writes. Committing the valid rows is a later step (import_batch,
// see docs/api-contracts.md).
import Papa from 'papaparse'
import { normalizeMobile, PREFERRED_CHANNELS } from '../customers/customerUtils.js'

const CHANNEL_CODES = PREFERRED_CHANNELS.map((channel) => channel.value)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/ // the same rule as customers/customerUtils.js
const MAX_INTEGER = 2147483647 // integer columns in the database
const MAX_DESCRIPTION = 1000 // the same limit as the product form

// Each check returns the problem as text after the column name, or null when the value is fine.
const money = (value) => {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return 'must be a number, for example 850.00.'
  if (Number(value) < 0) return 'must not be negative.'
  if (/\.\d{3,}$/.test(value)) return 'can have at most 2 decimal places.'
  return null
}

const wholeNumber = (min) => (value) => {
  if (!/^-?\d+$/.test(value)) return 'must be a whole number.'
  if (Number(value) < min) return min > 0 ? 'must be greater than 0.' : 'must not be negative.'
  if (Number(value) > MAX_INTEGER) return 'is too large.'
  return null
}

const PRODUCT_COLUMNS = [
  { name: 'sku', required: true },
  { name: 'name', required: true },
  { name: 'brand', required: true },
  { name: 'scent_family', required: true }, // free text in the database, so there is no list to check against
  { name: 'size_ml', required: true, check: wholeNumber(1) },
  { name: 'retail_price', required: true, check: money },
  { name: 'reseller_price', required: true, check: money },
  { name: 'reorder_level', required: true, check: wholeNumber(0) },
  {
    name: 'description',
    required: false,
    check: (value) => (value.length > MAX_DESCRIPTION ? `must be ${MAX_DESCRIPTION} characters or fewer.` : null),
  },
]

// Consent for imported customers (blocker B3, decided 28 Nov 2026). A customer is imported only when the
// template says they agreed to the privacy notice, as the Customers form requires.
const CONSENT_ANSWERS = ['yes', 'no']
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const todayInManila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())

const consentCheck = (value) => {
  const answer = value.toLowerCase()
  if (!CONSENT_ANSWERS.includes(answer)) return 'must be yes or no.'
  if (answer === 'no') {
    return "is no: this customer hasn't agreed to the privacy notice, so they can't be imported. Get their agreement, then add them on the Customers screen."
  }
  return null
}

// A real calendar date (2026-02-30 is refused), not after today in the Philippines.
const consentDateCheck = (value) => {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const real = ISO_DATE.test(value) && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  if (!real) return 'must be a date written as YYYY-MM-DD, for example 2026-10-14, or left blank.'
  if (value > todayInManila()) return 'must not be in the future.'
  return null
}

const CUSTOMER_COLUMNS = [
  { name: 'name', required: true },
  {
    name: 'mobile',
    required: true,
    check: (value) => (normalizeMobile(value) ? null : 'must be an 11-digit mobile number starting with 09, for example 0917 123 4567.'),
  },
  { name: 'email', required: false, check: (value) => (EMAIL.test(value) ? null : 'must be a valid e-mail address, or left blank.') },
  { name: 'address', required: false },
  {
    name: 'preferred_channel',
    required: true,
    check: (value) => (CHANNEL_CODES.includes(value.toLowerCase()) ? null : `must be ${CHANNEL_CODES.join(' or ')}.`),
  },
  { name: 'consent', required: true, check: consentCheck },
  { name: 'consent_date', required: false, check: consentDateCheck },
]

// keyOf: the value that must be unique (empty when there is none). cleanOf: the values a commit would store.
export const IMPORT_TYPES = {
  products: {
    key: 'products',
    label: 'Products',
    templateName: 'sj-products-template.csv',
    columns: PRODUCT_COLUMNS,
    keyLabel: 'SKU',
    keyOf: (values) => values.sku.toUpperCase(),
    existingKeyOf: (record) => String(record.sku ?? '').trim().toUpperCase(),
    existingMessage: 'SKU already exists in the product list.',
    cleanOf: (values) => ({
      sku: values.sku.toUpperCase(),
      name: values.name,
      brand: values.brand,
      scent_family: values.scent_family,
      size_ml: Number(values.size_ml),
      retail_price: values.retail_price, // kept as text so the centavos stay exact
      reseller_price: values.reseller_price,
      reorder_level: Number(values.reorder_level),
      description: values.description,
    }),
    rules: [
      'Required: sku, name, brand, scent_family, size_ml, retail_price, reseller_price and reorder_level.',
      'sku must be unique in the file and not already in the product list. Case and spaces are ignored.',
      'size_ml is a whole number above 0 (millilitres). reorder_level is a whole number, 0 or more.',
      'retail_price and reseller_price are pesos, 0 or more, with at most 2 decimal places.',
      'description is optional, up to 1000 characters.',
    ],
  },
  customers: {
    key: 'customers',
    label: 'Customers',
    templateName: 'sj-customers-template.csv',
    columns: CUSTOMER_COLUMNS,
    keyLabel: 'Mobile number',
    keyOf: (values) => normalizeMobile(values.mobile) ?? '',
    existingKeyOf: (record) => normalizeMobile(record.mobile) ?? '',
    existingMessage: 'Mobile number already belongs to another customer.',
    cleanOf: (values) => ({
      name: values.name,
      mobile: normalizeMobile(values.mobile),
      email: values.email || null,
      address: values.address || null,
      preferred_channel: values.preferred_channel.toLowerCase(),
      // Midnight in the Philippines on the consent date. null: the commit path (not built yet) should use the
      // import time and ask the Owner to confirm that these customers agreed.
      consent_at: values.consent_date ? `${values.consent_date}T00:00:00+08:00` : null,
    }),
    rules: [
      'Required: name, mobile and preferred_channel.',
      'mobile is 11 digits starting with 09. Spaces, dashes and +63 are accepted. It must be unique in the file and across existing customers.',
      'preferred_channel is walk_in or online.',
      'email and address are optional. An email must be a valid address when it is filled in.',
      'consent is yes or no: whether the customer agreed to the privacy notice. Only yes rows are imported. A no row is rejected; add that customer on the Customers screen once they agree.',
      'consent_date is optional, written as YYYY-MM-DD and not in the future. When it is blank, the import date becomes the consent date.',
    ],
  },
}

const normalizeHeader = (name) => String(name ?? '').trim().toLowerCase()

// Splits CSV text into the header row and the data records. `rowNumber` is the line as a spreadsheet
// shows it, so the header is row 1. Malformed CSV is kept as issues for the row it belongs to.
export function parseCsv(text) {
  const { data, errors } = Papa.parse(text.replace(/^﻿/, ''), { delimiter: ',', header: false, skipEmptyLines: false })
  const fileIssues = []
  const issuesByIndex = new Map()
  for (const error of errors) {
    const message = `Not valid CSV (${error.message}).`
    if (error.row === undefined) fileIssues.push(message)
    else issuesByIndex.set(error.row, [...(issuesByIndex.get(error.row) ?? []), message])
  }
  const [headerRow = [], ...rest] = data
  return {
    headerRow,
    headerIssues: [...fileIssues, ...(issuesByIndex.get(0) ?? [])],
    records: rest.map((cells, i) => ({ rowNumber: i + 2, cells, parseIssues: issuesByIndex.get(i + 1) ?? [] })),
  }
}

// Compares the header row with the template. Missing required columns and repeated template columns block
// the file. Unknown columns and a missing optional column are reported but do not block it.
export function checkHeader(type, headerRow, headerIssues = []) {
  const found = headerRow.map(normalizeHeader)
  const templateNames = type.columns.map((column) => column.name)
  const duplicated = [...new Set(found.filter((name, i) => templateNames.includes(name) && found.indexOf(name) !== i))]
  const missingRequired = type.columns.filter((column) => column.required && !found.includes(column.name)).map((column) => column.name)
  const missingOptional = type.columns.filter((column) => !column.required && !found.includes(column.name)).map((column) => column.name)
  const unknown = found.filter((name) => !templateNames.includes(name)).map((name) => name || '(blank)')
  return {
    ok: missingRequired.length === 0 && duplicated.length === 0 && headerIssues.length === 0,
    missingRequired,
    missingOptional,
    duplicated,
    unknown,
    issues: headerIssues,
  }
}

function readRow(type, record, headerNames, headerLength) {
  const values = {}
  for (const column of type.columns) {
    const at = headerNames.indexOf(column.name)
    values[column.name] = at === -1 ? '' : String(record.cells[at] ?? '').trim()
  }

  const errors = [...record.parseIssues]
  if (record.cells.slice(headerLength).some((cell) => String(cell ?? '').trim() !== '')) {
    errors.push(`This row has more values than the header (${headerLength} columns).`)
  }
  for (const column of type.columns) {
    const value = values[column.name]
    if (value === '') {
      if (column.required) errors.push(`${column.name} is required.`)
    } else if (column.check) {
      const problem = column.check(value)
      if (problem) errors.push(`${column.name} ${problem}`)
    }
  }

  return { rowNumber: record.rowNumber, values, errors, key: type.keyOf(values), duplicateInFile: false, duplicateExisting: false }
}

// Checks the whole file. `existingRecords` are the records already in the database (read-only), used for
// duplicates against existing data. Each row ends up either valid or error, so valid + invalid = rows read.
export function analyzeImport(type, text, existingRecords) {
  const parsed = parseCsv(text)
  const header = checkHeader(type, parsed.headerRow, parsed.headerIssues)
  if (!header.ok) return { header, rows: [], summary: null }

  const headerNames = parsed.headerRow.map(normalizeHeader)
  const headerLength = parsed.headerRow.length
  const rows = []
  let blankLines = 0
  for (const record of parsed.records) {
    const blank = record.parseIssues.length === 0 && record.cells.every((cell) => String(cell ?? '').trim() === '')
    if (blank) blankLines += 1
    else rows.push(readRow(type, record, headerNames, headerLength))
  }

  const existingKeys = new Set(existingRecords.map(type.existingKeyOf).filter(Boolean))
  const rowsByKey = new Map()
  for (const row of rows) {
    if (row.key) rowsByKey.set(row.key, [...(rowsByKey.get(row.key) ?? []), row.rowNumber])
  }
  for (const row of rows) {
    if (!row.key) continue
    const others = rowsByKey.get(row.key).filter((rowNumber) => rowNumber !== row.rowNumber)
    if (others.length > 0) {
      row.duplicateInFile = true
      row.errors.push(`${type.keyLabel} also appears on row${others.length > 1 ? 's' : ''} ${others.join(', ')}.`)
    }
    if (existingKeys.has(row.key)) {
      row.duplicateExisting = true
      row.errors.push(type.existingMessage)
    }
  }
  for (const row of rows) {
    row.status = row.errors.length > 0 ? 'error' : 'valid'
    row.clean = row.status === 'valid' ? type.cleanOf(row.values) : null
  }

  const count = (test) => rows.filter(test).length
  const summary = {
    rowsRead: rows.length,
    valid: count((row) => row.status === 'valid'),
    invalid: count((row) => row.status === 'error'),
    duplicateInFile: count((row) => row.duplicateInFile),
    duplicateExisting: count((row) => row.duplicateExisting),
    blankLines,
    existingChecked: existingRecords.length,
  }
  return { header, rows, summary }
}

// RFC 4180 escaping: a value with a comma, a quote or a line break goes in double quotes, and quotes double up.
export function csvCell(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

// Only the rows with errors, with the row number, the values as read and the messages.
export function errorReportCsv(type, rows) {
  const lines = [
    ['row', ...type.columns.map((column) => column.name), 'errors'],
    ...rows
      .filter((row) => row.status === 'error')
      .map((row) => [row.rowNumber, ...type.columns.map((column) => row.values[column.name]), row.errors.join('; ')]),
  ]
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function templateCsv(type) {
  return `${type.columns.map((column) => column.name).join(',')}\r\n`
}

// A download link target. The byte-order mark makes Excel on Windows read UTF-8 (names with ñ) correctly.
export function csvDataUrl(text) {
  return `data:text/csv;charset=utf-8,${encodeURIComponent(`﻿${text}`)}`
}
