import { describe, expect, it } from 'vitest'
import { IMPORT_TYPES, analyzeImport, checkHeader, csvCell, csvDataUrl, errorReportCsv, parseCsv, templateCsv } from './importUtils.js'

// Synthetic fixtures only. No real client data.
const PRODUCTS = IMPORT_TYPES.products
const CUSTOMERS = IMPORT_TYPES.customers
const PRODUCT_HEADER = 'sku,name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level,description'
const CUSTOMER_HEADER = 'name,mobile,email,address,preferred_channel,consent,consent_date'
const GOOD = 'TEST-001,Test Bloom,Test Brand,Floral,50,850.00,600.00,5,Synthetic row'
const csv = (header, ...lines) => [header, ...lines].join('\n')
const productCsv = (...lines) => csv(PRODUCT_HEADER, ...lines)
const customerCsv = (...lines) => csv(CUSTOMER_HEADER, ...lines)
const EXISTING_PRODUCTS = [{ sku: 'TEST-900' }]
const EXISTING_CUSTOMERS = [{ mobile: '09171230000' }]

describe('templates', () => {
  it('has the agreed product headers', () => {
    expect(templateCsv(PRODUCTS)).toBe(`${PRODUCT_HEADER}\r\n`)
  })

  it('has the agreed customer headers', () => {
    expect(templateCsv(CUSTOMERS)).toBe(`${CUSTOMER_HEADER}\r\n`)
  })

  it('makes a data URL that starts with a byte-order mark, for Excel', () => {
    const url = csvDataUrl(templateCsv(PRODUCTS))
    expect(url.startsWith('data:text/csv;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toBe(`﻿${PRODUCT_HEADER}\r\n`)
  })
})

describe('header check', () => {
  it('accepts the template header, ignoring case, surrounding spaces and a byte-order mark', () => {
    const text = `﻿ SKU ,Name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level,description\n${GOOD}`
    const result = analyzeImport(PRODUCTS, text, [])
    expect(result.header.ok).toBe(true)
    expect(result.summary.valid).toBe(1)
  })

  it('blocks the file and lists missing required columns', () => {
    const text = 'sku,name,brand,scent_family,size_ml,reseller_price,reorder_level,description\nTEST-001,Test Bloom,Test Brand,Floral,50,600.00,5,'
    const result = analyzeImport(PRODUCTS, text, [])
    expect(result.header.ok).toBe(false)
    expect(result.header.missingRequired).toEqual(['retail_price'])
    expect(result.rows).toEqual([])
    expect(result.summary).toBeNull()
  })

  it('reports unknown columns without blocking the file', () => {
    const result = analyzeImport(PRODUCTS, csv(`${PRODUCT_HEADER},notes`, `${GOOD},a note`), [])
    expect(result.header.ok).toBe(true)
    expect(result.header.unknown).toEqual(['notes'])
    expect(result.summary.valid).toBe(1)
  })

  it('blocks a template column that appears twice', () => {
    const header = checkHeader(PRODUCTS, [...PRODUCT_HEADER.split(','), 'sku'])
    expect(header.ok).toBe(false)
    expect(header.duplicated).toEqual(['sku'])
  })

  it('treats a missing optional column as blank values', () => {
    const text = 'sku,name,brand,scent_family,size_ml,retail_price,reseller_price,reorder_level\nTEST-001,Test Bloom,Test Brand,Floral,50,850.00,600.00,5'
    const result = analyzeImport(PRODUCTS, text, [])
    expect(result.header.ok).toBe(true)
    expect(result.header.missingOptional).toEqual(['description'])
    expect(result.summary.valid).toBe(1)
  })

  it('reports a line that is not valid CSV as a header problem when it is the header', () => {
    const result = analyzeImport(PRODUCTS, `"${PRODUCT_HEADER}\n${GOOD}`, [])
    expect(result.header.ok).toBe(false)
    expect(result.header.issues.length).toBeGreaterThan(0)
  })
})

describe('required fields and values', () => {
  const rowErrors = (row, type = PRODUCTS, header = PRODUCT_HEADER) => {
    const result = analyzeImport(type, csv(header, row), [])
    return result.rows[0].errors
  }

  it('flags blank required fields and leaves the optional description alone', () => {
    expect(rowErrors('TEST-001,,Test Brand,Floral,50,850.00,600.00,5,')).toEqual(['name is required.'])
    expect(rowErrors(',Test Bloom,Test Brand,Floral,50,850.00,600.00,5,')).toEqual(['sku is required.'])
  })

  it('requires a whole number above zero for size_ml', () => {
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,0,850.00,600.00,5,')).toEqual(['size_ml must be greater than 0.'])
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,12.5,850.00,600.00,5,')).toEqual(['size_ml must be a whole number.'])
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,fifty,850.00,600.00,5,')).toEqual(['size_ml must be a whole number.'])
  })

  it('rejects negative and badly formatted prices', () => {
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,50,-1,600.00,5,')).toEqual(['retail_price must not be negative.'])
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,50,850.00,abc,5,')).toEqual([
      'reseller_price must be a number, for example 850.00.',
    ])
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,50,850.005,600.00,5,')).toEqual([
      'retail_price can have at most 2 decimal places.',
    ])
  })

  it('allows a reorder level of zero but not a negative one', () => {
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,50,850.00,600.00,0,')).toEqual([])
    expect(rowErrors('TEST-001,Test Bloom,Test Brand,Floral,50,850.00,600.00,-1,')).toEqual(['reorder_level must not be negative.'])
  })

  it('limits the description length', () => {
    expect(rowErrors(`TEST-001,Test Bloom,Test Brand,Floral,50,850.00,600.00,5,${'x'.repeat(1001)}`)).toEqual([
      'description must be 1000 characters or fewer.',
    ])
  })

  it('reports a row with more values than the header has columns', () => {
    expect(rowErrors(`${GOOD},extra`)).toEqual(['This row has more values than the header (9 columns).'])
  })

  it('checks customer mobile numbers, e-mail addresses and preferred channel', () => {
    const result = analyzeImport(
      CUSTOMERS,
      customerCsv(
        'Ana Reyes,0917 123 4567,ana@example.com,Malate,walk_in,yes,',
        'Carlo Mendoza,12345,,,online,yes,',
        'Bea Santos,09223334444,bea-at-example,,online,yes,',
        'Diego Ramos,09335556666,,,reseller,yes,',
        'Ella Cruz,09457778888,,,Online,yes,',
        'Faye Lim,+63 917 000 1111,,,walk_in,yes,',
      ),
      [],
    )
    expect(result.rows.map((row) => row.status)).toEqual(['valid', 'error', 'error', 'error', 'valid', 'valid'])
    expect(result.rows[1].errors).toEqual([
      'mobile must be an 11-digit mobile number starting with 09, for example 0917 123 4567.',
    ])
    expect(result.rows[2].errors).toEqual(['email must be a valid e-mail address, or left blank.'])
    expect(result.rows[3].errors).toEqual(['preferred_channel must be walk_in or online.'])
    expect(result.rows[4].clean.preferred_channel).toBe('online')
    expect(result.rows[5].clean.mobile).toBe('09170001111')
  })

  it('imports a customer only when consent is yes (B3)', () => {
    const result = analyzeImport(
      CUSTOMERS,
      customerCsv(
        'Ana Reyes,09171234567,,,walk_in,yes,2026-10-04',
        'Carlo Mendoza,09181112222,,,online,YES,',
        'Bea Santos,09223334444,,,online,no,',
        'Diego Ramos,09335556666,,,walk_in,,',
        'Ella Cruz,09457778888,,,online,maybe,',
      ),
      [],
    )
    expect(result.rows.map((row) => row.status)).toEqual(['valid', 'valid', 'error', 'error', 'error'])
    expect(result.rows[2].errors).toEqual([
      "consent is no: this customer hasn't agreed to the privacy notice, so they can't be imported. Get their agreement, then add them on the Customers screen.",
    ])
    expect(result.rows[3].errors).toEqual(['consent is required.'])
    expect(result.rows[4].errors).toEqual(['consent must be yes or no.'])
    expect(result.rows[0].clean.consent_at).toBe('2026-10-04T00:00:00+08:00')
    expect(result.rows[1].clean.consent_at).toBeNull()
  })

  it('checks the consent date (B3)', () => {
    const result = analyzeImport(
      CUSTOMERS,
      customerCsv(
        'Ana Reyes,09171234567,,,walk_in,yes,04/10/2026',
        'Carlo Mendoza,09181112222,,,online,yes,2026-02-30',
        'Bea Santos,09223334444,,,online,yes,2999-01-01',
      ),
      [],
    )
    expect(result.rows[0].errors).toEqual(['consent_date must be a date written as YYYY-MM-DD, for example 2026-10-14, or left blank.'])
    expect(result.rows[1].errors).toEqual(['consent_date must be a date written as YYYY-MM-DD, for example 2026-10-14, or left blank.'])
    expect(result.rows[2].errors).toEqual(['consent_date must not be in the future.'])
  })

  it('refuses a customer file without the consent column (B3)', () => {
    const result = analyzeImport(CUSTOMERS, 'name,mobile,email,address,preferred_channel\r\nAna Reyes,09171234567,,,walk_in\r\n', [])
    expect(result.header.ok).toBe(false)
    expect(result.header.missingRequired).toEqual(['consent'])
  })

  it('stores the normalised values that a commit would use, only for valid rows', () => {
    const result = analyzeImport(PRODUCTS, productCsv(' test-001 , Test Bloom ,Test Brand,Floral,50,850.00,600.00,5,'), [])
    expect(result.rows[0].clean).toEqual({
      sku: 'TEST-001',
      name: 'Test Bloom',
      brand: 'Test Brand',
      scent_family: 'Floral',
      size_ml: 50,
      retail_price: '850.00',
      reseller_price: '600.00',
      reorder_level: 5,
      description: '',
    })
  })
})

