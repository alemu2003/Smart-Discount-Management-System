import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, BadgeCheck, Banknote, Barcode, Check, ChevronDown, CreditCard, Minus, Plus, Printer, Search, ShieldAlert, Smartphone, Trash2, UserRound, Users, X } from 'lucide-react'
import { calculateSaleDiscount } from './discounts.js'
import { quoteShopSale } from './api.js'

const money=value=>`RWF ${new Intl.NumberFormat('en-RW',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0)}`
const ageAt=(dob,now=new Date())=>{const d=new Date(`${dob}T00:00:00`);if(!dob||Number.isNaN(d.getTime())||d>now)return null;let age=now.getFullYear()-d.getFullYear();if(now.getMonth()<d.getMonth()||now.getMonth()===d.getMonth()&&now.getDate()<d.getDate())age--;return age}

export default function SalesPOS({data,shopOptions,defaultShop,user,role,dataMode='ORACLE',onComplete,onToast}){
  const [shop,setShop]=useState(defaultShop||shopOptions[0]||''),[customerQuery,setCustomerQuery]=useState(''),[customer,setCustomer]=useState(null)
  const [productQuery,setProductQuery]=useState(''),[productCategory,setProductCategory]=useState(''),[cart,setCart]=useState([]),[method,setMethod]=useState('Cash'),[received,setReceived]=useState('')
  const [receipt,setReceipt]=useState(null),[confirming,setConfirming]=useState(false),[completing,setCompleting]=useState(false)
  const completionLock=useRef(false)
  const clientTransactionId=useRef(globalThis.crypto?.randomUUID?.()||`sdms-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const localCalculation=useMemo(()=>calculateSaleDiscount({customer,memberships:data.memberships,rules:data.rules,shop,cart}),[customer,data.memberships,data.rules,shop,cart])
  const basketKey=JSON.stringify({customerId:customer?.id??null,items:cart.map(line=>({productId:Number(line.productId),quantity:Number(line.quantity)}))})
  const [oracleQuoteState,setOracleQuoteState]=useState(null)
  useEffect(()=>{
    if(dataMode!=='ORACLE'){setOracleQuoteState(null);return}
    let current=true
    setOracleQuoteState(null)
    quoteShopSale({customerId:customer?.id??null,items:cart.map(line=>({productId:Number(line.productId),quantity:Number(line.quantity)}))})
      .then(result=>{if(current)setOracleQuoteState({key:basketKey,result})})
      .catch(error=>{if(current)setOracleQuoteState({key:basketKey,error:error.message||'Oracle could not prepare the sale summary.'})})
    return()=>{current=false}
  },[dataMode,basketKey,customer?.id])
  const quoteReady=dataMode!=='ORACLE'||oracleQuoteState?.key===basketKey
  const oracleCalculation=quoteReady&&oracleQuoteState?.result?oracleQuoteState.result:{status:customer?'Checking':'Not Registered',membership:null,duration:null,reason:quoteReady?oracleQuoteState?.error||'Oracle quote is unavailable.':'Checking the active Oracle membership policy…',subtotal:0,eligibleSubtotal:0,discountRate:0,discountAmount:0,total:0,policy:null,policyWarning:oracleQuoteState?.error||'',excludedLines:[]}
  const calculation=dataMode==='ORACLE'?oracleCalculation:localCalculation
  const customers=data.customers.filter(c=>c.status!=='Inactive'&&`${c.id} ${c.name} ${c.phone||''} ${c.email||''}`.toLowerCase().includes(customerQuery.toLowerCase()))
  const products=data.products.filter(p=>p.status!=='Inactive'&&(!productCategory||String(p.categoryId)===productCategory)&&`${p.id} ${p.name} ${p.brand||''} ${p.sku||''} ${p.barcode||''}`.toLowerCase().includes(productQuery.toLowerCase()))
  const activePolicyWarning=calculation.policyWarning&&calculation.status==='Active'
  const totalItems=cart.reduce((sum,line)=>sum+line.quantity,0)
  const receivedAmount=Number(received)||0, remaining=Math.max(0,calculation.total-receivedAmount)
  const change=method==='Cash'?Math.max(0,receivedAmount-calculation.total):0
  const addProduct=product=>{
    completionLock.current=false;setCompleting(false)
    if(product.price==null||product.price===''||!Number.isFinite(Number(product.price))||Number(product.price)<0){onToast(`${product.name} has no valid price and cannot be added`);return}
    const existing=cart.find(line=>String(line.productId)===String(product.id)),nextQuantity=(existing?.quantity||0)+1,stock=product.stock==null||product.stock===''?NaN:Number(product.stock)
    if(Number.isFinite(stock)&&nextQuantity>stock){onToast(`Only ${product.stock} ${product.name} available in stock`);return}
    setCart(lines=>existing?lines.map(line=>String(line.productId)===String(product.id)?{...line,quantity:line.quantity+1}:line):[...lines,{productId:product.id,product:product.name,brand:product.brand||'',sku:product.sku||'',barcode:product.barcode||'',quantity:1,unitPrice:Number(product.price)||0}])
    setProductQuery('')
  }
  const changeQuantity=(id,quantity)=>{
    const product=data.products.find(p=>String(p.id)===String(id))
    if(quantity<=0){setCart(lines=>lines.filter(line=>String(line.productId)!==String(id)));return}
    const stock=product&&product.stock!=null&&product.stock!==''?Number(product.stock):NaN
    if(product&&Number.isFinite(stock)&&quantity>stock){onToast(`Only ${product.stock} ${product.name} available in stock`);return}
    setCart(lines=>lines.map(line=>String(line.productId)===String(id)?{...line,quantity}:line))
  }
  const chooseCustomer=c=>{setCustomer(c);setCustomerQuery('')}
  const requestSaleCompletion=e=>{
    e.preventDefault();if(completionLock.current||completing)return
    if(!cart.length)return onToast('Add at least one product to the cart')
    if(dataMode==='ORACLE'&&(!quoteReady||!oracleQuoteState?.result))return onToast(oracleQuoteState?.error||'Wait for Oracle to verify the current price, stock, and discount policy.')
    if(activePolicyWarning)return onToast(`Sale cannot be completed because ${dataMode==='MOCK'?'demonstration':'Oracle'} membership policy validation failed`)
    if(receivedAmount<calculation.total)return onToast(`Payment is short by ${money(remaining)}`)
    if(method!=='Cash'&&receivedAmount>calculation.total)return onToast('For card and Mobile Money, enter the exact payable amount')
    setConfirming(true)
  }
  const finalizeSale=async()=>{
    if(completionLock.current||completing)return
    completionLock.current=true;setCompleting(true)
    try{
      const saved=await onComplete({clientTransactionId:clientTransactionId.current,customerId:customer?.id??null,paymentMethod:method,amountReceived:receivedAmount,items:cart.map(line=>({productId:Number(line.productId),quantity:line.quantity}))})
      if(!saved?.receiptNumber)throw new Error('The configured provider did not return a saved receipt.')
      setConfirming(false);setReceipt(saved);setCart([]);setReceived('');clientTransactionId.current=globalThis.crypto?.randomUUID?.()||`sdms-${Date.now()}-${Math.random().toString(36).slice(2)}`
    }catch(error){completionLock.current=false;onToast(error.message||'Sale was not saved.')}
    finally{setCompleting(false)}
  }

  const membership=calculation.membership

  return <div className="pos-screen">
    <div className="pos-topline"><div><b>Point of sale</b><span>Build the basket and SDMS will check membership and apply the approved policy.</span></div><label className="pos-shop-select">Sale location<select value={shop} onChange={e=>setShop(e.target.value)}>{shopOptions.map(name=><option key={name}>{name}</option>)}</select></label></div>
    <div className="pos-workspace">
      <div className="pos-left-column">
        <section className="panel pos-panel"><div className="pos-section-head"><div className="pos-section-icon gold"><Users size={18}/></div><div><h3>Customer</h3><p>Search by customer ID, name, or phone</p></div></div>
          <div className="pos-search"><Search size={17}/><input value={customerQuery} onChange={e=>setCustomerQuery(e.target.value)} placeholder="Search customers..." aria-label="Search customers"/>{customer&&<button type="button" title="Clear selected customer" onClick={()=>setCustomer(null)}><X size={15}/></button>}</div>
          {customerQuery&&<div className="pos-search-results">{customers.slice(0,6).map(c=><button type="button" key={c.id} onClick={()=>chooseCustomer(c)}><span className="pos-search-avatar"><UserRound size={16}/></span><span><b>{c.name}</b><small>ID {c.id} · {c.phone?`${c.phone}`:'-'}</small></span><ChevronDown size={14}/></button>)}{!customers.length&&<div className="pos-no-results">No matching active customer. You can continue as a walk-in.</div>}</div>}
          {customer?<div className="customer-membership-card"><div className="customer-info"><div className="avatar">{customer.name.slice(0,1).toUpperCase()}</div><div><b>{customer.name}</b><small>{customer.phone?`${customer.phone}`:'-'}{customer.email?` · ${customer.email}`:''}{(customer.dob||customer.dateOfBirth)&&ageAt(customer.dob||customer.dateOfBirth)!=null?` · Age ${ageAt(customer.dob||customer.dateOfBirth)}`:''}</small></div><button className="outline-btn" type="button" onClick={()=>setCustomer(null)}>Change</button></div><div className={`membership-status-box ${calculation.status==='Active'?'member-active':calculation.status==='Expired'?'member-expired':'member-none'}`}><div className="membership-status-title">{calculation.status==='Active'?<BadgeCheck size={17}/>:calculation.status==='Expired'?<AlertTriangle size={17}/>:<UserRound size={17}/>}<b>{calculation.status} membership</b></div><div className="membership-facts">{membership?.start&&<span>Member since <b>{membership.start}</b></span>}{calculation.duration!=null&&<span><b>{calculation.duration}</b> completed month{calculation.duration===1?'':'s'}</span>}{membership?.end&&<span>{calculation.status==='Expired'?'Expired':'Valid through'} <b>{membership.end}</b></span>}{calculation.status!=='Active'&&calculation.reason&&<span>{calculation.reason}</span>}{!membership?.start&&!calculation.reason&&<span>Membership start date not recorded</span>}</div></div></div>:<div className="walkin-hint"><UserRound size={16}/> No customer selected · sale will be recorded as Walk-in customer</div>}
        </section>
        <section className="panel pos-panel product-panel"><div className="pos-section-head"><div className="pos-section-icon"><Barcode size={18}/></div><div><h3>Products</h3><p>Search by product name, ID, SKU, or barcode</p></div><span className="pos-items-count">{totalItems} item{totalItems===1?'':'s'}</span></div>
          <div className="pos-search product-search"><Search size={17}/><input value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="Find a product to add..." aria-label="Search products"/></div>
          <select className="pos-category-select" value={productCategory} onChange={e=>setProductCategory(e.target.value)} aria-label="Filter products by category"><option value="">All categories</option>{data.categories.filter(category=>category.status!=='Inactive').map(category=><option key={category.id} value={String(category.id)}>{category.name}</option>)}</select>
          {(productQuery||productCategory)&&<div className="pos-product-results">{products.slice(0,8).map(product=>{const stock=product.stock==null||product.stock===''?NaN:Number(product.stock),hasPrice=product.price!=null&&product.price!==''&&Number.isFinite(Number(product.price))&&Number(product.price)>=0;return <button type="button" key={product.id} disabled={product.status==='Inactive'||Number.isFinite(stock)&&stock<=0||!hasPrice} onClick={()=>addProduct(product)}><span className="product-result-icon"><Barcode size={17}/></span><span className="product-result-name"><b>{product.name}</b><small>{product.brand?`${product.brand} · `:''}{product.id!=null?`ID ${product.id}`:'ID not recorded'}{product.sku?` · ${product.sku}`:''}{product.barcode?` · ${product.barcode}`:''}</small></span><span className="product-result-price">{hasPrice?money(product.price):'Price not recorded'}<small>{Number.isFinite(stock)?`${stock} in stock`:'Stock not recorded'}</small></span><Plus size={16}/></button>})}{!products.length&&<div className="pos-no-results">No matching products found.</div>}</div>}
          {cart.length?<div className="pos-cart"><div className="pos-cart-head"><span>Product</span><span>Unit price</span><span>Quantity</span><span>Subtotal</span><span/></div>{cart.map(line=><div className="pos-cart-line" key={line.productId}><div className="cart-product"><b>{line.product}</b><small>{[line.brand,line.sku||`ID ${line.productId}`].filter(Boolean).join(' · ')}</small></div><span>{money(line.unitPrice)}</span><div className="quantity-control"><button type="button" aria-label={`Decrease ${line.product} quantity`} onClick={()=>changeQuantity(line.productId,line.quantity-1)}><Minus size={13}/></button><input aria-label={`${line.product} quantity`} type="number" min="1" value={line.quantity} onChange={e=>changeQuantity(line.productId,Number(e.target.value))}/><button type="button" aria-label={`Increase ${line.product} quantity`} onClick={()=>changeQuantity(line.productId,line.quantity+1)}><Plus size={13}/></button></div><b className="cart-line-total">{money(line.unitPrice*line.quantity)}</b><button className="remove-cart-line" type="button" title="Remove product" onClick={()=>changeQuantity(line.productId,0)}><Trash2 size={15}/></button></div>)}</div>:<div className="pos-cart-empty"><Barcode size={23}/><b>Your cart is empty</b><span>Search for a product above to start this sale.</span></div>}
        </section>
      </div>
      <aside className="pos-right-column">
        <section className={`panel pos-discount-card ${calculation.discountAmount?'discount-applied':''}`}><div className="pos-summary-heading"><div><span className="eyebrow">SDMS MEMBERSHIP</span><h3>Sale summary</h3></div><span className={`pos-member-badge ${calculation.status==='Active'?'good':calculation.status==='Expired'?'warning':''}`}>{calculation.status}</span></div>
          <div className="discount-status-line">{calculation.status==='Active'?<BadgeCheck size={16}/>:<UserRound size={16}/>}<span>{customer?.name||'Walk-in customer'}{calculation.status==='Active'&&calculation.duration!=null?` · ${calculation.duration} months`:''}</span></div>
          {calculation.status==='Checking'?<div className="discount-neutral">Checking current Oracle price, stock, and membership policy…</div>:calculation.status==='Unavailable'?<div className="policy-warning"><ShieldAlert size={18}/><span><b>Oracle quote unavailable</b>{calculation.reason}</span></div>:activePolicyWarning?<div className="policy-warning"><ShieldAlert size={18}/><span><b>Manager review required</b>{calculation.policyWarning}</span></div>:calculation.discountAmount>0?<div className="discount-success"><span><BadgeCheck size={17}/> Membership discount applied</span><b>{calculation.discountRate}% · You save {money(calculation.discountAmount)}</b>{calculation.excludedLines.length>0&&<small>{calculation.excludedLines.length} excluded product line(s) are not discounted.</small>}</div>:calculation.status==='Active'?<div className="discount-neutral">{calculation.policy?`Current policy: ${calculation.discountRate}% for ${Number(calculation.policy.max)>=999?`${calculation.policy.min}+`:`${calculation.policy.min}-${calculation.policy.max}`} completed months; eligible products only.`:calculation.policyWarning||'No discount applies under the current policy.'}</div>:<div className="discount-neutral">Standard pricing · no membership discount applied.</div>}
          <div className="pos-totals"><div><span>Subtotal</span><b>{money(calculation.subtotal)}</b></div>{calculation.eligibleSubtotal!==calculation.subtotal&&<div><span>Eligible subtotal</span><b>{money(calculation.eligibleSubtotal)}</b></div>}<div className="discount-row"><span>Membership discount{calculation.discountRate?` (${calculation.discountRate}%)`:''}</span><b>− {money(calculation.discountAmount)}</b></div><div className="pos-grand-total"><span>Amount payable</span><b>{money(calculation.total)}</b></div></div>
          
        </section>
        <form className="panel payment-panel" onSubmit={requestSaleCompletion}><div className="payment-title"><CreditCard size={17}/><h3>Payment</h3></div><div className="payment-methods">{[['Cash',Banknote],['Card',CreditCard],['Mobile Money',Smartphone]].map(([name,Icon])=><button type="button" key={name} className={method===name?'chosen':''} onClick={()=>setMethod(name)}><Icon size={16}/>{name}</button>)}</div><label className="payment-input-label">Amount received <span>RWF</span><input required type="number" min="0" step="0.01" value={received} onChange={e=>setReceived(e.target.value)} placeholder="0" /></label><button className="exact-payment" type="button" onClick={()=>setReceived(String(calculation.total))}>Use exact amount <b>{money(calculation.total)}</b></button><div className="payment-balance"><span>{method==='Cash'?'Change due':'Remaining balance'}</span><b className={method==='Cash'&&change>0?'change-due':''}>{method==='Cash'?money(change):money(remaining)}</b></div><button className="primary-btn complete-sale-btn" disabled={completing||!cart.length||dataMode==='ORACLE'&&(!quoteReady||!oracleQuoteState?.result)}><Check size={17}/>{completing?'Completing...':'Review and complete sale'}</button><small className="payment-disclaimer">Sale and payment details are recorded with this transaction.</small></form>
      </aside>
    </div>
    {confirming&&<div className="pos-confirm-backdrop"><section className="pos-confirm-dialog" role="dialog" aria-modal="true" aria-label="Confirm sale"><div className="pos-confirm-icon"><Check size={21}/></div><h2>Confirm sale completion?</h2><p>Review the final payment before recording this sale.</p><div className="pos-confirm-details"><span>Customer<b>{customer?.name||'Walk-in customer'}</b></span><span>Payment method<b>{method}</b></span><span>Amount received<b>{money(receivedAmount)}</b></span>{method==='Cash'&&change>0&&<span>Change due<b>{money(change)}</b></span>}<span className="pos-confirm-total">Amount payable<b>{money(calculation.total)}</b></span></div><div className="pos-confirm-actions"><button className="outline-btn" type="button" onClick={()=>setConfirming(false)}>Go back</button><button className="primary-btn" type="button" disabled={completing} onClick={finalizeSale}><Check size={16}/>{completing?'Saving…':'Confirm & record sale'}</button></div><small>{dataMode==='MOCK'?'The sale will be saved with the transaction.':'The sale will be recorded in Oracle.'} This does not process a payment through a payment provider.</small></section></div>}
    {receipt&&<Receipt sale={receipt} dataMode={dataMode} onClose={()=>setReceipt(null)}/>}
  </div>
}

function Receipt({sale,onClose,dataMode='ORACLE'}){
  useEffect(()=>{document.body.classList.add('receipt-print-mode');return()=>document.body.classList.remove('receipt-print-mode')},[])
  return <div className="receipt-modal-backdrop"><section className="receipt-modal" role="dialog" aria-modal="true" aria-label="Sale receipt"><div className="receipt-actions"><span><BadgeCheck size={17}/> Sale completed</span><button type="button" className="icon-btn" onClick={onClose} aria-label="Close receipt"><X size={18}/></button></div><div className="receipt-printable"><div className="receipt-brand"><b>SDMS</b><span>Smart Discount Management System</span><small>Shop Smart. Save More.</small></div><h2>SALE RECEIPT</h2><div className="receipt-meta"><span>Receipt <b>{sale.receiptNumber}</b></span><span>{new Date(sale.createdAt||sale.date).toLocaleString()}</span><span>Shop <b>{sale.shop}</b></span><span>Cashier <b>{sale.cashier}</b></span><span>Customer <b>{sale.customer}</b></span>{sale.customerPhone&&<span>Phone <b>{sale.customerPhone}</b></span>}</div><div className="receipt-items"><div className="receipt-item-row receipt-header"><span>Item</span><span>Qty × price</span><span>Total</span></div>{sale.items.map((item,index)=><div className="receipt-item-row" key={`${item.productId}-${index}`}><span>{item.product}</span><span>{item.quantity} × {money(item.unitPrice)}</span><b>{money(item.lineTotal)}</b></div>)}</div><div className="receipt-totals"><div><span>Subtotal</span><b>{money(sale.subtotal)}</b></div>{sale.eligibleSubtotal!==sale.subtotal&&<div><span>Discount eligible subtotal</span><b>{money(sale.eligibleSubtotal)}</b></div>}<div><span>Membership discount ({sale.discountRate}%)</span><b>− {money(sale.discount)}</b></div><div className="receipt-total"><span>Total paid</span><b>{money(sale.total)}</b></div><div><span>Payment method</span><b>{sale.paymentMethod}</b></div>{sale.paymentMethod==='Cash'&&sale.change>0&&<div><span>Change</span><b>{money(sale.change)}</b></div>}</div><p className="receipt-thanks">Thank you for shopping with us.</p><small className="receipt-footer">{dataMode==='MOCK'?'Transaction record saved.':'Transaction and payment details are recorded.'}</small></div><div className="receipt-actions bottom"><button className="outline-btn" type="button" onClick={onClose}>Done</button><button className="primary-btn" type="button" onClick={()=>window.print()}><Printer size={16}/> Print receipt</button></div></section></div>
}

