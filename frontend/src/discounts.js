// Centralized, date-only discount and membership calculations for the POS preview.
// The Express API must independently repeat and authorize these calculations.
const asDate = value => {
  if (!value) return null
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) {
    const date=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])))
    return date.getUTCFullYear()===Number(match[1])&&date.getUTCMonth()===Number(match[2])-1&&date.getUTCDate()===Number(match[3])?date:null
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()))
}
const dayEnd = value => { const d=asDate(value); return d ? Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()) : null }
const todayUtc = value => { const d=value instanceof Date?value:new Date(value); return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())) }
const addMonthsClamped = (date, count) => {
  const monthIndex=date.getUTCMonth()+count, year=date.getUTCFullYear()+Math.floor(monthIndex/12), month=((monthIndex%12)+12)%12
  return new Date(Date.UTC(year,month,Math.min(date.getUTCDate(),new Date(Date.UTC(year,month+1,0)).getUTCDate())))
}

export function completedCalendarMonths(startValue,endValue=new Date()) {
  const start=asDate(startValue), end=todayUtc(endValue)
  if(!start||start>end) return null
  let months=(end.getUTCFullYear()-start.getUTCFullYear())*12+end.getUTCMonth()-start.getUTCMonth()
  if(addMonthsClamped(start,months)>end) months--
  return Math.max(0,months)
}

const sameCustomer=(membership,customer)=>membership.customerId!=null
  ? String(membership.customerId)===String(customer.id)
  : String(membership.customer||'').trim().toLowerCase()===String(customer.name||'').trim().toLowerCase()
const policyShopMatches=(policy,shop)=>!policy.shop||policy.shop==='All shops'||policy.shop===shop
const membershipShopMatches=(membership,shop)=>!membership.shop||membership.shop==='All shops'||membership.shop===shop

export function getMembershipInfo(customer,memberships,shop,now=new Date()) {
  if(!customer) return {status:'Not Registered',membership:null,duration:null,reason:'Select a registered customer to check membership.'}
  const matches=memberships.filter(m=>sameCustomer(m,customer))
  if(!matches.length) return {status:'Not Registered',membership:null,duration:null,reason:'This customer has no membership record.'}
  const current=todayUtc(now)
  const shopMatch=matches.filter(m=>membershipShopMatches(m,shop))
  const candidates=shopMatch.length?shopMatch:matches
  const membership=candidates.find(m=>String(m.status).toLowerCase()==='active'&&membershipShopMatches(m,shop))||candidates[0]
  const start=asDate(membership.start), end=asDate(membership.end), isExpired=String(membership.status).toLowerCase()==='expired'||(end&&end<current)
  const active=String(membership.status).toLowerCase()==='active'&&!!start&&start<=current&&(!end||end>=current)&&membershipShopMatches(membership,shop)
  const status=active?'Active':isExpired?'Expired':'Inactive'
  const duration=start&&(!isExpired||end)?completedCalendarMonths(membership.start,isExpired&&end&&end<current?end:current):null
  let reason=''
  if(!membershipShopMatches(membership,shop)) reason=`Membership is registered for ${membership.shop}, not ${shop}.`
  else if(!start) reason='Membership start date is missing or invalid.'
  else if(isExpired) reason='Membership has expired.'
  else if(status==='Inactive') reason='Membership is not active for today.'
  return {status,membership,duration,reason}
}

const ruleValidity = (rule,now) => {
  const min=Number(rule.min),max=Number(rule.max),rate=Number(rule.rate), today=dayEnd(now)
  if(!Number.isInteger(min)||!Number.isInteger(max)||min<0||max<min) return 'Membership-duration range is invalid.'
  if(!Number.isFinite(rate)||rate<0||rate>100) return 'Discount percentage must be from 0 to 100.'
  if(rule.effectiveFrom&&!asDate(rule.effectiveFrom)) return 'Policy start date is invalid.'
  if(rule.effectiveTo&&!asDate(rule.effectiveTo)) return 'Policy end date is invalid.'
  const from=dayEnd(rule.effectiveFrom),to=dayEnd(rule.effectiveTo)
  if(from&&to&&from>to) return 'Policy dates are reversed.'
  if(from&&today<from||to&&today>to) return 'Policy is outside its effective dates.'
  if(String(rule.status||'').toLowerCase()!=='active') return 'Policy is not active.'
  return ''
}
const matchesProduct=(value,line)=>{const product=line.product&&typeof line.product==='object'?line.product:{};return [line.productId,line.product,line.sku,line.barcode,product.id,product.name,product.sku,product.barcode].some(x=>x!=null&&String(x).toLowerCase()===String(value).toLowerCase())}
const roundMoney=value=>Math.round((Number(value)+Number.EPSILON)*100)/100

