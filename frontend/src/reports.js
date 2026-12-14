export const reportDefinitions = [
  {id:'sales',title:'Sales Reports',short:'Transactions, revenue, discounts, and payment status.',description:'Review sales and completed revenue for the selected period.',icon:'sales'},
  {id:'discounts',title:'Discount Reports',short:'Membership savings and applied discount policies.',description:'See discount amounts, eligible sales, and recorded membership terms.',icon:'discounts'},
  {id:'memberships',title:'Membership Reports',short:'Membership status, duration, and current eligibility.',description:'Review memberships and policy eligibility from Oracle records.',icon:'memberships'},
  {id:'customers',title:'Customer Reports',short:'Customer activity, purchase totals, and discounts received.',description:'Summarize available customer contact and purchase information.',icon:'customers'},
  {id:'products',title:'Product Reports',short:'Recorded product sales, top items, and available stock.',description:'Product sales quantities use saved sale line items when present.',icon:'products'},
  {id:'shops',title:'Shop Performance Reports',short:'Compare transaction counts, discounts, and revenue by shop.',description:'Review recorded activity for authorized shop locations.',icon:'shops'},
  {id:'cashiers',title:'Cashier Performance Reports',short:'Recorded cashier transaction and sales totals.',description:'Cashier comparisons include only transactions with cashier details.',icon:'cashiers'},
  {id:'payments',title:'Payment Reports',short:'Payment methods, amounts received, and sale status.',description:'Payment summaries distinguish recorded receipts from missing data.',icon:'payments'}
]

const pad=value=>String(value).padStart(2,'0')
export const localIsoDate=(date=new Date())=>`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`
export const defaultReportFilters=()=>{const now=new Date();return {startDate:`${now.getFullYear()}-${pad(now.getMonth()+1)}-01`,endDate:localIsoDate(now),shop:'All shops',customerId:'',paymentMethod:'All methods',membershipStatus:'All statuses'}}

export function reportAccessFor(role){
  const allowedTypes=role==='Cashier'?['sales','payments']:reportDefinitions.map(report=>report.id)
  return {shopScope:[],allowedTypes}
}

export function reportFilename(report){
  const date=report.period.end||localIsoDate(),name=report.title.replace(/ Reports?/g,'').replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'')
  return `SDMS_${name}_Report_${date}.pdf`
}
