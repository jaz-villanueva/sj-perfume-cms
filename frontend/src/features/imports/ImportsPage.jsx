import { useEffect, useMemo, useRef, useState } from 'react'
import { customersApi } from '../customers/customersApi.js'
import { productsApi } from '../products/productsApi.js'
import { IMPORT_TYPES, analyzeImport, csvDataUrl, errorReportCsv, templateCsv } from './importUtils.js'
import styles from './imports.module.css'

// Committing needs a database write path (import_batch, see docs/api-contracts.md), which is not built yet.
// Keep this false until that path exists. While it is false the commit button stays disabled.
const COMMIT_AVAILABLE = false
const MAX_FILE_BYTES = 5 * 1024 * 1024

// The existing records are read only, through the same functions the Products and Customers pages use.
const SOURCES = {
  products: { load: () => productsApi.listProducts(), isSample: productsApi.isSample },
  customers: { load: () => customersApi.listCustomers(), isSample: customersApi.isSample },
}

function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('the file could not be read.'))
    reader.readAsText(file)
  })
}

export default function ImportsPage() {
  const [typeKey, setTypeKey] = useState('products')
  const [file, setFile] = useState(null) // { name, text }
  const [fileError, setFileError] = useState('')
  const [existing, setExisting] = useState(null) // { key, records, error }
  const [notice, setNotice] = useState('')
  const latestRead = useRef(0) // a file picked later, or a change of type, cancels an earlier read

  const type = IMPORT_TYPES[typeKey]
  const source = SOURCES[typeKey]

  useEffect(() => {
    let active = true
    source
      .load()
      .then((records) => {
        if (active) setExisting({ key: typeKey, records, error: '' })
      })
      .catch((error) => {
        if (active) {
          setExisting({ key: typeKey, records: null, error: `Could not load the existing ${type.label.toLowerCase()}: ${error.message}` })
        }
      })
    return () => {
      active = false
    }
  }, [typeKey, source, type])

  const existingRecords = existing?.key === typeKey ? existing.records : null
  const existingError = existing?.key === typeKey ? existing.error : ''
  const analysis = useMemo(
    () => (file && existingRecords ? analyzeImport(type, file.text, existingRecords) : null),
    [file, type, existingRecords],
  )
  const summary = analysis?.summary ?? null
  const canCommit = COMMIT_AVAILABLE && summary !== null && summary.valid > 0

  const templateHref = useMemo(() => csvDataUrl(templateCsv(type)), [type])
  const errorHref = useMemo(
    () => (summary && summary.invalid > 0 ? csvDataUrl(errorReportCsv(type, analysis.rows)) : ''),
    [analysis, summary, type],
  )

  async function chooseFile(event) {
    const chosen = event.target.files?.[0]
    const read = ++latestRead.current
    setFile(null)
    setFileError('')
    setNotice('')
    if (!chosen) return
    if (!/\.csv$/i.test(chosen.name)) {
      setFileError('Choose a .csv file.')
      return
    }
    if (chosen.size > MAX_FILE_BYTES) {
      setFileError('This file is larger than 5 MB. Split it into smaller files and import each one.')
      return
    }
    try {
      const text = await readFileText(chosen)
      if (read === latestRead.current) setFile({ name: chosen.name, text })
    } catch (error) {
      if (read === latestRead.current) setFileError(`The file could not be read: ${error.message}`)
    }
  }

  function chooseType(event) {
    latestRead.current += 1
    setTypeKey(event.target.value)
    setFile(null)
    setFileError('')
    setNotice('')
  }

  function commitValidRows() {
    // Reached only when COMMIT_AVAILABLE is switched on. The write path does not exist yet, so nothing is saved here.
    if (!canCommit) return
    setNotice('Committing is not connected yet. Nothing was saved.')
  }

  const header = analysis?.header ?? null
  const rowsRead = summary?.rowsRead ?? 0

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.band}>Data</p>
          <h1 className={styles.title}>Import data</h1>
          <p className={styles.lead}>
            Check a CSV file against the template before anything is saved. Every row is checked, and nothing is written yet.
          </p>
        </div>
        <label className={styles.field}>
          <span className={styles.eyebrow}>Import</span>
          <select value={typeKey} onChange={chooseType}>
            {Object.values(IMPORT_TYPES).map((option) => (
              <option key={option.key} value={option.key}>{option.label}</option>
            ))}
          </select>
        </label>
      </header>

      {source.isSample && <p className={styles.sampleNote}>Checking against sample data. The database is not connected yet.</p>}
      {existingError && <p role="alert" className={styles.error}>{existingError}</p>}

      <section className={styles.panel} aria-labelledby="template-heading">
        <h2 id="template-heading">1. Get the template</h2>
        <p className={styles.subtitle}>
          Keep the header row exactly as the template has it. Columns that are not in the template are ignored.
        </p>
        <div>
          <a className={styles.button} href={templateHref} download={type.templateName}>
            Download {type.label.toLowerCase()} template
          </a>
        </div>
        <ul className={styles.rules}>
          {type.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <section className={styles.panel} aria-labelledby="file-heading">
        <h2 id="file-heading">2. Choose the CSV file</h2>
        <label className={styles.fileField}>
          <span className={styles.eyebrow}>CSV file</span>
          <input key={typeKey} type="file" accept=".csv,text/csv" onChange={chooseFile} />
        </label>
        {fileError && <p role="alert" className={styles.error}>{fileError}</p>}
        {file && !existingRecords && !existingError && (
          <p className={styles.muted}>Loading the existing {type.label.toLowerCase()} to check for duplicates…</p>
        )}
      </section>

      {analysis && header && !header.ok && (
        <section className={styles.panel} aria-labelledby="header-heading">
          <h2 id="header-heading">The header row needs fixing</h2>
          <div role="alert" className={styles.error}>
            {header.missingRequired.length > 0 && <p>Missing required columns: {header.missingRequired.join(', ')}.</p>}
            {header.duplicated.length > 0 && <p>These columns appear more than once: {header.duplicated.join(', ')}.</p>}
            {header.issues.map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
            <p>No rows were checked. Fix the header row and choose the file again.</p>
          </div>
          {header.unknown.length > 0 && <p className={styles.subtitle}>Not in the template: {header.unknown.join(', ')}.</p>}
        </section>
      )}

      {analysis && header?.ok && summary && (
        <>
          <section className={styles.panel} aria-labelledby="summary-heading">
            <h2 id="summary-heading">3. Reconciliation</h2>
            <table className={styles.table} aria-label="Reconciliation summary">
              <tbody>
                <tr>
                  <th scope="row">Rows read</th>
                  <td className={styles.number}>{summary.rowsRead}</td>
                </tr>
                <tr>
                  <th scope="row">Valid</th>
                  <td className={styles.number}>{summary.valid}</td>
                </tr>
                <tr>
                  <th scope="row">Invalid</th>
                  <td className={styles.number}>{summary.invalid}</td>
                </tr>
                <tr>
                  <th scope="row">Duplicate within file</th>
                  <td className={styles.number}>{summary.duplicateInFile}</td>
                </tr>
                <tr>
                  <th scope="row">Duplicate against existing records</th>
                  <td className={styles.number}>{summary.duplicateExisting}</td>
                </tr>
                <tr>
                  <th scope="row">Existing {type.label.toLowerCase()} checked</th>
                  <td className={styles.number}>{summary.existingChecked}</td>
                </tr>
                <tr>
                  <th scope="row">Blank lines skipped</th>
                  <td className={styles.number}>{summary.blankLines}</td>
                </tr>
              </tbody>
            </table>
            <p className={styles.subtitle}>
              Check: {summary.valid} valid + {summary.invalid} invalid = {rowsRead} rows read. An invalid row has at least one
              error; a duplicate is also counted as invalid.
            </p>
            {header.unknown.length > 0 && (
              <p className={styles.subtitle}>Ignored, not in the template: {header.unknown.join(', ')}.</p>
            )}
            {header.missingOptional.length > 0 && (
              <p className={styles.subtitle}>Optional column not in the file, so its values are blank: {header.missingOptional.join(', ')}.</p>
            )}
            {rowsRead === 0 && <p className={styles.muted}>No data rows were found below the header.</p>}
            <div className={styles.actions}>
              {summary.invalid > 0 ? (
                <a className={styles.button} href={errorHref} download={`${type.key}-import-errors.csv`}>
                  Download error report ({summary.invalid} {summary.invalid === 1 ? 'row' : 'rows'})
                </a>
              ) : (
                <p className={styles.muted}>No errors to report.</p>
              )}
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="preview-heading">
            <h2 id="preview-heading">Row preview</h2>
            <div className={styles.scroll}>
              <table className={styles.table} aria-label="Row preview">
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Status</th>
                    {type.columns.map((column) => (
                      <th scope="col" key={column.name}>{column.name}</th>
                    ))}
                    <th scope="col">Problems</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.rows.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className={styles.number}>{row.rowNumber}</td>
                      <td className={row.status === 'valid' ? styles.valid : styles.invalid}>
                        {row.status === 'valid' ? 'Valid' : 'Error'}
                      </td>
                      {type.columns.map((column) => (
                        <td key={column.name}>{row.values[column.name]}</td>
                      ))}
                      <td className={styles.problems}>{row.errors.join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <section className={styles.panel} aria-labelledby="commit-heading">
        <h2 id="commit-heading">4. Commit</h2>
        <p className={styles.subtitle}>
          When committing is available, only the valid rows are saved, in one step.
        </p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={!canCommit} onClick={commitValidRows}>
            Commit valid rows
          </button>
        </div>
        <p className={styles.muted}>Committing imports needs a database write path, which is not built yet.</p>
        {notice && <p role="status">{notice}</p>}
      </section>
    </section>
  )
}