export function calculateSaleDiscount({customer,memberships=[],rules=[],shop,cart=[],now=new Date()}) {
  const membership=getMembershipInfo(customer,memberships,shop,now)
  const subtotal=roundMoney(cart.reduce((sum,line)=>sum+roundMoney(Math.max(0,Number(line.quantity)||0)*Math.max(0,Number(line.unitPrice??line.price)||0)),0))
  const result={...membership,subtotal,eligibleSubtotal:subtotal,discountRate:0,discountAmount:0,total:subtotal,policy:null,policyWarning:'',excludedLines:[]}
  if(membership.status!=='Active') return result
  if(membership.duration==null){result.policyWarning='An active membership with a valid start date is required to verify the discount policy.';return result}
  const shopRules=rules.filter(r=>policyShopMatches(r,shop))
  const candidates=shopRules.filter(r=>String(r.status).toLowerCase()==='active'&&Number.isInteger(Number(r.min))&&Number.isInteger(Number(r.max))&&membership.duration>=Number(r.min)&&membership.duration<=Number(r.max)&&(!r.effectiveFrom||asDate(r.effectiveFrom)&&dayEnd(r.effectiveFrom)<=dayEnd(now))&&(!r.effectiveTo||asDate(r.effectiveTo)&&dayEnd(r.effectiveTo)>=dayEnd(now)))
  const invalid=candidates.find(rule=>ruleValidity(rule,now))
  if(invalid){result.policyWarning=ruleValidity(invalid,now);return result}
  const applicable=candidates.filter(r=>!ruleValidity(r,now))
  if(applicable.length!==1){result.policyWarning=applicable.length?'More than one active discount policy applies. Resolve the overlap before completing this sale.':'No active, valid discount policy covers this membership duration and shop.';return result}
  const policy=applicable[0];result.policy=policy
  const excluded=Array.isArray(policy.excludedProducts)?policy.excludedProducts:[]
  const eligible=cart.filter(line=>!excluded.some(key=>matchesProduct(key,line)))
  result.excludedLines=cart.filter(line=>!eligible.includes(line))
  result.eligibleSubtotal=roundMoney(eligible.reduce((sum,line)=>sum+roundMoney(Math.max(0,Number(line.quantity)||0)*Math.max(0,Number(line.unitPrice??line.price)||0)),0))
  result.discountRate=Number(policy.rate)||0
  result.discountAmount=roundMoney(eligible.reduce((sum,line)=>sum+roundMoney(roundMoney(Math.max(0,Number(line.quantity)||0)*Math.max(0,Number(line.unitPrice??line.price)||0))*result.discountRate/100),0))
  result.total=Math.max(0,roundMoney(subtotal-result.discountAmount))
  return result
}

const windowsOverlap=(a,b)=>{
  const aStart=dayEnd(a.effectiveFrom)??-Infinity,aEnd=dayEnd(a.effectiveTo)??Infinity
  const bStart=dayEnd(b.effectiveFrom)??-Infinity,bEnd=dayEnd(b.effectiveTo)??Infinity
  return aStart<=bEnd&&bStart<=aEnd
}
export function validateDiscountPolicy(policy,policies,omitId) {
  const min=Number(policy.min),max=Number(policy.max),rate=Number(policy.rate)
  if(!Number.isInteger(min)||!Number.isInteger(max)||min<0||max<min) return 'Enter a valid whole-month range (maximum must be at least the minimum).'
  if(!Number.isFinite(rate)||rate<0||rate>100) return 'Discount must be between 0% and 100%.'
  if(policy.effectiveFrom&&!asDate(policy.effectiveFrom)||policy.effectiveTo&&!asDate(policy.effectiveTo)) return 'Enter valid policy effective dates.'
  if(policy.effectiveFrom&&policy.effectiveTo&&policy.effectiveFrom>policy.effectiveTo) return 'Policy end date must not be before its start date.'
  if(String(policy.status).toLowerCase()==='active') {
    const overlap=policies.some(other=>other.id!==omitId&&String(other.status).toLowerCase()==='active'&&
      (other.shop===policy.shop||other.shop==='All shops'||policy.shop==='All shops')&&windowsOverlap(policy,other)&&
      min<=Number(other.max)&&Number(other.min)<=max)
    if(overlap) return 'This duration range overlaps another active policy for the same shop and effective dates.'
  }
  return ''
}