describe('duplicates', () => {
  it('flags every row whose SKU repeats inside the file, ignoring case and spaces', () => {
    const result = analyzeImport(PRODUCTS, productCsv(GOOD, 'TEST-002,Test Woods,Test Brand,Woody,100,1200.00,900.00,3,', 'test-001 ,Other,Test Brand,Floral,50,850.00,600.00,5,'), [])
    expect(result.rows.map((row) => row.duplicateInFile)).toEqual([true, false, true])
    expect(result.rows[0].errors).toEqual(['SKU also appears on row 4.'])
    expect(result.rows[2].errors).toEqual(['SKU also appears on row 2.'])
    expect(result.summary.duplicateInFile).toBe(2)
    expect(result.summary.valid).toBe(1)
  })

  it('flags a SKU that already exists in the product list', () => {
    const result = analyzeImport(PRODUCTS, productCsv('test-900,Test Bloom,Test Brand,Floral,50,850.00,600.00,5,'), EXISTING_PRODUCTS)
    expect(result.rows[0].duplicateExisting).toBe(true)
    expect(result.rows[0].errors).toEqual(['SKU already exists in the product list.'])
    expect(result.summary).toMatchObject({ valid: 0, invalid: 1, duplicateExisting: 1, existingChecked: 1 })
  })

  it('matches customers by normalised mobile number, inside the file and against existing customers', () => {
    const result = analyzeImport(
      CUSTOMERS,
      customerCsv(
        'Ana Reyes,+63 917 123 0000,,,walk_in,yes,',
        'Carlo Mendoza,0917-000-1111,,,online,yes,',
        'Bea Santos,639170001111,,,online,yes,',
      ),
      EXISTING_CUSTOMERS,
    )
    expect(result.rows.map((row) => row.duplicateExisting)).toEqual([true, false, false])
    expect(result.rows.map((row) => row.duplicateInFile)).toEqual([false, true, true])
    expect(result.rows[1].errors).toEqual(['Mobile number also appears on row 4.'])
    expect(result.summary).toMatchObject({ rowsRead: 3, valid: 0, invalid: 3, duplicateInFile: 2, duplicateExisting: 1 })
  })
})

