// FrommConnect Hub — browser half.
//
// One sidebar entry, one full page, three tabs. No framework beyond the React the
// shell already provides, no CSS files, no build step: the style block is injected
// while the page is mounted and removed with it, and every colour comes from the
// shell's own tokens so the page follows light and dark themes for free.
//
// The page owns no business rules. It reads and writes through the Host routes in
// index.js, which is where validation, numbering, the template filler and the PDF
// conversion happen. Anything the page cannot do (no model, no interpreter) arrives
// as a dependency row with an explanation, not as a silent failure.

window.__ModuleLoader__.load({
  id: '@aryacode/dsh-arya-frommconnect-hub',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useRef, useCallback, useMemo } = React
    const h = React.createElement

    const NS = 'frommconnect.panel'

    /* ------------------------------------------------------------ copy */

    const EN = {
      'meta.title': 'FrommConnect Hub',
      nav: 'FrommConnect',
      title: 'FrommConnect Hub',
      subtitle: 'Service calls and internal quote drafts, in one place.',
      'tab.calls': 'Service calls',
      'tab.quotes': 'Quotes',
      'tab.setup': 'Setup',
      loading: 'Loading…',
      'banner.attention': 'Setup needs attention',
      'banner.fixable': '{fixable} of these can be fixed from this page.',
      'banner.manual': 'Open Setup to see what is required and why.',
      'banner.dismiss': 'Dismiss',
      'common.new': 'New',
      'common.save': 'Save',
      'common.saving': 'Saving…',
      'common.saved': 'Saved',
      'common.delete': 'Delete',
      'common.reload': 'Reload',
      'common.none': 'Nothing here yet.',
      'common.copy': 'Copy path',
      'common.copied': 'Copied',
      'common.close': 'Close',
      'calls.new': 'New service call',
      'calls.customer': 'Customer',
      'calls.site': 'Site / facility',
      'calls.contact': 'Contacted by',
      'calls.dates': 'Service date(s)',
      'calls.serviceType': 'Service type',
      'calls.equipment': 'Equipment / system',
      'calls.technician': 'Technician',
      'calls.notes': 'Field notes',
      'calls.notesHint': 'Write it the way you would say it on the phone. Polish turns it into report prose.',
      'calls.polish': 'Polish notes',
      'calls.polishing': 'Polishing…',
      'calls.polished': 'Report draft',
      'calls.polishedHint': 'Editable. These five sections are what lands in the report.',
      'calls.report': 'Create service report',
      'calls.reportHint': 'Writes a Word file and a PDF into the output folder. Tracked time stays internal — the report has no time or cost fields.',
      'calls.time': 'Time',
      'calls.start': 'Start timer',
      'calls.stop': 'Stop timer',
      'calls.entries': 'Logged time',
      'calls.total': 'Total',
      'calls.billable': 'Billable',
      'calls.export': 'Export time CSV',
      'calls.deleted': 'Deleted {id}.',
      'quotes.new': 'New quote',
      'quotes.customer': 'Customer',
      'quotes.site': 'Site / facility',
      'quotes.summary': 'Project summary',
      'quotes.summaryHint': 'One or two sentences from the engineer: what is there now, what it should do, how many units.',
      'quotes.draft': 'Draft with AI',
      'quotes.drafting': 'Drafting…',
      'quotes.fields': 'Quote text',
      'quotes.render': 'Create quote document',
      'quotes.renderHint': 'Fills Project Quote Template.docx. No prices — pricing stays in Salesforce / Infor M3.',
      'quotes.activities': 'Activities',
      'quotes.providerResp': 'FrommConnect responsibilities',
      'quotes.customerResp': 'Customer responsibilities',
      'quotes.assumptions': 'Assumptions',
      'quotes.listHint': 'One item per line.',
      setup: 'Setup',
      'setup.dependencies': 'Dependencies',
      'setup.dependenciesHint': 'What the plugin needs, what it found, and what it can install for you.',
      'setup.redetect': 'Re-detect',
      'setup.settings': 'Settings',
      'setup.saveSettings': 'Save settings',
      'setup.savedSettings': 'Settings saved. Reload the page to pick up new folders.',
      'setup.folders': 'Folders',
      'setup.restore': 'Restore bundled templates',
      'setup.testModel': 'Test model',
      'setup.testing': 'Testing…',
      'setup.modelOk': 'Model answered: {reply}',
      'setup.command': 'Command it would run',
      'setup.summary': '{ready} of {total} required items ready',
      error: 'Something went wrong',
      retry: 'Try again'
    }

    /* ----------------------------------------------------------- style */

    const CSS = [
      '.fc-page{width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-head{display:flex;align-items:center;gap:12px;padding:18px clamp(20px,3vw,36px) 12px}',
      '.fc-head h1{margin:0;font-size:19px;font-weight:600;letter-spacing:-0.01em}',
      '.fc-head p{margin:2px 0 0;font-size:12.5px;color:var(--dsw-alias-label-secondary,#666)}',
      '.fc-spacer{flex:1}',
      '.fc-tabs{display:flex;gap:2px;padding:0 clamp(20px,3vw,36px);border-bottom:1px solid var(--dsw-alias-border-l1,#e5e5e5)}',
      '.fc-tab{appearance:none;border:0;background:none;padding:9px 14px;font-size:13px;border-radius:8px 8px 0 0;cursor:pointer;color:var(--dsw-alias-label-secondary,#666);border-bottom:2px solid transparent}',
      '.fc-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary,#1a1a1a);border-bottom-color:var(--dsw-alias-state-business-primary,#2f6feb)}',
      '.fc-tab:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}',
      '.fc-body{flex:1;overflow:auto;padding:clamp(16px,2.5vw,28px) clamp(20px,3vw,36px) 48px}',
      '.fc-grid{display:grid;grid-template-columns:minmax(220px,270px) minmax(0,1fr);gap:20px;align-items:start}',
      '@media (max-width:900px){.fc-grid{grid-template-columns:1fr}}',
      '.fc-banner{display:flex;gap:12px;align-items:flex-start;margin:0 clamp(20px,3vw,36px) 4px;padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-state-warn-primary,#c98a15);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#c98a15) 10%,transparent)}',
      '.fc-banner b{font-size:12.5px}',
      '.fc-banner p{margin:2px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary,#666)}',
      '.fc-list{display:flex;flex-direction:column;gap:6px}',
      '.fc-item{display:block;text-align:left;width:100%;padding:9px 11px;border-radius:10px;border:.5px solid var(--dsw-alias-border-l2,#e0e0e0);background:var(--dsw-alias-bg-layer-1,#fafafa);cursor:pointer;font:inherit;color:inherit}',
      '.fc-item[aria-selected="true"]{border-color:var(--dsw-alias-state-business-primary,#2f6feb);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6feb) 8%,transparent)}',
      '.fc-item:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04))}',
      '.fc-item strong{display:block;font-size:12.5px;font-weight:600}',
      '.fc-item span{display:block;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a);margin-top:1px}',
      '.fc-card{border:.5px solid var(--dsw-alias-border-l2,#e0e0e0);border-radius:14px;background:var(--dsw-alias-bg-layer-1,#fafafa);padding:16px;margin-bottom:14px}',
      '.fc-card h3{margin:0 0 10px;font-size:13px;font-weight:600}',
      '.fc-card p.hint{margin:0 0 12px;font-size:12px;color:var(--dsw-alias-label-secondary,#666)}',
      '.fc-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px}',
      '.fc-field{display:flex;flex-direction:column;gap:4px}',
      '.fc-field label{font-size:11.5px;color:var(--dsw-alias-label-secondary,#666)}',
      '.fc-field input,.fc-field textarea,.fc-field select{font:inherit;font-size:12.5px;padding:7px 9px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l2,#dcdcdc);background:var(--dsw-alias-bg-base,#fff);color:inherit}',
      '.fc-field textarea{min-height:74px;resize:vertical;line-height:1.45}',
      '.fc-field.wide{grid-column:1/-1}',
      '.fc-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}',
      '.fc-btn{appearance:none;border:.5px solid var(--dsw-alias-border-l2,#dcdcdc);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12.5px;padding:6px 12px;border-radius:8px;cursor:pointer}',
      '.fc-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05))}',
      '.fc-btn.primary{background:var(--dsw-alias-state-business-primary,#2f6feb);border-color:transparent;color:#fff}',
      '.fc-btn.primary:hover{filter:brightness(1.06)}',
      '.fc-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.fc-status{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.fc-badge{display:inline-block;font-size:10.5px;padding:2px 7px;border-radius:999px;border:.5px solid currentColor}',
      '.fc-ok{color:var(--dsw-alias-state-success-primary,#1f8b4c)}',
      '.fc-warn{color:var(--dsw-alias-state-warn-primary,#c98a15)}',
      '.fc-error{color:var(--dsw-alias-state-error-primary,#c0392b)}',
      '.fc-idle{color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '.fc-table{width:100%;border-collapse:collapse;font-size:12px}',
      '.fc-table th{text-align:left;font-weight:600;font-size:11px;color:var(--dsw-alias-label-secondary,#666);padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l2,#e5e5e5)}',
      '.fc-table td{padding:7px 8px;border-bottom:.5px solid var(--dsw-alias-border-l2,#eee);vertical-align:top}',
      '.fc-mono{font-family:var(--dsh-font-mono,ui-monospace,monospace);font-size:11px;color:var(--dsw-alias-label-secondary,#666);word-break:break-all}',
      '.fc-out{display:flex;flex-direction:column;gap:4px;margin-top:10px;font-size:12px}',
      '.fc-out a{color:var(--dsw-alias-state-business-primary,#2f6feb);text-decoration:none}',
      '.fc-out a:hover{text-decoration:underline}',
      '.fc-warnings{margin:10px 0 0;padding:8px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#c98a15) 8%,transparent);font-size:11.5px;color:var(--dsw-alias-label-secondary,#666)}',
      '.fc-warnings li{margin:2px 0}',
      '.fc-timer{display:flex;align-items:center;gap:12px;font-size:13px}',
      '.fc-clock{font-family:var(--dsh-font-mono,ui-monospace,monospace);font-size:17px;font-variant-numeric:tabular-nums}',
      '.fc-empty{padding:28px 12px;text-align:center;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#8a8a8a)}',
      '[data-platform="win32"] .fc-head{padding-top:calc(16px + var(--dsh-frame-top-clearance,0px))}',
      '@media (prefers-reduced-motion: reduce){.fc-btn,.fc-item{transition:none}}'
    ].join('\n')

    /* ----------------------------------------------------------- routes */

    // Document-relative on purpose: the shell serves the app under a base URI and
    // an absolute path would break the moment that base changes.
    const ROUTES = {
      state: 'api/frommconnect.state',
      settings: 'api/frommconnect.settings',
      records: 'api/frommconnect.records',
      record: 'api/frommconnect.record',
      delete: 'api/frommconnect.delete',
      timer: 'api/frommconnect.timer',
      polish: 'api/frommconnect.polish',
      report: 'api/frommconnect.report',
      quoteGenerate: 'api/frommconnect.quote.generate',
      quoteRender: 'api/frommconnect.quote.render',
      timeExport: 'api/frommconnect.time.export',
      file: 'api/frommconnect.file',
      diagnostics: 'api/frommconnect.diagnostics',
      action: 'api/frommconnect.action'
    }

    async function api(path, { method = 'GET', body } = {}) {
      const response = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
        cache: 'no-store',
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      const type = response.headers.get('content-type') || ''
      const payload = type.includes('json') ? await response.json().catch(() => null) : null
      if (!response.ok) {
        throw new Error(payload?.error || `Request failed (${response.status})`)
      }
      return payload
    }

    function fileLink(name) {
      return `${ROUTES.file}?name=${encodeURIComponent(name)}`
    }

    function baseName(pathValue) {
      const text = String(pathValue || '')
      const parts = text.split(/[\\/]/)
      return parts[parts.length - 1] || text
    }

    /* ------------------------------------------------------- primitives */

    function Field({ label, value, onChange, kind = 'text', wide, hint, ...rest }) {
      return h('label', { className: `fc-field${wide ? ' wide' : ''}` },
        h('span', null, label),
        kind === 'textarea'
          ? h('textarea', { value: value ?? '', onChange: event => onChange(event.target.value), ...rest })
          : h('input', { type: kind === 'number' ? 'number' : 'text', value: value ?? '', onChange: event => onChange(kind === 'number' ? event.target.value : event.target.value), ...rest }),
        hint ? h('span', { className: 'fc-status' }, hint) : null)
    }

    function Badge({ state }) {
      const cls = state === 'ok' ? 'fc-ok' : (state === 'missing' ? 'fc-error' : (state === 'broken' || state === 'outdated' ? 'fc-warn' : 'fc-idle'))
      return h('span', { className: `fc-badge ${cls}` }, state)
    }

    function OutputLinks({ files }) {
      if (!files?.length) return null
      return h('div', { className: 'fc-out' },
        files.filter(entry => entry.kind === 'docx' || entry.kind === 'pdf').map(entry =>
          h('a', { key: entry.path, href: fileLink(baseName(entry.path)), target: '_blank', rel: 'noreferrer' },
            `${entry.kind.toUpperCase()} — ${baseName(entry.path)}`)),
        files.filter(entry => entry.kind === 'warning').map((entry, index) =>
          h('span', { key: `w${index}`, className: 'fc-status' }, entry.message)))
    }

    function Warnings({ items }) {
      if (!items?.length) return null
      return h('ul', { className: 'fc-warnings' }, items.map((item, index) => h('li', { key: index }, item)))
    }

    /* ---------------------------------------------------- the Fromm mark */

    // The same two paths as icon.svg and branding/logo.svg (chevron + bolt from
    // ConnectBranding). Drawn inline rather than loaded as an <img> so the icon
    // stays crisp at the sidebar's 16–20 px and needs no asset route.
    function Mark({ size = 20 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 298 298', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M 149 17 L 298 149 L 248 169 L 149 77 L 50 169 L 0 149 Z', fill: '#9090A0' }),
        h('path', { d: 'M 118 178 L 180 178 L 158 218 L 210 218 L 98 281 L 120 228 L 88 228 Z', fill: '#A09050' }))
    }

    /* ---------------------------------------------------- service calls */

    function emptyCall(settings) {
      return {
        customer: '', site: '', contact: '', serviceDates: '', serviceType: '',
        equipment: '', notes: '', technician: settings?.technician ?? '',
        timeEntries: [], timer: null, polished: null, files: []
      }
    }

    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '0:00'
      const total = Math.floor(ms / 1000)
      const hours = Math.floor(total / 3600)
      const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
      const seconds = String(total % 60).padStart(2, '0')
      return `${hours}:${minutes}:${seconds}`
    }

    function formatHours(ms) {
      return (ms / 3_600_000).toFixed(2)
    }

    function TimerPanel({ record, categories, onAction, busy }) {
      const [, tick] = useState(0)
      const running = record?.timer?.startedAtMs ?? null
      useEffect(() => {
        if (!running) return undefined
        const id = setInterval(() => tick(value => value + 1), 1000)
        return () => clearInterval(id)
      }, [running])

      const entries = record?.timeEntries ?? []
      const totalMs = entries.reduce((sum, entry) => sum + ((entry.endedAtMs ?? 0) - (entry.startedAtMs ?? 0)), 0)
      const category = record?.timer?.category ?? categories[1]?.id ?? 'labor-onsite'
      const [pick, setPick] = useState(category)
      const [billable, setBillable] = useState(true)

      if (!record?.id) return h('p', { className: 'fc-status' }, 'Save the service call first, then you can track time against it.')

      return h('div', null,
        h('div', { className: 'fc-timer' },
          h('span', { className: 'fc-clock' }, running ? formatDuration(Date.now() - running) : '0:00:00'),
          running
            ? h('button', { className: 'fc-btn primary', disabled: busy, onClick: () => onAction('stop') }, 'Stop and log')
            : h('span', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('select', { value: pick, onChange: event => setPick(event.target.value) },
                categories.map(entry => h('option', { key: entry.id, value: entry.id }, entry.label))),
              h('label', { style: { fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' } },
                h('input', { type: 'checkbox', checked: billable, onChange: event => setBillable(event.target.checked) }),
                'Billable'),
              h('button', { className: 'fc-btn primary', disabled: busy, onClick: () => onAction('start', { category: pick, billable }) }, 'Start timer'))),
        entries.length
          ? h('div', { style: { marginTop: 12 } },
            h('table', { className: 'fc-table' },
              h('thead', null, h('tr', null, h('th', null, 'Started'), h('th', null, 'Category'), h('th', null, 'Billable'), h('th', null, 'Hours'))),
              h('tbody', null, entries.map((entry, index) =>
                h('tr', { key: entry.id ?? index },
                  h('td', null, String(entry.startedAt ?? '').slice(0, 16).replace('T', ' ')),
                  h('td', null, categories.find(item => item.id === entry.category)?.label ?? entry.category ?? ''),
                  h('td', null, entry.billable ? 'yes' : 'no'),
                  h('td', null, formatHours((entry.endedAtMs ?? 0) - (entry.startedAtMs ?? 0))))))),
            h('p', { className: 'fc-status', style: { marginTop: 6 } }, `Total ${formatHours(totalMs)} h`))
          : h('p', { className: 'fc-status', style: { marginTop: 8 } }, 'No time logged yet.'))
    }

    function CallEditor({ record, settings, categories, onSaved, onDelete, t }) {
      const [draft, setDraft] = useState(record)
      const [status, setStatus] = useState('saved')
      const [busy, setBusy] = useState(null)
      const [result, setResult] = useState(null)
      const saveTimer = useRef(null)
      const lastSaved = useRef(record.updatedAt)

      // Adopt server-side changes (timer, polish, report) without losing edits
      // that have not been saved yet: only reset when the record identity changed.
      useEffect(() => {
        setDraft(current => (current.id === record.id && current.updatedAt === record.updatedAt ? current : record))
        lastSaved.current = record.updatedAt
      }, [record])

      const patch = useCallback((changes) => {
        setDraft(current => ({ ...current, ...changes }))
        if (!draft.id) return
        clearTimeout(saveTimer.current)
        setStatus('dirty')
        saveTimer.current = setTimeout(() => persist({ ...draft, ...changes }), 900)
      }, [draft])

      useEffect(() => () => clearTimeout(saveTimer.current), [])

      async function persist(payload) {
        setStatus('saving')
        try {
          const response = await api(ROUTES.record, { method: 'POST', body: { kind: 'call', record: payload, expectedUpdatedAt: lastSaved.current } })
          lastSaved.current = response.record.updatedAt
          setDraft(response.record)
          setStatus('saved')
          onSaved?.(response.record)
          return response.record
        } catch (error) {
          setStatus('error')
          setResult({ error: error.message })
          throw error
        }
      }

      async function withBusy(key, run) {
        setBusy(key)
        setResult(null)
        try {
          return await run()
        } catch (error) {
          setResult({ error: error.message })
          return null
        } finally {
          setBusy(null)
        }
      }

      async function timer(action, extra) {
        await withBusy('timer', async () => {
          const response = await api(ROUTES.timer, { method: 'POST', body: { kind: 'call', id: draft.id, action, ...extra } })
          setDraft(response.record)
          lastSaved.current = response.record.updatedAt
          onSaved?.(response.record)
        })
      }

      async function polish() {
        await withBusy('polish', async () => {
          const saved = await persist(draft)
          const response = await api(ROUTES.polish, { method: 'POST', body: { notes: saved.notes, customer: saved.customer, serviceType: saved.serviceType, equipment: saved.equipment } })
          const next = { ...saved, polished: response.sections }
          const persisted = await persist(next)
          setDraft(persisted)
          setResult({ kind: 'polish', sections: response.sections })
        })
      }

      async function report() {
        await withBusy('report', async () => {
          await persist(draft)
          const response = await api(ROUTES.report, { method: 'POST', body: { id: draft.id } })
          setResult({ kind: 'report', out: response.out, files: response.files, warnings: response.warnings, missingFonts: response.missingFonts })
          onSaved?.()
        })
      }

      const polished = draft.polished ?? null
      const sectionKeys = ['issueSummary', 'troubleshootingSteps', 'findings', 'correctiveAction', 'recommendations']
      const sectionLabels = {
        issueSummary: 'Issue summary', troubleshootingSteps: 'Initial troubleshooting steps', findings: 'Findings and engineering assessment',
        correctiveAction: 'Corrective action taken', recommendations: 'Recommendations / next steps'
      }

      return h('div', null,
        h('div', { className: 'fc-card' },
          h('h3', null, draft.id ?? 'New service call'),
          h('div', { className: 'fc-fields' },
            Field({ label: t('calls.customer'), value: draft.customer, onChange: value => patch({ customer: value }) }),
            Field({ label: t('calls.site'), value: draft.site, onChange: value => patch({ site: value }) }),
            Field({ label: t('calls.contact'), value: draft.contact, onChange: value => patch({ contact: value }) }),
            Field({ label: t('calls.dates'), value: draft.serviceDates, onChange: value => patch({ serviceDates: value }), placeholder: '2026-03-04 to 2026-03-05' }),
            Field({ label: t('calls.serviceType'), value: draft.serviceType, onChange: value => patch({ serviceType: value }) }),
            Field({ label: t('calls.equipment'), value: draft.equipment, onChange: value => patch({ equipment: value }) }),
            Field({ label: t('calls.technician'), value: draft.technician, onChange: value => patch({ technician: value }) })),
          h('div', { style: { marginTop: 12 } },
            Field({ label: t('calls.notes'), value: draft.notes, onChange: value => patch({ notes: value }), kind: 'textarea', wide: true, hint: t('calls.notesHint') })),
          h('div', { className: 'fc-actions' },
            h('span', { className: 'fc-status' }, status === 'saving' ? t('common.saving') : status === 'error' ? 'Not saved' : status === 'dirty' ? 'Unsaved changes' : t('common.saved')),
            h('button', { className: 'fc-btn', onClick: () => persist(draft) }, t('common.save')),
            draft.id ? h('button', { className: 'fc-btn', onClick: () => onDelete(draft.id) }, t('common.delete')) : null)),

        h('div', { className: 'fc-card' },
          h('h3', null, t('calls.time')),
          TimerPanel({ record: draft, categories, busy, onAction: timer }),
          h('p', { className: 'fc-status', style: { marginTop: 10 } }, t('calls.reportHint'))),

        h('div', { className: 'fc-card' },
          h('h3', null, t('calls.polished')),
          polished
            ? h('div', null, sectionKeys.map(key =>
              h('div', { key, style: { marginBottom: 10 } },
                Field({ label: sectionLabels[key], value: polished[key] ?? '', onChange: value => patch({ polished: { ...polished, [key]: value } }), kind: 'textarea', wide: true }))))
            : h('p', { className: 'fc-status' }, t('calls.polishedHint')),
          h('div', { className: 'fc-actions' },
            h('button', { className: 'fc-btn', disabled: busy !== null || !draft.notes, onClick: polish }, busy === 'polish' ? t('calls.polishing') : t('calls.polish')))),

        h('div', { className: 'fc-card' },
          h('h3', null, t('calls.report')),
          h('div', { className: 'fc-actions' },
            h('button', { className: 'fc-btn primary', disabled: busy !== null || !draft.id, onClick: report }, busy === 'report' ? 'Generating…' : t('calls.report'))),
          result?.kind === 'report' ? h(OutputLinks, { files: result.files }) : null,
          result?.kind === 'report' && result.out ? h('p', { className: 'fc-mono', style: { marginTop: 6 } }, result.out) : null,
          result?.kind === 'report' ? h(Warnings, { items: [...(result.warnings ?? []), ...(result.missingFonts?.length ? [`Missing fonts in the PDF: ${result.missingFonts.join(', ')}`] : [])] }) : null),

        result?.error ? h('div', { className: 'fc-warnings' }, result.error) : null)
    }

    function ServiceCallsTab({ settings, t }) {
      const [records, setRecords] = useState([])
      const [selected, setSelected] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')

      const load = useCallback(async () => {
        setLoading(true)
        try {
          const response = await api(`${ROUTES.records}?kind=call`)
          setRecords(response.records ?? [])
          setError('')
        } catch (caught) {
          setError(caught.message)
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { load() }, [load])

      async function create() {
        const draft = emptyCall(settings)
        try {
          const response = await api(ROUTES.record, { method: 'POST', body: { kind: 'call', record: draft } })
          setRecords(current => [response.record, ...current])
          setSelected(response.record)
        } catch (caught) {
          setError(caught.message)
        }
      }

      async function remove(id) {
        try {
          await api(ROUTES.delete, { method: 'POST', body: { kind: 'call', id } })
          setSelected(null)
          load()
        } catch (caught) {
          setError(caught.message)
        }
      }

      async function exportTime() {
        try {
          const response = await api(ROUTES.timeExport, { method: 'POST', body: {} })
          setError('')
          window.open(fileLink(baseName(response.out)), '_blank')
        } catch (caught) {
          setError(caught.message)
        }
      }

      return h('div', null,
        error ? h('div', { className: 'fc-warnings', style: { marginBottom: 12 } }, error) : null,
        h('div', { className: 'fc-grid' },
          h('div', null,
            h('div', { className: 'fc-actions', style: { marginTop: 0, marginBottom: 10 } },
              h('button', { className: 'fc-btn primary', onClick: create }, t('calls.new')),
              h('button', { className: 'fc-btn', onClick: exportTime }, t('calls.export'))),
            loading ? h('div', { className: 'fc-empty' }, t('loading')) : null,
            !loading && !records.length ? h('div', { className: 'fc-empty' }, t('common.none')) : null,
            h('div', { className: 'fc-list' }, records.map(record =>
              h('button', { key: record.id, className: 'fc-item', 'aria-selected': selected?.id === record.id, onClick: () => setSelected(record) },
                h('strong', null, record.id),
                h('span', null, [record.customer, record.serviceDates].filter(Boolean).join(' · ') || '—'))))),
          selected
            ? h(CallEditor, { key: selected.id, record: selected, settings, categories: settings.timeCategories ?? [], t, onSaved: updated => { if (updated) setRecords(current => current.map(item => item.id === updated.id ? updated : item)); else load() }, onDelete: remove })
            : h('div', { className: 'fc-empty' }, 'Pick a service call, or start a new one.')))
    }

    /* ---------------------------------------------------------- quotes */

    function emptyQuote(settings) {
      return { customer: '', site: '', projectSummary: '', fields: null, files: [] }
    }

    const QUOTE_LIST_FIELDS = [
      ['activities', 'Activities'],
      ['providerResponsibilities', 'FrommConnect responsibilities'],
      ['customerResponsibilities', 'Customer responsibilities'],
      ['assumptions', 'Assumptions']
    ]

    function QuoteEditor({ record, t, onSaved, onDelete }) {
      const [draft, setDraft] = useState(record)
      const [status, setStatus] = useState('saved')
      const [busy, setBusy] = useState(null)
      const [result, setResult] = useState(null)
      const lastSaved = useRef(record.updatedAt)

      useEffect(() => {
        setDraft(current => (current.id === record.id && current.updatedAt === record.updatedAt ? current : record))
        lastSaved.current = record.updatedAt
      }, [record])

      function patchFields(changes) {
        setDraft(current => ({ ...current, fields: { ...(current.fields ?? {}), ...changes } }))
      }

      async function persist(payload) {
        const response = await api(ROUTES.record, { method: 'POST', body: { kind: 'quote', record: payload, expectedUpdatedAt: lastSaved.current } })
        lastSaved.current = response.record.updatedAt
        setDraft(response.record)
        setStatus('saved')
        onSaved?.(response.record)
        return response.record
      }

      async function withBusy(key, run) {
        setBusy(key); setResult(null); setStatus('saving')
        try { return await run() } catch (error) { setResult({ error: error.message }); setStatus('error'); return null } finally { setBusy(null) }
      }

      async function generate() {
        await withBusy('draft', async () => {
          const saved = await persist(draft)
          const response = await api(ROUTES.quoteGenerate, { method: 'POST', body: { id: saved.id, customer: saved.customer, site: saved.site, projectSummary: saved.projectSummary } })
          setDraft(response.record)
          lastSaved.current = response.record.updatedAt
          onSaved?.(response.record)
          setResult({ kind: 'draft', warnings: [] })
        })
      }

      async function render() {
        await withBusy('render', async () => {
          const saved = await persist(draft)
          const response = await api(ROUTES.quoteRender, { method: 'POST', body: { id: saved.id } })
          setResult({ kind: 'render', out: response.out, files: response.files, warnings: response.warnings })
          onSaved?.()
        })
      }

      const fields = draft.fields ?? null

      return h('div', null,
        h('div', { className: 'fc-card' },
          h('h3', null, draft.id ?? 'New quote'),
          h('div', { className: 'fc-fields' },
            Field({ label: t('quotes.customer'), value: draft.customer, onChange: value => setDraft({ ...draft, customer: value }) }),
            Field({ label: t('quotes.site'), value: draft.site, onChange: value => setDraft({ ...draft, site: value }) })),
          h('div', { style: { marginTop: 12 } },
            Field({ label: t('quotes.summary'), value: draft.projectSummary, onChange: value => setDraft({ ...draft, projectSummary: value }), kind: 'textarea', wide: true, hint: t('quotes.summaryHint') })),
          h('div', { className: 'fc-actions' },
            h('span', { className: 'fc-status' }, status === 'saving' ? t('common.saving') : status === 'error' ? 'Not saved' : t('common.saved')),
            h('button', { className: 'fc-btn', onClick: () => persist(draft) }, t('common.save')),
            h('button', { className: 'fc-btn primary', disabled: busy !== null || !draft.customer || !draft.projectSummary, onClick: generate }, busy === 'draft' ? t('quotes.drafting') : t('quotes.draft')),
            draft.id ? h('button', { className: 'fc-btn', onClick: () => onDelete(draft.id) }, t('common.delete')) : null)),

        fields
          ? h('div', { className: 'fc-card' },
            h('h3', null, t('quotes.fields')),
            h('div', { className: 'fc-fields' },
              Field({ label: 'Title', value: fields.title, onChange: value => patchFields({ title: value }), wide: true }),
              Field({ label: 'Project', value: fields.projectName, onChange: value => patchFields({ projectName: value }) }),
              Field({ label: 'Technology', value: fields.technology, onChange: value => patchFields({ technology: value }) }),
              Field({ label: 'Licensing', value: fields.licensing, onChange: value => patchFields({ licensing: value }) }),
              Field({ label: 'Scope (one line)', value: fields.scopeShort, onChange: value => patchFields({ scopeShort: value }) })),
            h('div', { style: { marginTop: 12, display: 'grid', gap: 10 } },
              Field({ label: 'Solution summary', value: fields.summary, onChange: value => patchFields({ summary: value }), kind: 'textarea', wide: true }),
              Field({ label: 'Scope of work prose', value: fields.scopeProse, onChange: value => patchFields({ scopeProse: value }), kind: 'textarea', wide: true })),
            QUOTE_LIST_FIELDS.map(([key, label]) =>
              h('div', { key, style: { marginTop: 12 } },
                Field({ label, value: (fields[key] ?? []).join('\n'), onChange: value => patchFields({ [key]: value.split('\n').map(item => item.trim()).filter(Boolean) }), kind: 'textarea', wide: true, hint: t('quotes.listHint') }))),
            h('div', { className: 'fc-actions' },
              h('button', { className: 'fc-btn primary', disabled: busy !== null || !draft.id, onClick: render }, busy === 'render' ? 'Creating…' : t('quotes.render'))),
            h('p', { className: 'fc-status', style: { marginTop: 8 } }, t('quotes.renderHint')))
          : null,

        result?.kind === 'render' ? h('div', { className: 'fc-card' },
          h('h3', null, 'Generated'),
          h(OutputLinks, { files: result.files }),
          result.out ? h('p', { className: 'fc-mono', style: { marginTop: 6 } }, result.out) : null,
          h(Warnings, { items: result.warnings })) : null,

        result?.error ? h('div', { className: 'fc-warnings' }, result.error) : null)
    }

    function QuotesTab({ settings, t }) {
      const [records, setRecords] = useState([])
      const [selected, setSelected] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')

      const load = useCallback(async () => {
        setLoading(true)
        try {
          const response = await api(`${ROUTES.records}?kind=quote`)
          setRecords(response.records ?? [])
          setError('')
        } catch (caught) {
          setError(caught.message)
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { load() }, [load])

      async function create() {
        try {
          const response = await api(ROUTES.record, { method: 'POST', body: { kind: 'quote', record: emptyQuote(settings) } })
          setRecords(current => [response.record, ...current])
          setSelected(response.record)
        } catch (caught) {
          setError(caught.message)
        }
      }

      async function remove(id) {
        try {
          await api(ROUTES.delete, { method: 'POST', body: { kind: 'quote', id } })
          setSelected(null)
          load()
        } catch (caught) {
          setError(caught.message)
        }
      }

      return h('div', null,
        error ? h('div', { className: 'fc-warnings', style: { marginBottom: 12 } }, error) : null,
        h('div', { className: 'fc-grid' },
          h('div', null,
            h('div', { className: 'fc-actions', style: { marginTop: 0, marginBottom: 10 } },
              h('button', { className: 'fc-btn primary', onClick: create }, t('quotes.new'))),
            loading ? h('div', { className: 'fc-empty' }, t('loading')) : null,
            !loading && !records.length ? h('div', { className: 'fc-empty' }, t('common.none')) : null,
            h('div', { className: 'fc-list' }, records.map(record =>
              h('button', { key: record.id, className: 'fc-item', 'aria-selected': selected?.id === record.id, onClick: () => setSelected(record) },
                h('strong', null, record.id),
                h('span', null, record.customer || '—'))))),
          selected
            ? h(QuoteEditor, { key: selected.id, record: selected, t, onSaved: updated => { if (updated) setRecords(current => current.map(item => item.id === updated.id ? updated : item)); else load() }, onDelete: remove })
            : h('div', { className: 'fc-empty' }, 'Pick a quote, or start a new one.')))
    }

    /* ----------------------------------------------------------- setup */

    function SetupTab({ t }) {
      const [report, setReport] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(null)
      const [settings, setSettings] = useState(null)
      const [form, setForm] = useState(null)
      const [note, setNote] = useState('')

      const load = useCallback(async () => {
        setLoading(true)
        try {
          const response = await api(ROUTES.diagnostics)
          setReport(response)
          setSettings(response.settings)
          setForm({ ...response.settings })
          setError('')
        } catch (caught) {
          setError(caught.message)
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { load() }, [load])

      async function runAction(action) {
        setBusy(action); setError(''); setNote('')
        try {
          const response = await api(ROUTES.action, { method: 'POST', body: { action } })
          if (action === 'test-model') setNote(response.reply ? `Model answered: ${response.reply}` : 'Model responded.')
          else if (response.message) setNote(response.message)
          await load()
        } catch (caught) {
          setError(caught.message)
        } finally {
          setBusy(null)
        }
      }

      async function saveSettings() {
        setBusy('settings'); setError(''); setNote('')
        try {
          const response = await api(ROUTES.settings, { method: 'POST', body: form })
          setSettings(response.settings)
          setForm({ ...response.settings })
          setNote('Settings saved.')
        } catch (caught) {
          setError(caught.message)
        } finally {
          setBusy(null)
        }
      }

      if (loading) return h('div', { className: 'fc-empty' }, t('loading'))

      const rows = report?.rows ?? []
      const summary = report?.summary ?? {}
      const fields = report?.settingsFields ?? settings?.settingsFields ?? []

      return h('div', null,
        error ? h('div', { className: 'fc-warnings', style: { marginBottom: 12 } }, error) : null,
        note ? h('div', { className: 'fc-warnings', style: { marginBottom: 12 } }, note) : null,

        h('div', { className: 'fc-card' },
          h('h3', null, `${t('setup.dependencies')} — ${t('setup.summary', { ready: summary.ready ?? 0, total: summary.total ?? 0 })}`),
          h('p', { className: 'hint' }, t('setup.dependenciesHint')),
          h('table', { className: 'fc-table' },
            h('thead', null, h('tr', null, h('th', null, 'Dependency'), h('th', null, 'Status'), h('th', null, 'Detail'), h('th', null, ''))),
            h('tbody', null, rows.map(row =>
              h('tr', { key: row.id },
                h('td', null, row.label, row.required ? null : h('span', { className: 'fc-status' }, ' (optional)')),
                h('td', null, h(Badge, { state: row.state })),
                h('td', { className: 'fc-mono' }, row.detail),
                h('td', null, row.action
                  ? h('button', { className: 'fc-btn', disabled: busy !== null, onClick: () => runAction(row.action) },
                    busy === row.action ? '…' : (row.action === 'pip-install' || row.action === 'pip-upgrade' ? `Install python-docx` : row.action === 'restore-templates' ? t('setup.restore') : row.action === 'test-model' ? t('setup.testModel') : t('setup.redetect')))
                  : null)))),
          h('div', { className: 'fc-actions' },
            h('button', { className: 'fc-btn', disabled: busy !== null, onClick: () => runAction('re-detect') }, t('setup.redetect')),
            h('button', { className: 'fc-btn', disabled: busy !== null, onClick: () => runAction('test-model') }, busy === 'test-model' ? t('setup.testing') : t('setup.testModel')))),

        h('div', { className: 'fc-card' },
          h('h3', null, t('setup.settings')),
          h('div', { className: 'fc-fields' }, (Array.isArray(fields) ? fields : []).map(field =>
            h('div', { key: field.key, className: `fc-field${field.kind === 'path' ? ' wide' : ''}` },
              h('span', null, field.label),
              h('input', {
                type: field.kind === 'number' ? 'number' : 'text',
                value: form?.[field.key] ?? '',
                min: field.min, max: field.max,
                onChange: event => setForm(current => ({ ...current, [field.key]: event.target.value }))
              }),
              field.hint ? h('span', { className: 'fc-status' }, field.hint) : null))),
          h('div', { className: 'fc-actions' },
            h('button', { className: 'fc-btn primary', disabled: busy !== null, onClick: saveSettings }, busy === 'settings' ? t('common.saving') : t('setup.saveSettings')))),

        h('div', { className: 'fc-card' },
          h('h3', null, t('setup.folders')),
          h('table', { className: 'fc-table' },
            h('tbody', null, [['Templates', settings?.templateDir], ['Data', settings?.dataDir], ['Output', settings?.outputDir]].map(([label, value]) =>
              h('tr', { key: label }, h('td', null, label), h('td', { className: 'fc-mono' }, value ?? ''))))),
          h('div', { className: 'fc-actions' },
            h('button', { className: 'fc-btn', disabled: busy !== null, onClick: () => runAction('restore-templates') }, t('setup.restore'))))))
    }

    /* ------------------------------------------------------------- page */

    function HubPage() {
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [tab, setTab] = useState('calls')
      const [dismissed, setDismissed] = useState(false)

      useEffect(() => {
        let alive = true
        api(ROUTES.state)
          .then(response => { if (alive) { setState(response); setError('') } })
          .catch(caught => { if (alive) setError(caught.message) })
        return () => { alive = false }
      }, [])

      const t = useCallback((key, values) => {
        let text = EN[key] ?? key
        if (values) for (const [name, value] of Object.entries(values)) text = text.replace(`{${name}}`, String(value))
        return text
      }, [])

      const attention = useMemo(() => {
        if (!state) return null
        const missing = []
        if (!state.features.llm) missing.push('model access')
        if (!state.features.officeToPdf) missing.push('PDF conversion')
        return missing
      }, [state])

      return h('div', { className: 'fc-page' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        h('header', { className: 'fc-head' },
          h(Mark, { size: 26 }),
          h('div', null,
            h('h1', null, t('title')),
            h('p', null, t('subtitle'), state ? ` · v${state.plugin.version}` : '')),
          h('div', { className: 'fc-spacer' }),
          state ? h('span', { className: 'fc-status' }, state.features.llm ? '' : '') : null),

        attention?.length && !dismissed
          ? h('div', { className: 'fc-banner' },
            h('div', null,
              h('b', null, t('banner.attention')),
              h('p', null, `Missing: ${attention.join(', ')}. Some features will be unavailable. ${t('banner.manual')}`)),
            h('div', { className: 'fc-spacer' }),
            h('button', { className: 'fc-btn', onClick: () => setTab('setup') }, t('tab.setup')),
            h('button', { className: 'fc-btn', onClick: () => setDismissed(true) }, t('banner.dismiss')))
          : null,

        h('nav', { className: 'fc-tabs' },
          [['calls', 'tab.calls'], ['quotes', 'tab.quotes'], ['setup', 'tab.setup']].map(([key, label]) =>
            h('button', { key, className: 'fc-tab', 'aria-selected': tab === key, onClick: () => setTab(key) }, t(label)))),

        h('div', { className: 'fc-body' },
          error
            ? h('div', null,
              h('p', { className: 'fc-error' }, t('error')),
              h('p', { className: 'fc-status' }, error),
              h('button', { className: 'fc-btn', onClick: () => window.location.reload() }, t('retry')))
            : !state
              ? h('div', { className: 'fc-empty' }, t('loading'))
              : tab === 'calls'
                ? h(ServiceCallsTab, { settings: state, t })
                : tab === 'quotes'
                  ? h(QuotesTab, { settings: state, t })
                  : h(SetupTab, { t })))
    }

    /* -------------------------------------------------------- register */

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN }), 'frommconnect: dictionaries')
        const t = ctx.locale.bind(NS)

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: 'frommconnect', order: 12, locale: NS, label: () => t('nav') },
          Mark
        ))

        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: 'frommconnect', locale: NS },
          HubPage
        ))
      }
    }
  }
})
