import React, { useEffect, useMemo, useState } from 'react'
import { Award, BarChart3, Boxes, BriefcaseBusiness, CalendarDays, CheckCircle2, CreditCard, Download, Eye, FileBarChart2, FileDown, Filter, Landmark, Printer, RotateCcw, Search, ShieldCheck, ShoppingCart, Tags, Users, X } from 'lucide-react'
import { defaultReportFilters, reportAccessFor, reportDefinitions, reportFilename } from './reports.js'
import { getAdminReport } from './api.js'

const icons={sales:ShoppingCart,discounts:Tags,memberships:Award,customers:Users,products:Boxes,shops:Landmark,cashiers:BriefcaseBusiness,payments:CreditCard}
const dateValid=value=>{const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!match)return false;const date=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])));return date.getUTCFullYear()===Number(match[1])&&date.getUTCMonth()===Number(match[2])-1&&date.getUTCDate()===Number(match[3])}
const metricLabel=value=>String(value??'-')

async function fetchCompleteOracleReport(type,filters){
  const normalize=result=>({...result,rows:(result.rows||[]).map(row=>Array.isArray(row)?row:(result.columns||[]).map((_,index)=>Object.values(row)[index])),metrics:Array.isArray(result.metrics)?result.metrics:Object.entries(result.metrics||{}).map(([label,value])=>({label:label.replaceAll('_',' '),value:String(value??0)})),plot:(result.plot||[]).map(point=>({...point,label:point.label||point.PERIOD,value:point.value??point.REVENUE??0}))})
  const pageSize=500,maxPages=100,first=normalize(await getAdminReport({type,...filters,page:1,pageSize})),rows=[...(first.rows||[])];let page=1,lastPageRows=first.rows||[]
  while(lastPageRows.length===pageSize&&page<maxPages){page+=1;const next=normalize(await getAdminReport({type,...filters,page,pageSize}));lastPageRows=next.rows||[];rows.push(...lastPageRows)}
  if(page===maxPages&&lastPageRows.length===pageSize){const probe=normalize(await getAdminReport({type,...filters,page:page+1,pageSize}));if((probe.rows||[]).length)throw new Error('This report exceeds the 50,000-row PDF limit. Narrow the date range or filters and try again.')}
  return {...first,rows,totalRows:rows.length,notice:first.isDemo?'Calculated from current business records.':rows.length===0?'No matching Oracle records were found.':`Complete Oracle result: ${rows.length.toLocaleString()} rows.`}
}