describe('reconciliation', () => {
  // Row 2 valid. Row 3 blank (skipped). Row 4 has two problems. Rows 5 and 2 repeat a SKU. Row 6 exists already. Row 7 valid.
  const FILE = productCsv(
    GOOD,
    ',,,,,,,,',
    'TEST-002,,Test Brand,Woody,0,850.00,600.00,5,',
    'TEST-001,Repeat,Test Brand,Floral,50,850.00,600.00,5,',
    'TEST-900,Existing,Test Brand,Floral,50,850.00,600.00,5,',
    'TEST-003,Test Iris,Test Brand,Floral,30,500.00,400.00,2,',
  )

  it('counts add up: valid plus invalid equals rows read, and blank lines are not rows', () => {
    const { summary } = analyzeImport(PRODUCTS, FILE, EXISTING_PRODUCTS)
    expect(summary).toEqual({
      rowsRead: 5,
      valid: 1,
      invalid: 4,
      duplicateInFile: 2,
      duplicateExisting: 1,
      blankLines: 1,
      existingChecked: 1,
    })
    expect(summary.valid + summary.invalid).toBe(summary.rowsRead)
  })

  it('counts a row with two problems once', () => {
    const { rows } = analyzeImport(PRODUCTS, FILE, EXISTING_PRODUCTS)
    const twoProblems = rows.find((row) => row.rowNumber === 4)
    expect(twoProblems.errors).toEqual(['name is required.', 'size_ml must be greater than 0.'])
    expect(twoProblems.status).toBe('error')
  })

  it('numbers rows as a spreadsheet does, with the header as row 1', () => {
    const { rows } = analyzeImport(PRODUCTS, FILE, EXISTING_PRODUCTS)
    expect(rows.map((row) => row.rowNumber)).toEqual([2, 4, 5, 6, 7])
  })

  it('reports a malformed CSV line as a problem with that row', () => {
    const result = analyzeImport(PRODUCTS, productCsv(GOOD, '"TEST-002,Unclosed,Test Brand,Floral,50,850.00,600.00,5,'), [])
    expect(result.rows[1].status).toBe('error')
    expect(result.rows[1].errors.some((message) => message.startsWith('Not valid CSV'))).toBe(true)
  })

  it('parseCsv keeps the file rows and blank lines apart', () => {
    const parsed = parseCsv(productCsv(GOOD, '', GOOD))
    expect(parsed.headerRow).toHaveLength(9)
    expect(parsed.records.map((record) => record.rowNumber)).toEqual([2, 3, 4])
  })
})