export default function Reports({data,role,user,dataMode='ORACLE',onToast}){
  const [type,setType]=useState(role==='Cashier'?'sales':'sales')
  const [filters,setFilters]=useState(defaultReportFilters)
  const [applied,setApplied]=useState(defaultReportFilters)
  const [filterError,setFilterError]=useState('')
  const [history,setHistory]=useState([])
  const [pdfUrl,setPdfUrl]=useState('')
  const [serverReport,setServerReport]=useState(null),[serverError,setServerError]=useState(''),[reportLoading,setReportLoading]=useState(false)
  const access=useMemo(()=>reportAccessFor(role,user,data),[role,user,data])
  const visibleDefinitions=reportDefinitions.filter(report=>access.allowedTypes.includes(report.id))
  const report=serverReport
  useEffect(()=>()=>{if(pdfUrl)URL.revokeObjectURL(pdfUrl)},[pdfUrl])
  const setFilter=(key,value)=>setFilters(current=>({...current,[key]:value}))
  const loadOracleReport=async(nextType,nextFilters)=>{setReportLoading(true);setServerError('');setServerReport(null);try{setServerReport(await fetchCompleteOracleReport(nextType,nextFilters))}catch(error){setServerReport(null);setServerError(error.message)}finally{setReportLoading(false)}}
  const applyFilters=()=>{
    if(!dateValid(filters.startDate)||!dateValid(filters.endDate)){setFilterError('Enter valid start and end dates.');return}
    if(filters.startDate>filters.endDate){setFilterError('Start date must be on or before end date.');return}
    setFilterError('');setApplied({...filters});loadOracleReport(type,filters)
  }
  const resetFilters=()=>{const fresh=defaultReportFilters();if(role!=='Central ADMIN')fresh.shop=user?.shop||'';setFilters(fresh);setApplied(fresh);setFilterError('')}
  const chooseReport=id=>{
    if(!access.allowedTypes.includes(id)){onToast('This report is not available for your role');return}
    if(!dateValid(filters.startDate)||!dateValid(filters.endDate)||filters.startDate>filters.endDate){setFilterError('Fix the report date range before generating a preview.');return}
    setFilterError('');setType(id);setApplied({...filters});loadOracleReport(id,filters)
  }
  const persistHistory=current=>{
    const item={id:`report-${Date.now()}`,type:current.type,name:current.title,category:current.title,generatedAt:current.generatedAt,generatedBy:current.generatedBy,period:current.period,shop:current.shop,filters:current.filters}
    setHistory(entries=>[item,...entries].slice(0,100))
  }
  const downloadPdf=async current=>{
    try{const {createReportPdf}=await import('./reportPdf.js');const pdf=createReportPdf(current);pdf.save(reportFilename(current));persistHistory(current);onToast('PDF report downloaded')}catch(error){onToast(error.message||'PDF generation failed')}
  }
  const printPdf=async current=>{
    try{const {createReportPdf}=await import('./reportPdf.js');const pdf=createReportPdf(current,{autoPrint:true});pdf.output('dataurlnewwindow');persistHistory(current);onToast('Print-ready report opened')}catch(error){onToast(error.message||'Could not open the print-ready report')}
  }
  const previewPdf=async current=>{
    try{const {createReportPdf}=await import('./reportPdf.js');const blob=createReportPdf(current).output('blob'),url=URL.createObjectURL(blob);setPdfUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return url});persistHistory(current)}catch(error){onToast(error.message||'PDF preview could not be generated')}
  }
  const rerunHistory=async entry=>{
    try{const current=await fetchCompleteOracleReport(entry.type,entry.filters||{});const {createReportPdf}=await import('./reportPdf.js');const pdf=createReportPdf(current);pdf.save(reportFilename(current));onToast('Report regenerated')}catch(error){onToast(error.message||'Saved report is unavailable for this role')}
  }
  const accessibleHistory=history.filter(entry=>access.allowedTypes.includes(entry.type)&&(role==='Central ADMIN'||(role==='Cashier'?entry.generatedBy===user?.name&&entry.shop===user?.shop:entry.shop===user?.shop)))
  const customerChoices=data.customers.filter(customer=>role==='Central ADMIN'||customer.shop===user?.shop||role==='Cashier'&&(data.sales||[]).some(sale=>sale.cashier===user?.name&&String(sale.customerId)===String(customer.id)))
  const showCustomer=['sales','discounts','customers','memberships','payments'].includes(type)
  const showMethod=['sales','payments'].includes(type)
  const showMembership=['memberships','customers'].includes(type)

  return <div className="reports-page">
    <section className="reports-welcome"><div className="reports-welcome-mark"><FileBarChart2 size={23}/></div><div><span className="eyebrow">SDMS BUSINESS INTELLIGENCE</span><h2>Reports Center</h2><p>Generate reports for records authorized for your account.</p></div><div className="reports-brand"><b>SDMS</b><span>Shop Smart. Save More.</span></div></section>
    <div className="notice reports-access-note"><ShieldCheck size={17}/><div><b>{role==='Central ADMIN'?'Central Admin · system scope':role==='Shop Manager'?`Shop scope · ${user?.shop||'not assigned'}`:'Cashier scope · permitted sales and payments'}</b><span>Reports are restricted to the records available to your authenticated role and shop.</span></div></div>
    <section className="reports-section"><div className="reports-section-heading"><div><h3>Report categories</h3><p>Choose a report to see its filters and data preview.</p></div></div><div className="report-category-grid">{visibleDefinitions.map(item=>{const Icon=icons[item.icon]||FileBarChart2;return <article className={`report-category-card ${type===item.id?'selected':''}`} key={item.id}><div className="report-category-icon"><Icon size={19}/></div><h4>{item.title}</h4><p>{item.short}</p><button className="outline-btn" type="button" onClick={()=>chooseReport(item.id)} disabled={reportLoading}>{reportLoading&&type===item.id?'Loading…':'Generate Report'} <FileDown size={14}/></button></article>})}</div></section>
    <section className="panel report-filters"><div className="report-filter-heading"><div><div className="report-filter-icon"><Filter size={17}/></div><div><h3>Report filters</h3><p>Set a period and scope, then apply before preview or export.</p></div></div><div className="report-filter-actions"><button className="outline-btn" type="button" onClick={resetFilters}><RotateCcw size={14}/> Reset filters</button><button className="primary-btn" type="button" onClick={applyFilters}><CheckCircle2 size={15}/> Apply filters</button></div></div>
      <div className="report-filter-grid"><label>Report type<select value={type} onChange={e=>setType(e.target.value)}>{visibleDefinitions.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label><label>Start date<input type="date" value={filters.startDate} onChange={e=>setFilter('startDate',e.target.value)} required/></label><label>End date<input type="date" value={filters.endDate} onChange={e=>setFilter('endDate',e.target.value)} required/></label><label>Shop<select value={role==='Central ADMIN'?filters.shop:user?.shop||''} disabled={role!=='Central ADMIN'} onChange={e=>setFilter('shop',e.target.value)}><option>All shops</option>{data.shops.map(shop=><option key={shop.id} value={shop.name}>{shop.name}</option>)}</select></label>{showCustomer&&<label>Customer<select value={filters.customerId} onChange={e=>setFilter('customerId',e.target.value)}><option value="">All customers</option>{customerChoices.map(customer=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>}{showMethod&&<label>Payment method<select value={filters.paymentMethod} onChange={e=>setFilter('paymentMethod',e.target.value)}><option>All methods</option><option>Cash</option><option>Card</option><option>Mobile Money</option></select></label>}{showMembership&&<label>Membership status<select value={filters.membershipStatus} onChange={e=>setFilter('membershipStatus',e.target.value)}><option>All statuses</option><option>Active</option><option>Expired</option><option>Inactive</option></select></label>}</div>{filterError&&<div className="report-filter-error" role="alert">{filterError}</div>}{reportLoading&&<div className="report-filter-error" role="status">Loading report data from the selected provider…</div>}{serverError&&<div className="report-filter-error" role="alert">{serverError}</div>}
    </section>
    {report&&<section className="panel report-preview"><div className="report-preview-heading"><div><span className="eyebrow">REPORT PREVIEW</span><h3>{report.title}</h3><p>{report.shop} · {report.period.start} to {report.period.end}</p></div><div className="report-preview-actions"><button className="outline-btn" type="button" onClick={()=>printPdf(report)}><Printer size={15}/> Print report</button><button className="outline-btn" type="button" onClick={()=>previewPdf(report)}><Eye size={15}/> Preview PDF</button><button className="primary-btn" type="button" onClick={()=>downloadPdf(report)}><Download size={15}/> Export PDF</button></div></div><div className="report-metric-grid">{report.metrics.map(metric=><div className="report-metric" key={metric.label}><span>{metric.label}</span><b>{metricLabel(metric.value)}</b></div>)}</div>{report.plot.length>0&&<div className="report-chart-preview"><div><BarChart3 size={16}/><b>Data overview</b><small>Calculated from filtered report records</small></div><div className="report-bars">{report.plot.slice(0,8).map((point,index)=>{const max=Math.max(...report.plot.map(item=>Number(item.value)||0),1),width=Math.max(2,Number(point.value)/max*100);return <div className="report-bar-row" key={`${point.label}-${index}`}><span title={point.label}>{point.label}</span><div><i style={{width:`${width}%`}}/></div><b>{new Intl.NumberFormat('en-RW',{maximumFractionDigits:0}).format(Number(point.value)||0)}</b></div>})}</div></div>}<div className="report-data-note">{report.notice}</div><div className="report-table-wrap"><table className="report-data-table"><thead><tr>{report.columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{report.rows.slice(0,40).map((row,index)=><tr key={`${index}-${row[0]}`}>{row.map((cell,cellIndex)=><td key={cellIndex}>{cell==null?(['PHONE','EMAIL'].includes(report.columns[cellIndex])?'-':'Not recorded'):cell}</td>)}</tr>)}</tbody></table>{!report.rows.length&&<div className="report-empty"><Search size={20}/><b>No matching records</b><span>Try a wider reporting period or a different filter.</span></div>}{report.rows.length>40&&<div className="report-more-rows">Previewing 40 of {report.rows.length} rows. The PDF includes every matching row.</div>}</div></section>}
    <section className="panel report-history"><div className="reports-section-heading"><div><h3>Report history</h3><p>Report history is kept for this session. Previous PDF files are not archived.</p></div><span className="history-count">{accessibleHistory.length} saved</span></div>{accessibleHistory.length?<div className="history-list">{accessibleHistory.map(entry=><article className="history-row" key={entry.id}><div className="history-file-icon"><FileBarChart2 size={17}/></div><div className="history-description"><b>{entry.name}</b><span>{entry.period?.start} to {entry.period?.end} · {entry.shop}</span><small>Generated {new Date(entry.generatedAt).toLocaleString()} by {entry.generatedBy}</small></div><button type="button" className="outline-btn" onClick={()=>rerunHistory(entry)}><Download size={14}/> Generate again</button></article>)}</div>:<div className="report-empty history-empty"><CalendarDays size={20}/><b>No reports generated yet</b><span>Export, print, or preview a PDF to keep its filters in this session.</span></div>}</section>
    {pdfUrl&&<div className="pdf-preview-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setPdfUrl('')}}><section className="pdf-preview-modal" role="dialog" aria-modal="true" aria-label="PDF report preview"><div><div><b>PDF preview</b><small>SDMS branded report document</small></div><button type="button" className="icon-btn" onClick={()=>setPdfUrl('')} aria-label="Close PDF preview"><X size={18}/></button></div><iframe title="Generated PDF report preview" src={pdfUrl}/></section></div>}
  </div>
}