describe('error report', () => {
  it('lists only the rows with errors, with their row numbers and messages', () => {
    const { rows } = analyzeImport(PRODUCTS, productCsv(GOOD, 'TEST-002,,Test Brand,Woody,50,850.00,600.00,5,'), [])
    const lines = errorReportCsv(PRODUCTS, rows).trim().split('\r\n')
    expect(lines).toEqual([
      `row,${PRODUCT_HEADER},errors`,
      '3,TEST-002,,Test Brand,Woody,50,850.00,600.00,5,,name is required.',
    ])
  })

  it('escapes commas, quotes and line breaks in values', () => {
    const text = productCsv('TEST-004,"Bloom, ""Original""",Test Brand,Floral,50,850.00,600.00,x,"Line one\nLine two"')
    const lines = errorReportCsv(PRODUCTS, analyzeImport(PRODUCTS, text, []).rows)
    expect(lines).toBe(
      `row,${PRODUCT_HEADER},errors\r\n2,TEST-004,"Bloom, ""Original""",Test Brand,Floral,50,850.00,600.00,x,"Line one\nLine two",reorder_level must be a whole number.\r\n`,
    )
  })

  it('escapes single cells the way RFC 4180 does', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('x\ny')).toBe('"x\ny"')
    expect(csvCell(42)).toBe('42')
    expect(csvCell(null)).toBe('')
  })
})
