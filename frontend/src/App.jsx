import React, { useEffect, useMemo, useState } from 'react'
import { loginUser, setAuthToken, clearAuthToken, getDataMode, getApiHealth, resetDemoData, getManagedUsers, createManagedUser, updateManagedUser, deleteManagedUser, getAdminDashboard, getShopDashboard, getAnalytics, getShopResource, createShopResource, updateShopResource, deleteShopResource, createShopSale, getAdminShops, getAdminShop, createAdminShop, updateAdminShop, deleteAdminShop, setAdminShopStatus, permanentlyDeleteAdminShop, getAdminCategories, getAdminResource, createAdminResource, updateAdminResource, deleteAdminResource, askAdminChatbot, changeAccountPassword, updateAccountProfile, getNotifications, markNotificationRead } from './api.js'
import SalesPOS from './SalesPOS.jsx'
import Reports from './Reports.jsx'
import countryMetadata from './countries.json'
import demoPhoneSeeds from '../../backend/src/seed-phone-numbers.json'
import { parsePhoneNumberFromString } from 'libphonenumber-js/max'
import { calculateSaleDiscount, completedCalendarMonths, getMembershipInfo, validateDiscountPolicy } from './discounts.js'
import { canAccessPage, dashboardKindForRole, pagesForRole, roleLabels } from './roleAccess.mjs'
import {
  LayoutDashboard, Store, Users, UserRound, Package, Tags, Award, Percent,
  ShoppingCart, ChartNoAxesCombined, Bot, Settings, LogOut, Bell, Search,
  Plus, Menu, X, ChevronDown, ArrowUpRight, TrendingUp, Wallet, Boxes,
  ShieldCheck, Clock3, CheckCircle2, AlertCircle, Eye, Pencil, Trash2,
  Download, Filter, CalendarDays, MessageCircle, Send, Moon, Sun, Monitor,
  Building2, UserCog, FileText, CircleHelp, SlidersHorizontal, Sparkles, Volume2, Power, RefreshCw,
  BellRing, Languages, Clock, RotateCcw, LockKeyhole, Save, Upload, Trash,
  Mail, Check, BotMessageSquare, Smile, Minus, X as CloseIcon, Maximize2
} from 'lucide-react'
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar, PieChart, Pie, Cell
} from 'recharts'

const emptyData = {shops:[],users:[],customers:[],categories:[],products:[],memberships:[],rules:[],sales:[]}
const menu = [
  {section:'OVERVIEW', items:[['Dashboard',LayoutDashboard],['Analytics',ChartNoAxesCombined],['Reports',FileText]]},
  {section:'MANAGEMENT', items:[['Shops',Store],['Users',UserCog],['Customers',UserRound],['Categories',Tags],['Products',Package],['Memberships',Award],['Discount Rules',Percent]]},
  {section:'OPERATIONS', items:[['Sales',ShoppingCart]]},
  {section:'INTELLIGENCE', items:[['Settings',Settings]]}
]
const fmt = n => new Intl.NumberFormat('en-RW',{maximumFractionDigits:0}).format(Number(n||0))
const money = n => `RWF ${new Intl.NumberFormat('en-RW',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(n)||0)}`
const sdmsLogo = './sdms-official-logo.png'
const customerCountries = ['Rwanda',...countryMetadata.map(country=>country.name).filter(name=>name!=='Rwanda')]
const isUnassignedPhone = value => typeof value === 'string' && value.includes('DEMO-PHONE-NOT-ASSIGNED')
const isInternalDemoPhone = (value,country) => Object.entries(demoPhoneSeeds).some(([name,numbers])=>name.toLowerCase()===String(country||'').toLowerCase()&&numbers.includes(value))
const contactDisplay = (value,row) => {
 if(isUnassignedPhone(value))return 'Replacement requires approval'
 if(!value)return '-'
 const country=countryMetadata.find(item=>item.name===row?.country)
 let parsed;try{parsed=parsePhoneNumberFromString(value,country?.code)}catch{}
 const formatted=parsed?.country===country?.code?parsed.formatInternational():value
 return `${formatted}${isInternalDemoPhone(value,row?.country)?' · fictional demo, not verified':''}`
}
const formatDate = (date, format) => {
  const d = new Date(date), day = String(d.getDate()).padStart(2,'0'), month = String(d.getMonth()+1).padStart(2,'0'), year = d.getFullYear()
  if (format === 'YYYY-MM-DD') return `${year}-${month}-${day}`
  if (format === 'MM/DD/YYYY') return `${month}/${day}/${year}`
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})
}
const defaultSettings = { applicationName:'SDMS | Smart Discount Management System', language:'English', dateFormat:'DD MMM YYYY', timeFormat:'24-hour', currency:'RWF', theme:'Light', compactSidebar:false, notifications:true, saleNotifications:true, membershipNotifications:true, notificationSound:false, sessionTimeout:'30 minutes', rememberSession:true }

function mapShopRows(key,rows,shopName){
 return rows.map(row=>{
  if(key==='customers')return {id:row.CUSTOMER_ID,name:row.FULL_NAME,firstName:row.FIRST_NAME||'',lastName:row.LAST_NAME||'',phone:row.PHONE||'',email:row.EMAIL||'',country:row.COUNTRY||'',city:row.CITY||'',address:row.ADDRESS||'',shop:shopName,status:row.STATUS==='ACTIVE'?'Active':'Inactive'}
  if(key==='categories')return {id:row.CATEGORY_ID,name:row.NAME,description:row.DESCRIPTION||'',productCount:row.PRODUCT_COUNT,status:row.STATUS==='ACTIVE'?'Active':'Inactive'}
  if(key==='products')return {id:row.CATALOG_PRODUCT_ID,name:row.PRODUCT_NAME||row.COMMODITY||row.DEPARTMENT||'',sku:row.SKU||'',barcode:row.BARCODE||'',categoryId:row.CATEGORY_ID,category:row.CATEGORY_NAME||row.COMMODITY||row.DEPARTMENT||'',description:row.DESCRIPTION||'',department:row.DEPARTMENT,commodity:row.COMMODITY,brand:row.BRAND,unit:row.UNIT_OF_MEASURE||'',costPrice:row.COST_PRICE,price:row.UNIT_PRICE,stock:row.STOCK_QUANTITY,reorder:row.REORDER_LEVEL,shop:row.SHOP_NAME,status:row.STATUS==='ACTIVE'?'Active':'Inactive'}
  if(key==='memberships')return {id:row.MEMBERSHIP_ID,customerId:row.CUSTOMER_ID,customer:row.CUSTOMER_NAME,shop:row.SHOP_NAME,shopId:row.SHOP_ID,start:row.START_DATE?String(row.START_DATE).slice(0,10):'',end:row.END_DATE?String(row.END_DATE).slice(0,10):'',status:row.STATUS==='ACTIVE'?'Active':row.STATUS==='EXPIRED'?'Expired':'Inactive'}
  if(key==='rules')return {id:row.RULE_ID,ruleSetId:row.RULE_SET_ID,ruleType:row.RULE_TYPE,shopId:row.SHOP_ID,shop:row.SHOP_NAME||'All shops',min:row.MIN_MONTHS,max:row.MAX_MONTHS,rate:row.DISCOUNT_PERCENT,excludedProducts:row.EXCLUDED_PRODUCTS?row.EXCLUDED_PRODUCTS.split(',').map(Number):[],effectiveFrom:row.EFFECTIVE_FROM?String(row.EFFECTIVE_FROM).slice(0,10):'',effectiveTo:row.EFFECTIVE_TO?String(row.EFFECTIVE_TO).slice(0,10):'',status:row.STATUS==='ACTIVE'?'Active':'Inactive'}
  return {id:row.SALE_ID,receiptNumber:row.RECEIPT_NUMBER,date:row.SALE_DATE?String(row.SALE_DATE).slice(0,10):'',customer:row.CUSTOMER_NAME||'Walk-in customer',customerId:row.CUSTOMER_ID,shop:row.SHOP_NAME,cashier:row.CASHIER_NAME,subtotal:Number(row.SUBTOTAL),discount:Number(row.DISCOUNT_AMOUNT),total:Number(row.TOTAL_AMOUNT),paymentMethod:row.PAYMENT_METHOD,status:row.STATUS}
 })
}

function App(){
  const [data,setData] = useState(emptyData)
  const [user,setUser] = useState(null)
  const [dataMode,setDataMode] = useState('CHECKING')
  const [apiHealth,setApiHealth] = useState('checking')
  const [roleCode,setRoleCode] = useState(null)
  const role = roleLabels[roleCode] || ''
  const [page,setPage] = useState('Dashboard')
  const [modal,setModal] = useState(null)
  const [search,setSearch] = useState('')
  const [sidebarOpen,setSidebarOpen] = useState(false)
  const [settings,setSettings] = useState(()=>{try{const saved=JSON.parse(localStorage.getItem('sdms-settings')||'{}');const {profileName,email,phone,...preferences}=saved;return {...defaultSettings,...preferences,applicationName:preferences.applicationName==='SDMS'||!preferences.applicationName?defaultSettings.applicationName:preferences.applicationName}}catch{return defaultSettings}})
  const dark = settings.theme === 'Dark'
  const [toast,setToast] = useState('')
  const [chat,setChat] = useState([])
  const [chatInput,setChatInput] = useState('')
  const [managedUsers,setManagedUsers] = useState({roles:[],shops:[]})
  const [adminDashboard,setAdminDashboard] = useState(null)
  const [shopDashboard,setShopDashboard] = useState(null)
  const [shopDashboardError,setShopDashboardError] = useState('')
  const [shopDashboardLoading,setShopDashboardLoading] = useState(false)
  const [shopResourcesLoading,setShopResourcesLoading] = useState(false)
  const [shopPagination,setShopPagination] = useState({})
  const [shopResourceErrors,setShopResourceErrors] = useState({})
  const [adminLoadError,setAdminLoadError] = useState('')
  const [adminResources,setAdminResources] = useState({})
  const [unreadNotificationCount,setUnreadNotificationCount] = useState(0)
  const [adminPagination,setAdminPagination] = useState({})
  const [adminPageLoading,setAdminPageLoading] = useState('')
  useEffect(()=>{getDataMode().then(result=>setDataMode(result.mode||'UNAVAILABLE')).catch(()=>setDataMode('UNAVAILABLE'))},[])
  useEffect(()=>{let active=true;const check=()=>getApiHealth().then(result=>{if(active)setApiHealth(result.status==='connected'?'connected':'unavailable')}).catch(()=>{if(active)setApiHealth('unavailable')});check();const timer=setInterval(check,30000);return()=>{active=false;clearInterval(timer)}},[])
  useEffect(()=>{const {profileName,email,phone,...preferences}=settings;localStorage.setItem('sdms-settings',JSON.stringify(preferences))},[settings])
  useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(''),2800);return()=>clearTimeout(t)}},[toast])
  useEffect(()=>{if(roleCode&&!canAccessPage(roleCode,page))setPage('Dashboard')},[roleCode,page])
  const shopOptions = data.shops.map(s=>s.name)
  const allowedPages = pagesForRole(roleCode)
  const nav = menu.map(group=>({...group,items:group.items.filter(([name])=>allowedPages.includes(name))})).filter(group=>group.items.length)
  const activeShop = roleCode==='CENTRAL_ADMIN' ? 'All shops' : user?.shop || shopOptions[0]
  const shopStats = shopDashboard ? [
    {label:'Operational sales',value:shopDashboard.operational.sales?money(shopDashboard.operational.sales.REVENUE):'Unavailable',change:shopDashboard.operational.sales?`${fmt(shopDashboard.operational.sales.TRANSACTIONS)} completed transactions`:'Operational sales table not installed',icon:Wallet,tone:'blue'},
    {label:'Customers',value:shopDashboard.operational.customers==null?'Unavailable':fmt(shopDashboard.operational.customers),change:'Customers with sales at this shop',icon:Users,tone:'violet'},
    {label:'Active memberships',value:shopDashboard.operational.activeMemberships==null?'Unavailable':fmt(shopDashboard.operational.activeMemberships),change:shopDashboard.operational.membershipStatus?`${fmt(shopDashboard.operational.membershipStatus.EXPIRED)} expired · ${fmt(shopDashboard.operational.membershipStatus.INACTIVE)} inactive`:'Memberships assigned to this shop',icon:Award,tone:'green'},
    {label:'Active shop products',value:shopDashboard.operational.catalogProducts==null?'Unavailable':fmt(shopDashboard.operational.catalogProducts),change:'Active catalogue entries in your assigned shop',icon:Boxes,tone:'orange'},
    {label:'Discounts granted',value:shopDashboard.operational.sales?money(shopDashboard.operational.sales.DISCOUNTS):'Unavailable',change:'Completed sales in your assigned shop',icon:Percent,tone:'orange'},
    {label:'Average sale value',value:shopDashboard.operational.sales?money(shopDashboard.operational.sales.AVERAGE):'Unavailable',change:'Completed sales in your assigned shop',icon:TrendingUp,tone:'green'}
  ] : []
  const op=adminDashboard?.operational
  const stats = roleCode==='CENTRAL_ADMIN'&&adminDashboard?[
    {label:'Shops',value:fmt(adminDashboard.shops?.TOTAL),change:`${fmt(adminDashboard.shops?.ACTIVE)} active · ${fmt(adminDashboard.shops?.INACTIVE)} inactive`,icon:Store,tone:'blue'},
    {label:'Users',value:fmt(adminDashboard.users?.TOTAL),change:`${fmt(adminDashboard.users?.ACTIVE)} active · ${adminDashboard.usersByRole.map(r=>`${r.ROLE_NAME}: ${r.TOTAL}`).join(' · ')}`,icon:Users,tone:'violet'},
    {label:'Registered customers',value:op?.customers?fmt(op.customers.TOTAL):'Unavailable',change:op?.customers?`${fmt(op.customers.ACTIVE)} active · ${fmt(op.customers.INACTIVE)} inactive in Oracle`:'Customer records unavailable',icon:UserRound,tone:'violet'},
    {label:'Memberships',value:op?.memberships?fmt(op.memberships.TOTAL):'Unavailable',change:op?.memberships?`${fmt(op.memberships.ACTIVE)} active · ${fmt(op.memberships.EXPIRED)} expired · ${fmt(op.memberships.INACTIVE)} inactive`:'Membership table not installed',icon:Award,tone:'green'},
    {label:'Operational products',value:op?.products?fmt(op.products.TOTAL):'Unavailable',change:op?.products?`${fmt(op.products.ACTIVE)} active · ${fmt(op.products.INACTIVE)} inactive catalogue entries`:'Shop catalogue not installed',icon:Boxes,tone:'orange'},
    {label:'Completed sales',value:op?.sales?fmt(op.sales.TRANSACTIONS):'Unavailable',change:op?.sales?'Saved Oracle transactions':'Operational sales table not installed',icon:ShoppingCart,tone:'green'},
    {label:'Sales revenue',value:op?.sales?money(op.sales.REVENUE):'Unavailable',change:'Operational SDMS completed sales',icon:Wallet,tone:'blue'},
    {label:'Discounts granted',value:op?.sales?money(op.sales.DISCOUNTS):'Unavailable',change:'Operational SDMS completed sales',icon:Percent,tone:'orange'},
    {label:'Average sale value',value:op?.sales?money(op.sales.AVERAGE):'Unavailable',change:'Completed operational receipts',icon:TrendingUp,tone:'green'}
  ]:shopStats
  const cashierStats = shopDashboard ? [
    {label:'My completed sales',value:shopDashboard.operational.sales?fmt(shopDashboard.operational.sales.TRANSACTIONS):'Unavailable',change:'Transactions recorded by your account',icon:ShoppingCart,tone:'blue'},
    {label:'My sales total',value:shopDashboard.operational.sales?money(shopDashboard.operational.sales.REVENUE):'Unavailable',change:'Completed sales in your assigned shop',icon:Wallet,tone:'green'},
    {label:'Today',value:shopDashboard.operational.dailySales?money(shopDashboard.operational.dailySales.REVENUE):'Unavailable',change:shopDashboard.operational.dailySales?`${fmt(shopDashboard.operational.dailySales.TRANSACTIONS)} completed sales today`:'Operational sales table not installed',icon:TrendingUp,tone:'blue'},
    {label:'Customers served',value:shopDashboard.operational.customers==null?'Unavailable':fmt(shopDashboard.operational.customers),change:'Customers on your completed sales',icon:Users,tone:'violet'},
    {label:'Available products',value:shopDashboard.operational.catalogProducts==null?'Unavailable':fmt(shopDashboard.operational.catalogProducts),change:'Active catalogue entries for your shop',icon:Package,tone:'orange'}
  ] : []
  function updateData(key,rows){setData(d=>({...d,[key]:rows}))}
  function addRecord(){setToast('Choose a supported demonstration record to add.')}
  async function completeSale(request){const result=await createShopSale(request);const sale=result.sale;if(!sale)throw new Error('The data provider did not return the saved transaction.');setData(d=>({...d,sales:[{...sale,items:(sale.items||[]).map(item=>({...item,product:item.name}))},...d.sales]}));try{const dashboard=await getShopDashboard();setShopDashboard(dashboard);setShopDashboardError('')}catch(error){setShopDashboardError(error.message||'Sale was saved, but dashboard refresh failed.')}await refreshShopResources(user?.shop);setToast(`Sale ${sale.receiptNumber} saved`);return {...sale,createdAt:sale.date,items:(sale.items||[]).map(item=>({...item,product:item.name}))}}
  async function openNotifications(){try{const result=await getNotifications({page:1,pageSize:50}),rows=result.rows||[],unread=rows.filter(item=>item.STATUS==='UNREAD');setUnreadNotificationCount(Number(result.unreadCount??unread.length));if(!unread.length){setToast('You are all caught up.');return}const item=unread[0];await markNotificationRead(item.NOTIFICATION_ID);setUnreadNotificationCount(count=>Math.max(0,count-1));setToast(`${item.TITLE}: ${item.MESSAGE}`)}catch(error){setToast(error.message||'Notifications could not be loaded from Oracle.')}}

  async function refreshManagedUsers(){const result=await getManagedUsers();setManagedUsers({roles:result.roles||[],shops:result.shops||[]});setData(d=>({...d,users:(result.users||[]).map(u=>({id:u.USER_ID,name:u.FULL_NAME,username:u.USERNAME,email:u.EMAIL||'',role:u.ROLE_NAME,roleCode:u.ROLE_CODE,roleId:u.ROLE_ID,shopId:u.SHOP_ID,shop:u.SHOP_NAME||'No shop assigned',status:u.STATUS==='ACTIVE'?'Active':'Inactive'}))}))}
  async function refreshShopResources(shopName, accountRoleCode=roleCode){
    setShopResourcesLoading(true);
    const routes={customers:'customers',categories:'categories',products:'catalog-products',memberships:'memberships',rules:'discount-rules',sales:'sales'};
    const visibleRoutes=accountRoleCode==='CASHIER'?Object.entries(routes).filter(([key])=>['customers','products','memberships','sales'].includes(key)):Object.entries(routes);
    const entries=await Promise.all(visibleRoutes.map(async([key,resource])=>[key,await getShopResource(resource,{page:1,pageSize:500}).then(result=>({result})).catch(error=>({error}))]));
    const errors={};const next={};
    for(const [key,state] of entries){if(state.error){errors[key]=state.error.message;next[key]=[];continue}const rows=state.result.rows||[];next[key]=mapShopRows(key,rows,shopName);}
    setShopResourceErrors(errors);setShopPagination(Object.fromEntries(entries.filter(([,state])=>state.result).map(([key,state])=>[key,{page:state.result.page,pageSize:state.result.pageSize,total:state.result.total}])));setData(d=>({...d,...next}));setShopResourcesLoading(false);
  }
  async function loadShopPage(page,pageNumber,query='',pageSize=50){
    const key=({Customers:'customers',Categories:'categories',Products:'products',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page];if(!key)return;
    const resource=({customers:'customers',categories:'categories',products:'catalog-products',memberships:'memberships',rules:'discount-rules',sales:'sales'})[key];
    try{const result=await getShopResource(resource,{page:pageNumber,pageSize,search:query});setData(d=>({...d,[key]:mapShopRows(key,result.rows||[],user.shop)}));setShopPagination(p=>({...p,[key]:{page:result.page,pageSize:result.pageSize,total:result.total}}));setShopResourceErrors(e=>({...e,[key]:''}));}
    catch(error){setShopResourceErrors(e=>({...e,[key]:error.message}));setData(d=>({...d,[key]:[]}));}
  }
  async function refreshCentralAdminData(){
    setAdminLoadError('')
    try{
      const [summary,shopResult,categoryResult,userResult,customerResult,membershipResult,ruleResult,catalogResult,operationalSalesResult]=await Promise.all([getAdminDashboard(),getAdminShops(),getAdminCategories(),getManagedUsers(),getAdminResource('customers',{page:1,pageSize:500}),getAdminResource('memberships',{page:1,pageSize:500}),getAdminResource('discount-rules',{page:1,pageSize:500}),getAdminResource('catalog-products',{page:1,pageSize:500}),getAdminResource('sales',{page:1,pageSize:100})])
      setAdminResources({customers:customerResult.unavailable?customerResult.message:'',memberships:membershipResult.unavailable?membershipResult.message:'',rules:ruleResult.unavailable?ruleResult.message:'',catalog:catalogResult.unavailable?catalogResult.message:'',sales:operationalSalesResult.unavailable?operationalSalesResult.message:'',sourceProducts:[]})
      setAdminDashboard(summary);setManagedUsers({roles:userResult.roles||[],shops:shopResult.rows.filter(s=>s.STATUS==='ACTIVE').map(s=>({SHOP_ID:s.SHOP_ID,SHOP_NAME:s.SHOP_NAME}))})
      setAdminPagination({Products:{page:productResult.page,pageSize:productResult.pageSize,total:productResult.total},Sales:{page:operationalSalesResult.page||1,pageSize:operationalSalesResult.pageSize||50,total:operationalSalesResult.total||0}})
      setData(d=>({...d,
        shops:shopResult.rows.map(s=>({id:s.SHOP_ID,name:s.SHOP_NAME,code:s.SHOP_CODE,location:s.ADDRESS||'',phone:s.PHONE||'',status:s.STATUS==='ACTIVE'?'Active':'Inactive',manager:s.MANAGER_NAME||''})),
        users:(userResult.users||[]).map(u=>({id:u.USER_ID,name:u.FULL_NAME,username:u.USERNAME,email:u.EMAIL||'',role:u.ROLE_NAME,roleCode:u.ROLE_CODE,roleId:u.ROLE_ID,shopId:u.SHOP_ID,shop:u.SHOP_NAME||'No shop assigned',status:u.STATUS==='ACTIVE'?'Active':'Inactive'})),
        products:(catalogResult.rows||[]).map(p=>({id:p.CATALOG_PRODUCT_ID,name:p.PRODUCT_NAME||p.COMMODITY||p.DEPARTMENT||'',sku:p.SKU||'',barcode:p.BARCODE||'',categoryId:p.CATEGORY_ID,category:p.CATEGORY_NAME||p.COMMODITY||p.DEPARTMENT||'',description:p.DESCRIPTION||'',department:p.DEPARTMENT,commodity:p.COMMODITY,brand:p.BRAND,unit:p.UNIT_OF_MEASURE||'',costPrice:p.COST_PRICE,price:p.UNIT_PRICE,stock:p.STOCK_QUANTITY,reorder:p.REORDER_LEVEL,shop:p.SHOP_NAME||'',status:p.STATUS==='ACTIVE'?'Active':'Inactive'})),
        categories:categoryResult.rows.map((c,i)=>({id:c.CATEGORY_ID||i+1,name:c.NAME||'',description:c.DESCRIPTION||'',productCount:c.PRODUCT_COUNT,status:c.STATUS==='ACTIVE'?'Active':'Inactive',readOnly:false})),
        sales:(operationalSalesResult.rows||[]).map(s=>({id:s.SALE_ID,receiptNumber:s.RECEIPT_NUMBER,date:s.SALE_DATE?String(s.SALE_DATE).slice(0,10):'',customer:s.CUSTOMER_NAME||'Walk-in customer',customerId:s.CUSTOMER_ID,shop:s.SHOP_NAME||'',cashier:s.CASHIER_NAME||'',subtotal:Number(s.SUBTOTAL),discount:Number(s.DISCOUNT_AMOUNT),total:Number(s.TOTAL_AMOUNT),paymentMethod:s.PAYMENT_METHOD,status:s.STATUS})),
        customers:(customerResult.rows||[]).map(c=>({id:c.CUSTOMER_ID,name:c.FULL_NAME,firstName:c.FIRST_NAME||'',lastName:c.LAST_NAME||'',phone:c.PHONE||'',email:c.EMAIL||'',country:c.COUNTRY||'',city:c.CITY||'',address:c.ADDRESS||'',shop:'All shops',status:c.STATUS==='ACTIVE'?'Active':'Inactive'})),
        memberships:(membershipResult.rows||[]).map(m=>({id:m.MEMBERSHIP_ID,customerId:m.CUSTOMER_ID,customer:m.CUSTOMER_NAME||String(m.CUSTOMER_ID),shop:m.SHOP_NAME||'',shopId:m.SHOP_ID,start:m.START_DATE?String(m.START_DATE).slice(0,10):'',end:m.END_DATE?String(m.END_DATE).slice(0,10):'',status:m.STATUS==='ACTIVE'?'Active':m.STATUS==='EXPIRED'?'Expired':'Inactive'})),
        rules:(ruleResult.rows||[]).map(r=>({id:r.RULE_ID,ruleSetId:r.RULE_SET_ID,ruleType:r.RULE_TYPE,shopId:r.SHOP_ID,shop:r.SHOP_NAME||'All shops',min:r.MIN_MONTHS,max:r.MAX_MONTHS,rate:r.DISCOUNT_PERCENT,excludedProducts:r.EXCLUDED_PRODUCTS?r.EXCLUDED_PRODUCTS.split(',').map(Number):[],effectiveFrom:r.EFFECTIVE_FROM?String(r.EFFECTIVE_FROM).slice(0,10):'',effectiveTo:r.EFFECTIVE_TO?String(r.EFFECTIVE_TO).slice(0,10):'',status:r.STATUS==='ACTIVE'?'Active':'Inactive'}))
      }))
    }catch(error){setAdminLoadError(error.message||'Could not load Central Admin records from Oracle.');setData(d=>({...d,shops:[],users:[],customers:[],products:[],categories:[],memberships:[],rules:[],sales:[]}))}
  }
  async function loadAdminPage(page,pageNumber,query='',pageSize){
    const key=({Customers:'customers',Categories:'categories',Products:'products',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page];
    if(!key)return;
    const route=({customers:'customers',categories:'categories',products:'catalog-products',memberships:'memberships',rules:'discount-rules',sales:'sales'})[key];
    const size=pageSize||adminPagination[page]?.pageSize||50;
    setAdminPageLoading(page);
    try{
      const result=await getAdminResource(route,{page:pageNumber,pageSize:size,search:query});
      if(result.unavailable)throw new Error(result.message||`${page} is unavailable in Oracle.`);
      setAdminPagination(p=>({...p,[page]:{page:result.page,pageSize:result.pageSize,total:result.total}}));
      const rows=mapShopRows(key,result.rows||[],'All shops');
      setData(d=>({...d,[key]:rows}));
      setAdminLoadError('');
    }catch(error){setAdminLoadError(error.message||`Unable to load ${page} from Oracle.`);setData(d=>({...d,[key]:[]}));}
    finally{setAdminPageLoading('');}
  }
  async function refreshCentralPage(name){
    if(name==='Dashboard'||name==='Analytics'){setAdminPageLoading(name);try{setAdminDashboard(await getAdminDashboard());setAdminLoadError('')}catch(e){setAdminDashboard(null);setAdminLoadError(e.message)}finally{setAdminPageLoading('')}return}
    if(name==='Shops'){setAdminPageLoading(name);try{const result=await getAdminShops();setData(d=>({...d,shops:result.rows.map(s=>({id:s.SHOP_ID,name:s.SHOP_NAME,code:s.SHOP_CODE,location:s.ADDRESS||'',phone:s.PHONE||'',status:s.STATUS==='ACTIVE'?'Active':'Inactive',manager:s.MANAGER_NAME||''}))}));setManagedUsers(u=>({...u,shops:result.rows.filter(s=>s.STATUS==='ACTIVE').map(s=>({SHOP_ID:s.SHOP_ID,SHOP_NAME:s.SHOP_NAME}))}));setAdminLoadError('')}catch(e){setData(d=>({...d,shops:[]}));setAdminLoadError(e.message)}finally{setAdminPageLoading('')}return}
    if(name==='Users'){setAdminPageLoading(name);try{await refreshManagedUsers();setAdminLoadError('')}catch(e){setData(d=>({...d,users:[]}));setAdminLoadError(e.message)}finally{setAdminPageLoading('')}return}
    if(name==='Sales'){await loadAdminPage('Sales',1,search);return}
    if(['Customers','Categories','Products','Memberships','Discount Rules'].includes(name)){await loadAdminPage(name,1,search);return}
  }
  async function saveCentralAdminRecord(page,record,existing){
    if(page==='Users')throw new Error('Authentication users stay Oracle-managed and read-only in demonstration mode.')
    if(page==='Shops'){const payload={shopCode:record.code,shopName:record.name,address:record.location,phone:record.phone,status:record.status==='Inactive'?'INACTIVE':'ACTIVE'};if(existing)await updateAdminShop(existing.id,payload);else await createAdminShop(payload)}
    else {const resources={Customers:['customers',r=>({fullName:r.name,country:r.country,city:r.city,phone:r.phone,email:r.email,address:r.address,status:r.status==='Inactive'?'INACTIVE':'ACTIVE'})],Categories:['categories',r=>({name:r.name,description:r.description,status:r.status})],Products:['catalog-products',r=>({shopId:data.shops.find(s=>s.name===r.shop)?.id,productName:r.name,sku:r.sku,barcode:r.barcode,description:r.description,department:r.department,commodity:r.commodity,categoryId:data.categories.find(c=>c.name===r.category)?.id,brand:r.brand,unitOfMeasure:r.unit,costPrice:r.costPrice,unitPrice:r.price,stockQuantity:r.stock,reorderLevel:r.reorder,trackInventory:true,status:r.status==='Inactive'?'INACTIVE':'ACTIVE'})],Memberships:['memberships',r=>({customerId:existing?.customerId??data.customers.find(c=>c.name===r.customer)?.id,shopId:existing?.shopId??data.shops.find(s=>s.name===r.shop)?.id,startDate:r.start,endDate:r.end||null,status:String(r.status||'Active').toUpperCase()})],'Discount Rules':['discount-rule-sets',r=>({ruleType:'MEMBERSHIP',shopId:r.shop==='All shops'?null:data.shops.find(s=>s.name===r.shop)?.id??null,effectiveFrom:r.effectiveFrom||null,effectiveTo:r.effectiveTo||null,status:String(r.status||'Active').toUpperCase()})]};const [resource,convert]=resources[page]||[];if(!resource)throw new Error(`${page} is read-only or is not connected to a demonstration resource.`);const payload=convert(record);if(existing){const id=page==='Discount Rules'?existing.ruleSetId:existing.id;await updateAdminResource(resource,id,payload)}else await createAdminResource(resource,payload)}
    await refreshCentralAdminData();setModal(null);setToast(`${page} saved`)
  }
  async function saveShopRecord(page,record,existing){
    const map={Customers:['customers',r=>({fullName:r.name,country:r.country,city:r.city,phone:r.phone,email:r.email,address:r.address,status:r.status==='Inactive'?'INACTIVE':'ACTIVE'})],Products:['catalog-products',r=>({shopId:user.shopId,productName:r.name,sku:r.sku,barcode:r.barcode,description:r.description,department:r.department,commodity:r.commodity,categoryId:data.categories.find(c=>c.name===r.category)?.id,brand:r.brand,unitOfMeasure:r.unit,costPrice:r.costPrice,unitPrice:r.price,stockQuantity:r.stock,reorderLevel:r.reorder,trackInventory:true,status:r.status==='Inactive'?'INACTIVE':'ACTIVE'})],Memberships:['memberships',r=>({customerId:existing?.customerId??data.customers.find(c=>c.name===r.customer)?.id,shopId:user.shopId,startDate:r.start,endDate:r.end||null,status:String(r.status||'Active').toUpperCase()})]};const [resource,convert]=map[page]||[];if(!resource)throw new Error(`${page} cannot be edited for this role.`);const payload=convert(record);if(existing)await updateShopResource(resource,existing.id,payload);else await createShopResource(resource,payload);await refreshShopResources(user.shop);setModal(null);setToast(`${page} saved`)
  }
  async function deleteCentralAdminRecord(page,id){if(page==='Users')return setToast('Authentication accounts are managed in Oracle.');if(!window.confirm(`Deactivate this ${page.slice(0,-1).toLowerCase()}? Related history will be preserved.`))return;try{if(page==='Shops')await deleteAdminShop(id);else{const resources={Customers:'customers',Categories:'categories',Products:'catalog-products',Memberships:'memberships','Discount Rules':'discount-rule-sets'};if(!resources[page])throw new Error(`${page} is read-only.`);const targetId=page==='Discount Rules'?data.rules.find(x=>x.id===id)?.ruleSetId:id;await deleteAdminResource(resources[page],targetId)}await refreshCentralAdminData();setToast(`${page} record deactivated`)}catch(error){setToast(error.message)}}
  async function deleteShopRecord(page,id){if(!window.confirm('Deactivate this record? Related history will be preserved.'))return;try{const endpoint=({Customers:'customers',Products:'catalog-products',Memberships:'memberships'})[page];if(!endpoint)throw new Error(`${page} cannot be changed for this role.`);await deleteShopResource(endpoint,id);await refreshShopResources(user.shop);setToast(`${page} record deactivated`)}catch(e){setToast(e.message)}}
  async function handleDemoReset(confirmation){const result=await resetDemoData(confirmation);await refreshCentralAdminData();setToast(`${result.message} Seed records were rebuilt; custom demo records were removed.`)}
  async function login(username, password, selectedRoleCode) {
    try {
      const response = await loginUser(username, password, selectedRoleCode);
      const account = response?.user;

      if (!response?.token || !account) {
        throw new Error('The authentication service returned an incomplete response.');
      }

      const accountRoleCode = String(account.roleCode || '').toUpperCase();
      const accountRole = roleLabels[accountRoleCode];
      if (!accountRole) throw new Error('The authenticated account has an unsupported role.');
      const isCentralAdmin = accountRoleCode === 'CENTRAL_ADMIN';

      setAuthToken(response.token);
      try{const notifications=await getNotifications({page:1,pageSize:50});setUnreadNotificationCount(Number(notifications.unreadCount??(notifications.rows||[]).filter(item=>item.STATUS==='UNREAD').length))}catch{setUnreadNotificationCount(0)}
      setRoleCode(accountRoleCode);
      setUser({
        id: account.userId,
        name: account.fullName,
        username: account.username,
        email: account.email || '',
        role: accountRole,
        shop: isCentralAdmin ? 'Central workspace' : (account.shopName || ''),
        roleId: account.roleId,
        roleCode: accountRoleCode,
        shopId: account.shopId
      });
      if (!isCentralAdmin) {
        setShopDashboardLoading(true); setShopDashboardError('');
        try { setShopDashboard(await getShopDashboard()); }
        catch (error) { setShopDashboard(null); setShopDashboardError(error.message || 'Could not load shop dashboard from Oracle.'); }
        finally { setShopDashboardLoading(false); }
        await refreshShopResources(account.shopName, accountRoleCode);
      } else { setShopDashboard(null); setShopDashboardError(''); }
      setPage('Dashboard');
      if (account.roleCode === 'CENTRAL_ADMIN') { await refreshCentralAdminData(); }
    } catch (error) {
      clearAuthToken();
      throw error;
    }
  }

function logout() {
  clearAuthToken();
  setUser(null);
  setRoleCode(null);
  setPage('Dashboard');
  setChat([]);
  setChatInput('');
}
  if(!user)return <Login onLogin={login} apiHealth={apiHealth}/>
  const navigateTo = target => {
    if (!canAccessPage(roleCode, target)) { setToast('This page is not available for your role.'); return; }
    setPage(target); setSidebarOpen(false);
    if(target==='Customers'){
      setSearch('');
      // Always enter the complete customer list with an unfiltered first page.
      // Customer data may already be loaded from a dashboard preview or a prior
      // search, so checking only whether the array is empty can leave this page
      // showing stale/partial results.
      if(roleCode==='CENTRAL_ADMIN')loadAdminPage('Customers',1,'');
      else loadShopPage('Customers',1,'',50);
      return;
    }
    if(roleCode==='CENTRAL_ADMIN'&&['Dashboard','Analytics','Shops','Users','Customers','Categories','Products','Memberships','Discount Rules','Sales'].includes(target))refreshCentralPage(target)
    if(roleCode!=='CENTRAL_ADMIN'&&['Customers','Categories','Products','Memberships','Discount Rules','Sales'].includes(target))loadShopPage(target,1,search,50)
  }
  const pageTitle=page==='Dashboard'?(roleCode==='CENTRAL_ADMIN'?'Central overview':`${role} dashboard`):page
  return <div className={`app ${dark?'dark':''} ${settings.compactSidebar?'compact-sidebar':''}`}>
    <aside className={`sidebar ${sidebarOpen?'open':''}`}>
      <div className="brand"><img className="sidebar-logo" src={sdmsLogo} alt="SDMS - Shop Smart. Save More."/><div className="brand-name"><b>SDMS</b><small>SMART DISCOUNT MANAGEMENT</small></div><button className="icon-btn mobile-close" onClick={()=>setSidebarOpen(false)}><X size={18}/></button></div>
      <div className="workspace"><div className="workspace-icon"><Building2 size={17}/></div><div><b>{role==='Central ADMIN'?'Central workspace':user.shop}</b><small>{role}</small></div><ChevronDown size={15}/></div>
      <nav>{nav.map(group=><div className="nav-group" key={group.section}><div className="nav-label">{group.section}</div>{group.items.map(([name,Icon])=><button key={name} className={`nav-item ${page===name?'active':''}`} onClick={()=>navigateTo(name)}><Icon size={18}/><span>{name}</span></button>)}</div>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17}/></div><b>Need assistance?</b><p>Explore the SDMS workspace and tools.</p><button onClick={()=>setToast('Help centre will be connected in the next phase')}>Open help centre <ArrowUpRight size={13}/></button></div><div className="profile"><div className="avatar">{user.name.slice(0,1).toUpperCase()}</div><div className="profile-text"><b>{user.name}</b><small>{role}</small></div><button className="icon-btn" onClick={logout} title="Sign out"><LogOut size={17}/></button></div></div>
    </aside>
    {sidebarOpen&&<div className="scrim" onClick={()=>setSidebarOpen(false)}/>}
    <main className="main">
      <header className="topbar"><div className="top-left"><button className="icon-btn mobile-menu" onClick={()=>setSidebarOpen(true)}><Menu/></button><div className="crumb">Workspace <span>/</span> <b>{pageTitle}</b></div></div><div className="top-actions"><ApiConnectionStatus status={apiHealth}/><div className="top-date"><CalendarDays size={15}/>{formatDate(new Date(),settings.dateFormat)}</div><button className="icon-btn" onClick={openNotifications} title="Oracle notifications" aria-label="Oracle notifications"><Bell size={18}/>{settings.notifications&&unreadNotificationCount>0&&<i className="notification-dot"/>}</button><div className="top-user"><div className="avatar small">{user.name.slice(0,1).toUpperCase()}</div><span>{user.name}</span></div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">{role} WORKSPACE</div><h1>{pageTitle}</h1><p>{page==='Dashboard'&&roleCode==='CENTRAL_ADMIN'?'Review business activity across your organization.':page==='Sales'?'Review transactions and process customer purchases.':(roleCode==='CENTRAL_ADMIN'?'Manage and review your '+page.toLowerCase()+' information.':`Review ${page.toLowerCase()} for your assigned shop.`)}</p></div><div className="heading-actions">{dataMode==='MOCK'&&(roleCode==='CENTRAL_ADMIN'&&['Customers','Categories','Products','Memberships','Discount Rules'].includes(page)||roleCode==='SHOP_MANAGER'&&['Customers','Products','Memberships'].includes(page))&&<button className="primary-btn" onClick={()=>setModal({page})}><Plus size={17}/> Add {page==='Discount Rules'?'policy':page.slice(0,-1)||page}</button>}{dataMode!=='MOCK'&&roleCode==='CENTRAL_ADMIN'&&(page==='Users'||page==='Customers'&&!adminResources.customers||page==='Categories'||page==='Memberships'&&!adminResources.memberships||page==='Discount Rules'&&!adminResources.rules||page==='Products'&&!adminResources.catalog)&&['Users','Customers','Categories','Products','Memberships','Discount Rules'].includes(page)&&<button className="primary-btn" onClick={()=>setModal({page})}><Plus size={17}/> Add {page==='Discount Rules'?'policy':page.slice(0,-1)||page}</button>}</div></div>
        {page==='Shops'&&roleCode==='CENTRAL_ADMIN'&&<ShopManagementPage onToast={setToast} onReferencesChanged={async()=>{await refreshCentralPage('Shops');setAdminDashboard(await getAdminDashboard())}}/>}
        {page==='Customers'&&roleCode==='CENTRAL_ADMIN'&&!adminResources.customers&&null}
        {role==='Central ADMIN'&&adminResources[({Customers:'customers',Products:'catalog',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page]]&&<div className="notice"><AlertCircle size={17}/><div><b>Operational schema is not installed</b><span>{adminResources[({Customers:'customers',Products:'catalog',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page]]}</span></div></div>}
        {adminLoadError&&role==='Central ADMIN'&&<div className="notice" role="alert"><AlertCircle size={17}/><div><b>Oracle data unavailable</b><span>{adminLoadError}</span></div></div>}
        {role!=='Central ADMIN'&&shopResourceErrors[({Customers:'customers',Categories:'categories',Products:'products',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page]]&&<div className="notice" role="alert"><AlertCircle size={17}/><div><b>Oracle resource unavailable</b><span>{shopResourceErrors[({Customers:'customers',Categories:'categories',Products:'products',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page]]}</span></div></div>}
        {page==='Dashboard'&&dashboardKindForRole(roleCode)==='cashier'&&<CashierDashboard stats={cashierStats} sales={data.sales} customers={data.customers} shopDashboard={shopDashboard} loading={shopDashboardLoading} error={shopDashboardError} onNavigate={navigateTo}/>}
        {page==='Dashboard'&&['central','shop'].includes(dashboardKindForRole(roleCode))&&<Dashboard stats={stats} data={data} role={role} adminDashboard={adminDashboard} shopDashboard={shopDashboard} loading={roleCode==='CENTRAL_ADMIN'?adminPageLoading==='Dashboard':shopDashboardLoading} error={roleCode==='CENTRAL_ADMIN'?adminLoadError:shopDashboardError} onNavigate={navigateTo}/>}
        {page==='Analytics'&&<Analytics data={data} adminDashboard={adminDashboard} role={role} user={user} shopResourceErrors={shopResourceErrors} loading={roleCode==='CENTRAL_ADMIN'?adminPageLoading==='Analytics':shopResourcesLoading} error={adminLoadError}/>}
        {page==='Reports'&&<Reports data={data} role={role} user={user} dataMode={dataMode} onToast={setToast}/>}
        {page==='Sales'&&roleCode!=='CENTRAL_ADMIN'&&<SalesPOS data={data} shopOptions={[user.shop]} defaultShop={user.shop} user={user} role={role} dataMode={dataMode} onComplete={completeSale} onToast={setToast}/>}
        {['Users','Customers','Categories','Products','Memberships','Discount Rules','Sales'].includes(page)&&<DataPage page={page} data={data} dataMode={dataMode} search={search} setSearch={setSearch} pagination={roleCode==='CENTRAL_ADMIN'?adminPagination[page]:shopPagination[({Customers:'customers',Categories:'categories',Products:'products',Memberships:'memberships','Discount Rules':'rules',Sales:'sales'})[page]]} onPageChange={(next,size)=>roleCode==='CENTRAL_ADMIN'?loadAdminPage(page,next,search,size):loadShopPage(page,next,search,size)} onRemoteSearch={['Products','Sales','Categories','Customers','Memberships','Discount Rules'].includes(page)?value=>roleCode==='CENTRAL_ADMIN'?loadAdminPage(page,1,value):loadShopPage(page,1,value):null} onAdd={()=>setModal({page})} onDelete={roleCode==='CENTRAL_ADMIN'?(_resource,id)=>deleteCentralAdminRecord(page,id):(_resource,id)=>deleteShopRecord(page,id)} onEdit={(row)=>{if(canAccessPage(roleCode,page))setModal({page,record:row})}} forceReadOnly={roleCode==='CASHIER'||roleCode==='SHOP_MANAGER'&&['Categories','Sales','Discount Rules'].includes(page)}/>} 
        {page==='Settings'&&<SettingsPage settings={settings} setSettings={setSettings} role={role} user={user} onUser={setUser} onToast={setToast} data={data} dataMode={dataMode} />}
        {page==='Settings'&&dataMode==='MOCK'&&roleCode==='CENTRAL_ADMIN'&&<DemoDataTools onReset={handleDemoReset}/>}
      </div>
      <footer className="footer"><span>© 2026 Smart Discount Management System</span><ApiConnectionStatus status={apiHealth}/></footer>
    </main>
    {modal&&(roleCode==='CENTRAL_ADMIN'||roleCode==='SHOP_MANAGER')&&<RecordModal page={modal.page} record={modal.record} shops={shopOptions} customers={data.customers} categories={data.categories} products={data.products} sourceProducts={adminResources.sourceProducts||[]} managedRoles={managedUsers.roles} managedShops={managedUsers.shops} onClose={()=>setModal(null)} onSave={record=>(roleCode==='CENTRAL_ADMIN'?saveCentralAdminRecord(modal.page,record,modal.record):saveShopRecord(modal.page,record,modal.record)).catch(e=>setToast(e.message))}/>}
    <Chatbot chat={chat} setChat={setChat} value={chatInput} setValue={setChatInput} user={user} role={role} roleCode={roleCode} />
    {toast&&<div className={`toast ${/error|failed|unable|could not|unavailable|denied|not found|cannot/i.test(toast)?'error':'success'}`} role={/error|failed|unable|could not|unavailable|denied|not found|cannot/i.test(toast)?'alert':'status'}>{/error|failed|unable|could not|unavailable|denied|not found|cannot/i.test(toast)?<AlertCircle size={17}/>:<CheckCircle2 size={17}/>}<span>{toast}</span></div>}
  </div>
}


function ShopManagementPage({onToast,onReferencesChanged}) {
  const [rows,setRows]=useState([]),[summary,setSummary]=useState({total:0,active:0,inactive:0})
  const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(10),[total,setTotal]=useState(0)
  const [search,setSearch]=useState(''),[status,setStatus]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState(''),[refreshKey,setRefreshKey]=useState(0)
  const [editor,setEditor]=useState(null),[saving,setSaving]=useState(false)

  useEffect(()=>{
    let cancelled=false
    const timer=setTimeout(async()=>{
      setLoading(true);setError('')
      try{
        const result=await getAdminShops({page,pageSize,search,status})
        if(cancelled)return
        setRows(result.rows||[]);setSummary(result.summary||{total:result.total||0,active:0,inactive:0});setTotal(Number(result.total||0))
      }catch(e){if(!cancelled){setError(e.message||'Shop records could not be loaded from Oracle.');setRows([])}}
      finally{if(!cancelled)setLoading(false)}
    },search?250:0)
    return()=>{cancelled=true;clearTimeout(timer)}
  },[page,pageSize,search,status,refreshKey])

  function changeSearch(value){setSearch(value);setPage(1)}
  function changeStatus(value){setStatus(value);setPage(1)}
  async function saveShop(value){
    if(editor?.shop&&!Object.keys(value).length){setEditor(null);onToast('No shop fields were changed.');return}
    setSaving(true)
    try{
      const result=editor?.shop?await updateAdminShop(editor.shop.SHOP_ID,value):await createAdminShop(value)
      setEditor(null);onToast(result.message||'Shop saved in Oracle.')
      setRefreshKey(x=>x+1)
      try{await onReferencesChanged?.()}catch{}
    }catch(e){onToast(e.message||'The shop could not be saved.');throw e}
    finally{setSaving(false)}
  }
  async function editShop(id){
    try{const result=await getAdminShop(id);setEditor({shop:result.shop})}
    catch(e){onToast(e.message||'Shop details could not be loaded from Oracle.')}
  }
  async function changeShopStatus(shop){
    const next=shop.STATUS==='ACTIVE'?'INACTIVE':'ACTIVE'
    const action=next==='INACTIVE'?'deactivate':'reactivate'
    if(!window.confirm(`${action[0].toUpperCase()+action.slice(1)} ${shop.SHOP_NAME}? Historical records and user assignments will be preserved.`))return
    try{const result=await setAdminShopStatus(shop.SHOP_ID,next);onToast(result.message);setRefreshKey(x=>x+1);try{await onReferencesChanged?.()}catch{}}
    catch(e){onToast(e.message||`Shop could not be ${action}d.`)}
  }
  async function deleteShop(shop){
    if(!window.confirm(`Permanently delete ${shop.SHOP_NAME}? This is allowed only when no users, sales, products, memberships, stock movements, rule sets, or notifications reference it. This cannot be undone.`))return
    try{const result=await permanentlyDeleteAdminShop(shop.SHOP_ID);onToast(result.message);if(rows.length===1&&page>1)setPage(x=>Math.max(1,x-1));setRefreshKey(x=>x+1);try{await onReferencesChanged?.()}catch{}}
    catch(e){onToast(e.message||'Shop could not be permanently deleted.')}
  }

  const cards=[['Total shops',summary.total,Store,'blue'],['Active shops',summary.active,CheckCircle2,'green'],['Inactive shops',summary.inactive,AlertCircle,'orange']]
  return <div className="shop-management">
    <div className="shop-management-head"><div><span className="eyebrow">ORACLE SHOP DIRECTORY</span><h2>Shop Management</h2><p>Manage the authoritative SDMS shop directory. Existing sales and user assignments stay linked to their shop.</p></div><button className="primary-btn" onClick={()=>setEditor({shop:null})}><Plus size={17}/> Add New Shop</button></div>
    <div className="stat-grid shop-summary">{cards.map(([label,value,Icon,tone])=><div className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="stat-label">{label}</div><div className="stat-value">{fmt(value)}</div><div className="stat-change">Live count from SDMS_SHOPS</div></div>)}</div>
    <section className="panel table-panel shop-directory-panel">
      <div className="table-toolbar"><div className="searchbox"><Search size={16}/><input value={search} onChange={e=>changeSearch(e.target.value)} placeholder="Search name, code, address or phone…" aria-label="Search shops"/></div><div className="toolbar-right"><select className="table-filter-select" value={status} onChange={e=>changeStatus(e.target.value)} aria-label="Filter by shop status"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select><button className="outline-btn" onClick={()=>{changeSearch('');changeStatus('');setPage(1);setRefreshKey(x=>x+1)}}><Filter size={15}/> Clear filters</button><button className="outline-btn" onClick={()=>setRefreshKey(x=>x+1)} disabled={loading}><RefreshCw size={15}/> Refresh</button></div></div>
      {error&&<div className="notice" role="alert"><AlertCircle size={17}/><div><b>Oracle shops unavailable</b><span>{error}</span></div></div>}
      <div className="table-scroll"><table><thead><tr><th>Shop code</th><th>Shop name</th><th>Address</th><th>Phone</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{!loading&&rows.map(shop=><tr key={shop.SHOP_ID}><td><b>{shop.SHOP_CODE}</b></td><td>{shop.SHOP_NAME}</td><td>{shop.ADDRESS||'-'}</td><td>{shop.PHONE||'-'}</td><td><Status value={shop.STATUS==='ACTIVE'?'Active':'Inactive'}/></td><td>{shop.CREATED_AT?new Date(shop.CREATED_AT).toLocaleDateString('en-GB'):'-'}</td><td><div className="shop-row-actions"><button className="outline-btn" onClick={()=>editShop(shop.SHOP_ID)} title={`Edit ${shop.SHOP_NAME}`}><Pencil size={14}/> Edit</button><button className="outline-btn" onClick={()=>changeShopStatus(shop)} title={shop.STATUS==='ACTIVE'?'Deactivate shop':'Reactivate shop'}><Power size={14}/>{shop.STATUS==='ACTIVE'?'Deactivate':'Reactivate'}</button>{shop.STATUS==='INACTIVE'&&<button className="shop-delete-btn" onClick={()=>deleteShop(shop)} title={`Permanently delete ${shop.SHOP_NAME}`}><Trash2 size={14}/></button>}</div></td></tr>)}</tbody></table>
        {loading&&<div className="empty shop-loading"><span className="shop-spinner"/>Loading shops from Oracle…</div>}
        {!loading&&!error&&!rows.length&&<div className="empty"><Store size={24}/><b>{search||status?'No matching shops':'No shops found'}</b><span>{search||status?'Change or clear the filters to see more shops.':'Create a shop to start assigning authorized users.'}</span></div>}
      </div>
      <div className="table-foot">Showing {total?((page-1)*pageSize+1):0}-{Math.min(page*pageSize,total)} of {total} shops <span>Authoritative Oracle directory · SDMS_SHOPS</span></div>
      <div className="table-toolbar pagination-controls"><label>Rows per page <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label><button className="outline-btn" disabled={page<=1||loading} onClick={()=>setPage(x=>x-1)}>Previous</button><span>Page {page} of {Math.max(1,Math.ceil(total/pageSize))}</span><button className="outline-btn" disabled={page>=Math.ceil(total/pageSize)||loading} onClick={()=>setPage(x=>x+1)}>Next</button></div>
    </section>
    {editor&&<ShopEditorModal shop={editor.shop} saving={saving} onClose={()=>!saving&&setEditor(null)} onSave={saveShop}/>}
  </div>
}

function ShopEditorModal({shop,saving,onClose,onSave}){
  const [form,setForm]=useState(()=>({shopCode:shop?.SHOP_CODE||'',shopName:shop?.SHOP_NAME||'',address:shop?.ADDRESS||'',phone:shop?.PHONE||'',status:shop?.STATUS||'ACTIVE'}))
  const [error,setError]=useState('')
  const set=(key,value)=>setForm(current=>({...current,[key]:value}))
  async function submit(event){event.preventDefault();setError('');const values=shop?Object.fromEntries(Object.entries(form).filter(([key,value])=>value!==({shopCode:shop.SHOP_CODE,shopName:shop.SHOP_NAME,address:shop.ADDRESS||'',phone:shop.PHONE||'',status:shop.STATUS})[key])):form;try{await onSave(values)}catch(e){setError(e.message||'Check the shop details and try again.')}}
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)onClose()}}><form className="modal shop-editor" onSubmit={submit}><div className="modal-head"><div><div className="eyebrow">{shop?'EDIT ORACLE SHOP':'NEW ORACLE SHOP'}</div><h2>{shop?'Edit shop':'Add New Shop'}</h2><p>Required fields are marked with an asterisk. Shop ID and creation date are generated by Oracle.</p></div><button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Close"><X/></button></div><div className="modal-body"><div className="form-grid"><label>Shop code *<input required maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" value={form.shopCode} onChange={e=>set('shopCode',e.target.value.toUpperCase())} placeholder="For example, KIGALI-01" autoComplete="off"/><small>Letters, numbers, hyphens and underscores; maximum 30 characters.</small></label><label>Shop name *<input required maxLength={150} value={form.shopName} onChange={e=>set('shopName',e.target.value)} autoComplete="organization"/></label><label>Address<input maxLength={300} value={form.address} onChange={e=>set('address',e.target.value)} autoComplete="street-address"/></label><label>Phone<input type="tel" maxLength={30} pattern="[+0-9(). -]{7,30}" value={form.phone} onChange={e=>set('phone',e.target.value)} placeholder="Optional international number" autoComplete="tel"/><small>Enter at least seven digits if provided.</small></label><label>Shop status<select value={form.status} onChange={e=>set('status',e.target.value)}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label></div>{error&&<div className="notice shop-form-error" role="alert"><AlertCircle size={17}/><div><b>Shop was not saved</b><span>{error}</span></div></div>}</div><div className="modal-actions"><button type="button" className="outline-btn" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?<><span className="shop-spinner light"/>Saving…</>:<><CheckCircle2 size={16}/>{shop?'Save changes':'Create shop'}</>}</button></div></form></div>
}

function ApiConnectionStatus({status}) {
  const label = status === 'connected' ? 'API and Oracle connected' : status === 'checking' ? 'Checking server…' : 'Server unavailable'
  return <div className={`api-connection-status ${status}`} role="status" aria-live="polite" title={label}><i aria-hidden="true"/>{label}</div>
}
function Login({ onLogin, apiHealth }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submitLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const form = new FormData(e.currentTarget);
    const username = String(form.get('username') || '').trim();
    const password = String(form.get('password') || '');
    const selectedRoleCode = String(form.get('roleCode') || '');

    try {
      await onLogin(username, password, selectedRoleCode);
    } catch (err) {
      setError(err.message || 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-art">
        <img
          className="login-logo"
          src={sdmsLogo}
          alt="SDMS - Smart Discount Management System"
        />

        <div className="login-copy">
          <div className="eyebrow light">SDMS · OFFICIAL BRAND</div>
          <h1>
            Smarter retail.<br />
            <em>Stronger relationships.</em>
          </h1>
          <p>
            One connected workspace for shops, customers, memberships
            and intelligent discount management.
          </p>

          <div className="login-points">
            <span><ShieldCheck /> Controlled access</span>
            <span><ChartNoAxesCombined /> Business insights</span>
            <span><Sparkles /> Smarter discounts</span>
          </div>
        </div>

        <div className="login-foot">SHOP SMART. SAVE MORE.</div>
      </div>

      <div className="login-panel">
        <form className="login-form" onSubmit={submitLogin}>
          <ApiConnectionStatus status={apiHealth}/>
          <img
            className="login-form-logo"
            src={sdmsLogo}
            alt="SDMS"
          />

          <div className="eyebrow">WELCOME BACK</div>
          <h2>Sign in to your account</h2>

          <p className="muted">
            Enter your registered credentials to access your workspace.
          </p>

          <label>
            Role
            <select name="roleCode" required defaultValue="">
              <option value="" disabled>Select your registered role</option>
              <option value="CENTRAL_ADMIN">CENTRAL_ADMIN - Central Admin</option>
              <option value="SHOP_MANAGER">SHOP_MANAGER - Shop Manager</option>
              <option value="CASHIER">CASHIER - Cashier</option>
            </select>
          </label>

          <label>
            Username
            <input
              name="username"
              placeholder="Enter your username"
              autoComplete="username"
              required
              autoFocus
            />
          </label>

          <label>
            Password
            <input
              name="password"
              type="password"
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </label>

          {error && (
            <div className="notice" role="alert" aria-live="polite">
              <AlertCircle size={17} />
              <div>
                <b>Sign-in failed</b>
                <span>{error}</span>
              </div>
            </div>
          )}

          <button
            type="submit"
            className="primary-btn login-btn"
            disabled={loading}
            aria-busy={loading}
          >
            {loading ? 'Signing in...' : 'Sign in'}
            {!loading && <ArrowUpRight size={17} />}
          </button>

          <div className="demo-note">
            <ShieldCheck size={15} />
            Secure authentication powered by Oracle Database.
          </div>

          <small className="login-copyright">
            © 2026 SDMS | Smart Discount Management System
          </small>
        </form>
      </div>
    </div>
  );
}


function Dashboard({stats,data,role,adminDashboard,shopDashboard,loading,error,onNavigate}){
 const isAdmin=role==='Central ADMIN'
 const salesTableMissing=!isAdmin&&shopDashboard?.operationalSchemaInstalled?.APP_SALES===false
 const sales=isAdmin?(adminDashboard?.operational?.weeklySales||[]).map(x=>({day:x.PERIOD,value:Number(x.REVENUE)})):(shopDashboard?.weeklySales||[]).map(x=>({day:x.DAY,value:Number(x.REVENUE)}))
 const recentSales=isAdmin?(adminDashboard?.operational?.recentSales||[]).map(s=>({id:s.SALE_ID,date:String(s.SALE_DATE).slice(0,10),customer:s.CUSTOMER_NAME||'Walk-in customer',shop:s.SHOP_NAME,total:s.TOTAL_AMOUNT,status:'COMPLETED'})):data.sales
 if(loading||(!adminDashboard&&!shopDashboard&&!error))return <div className="panel empty" role="status">Loading dashboard data from Oracle?</div>
 if(error&&!adminDashboard&&!shopDashboard)return <div className="notice" role="alert"><AlertCircle size={17}/><div><b>Dashboard data unavailable</b><span>{error}</span></div></div>
 return <div className="stack">
  <div className="welcome-strip"><div className="dashboard-welcome-logo"><img src={sdmsLogo} alt="SDMS ? Shop Smart. Save More."/><span>Shop Smart. Save More.</span></div><div className="dashboard-welcome-copy"><b>Good day, welcome to SDMS</b><p>Your business overview is ready. Review key activity and recent transactions.</p></div><div className="welcome-icon"><ChartNoAxesCombined size={28}/></div></div>
  {error&&<div className="notice" role="alert"><AlertCircle size={17}/><div><b>Some dashboard values are unavailable</b><span>{error}</span></div></div>}
  <div className="stat-grid">{stats.map(s=><div className="stat-card" key={s.label}><div className={'stat-icon '+s.tone}><s.icon size={19}/></div><div className="stat-label">{s.label}</div><div className="stat-value">{s.value}</div><div className="stat-change">{s.change}</div></div>)}</div>
  <CustomerDashboardPanel customers={data.customers} onNavigate={onNavigate}/>
  <div className="dashboard-grid"><section className="panel chart-panel"><div className="panel-head"><div><h3>Operational sales performance</h3><p>Completed Oracle sales grouped by transaction date.</p></div><button className="subtle-btn" onClick={()=>onNavigate('Analytics')}>View analytics <ArrowUpRight size={14}/></button></div><div className="chart-wrap">{sales.length?<ResponsiveContainer width="100%" height="100%"><AreaChart data={sales}><defs><linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#D9A321" stopOpacity={.24}/><stop offset="100%" stopColor="#D9A321" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e9edf4"/><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{fill:'#8a94a6',fontSize:12}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#8a94a6',fontSize:11}} tickFormatter={v=>String(v/1000)+'k'}/><Tooltip formatter={v=>money(v)}/><Area type="monotone" dataKey="value" stroke="#102B50" strokeWidth={2.5} fill="url(#salesFill)"/></AreaChart></ResponsiveContainer>:<div className="empty">{salesTableMissing?'Operational sales analytics unavailable because APP_SALES is not installed.':'No completed operational sales are recorded in this scope.'}</div>}</div></section><section className="panel"><div className="panel-head"><div><h3>Quick actions</h3><p>{isAdmin?'Oracle business areas':'Common tasks'}</p></div></div><div className="quick-grid">{[['View customers',UserRound,'Customers'],['Review transactions',ShoppingCart,'Sales'],['Browse products',Package,'Products'],['View reports',ChartNoAxesCombined,'Reports']].map(([label,Icon,target])=><button className="quick-action" key={label} onClick={()=>onNavigate(target)}><span><Icon size={18}/></span><b>{label}</b><ArrowUpRight size={14}/></button>)}</div></section></div>
  <section className="panel"><div className="panel-head"><div><h3>Recent operational sales</h3><p>Latest completed transactions in your authorized scope.</p></div><button className="subtle-btn" onClick={()=>onNavigate('Sales')}>View all <ArrowUpRight size={14}/></button></div>{recentSales.length?<SalesTable rows={recentSales.slice(0,4)}/>:<div className="empty">{salesTableMissing?'Operational sales are unavailable because APP_SALES is not installed.':'No operational sales are recorded in this scope.'}</div>}</section>
 </div>
}

function CashierDashboard({stats,sales,customers,shopDashboard,loading,error,onNavigate}){
 if(loading&&!shopDashboard)return <div className="panel empty" role="status">Loading your Oracle sales workspace…</div>
 if(error&&!shopDashboard)return <div className="notice" role="alert"><AlertCircle size={17}/><div><b>Cashier dashboard unavailable</b><span>{error}</span></div></div>
 const recentSales=(sales||[]).slice(0,5)
 return <div className="stack">
  <div className="welcome-strip"><div className="dashboard-welcome-logo"><img src={sdmsLogo} alt="SDMS - Shop Smart. Save More."/><span>Shop Smart. Save More.</span></div><div className="dashboard-welcome-copy"><b>Cashier workspace</b><p>Your sales and POS tools for {shopDashboard?.scope?.shopName||'your assigned shop'}.</p></div><div className="welcome-icon"><ShoppingCart size={26}/></div></div>
  {error&&<div className="notice" role="alert"><AlertCircle size={17}/><div><b>Some cashier data is unavailable</b><span>{error}</span></div></div>}
  <div className="stat-grid">{stats.map(s=><div className="stat-card" key={s.label}><div className={`stat-icon ${s.tone}`}><s.icon size={19}/></div><div className="stat-label">{s.label}</div><div className="stat-value">{s.value}</div><div className="stat-change">{s.change}</div></div>)}</div>
  <CustomerDashboardPanel customers={customers} onNavigate={onNavigate}/>
  <section className="panel"><div className="panel-head"><div><h3>Point of sale</h3><p>Record a sale using the active catalogue for your assigned shop.</p></div><button className="primary-btn" onClick={()=>onNavigate('Sales')}><ShoppingCart size={16}/> Open POS</button></div><div className="notice"><ShieldCheck size={17}/><div><b>Cashier access</b><span>Your transaction list and dashboard totals are restricted to sales recorded by your account.</span></div></div><button className="outline-btn" onClick={()=>onNavigate('Customers')}><UserRound size={16}/> View my customers</button></section>
  <section className="panel"><div className="panel-head"><div><h3>My recent sales</h3><p>Oracle transactions recorded by your cashier account.</p></div><button className="subtle-btn" onClick={()=>onNavigate('Sales')}>View POS and sales <ArrowUpRight size={14}/></button></div>{recentSales.length?<SalesTable rows={recentSales}/>:<div className="empty">No sales have been recorded by your account.</div>}</section>
 </div>
}

function CustomerDashboardPanel({customers=[],onNavigate}){
 const rows=customers.slice(0,5)
 return <section className="panel"><div className="panel-head"><div><h3>Customers</h3><p>Customer records available to your account.</p></div><button className="subtle-btn" onClick={()=>onNavigate('Customers')}>View all customers <ArrowUpRight size={14}/></button></div>{rows.length?<div className="table-scroll"><table><thead><tr><th>Customer</th><th>Country</th><th>Status</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.name}</td><td>{row.country||'—'}</td><td><Status value={row.status}/></td></tr>)}</tbody></table></div>:<div className="empty">No customers are available in your scope.</div>}</section>
}

function Analytics({data,adminDashboard,role,user,shopResourceErrors={},loading=false,error=''}){
 const dateValue=daysAgo=>{const d=new Date();d.setDate(d.getDate()-daysAgo);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
 const [filters,setFilters]=useState(()=>({startDate:dateValue(29),endDate:dateValue(0),grain:'day',shopId:'All shops'}))
 const [result,setResult]=useState(null),[busy,setBusy]=useState(false),[requestError,setRequestError]=useState('')
 const admin=role==='Central ADMIN'
 async function load(){setBusy(true);setRequestError('');try{setResult(await getAnalytics({...filters,shopId:admin?filters.shopId:'assigned'}))}catch(e){setResult(null);setRequestError(e.message||'Unable to load Oracle analytics.')}finally{setBusy(false)}}
 useEffect(()=>{load()},[])
 const colors=['#102B50','#D9A321','#31A36A','#7B61A8','#E27743']
 const cards=[
  ['Completed sales',result?.sales?fmt(result.sales.TRANSACTIONS):'Unavailable','Oracle operational records'],
  ['Sales revenue',result?.sales?money(result.sales.REVENUE):'Unavailable','Completed operational sales'],
  ['Discounts granted',result?.sales?money(result.sales.DISCOUNTS):'Unavailable','Completed operational sales'],
  ['Average sale value',result?.sales?money(result.sales.AVERAGE):'Unavailable','Completed operational receipts'],
  ['Memberships',result?.memberships?fmt(result.memberships.TOTAL):'Unavailable',result?.memberships?`${fmt(result.memberships.ACTIVE)} active · ${fmt(result.memberships.EXPIRED)} expired`:'Membership table not installed'],
  ['Operational products',result?.catalog?fmt(result.catalog.TOTAL):'Unavailable',result?.catalog?`${fmt(result.catalog.ACTIVE)} active · ${fmt(result.catalog.INACTIVE)} inactive`:'Product catalogue not installed'],
  ['Registered customers',result?.customers?fmt(result.customers.TOTAL):'Unavailable',result?.customers?`${fmt(result.customers.ACTIVE)} active · ${fmt(result.customers.INACTIVE)} inactive`:'No system-wide customer registration scope for this selection']
 ]
 return <div className="stack">
  <section className="panel report-filters"><div className="panel-head"><div><h3>Operational analytics filters</h3><p>All operational measures come from authorized Oracle records.</p></div></div><div className="report-filter-grid"><label>Start date<input type="date" value={filters.startDate} onChange={e=>setFilters(f=>({...f,startDate:e.target.value}))}/></label><label>End date<input type="date" value={filters.endDate} onChange={e=>setFilters(f=>({...f,endDate:e.target.value}))}/></label><label>Interval<select value={filters.grain} onChange={e=>setFilters(f=>({...f,grain:e.target.value}))}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></label>{admin&&<label>Shop<select value={filters.shopId} onChange={e=>setFilters(f=>({...f,shopId:e.target.value}))}><option value="All shops">All shops</option>{data.shops.map(shop=><option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>}</div><button className="primary-btn" type="button" onClick={load} disabled={busy||!filters.startDate||!filters.endDate}><Filter size={15}/> Apply filters</button>{busy&&<p role="status">Loading Oracle analytics…</p>}{requestError&&<div className="notice" role="alert"><AlertCircle size={16}/><span>{requestError}</span></div>}</section>
  {result&&<><div className="stat-grid">{cards.map(([label,value,detail])=><div className="stat-card" key={label}><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-change">{detail}</div></div>)}</div>
   <div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><h3>{filters.grain[0].toUpperCase()+filters.grain.slice(1)} operational sales</h3><p>{result.period.start} to {result.period.end} · Oracle completed sales</p></div></div>{result.salesTrend.length?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={result.salesTrend}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="PERIOD"/><YAxis/><Tooltip formatter={value=>money(value)}/><Area type="monotone" dataKey="REVENUE" stroke="#102B50" fill="#D9A32155"/></AreaChart></ResponsiveContainer></div>:<div className="empty">{result.installed.APP_SALES?'No completed sales in this period.':'Operational sales are unavailable because APP_SALES is not installed.'}</div>}</section>
    <section className="panel"><div className="panel-head"><div><h3>Membership registrations</h3><p>Oracle membership start dates in the selected period</p></div></div>{result.membershipGrowth.length?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={result.membershipGrowth}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="MONTH"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="TOTAL" fill="#31A36A"/></BarChart></ResponsiveContainer></div>:<div className="empty">{result.installed.APP_MEMBERSHIPS?'No memberships began in this period.':'Membership analytics are unavailable because APP_MEMBERSHIPS is not installed.'}</div>}</section></div>
   <div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><h3>Discounts by membership tier</h3><p>Saved discount amounts grouped by recorded membership duration</p></div></div>{result.discountTiers.length?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={result.discountTiers}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="TIER"/><YAxis/><Tooltip formatter={value=>money(value)}/><Bar dataKey="DISCOUNTS" fill="#D9A321"/></BarChart></ResponsiveContainer></div>:<div className="empty">{result.installed.APP_SALES?'No membership discounts were recorded in this period.':'Discount analytics are unavailable until operational sales are installed.'}</div>}</section>
    <section className="panel"><div className="panel-head"><div><h3>Best-selling products</h3><p>Completed sale details in the selected period</p></div></div>{result.productPerformance.length?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={result.productPerformance}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="PRODUCT_NAME"/><YAxis/><Tooltip formatter={value=>money(value)}/><Bar dataKey="REVENUE" fill="#5575e8"/></BarChart></ResponsiveContainer></div>:<div className="empty">{result.installed.SDMS_SALE_DETAILS?'No product sales were recorded in this period.':'Product performance is unavailable until sale details are installed.'}</div>}</section></div>
   <section className="panel"><div className="panel-head"><div><h3>Customer registrations</h3><p>Registration dates from authorized Oracle customer records</p></div></div>{result.customerRegistrations.length?<div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={result.customerRegistrations}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="PERIOD"/><YAxis allowDecimals={false}/><Tooltip/><Area dataKey="TOTAL" stroke="#7B61A8" fill="#7B61A855"/></AreaChart></ResponsiveContainer></div>:<div className="empty">{result.installed.APP_CUSTOMERS?'No matching customer registrations are available in this scope and period.':'Customer registration analytics are unavailable.'}</div>}</section>
   {admin&&!filters.shopId||admin&&filters.shopId==='All shops'?<section className="panel"><div className="panel-head"><div><h3>Shop performance</h3><p>Operational completed sales in the selected period</p></div></div>{result.shops.length?<div className="table-scroll"><table><thead><tr><th>Shop</th><th>Transactions</th><th>Revenue</th><th>Discounts</th></tr></thead><tbody>{result.shops.map(row=><tr key={row.SHOP_NAME}><td>{row.SHOP_NAME}</td><td>{fmt(row.TRANSACTIONS)}</td><td>{money(row.REVENUE)}</td><td>{money(row.DISCOUNTS)}</td></tr>)}</tbody></table></div>:<div className="empty">{result.installed.APP_SALES?'No shop performance rows are available.':'Operational shop analytics are unavailable.'}</div>}</section>:null}
  </>}
 </div>
}
const pageMap={'Shops':'shops','Users':'users','Customers':'customers','Categories':'categories','Products':'products','Memberships':'memberships','Discount Rules':'rules','Sales':'sales'}
const columns={
 Shops:[['name','Shop name'],['code','Code'],['location','Location'],['phone','Phone'],['status','Status']],
 Users:[['name','Full name'],['username','Username'],['role','Role'],['shop','Assigned shop'],['status','Status']],
 Customers:[['name','Customer name'],['country','Country'],['city','City'],['phone','Phone'],['email','Email'],['shop','Shop'],['status','Status']],
 Categories:[['name','Category'],['description','Description'],['status','Status']],
 Products:[['name','Product'],['sku','SKU'],['barcode','Barcode'],['category','Category'],['price','Unit price'],['stock','Stock'],['shop','Shop'],['status','Status']],
 Memberships:[['customer','Customer'],['shop','Shop'],['start','Start date'],['end','End date'],['duration','Completed months'],['discountPreview','Discount eligibility'],['status','Status']],
 'Discount Rules':[['min','Min months'],['max','Max months'],['rate','Discount %'],['shop','Shop scope'],['effectiveFrom','Effective from'],['effectiveTo','Effective to'],['excludedProducts','Excluded products'],['status','Status']],
 Sales:[['receiptNumber','Receipt'],['date','Sale date'],['customer','Customer'],['cashier','Cashier'],['shop','Shop'],['subtotal','Subtotal'],['discount','Discount'],['total','Total'],['paymentMethod','Payment method'],['status','Status']],
}
function DataPage({page,data,dataMode,search,setSearch,pagination,onPageChange,onRemoteSearch,onAdd,onDelete,onEdit,forceReadOnly=false}){
 const [membershipFilter,setMembershipFilter]=useState('All statuses')
 const sourceRows=data[pageMap[page]]||[]
 const rows=page==='Memberships'?sourceRows.map(row=>{const customer=data.customers.find(c=>String(c.id)===String(row.customerId)||c.name===row.customer);const info=getMembershipInfo(customer||{id:`missing-${row.id}`,name:row.customer},[row],row.shop);const discount=calculateSaleDiscount({customer:customer||{id:`missing-${row.id}`,name:row.customer},memberships:[row],rules:data.rules,shop:row.shop,cart:[]});return {...row,duration:info.duration==null?'-':`${info.duration} months`,discountPreview:info.status!=='Active'?'Not eligible':discount.policy?`${discount.discountRate}% policy`:'Policy needs review',status:info.status}}):sourceRows
 const filtered=rows.filter(r=>Object.values(r).join(' ').toLowerCase().includes(search.toLowerCase())).filter(r=>page!=='Memberships'||membershipFilter==='All statuses'||r.status===membershipFilter)
 const readOnly=forceReadOnly||page==='Shops'||page==='Categories'&&sourceRows.some(row=>row.readOnly)||page==='Users'&&dataMode==='MOCK'||page==='Sales'||page==='Products'&&sourceRows.some(row=>row.readOnly)
 const displayColumns=page==='Products'&&!sourceRows.some(row=>row.readOnly)?[['name','Product name'],['sku','SKU'],['department','Department'],['category','Commodity'],['brand','Brand'],['price','Unit price'],['stock','Stock'],['status','Status']]:page==='Products'?[['id','Product ID'],['name','Product name'],['department','Department'],['category','Category'],['brand','Brand'],['price','Unit price'],['stock','Stock'],['status','Status']]:page==='Discount Rules'?[['ruleType','Type'],['min','Min months'],['max','Max months'],['rate','Discount %'],['shop','Scope'],['effectiveFrom','Effective from'],['effectiveTo','Effective to'],['status','Status']]:columns[page]
 return <section className="panel table-panel"><div className="table-toolbar"><div className="searchbox"><Search size={16}/><input value={search} onChange={e=>{setSearch(e.target.value);onRemoteSearch?.(e.target.value)}} placeholder={`Search ${page.toLowerCase()}...`}/></div><div className="toolbar-right">{page==='Memberships'&&<select className="table-filter-select" value={membershipFilter} onChange={e=>setMembershipFilter(e.target.value)} aria-label="Filter memberships by status"><option>All statuses</option><option>Active</option><option>Expired</option><option>Inactive</option></select>}<button className="outline-btn" onClick={()=>{setSearch('');setMembershipFilter('All statuses');onRemoteSearch?.('')}}><Filter size={15}/> Clear filter</button><button className="outline-btn" onClick={()=>window.print()}><Download size={15}/> Export / Print</button></div></div><div className="table-scroll"><table><thead><tr>{displayColumns.map(([key,label])=><th key={key}>{label}</th>)}{!readOnly&&<th>Actions</th>}</tr></thead><tbody>{filtered.map((row,index)=><tr key={row.id??row.receiptNumber??row.membershipNumber??`${page}-${index}`}>{displayColumns.map(([key])=><td key={key}>{['price','subtotal','discount','total'].includes(key)?(row[key]==null?'Not recorded':money(row[key])):key==='rate'?`${row[key]}%`:key==='email'?contactDisplay(row[key]):key==='phone'?contactDisplay(row[key],row):key==='status'?<Status value={row[key]}/>:key==='max'&&row[key]>=999?'36+':key==='excludedProducts'?(row.excludedProducts||[]).map(id=>data.products.find(p=>String(p.id)===String(id))?.name||id).join(', ')||'All products':row[key]??'?'}</td>)}{!readOnly&&<td><div className="row-actions"><button title="Edit" onClick={()=>onEdit(sourceRows.find(source=>source.id===row.id)||row)}><Pencil size={15}/></button><button title="Deactivate" onClick={()=>onDelete(pageMap[page],row.id)}><Trash2 size={15}/></button></div></td>}</tr>)}</tbody></table>{!filtered.length&&<div className="empty">{['Categories','Sales'].includes(page)||page==='Products'&&sourceRows.some(x=>x.readOnly)?'No matching Oracle records.':`No ${page.toLowerCase()} records found.`}</div>}</div><div className="table-foot">Showing {pagination?Math.max(0,(pagination.page-1)*pagination.pageSize+1):0}-{pagination?Math.min(pagination.page*pagination.pageSize,pagination.total):filtered.length} of {pagination?.total??rows.length} records <span>{page==='Categories'?'Read-only Oracle product classifications':page==='Products'&&sourceRows.some(x=>x.readOnly)?'Read-only imported product data':page==='Sales'?'Oracle operational sales':'Oracle records'}</span></div>{pagination&&<div className="table-toolbar pagination-controls"><label>Rows per page <select value={pagination.pageSize} onChange={e=>onPageChange?.(1,Number(e.target.value))}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select></label><button className="outline-btn" disabled={pagination.page<=1} onClick={()=>onPageChange?.(pagination.page-1,pagination.pageSize)}>Previous</button><span>Page {pagination.page} of {Math.max(1,Math.ceil(pagination.total/pagination.pageSize))}</span><button className="outline-btn" disabled={pagination.page>=Math.ceil(pagination.total/pagination.pageSize)} onClick={()=>onPageChange?.(pagination.page+1,pagination.pageSize)}>Next</button></div>}</section>
}
function Status({value}){return <span className={`status ${String(value).toLowerCase()}`}>{value}</span>}
function SalesTable({rows}){return <div className="table-scroll"><table><thead><tr><th>Sale ID</th><th>Date</th><th>Customer</th><th>Shop</th><th>Total</th><th>Status</th></tr></thead><tbody>{rows.map(s=><tr key={s.id}><td>#{s.id}</td><td>{s.date}</td><td>{s.customer||'-'}</td><td>{s.shop}</td><td>{money(s.total)}</td><td><Status value={s.status}/></td></tr>)}</tbody></table></div>}
function RecordModal({page,record,shops,customers,categories,products,sourceProducts=[],managedRoles=[],managedShops=[],onClose,onSave}){
 const [form,setForm]=useState(()=>record ? {...record,phone:isUnassignedPhone(record.phone)?'':record.phone} : (page==='Customers'?{country:'Rwanda'}:{}))
 const [lineItems,setLineItems]=useState(record?.lineItems||[])
 const [selectedProduct,setSelectedProduct]=useState(String(products[0]?.id??''))
 const [quantity,setQuantity]=useState(1)
 const set=(k,v)=>setForm(f=>({...f,[k]:v}))
 const addSaleItem=()=>{
   const product=products.find(p=>String(p.id)===String(selectedProduct))
   if(!product || quantity<1)return
   const next=[...lineItems,{productId:product.id,product:product.name,quantity:Number(quantity),unitPrice:Number(product.price),lineTotal:Number(product.price)*Number(quantity)}]
   setLineItems(next)
   const subtotal=next.reduce((sum,item)=>sum+item.lineTotal,0)
   const discount=Number(form.discount||0)
   setForm(f=>({...f,subtotal, total:Math.max(0,subtotal-discount)}))
 }
 const removeSaleItem=(index)=>{
   const next=lineItems.filter((_,i)=>i!==index)
   setLineItems(next)
   const subtotal=next.reduce((sum,item)=>sum+item.lineTotal,0)
   setForm(f=>({...f,subtotal,total:Math.max(0,subtotal-Number(f.discount||0))}))
 }
 const field=(name,label,type='text',opts=null,required=true)=> <label key={name}>{label}{opts?<select required={required} value={form[name] ?? (typeof opts[0]==='string'?opts[0]:opts[0]?.value) ?? ''} onChange={e=>set(name,e.target.value)}>{opts.map(o=>{const value=typeof o==='string'?o:o.value;return <option key={value} value={value}>{typeof o==='string'?o:o.label}</option>})}</select>:<input required={required} type={type} value={form[name] ?? ''} onChange={e=>set(name,type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value)} />}</label>
 let fields=[]
 if(page==='Shops')fields=[field('name','Shop name'),field('code','Shop code'),field('location','Location'),field('phone','Contact phone'),field('status','Status','text',['Active','Inactive'])]
 if(page==='Users'){
   const roleChoices=[['CENTRAL_ADMIN','Central Admin'],['SHOP_MANAGER','Shop Manager'],['CASHIER','Cashier']]
   const selectedRole=form.roleCode||record?.roleCode||'CENTRAL_ADMIN'
   const setRole=code=>{const role=managedRoles.find(r=>r.ROLE_CODE===code);setForm(f=>({...f,roleCode:code,role:role?.ROLE_NAME||roleChoices.find(x=>x[0]===code)?.[1],shopId:code==='CENTRAL_ADMIN'?'':f.shopId||String(managedShops[0]?.SHOP_ID||'')}))}
   fields=[field('name','Full name'),field('username','Username'),<label key="roleCode">Role<select required value={selectedRole} onChange={e=>setRole(e.target.value)}>{roleChoices.map(([code,label])=><option key={code} value={code}>{code} - {label}</option>)}</select></label>,selectedRole!=='CENTRAL_ADMIN'&&<label key="shopId">Assigned active shop<select required value={form.shopId ?? record?.shopId ?? ''} onChange={e=>set('shopId',e.target.value)}><option value="">Select an active shop</option>{record?.shopId&&!managedShops.some(s=>String(s.SHOP_ID)===String(record.shopId))&&<option value={record.shopId} disabled>{record.shop} (inactive assignment retained)</option>}{managedShops.map(s=><option key={s.SHOP_ID} value={s.SHOP_ID}>{s.SHOP_NAME}</option>)}</select></label>,field('email','Email (optional)','email',null,false),<label key="password">{record?'New password (optional)':'Password'}<input type="password" autoComplete="new-password" required={!record} minLength="10" value={form.password||''} onChange={e=>set('password',e.target.value)} placeholder={record?'Leave blank to keep current password':'At least 10 characters'}/></label>,field('status','Status','text',['Active','Inactive'])]
 }
 if(page==='Customers')fields=[field('name','Customer full name'),field('country','Country','text',customerCountries.map(name=>({value:name,label:`${name} (${countryMetadata.find(c=>c.name===name)?.callingCode||'code unavailable'})`}))),field('city','City'),field('address','Street address'),field('phone','Phone number (optional)','tel'),field('email','Email (optional)','email',null,false),field('status','Status','text',['Active','Inactive'])]
 if(page==='Categories')fields=[field('name','Category name'),field('description','Description'),field('status','Status','text',['Active','Inactive'])]
 if(page==='Products')fields=[field('name','Product name'),field('category','Category','text',categories.map(c=>c.name)),field('description','Product description'),<label key="shop">Shop<select required value={form.shop??record?.shop??managedShops[0]?.SHOP_NAME??''} onChange={e=>set('shop',e.target.value)}><option value="">Select an active shop</option>{record?.shop&&!managedShops.some(s=>s.SHOP_NAME===record.shop)&&<option value={record.shop} disabled>{record.shop} (inactive shop)</option>}{managedShops.map(s=><option key={s.SHOP_ID} value={s.SHOP_NAME}>{s.SHOP_NAME}</option>)}</select></label>,field('sku','SKU'),field('barcode','Barcode'),field('department','Department'),field('commodity','Commodity'),field('brand','Brand'),field('unit','Unit of measure'),field('costPrice','Cost price (RWF)','number'),field('price','Selling price (RWF)','number'),field('stock','Stock quantity','number'),field('reorder','Reorder level','number'),field('status','Status','text',['Active','Inactive'])]
 if(page==='Memberships')fields=[field('customer','Customer','text',customers.map(c=>c.name)),<label key="membershipShop">Shop<select required value={form.shop??record?.shop??managedShops[0]?.SHOP_NAME??''} onChange={e=>set('shop',e.target.value)}><option value="">Select an active shop</option>{record?.shop&&!managedShops.some(s=>s.SHOP_NAME===record.shop)&&<option value={record.shop} disabled>{record.shop} (inactive shop)</option>}{managedShops.map(s=><option key={s.SHOP_ID} value={s.SHOP_NAME}>{s.SHOP_NAME}</option>)}</select></label>,field('start','Membership start date','date'),field('end','Membership expiry date (optional)','date',null,false),field('status','Status','text',['Active','Inactive','Expired'])]
 if(page==='Discount Rules'){const ruleType=form.ruleType||'MEMBERSHIP';fields=[field('ruleType','Discount type','text',['MEMBERSHIP','SALE']),...(ruleType==='MEMBERSHIP'?[field('min','Minimum completed months','number'),field('max','Maximum completed months (999 = 36+)','number')]:[]),field('rate','Discount percentage','number'),<label key="ruleShop">Shop scope<select required value={form.shop ?? record?.shop ?? 'All shops'} onChange={e=>set('shop',e.target.value)}><option value="All shops">All shops</option>{managedShops.map(s=><option key={s.SHOP_ID} value={s.SHOP_NAME}>{s.SHOP_NAME}</option>)}</select></label>,field('effectiveFrom','Effective from (optional)','date',null,false),field('effectiveTo','Effective to (optional)','date',null,false),field('status','Policy status','text',['Active','Inactive'])]}
 if(page==='Sales')fields=[field('date','Sale date','date'),field('customer','Customer','text',['Walk-in customer',...customers.map(c=>c.name)]),field('shop','Shop','text',shops),field('subtotal','Subtotal (RWF)','number'),field('discount','Discount amount (RWF)','number'),field('total','Total (RWF)','number'),field('status','Sale status','text',['PENDING','COMPLETED','CANCELLED'])]
 if(page==='Discount Rules')fields=[<label key="ruleShop">Shop scope<select required value={form.shop??record?.shop??managedShops[0]?.SHOP_NAME??'All shops'} onChange={e=>set('shop',e.target.value)}><option>All shops</option>{record?.shop&&record.shop!=='All shops'&&!managedShops.some(s=>s.SHOP_NAME===record.shop)&&<option value={record.shop} disabled>{record.shop} (inactive shop)</option>}{managedShops.map(s=><option key={s.SHOP_ID} value={s.SHOP_NAME}>{s.SHOP_NAME}</option>)}</select></label>,field('effectiveFrom','Effective from (optional)','date',null,false),field('effectiveTo','Effective to (optional)','date',null,false),field('status','Rule-set status','text',['Active','Inactive'])]
 const submit=e=>{e.preventDefault();let value=form;if(page==='Customers'){const email=String(form.email||'').trim().toLowerCase();if(email&&(!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)||email.length>320)){window.alert('Enter a valid email address.');return}const raw=String(form.phone||'').trim();let phone=null;if(raw){const country=countryMetadata.find(c=>c.name===form.country);let parsed;try{parsed=parsePhoneNumberFromString(raw,country?.code)}catch{}const internalDemo=isInternalDemoPhone(raw,form.country)&&parsed?.isPossible()&&parsed.country===country?.code;if(!parsed||(!parsed.isValid()&&!internalDemo)||(country?.code&&parsed.country&&parsed.country!==country.code)){window.alert('Enter a valid phone number for the selected country, or leave the phone blank.');return}phone=parsed.format('E.164')}else if(isUnassignedPhone(record?.phone)){phone=record.phone}value={...form,email:email||null,phone}}onSave(page==='Discount Rules'?{...value,excludedProducts:value.excludedProducts||[]}:page==='Sales'?{...value,lineItems,subtotal:lineItems.length?lineItems.reduce((sum,item)=>sum+item.lineTotal,0):Number(value.subtotal||0),total:Math.max(0,(lineItems.length?lineItems.reduce((sum,item)=>sum+item.lineTotal,0):Number(value.subtotal||0))-Number(value.discount||0))}:value)}
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><form className="modal" onSubmit={submit}><div className="modal-head"><div><div className="eyebrow">{record?'UPDATE RECORD':'NEW RECORD'}</div><h2>{record?'Edit':'Add'} {page==='Discount Rules'?'shop rule set':page.slice(0,-1)||page}</h2><p>{page==='Discount Rules'?'The approved membership policy stays fixed; this applies its current scope.':'Enter the information below. Required fields are marked by the form.'}</p></div><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X/></button></div><div className="modal-body"><div className="form-grid">{fields}</div>{page==='Customers'&&<div className="notice"><AlertCircle size={17}/><div><b>Sample contact details are unverified</b><span>Generated email addresses are fictional and have not been mailbox-verified. Internal demo phone values are fictional, unverified, and not intended for customer contact. Valid phone formatting does not confirm ownership. Blank contact fields are displayed as an em dash. Phone numbers are checked against the selected country and stored in E.164 format. A retained unassigned placeholder requires an approved replacement.</span></div></div>}{page==='Sales'&&<div className="sale-lines"><div className="sale-lines-head"><div><b>Sale details</b><small>Add products and quantities to this sale</small></div><span>{lineItems.length} line(s)</span></div><div className="sale-line-add"><select aria-label="Sale product" value={selectedProduct} onChange={e=>setSelectedProduct(e.target.value)}>{products.map(product=><option key={product.id} value={String(product.id)}>{product.name}{product.brand?` · ${product.brand}`:''} · {money(product.price)}</option>)}</select><input aria-label="Quantity" type="number" min="1" value={quantity} onChange={e=>setQuantity(Math.max(1,Number(e.target.value)))}/><button type="button" className="outline-btn" onClick={addSaleItem}><Plus size={14}/> Add item</button></div>{lineItems.length>0&&<div className="sale-line-list">{lineItems.map((item,i)=><div key={`${item.productId}-${i}`}><span>{item.product}</span><small>{item.quantity} × {money(item.unitPrice)}</small><b>{money(item.lineTotal)}</b><button type="button" onClick={()=>removeSaleItem(i)} aria-label="Remove item"><X size={14}/></button></div>)}</div>}<small className="sale-line-hint">The server recalculates and validates sale prices, stock and discounts.</small></div>}</div><div className="modal-actions"><button type="button" className="outline-btn" onClick={onClose}>Cancel</button><button className="primary-btn"><CheckCircle2 size={16}/> Save record</button></div></form></div>
}
const emojiGroups = [
 ['Recently used','🕘',['😊','👍','🎉','🙏','❤️','😂','✨','💡']],
 ['Smileys','😀',['😀','😃','😄','😁','😆','😅','😂','🤣','🥲','😊','😇','🙂','🙃','😉','😍','🥰','😘','😋','😎','🤔','🤗','🤩','😴','😭','😡','🤯','🥳','😌','🫡','🤝']],
 ['People','🧑',['👋','🤚','✋','🖐️','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','👏','🙌','👐','🤲','🙏','💪','🧑','👩','👨','🧒','👪']],
 ['Animals','🐻',['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🦋','🐢','🐬','🐳','🦖']],
 ['Food','🍎',['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🥦','🥕','🌽','🥐','🍞','🧀','🥚','🍳','🥞','🍔','🍟','🍕','🌮','🍜','🍣','🍩','🍪','🎂','☕','🧋']],
 ['Activities','⚽',['⚽','🏀','🏈','⚾','🎾','🏐','🎱','🏓','🏸','🥅','🏒','🏑','🥊','🥋','⛳','🎣','🤿','🎽','🛹','🛼','🎿','🏂','🏋️','🤸','🤼','🤾','🏌️','🧘','🎯','🎮','🎲','🎨','🎤','🎧','🎉','🏆']],
 ['Travel','🚗',['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🚚','🚜','🛵','🏍️','🚲','🛴','🚂','✈️','🛫','🚀','🛸','🚁','⛵','🚤','🛳️','🚢','⚓','⛽','🚦','🗺️','🏖️','🏝️','🏕️','🏙️','🌋','⛰️']],
 ['Objects','💡',['⌚','📱','💻','⌨️','🖥️','🖨️','📷','📸','📹','📞','📺','🔋','💡','🔦','🕯️','📚','📖','✏️','🖊️','📝','📌','📎','🗂️','📅','📈','💰','💳','🔑','🔒','🧰','🎁','🎈','🛍️','📦','🧸','🔔']],
 ['Symbols','❤️',['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❣️','💕','💞','💯','💢','💬','💭','✅','☑️','❌','❓','❗','⚠️','🚫','♻️','🔰','⭐','🌟','✨','🔥','💤','♿','©️','™️','➕','➖','➡️']]
]
const emojiSearchTerms = {'😀':'grinning smile happy','😂':'laugh tears joy','😊':'smile happy blush','😍':'heart eyes love','🥰':'love hearts','🤔':'think question','👍':'thumbs up approve','🙏':'please thanks pray','👏':'clap applause','❤️':'red heart love','🎉':'party celebrate','✨':'sparkles shine','💡':'idea light bulb','🐶':'dog puppy','🐱':'cat kitten','🦋':'butterfly','🍎':'apple fruit','🍕':'pizza food','☕':'coffee drink','⚽':'soccer football','🏆':'trophy winner','🎮':'game controller','🚗':'car drive','✈️':'airplane flight','🚀':'rocket space','📱':'phone mobile','💻':'computer laptop','📈':'chart growth','💰':'money bag cash','✅':'check yes done','❌':'cross no','⚠️':'warning alert','⭐':'star favorite','🔥':'fire hot'}
function Chatbot({chat,setChat,value,setValue,user,role,roleCode}){
 const [open,setOpen]=useState(false),[minimized,setMinimized]=useState(false),[typing,setTyping]=useState(false),[emojiOpen,setEmojiOpen]=useState(false),[emojiSearch,setEmojiSearch]=useState(''),[category,setCategory]=useState('Smileys'),[recent,setRecent]=useState(()=>{try{return JSON.parse(localStorage.getItem('sdms-recent-emojis')||'[]')}catch{return []}}),[greeting,setGreeting]=useState(false)
 const endRef=React.useRef(null),inputRef=React.useRef(null)
 useEffect(()=>{const a=setTimeout(()=>setGreeting(true),12000),b=setTimeout(()=>setGreeting(false),19000);return()=>{clearTimeout(a);clearTimeout(b)}},[])
 useEffect(()=>{if(open&&!minimized)endRef.current?.scrollIntoView({behavior:'smooth',block:'end'})},[chat,typing,open,minimized])
 async function send(e){e?.preventDefault();if(!value.trim()||typing)return;const question=value.trim().slice(0,1200);const context=chat.slice(-8).map(({from,text})=>({from,text}));setChat(c=>[...c,{from:'user',text:question,time:new Date().toISOString()}]);setValue('');setEmojiOpen(false);setTyping(true);let reply='',isError=false;try{const result=await askAdminChatbot(question,context);reply=result.answer||'The SDMS Assistant returned no answer.'}catch(error){reply=error.message||'The SDMS Assistant is temporarily unavailable.';isError=true}setChat(c=>[...c,{from:'bot',text:reply,isError,time:new Date().toISOString()}]);setTyping(false)}
 const reset=()=>{if(!chat.length)return;if(!window.confirm('Clear this conversation?'))return;setChat([]);setTyping(false)}
 const suggestions=roleCode==='CENTRAL_ADMIN'?['How many active shops?','How many customers are registered?','Which shops had the highest sales?','How many active memberships?']:roleCode==='SHOP_MANAGER'?['How many sales were recorded today?','What are my shop sales this month?','Which products are running low on stock?','Which products sold best in my shop?']:['How many sales have I made today?','Which products are running low in my shop?','Which products sold best in my sales?','How many active memberships are in my shop?']
 function addEmoji(emoji){setValue(v=>`${v}${emoji}`);const next=[emoji,...recent.filter(x=>x!==emoji)].slice(0,18);setRecent(next);localStorage.setItem('sdms-recent-emojis',JSON.stringify(next));inputRef.current?.focus()}
 const visibleGroups=emojiSearch?emojiGroups.map(([name,icon,items])=>[name,icon,items.filter(x=>x.includes(emojiSearch)||name.toLowerCase().includes(emojiSearch.toLowerCase())||(emojiSearchTerms[x]||'').includes(emojiSearch.toLowerCase()))]).filter(([, ,items])=>items.length):emojiGroups.filter(([name])=>name===category).map(([n,i,items])=>[n,i,n==='Recently used'&&recent.length?recent:items])
 return <div className="assistant-dock">
  {greeting&&!open&&<div className="assistant-greeting">Hi! Need any assistance?</div>}
  <button className="assistant-launcher" aria-label={open?'Close SDMS Assistant':'Open SDMS Assistant'} title="Need assistance? I'm here!" onClick={()=>{setOpen(v=>!v);setMinimized(false);setGreeting(false)}}><BotMessageSquare size={28}/><i className="assistant-online"/></button>
  {open&&!minimized&&<section className="assistant-panel" aria-label="SDMS Assistant chat">
   <header className="assistant-header"><div className="assistant-avatar"><BotMessageSquare size={22}/></div><div className="assistant-heading"><b>SDMS Assistant</b><small><i/>Oracle-backed · {role} access</small></div><button type="button" title="Minimize" aria-label="Minimize chat" onClick={()=>setMinimized(true)}><Minus size={18}/></button><button type="button" title="Close" aria-label="Close chat" onClick={()=>setOpen(false)}><CloseIcon size={18}/></button></header>
   <div className="assistant-notice">Answers use current business records and are restricted to your authenticated role{role==='Central ADMIN'?'.':` and ${user?.shop||'your assigned shop'}.`}</div>
   <div className="assistant-messages" aria-live="polite">{chat.length===0&&<div className="assistant-welcome"><div className="assistant-welcome-icon"><BotMessageSquare size={22}/></div><b>{roleCode==='CENTRAL_ADMIN'?'Central Admin assistant':roleCode==='SHOP_MANAGER'?'Shop Manager assistant':'Cashier assistant'}{user?.name?`, ${user.name.split(' ')[0]}`:''}</b><span>Ask about Oracle records in your authorized scope, or choose a suggestion.</span><div className="assistant-suggestions">{suggestions.map(x=><button type="button" key={x} onClick={()=>setValue(x)}>{x}</button>)}</div></div>}{chat.map((m,i)=><div className={`assistant-message ${m.from} ${m.isError?'error':''}`} key={`${m.time}-${i}`}><div className="assistant-message-avatar">{m.from==='bot'?<BotMessageSquare size={15}/>:<UserRound size={15}/>}</div><div className="assistant-bubble" role={m.isError?'alert':undefined}>{m.text}<small>{m.time?new Date(m.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):''}</small></div></div>)}{typing&&<div className="assistant-message bot"><div className="assistant-message-avatar"><BotMessageSquare size={15}/></div><div className="assistant-bubble assistant-typing"><i/><i/><i/><span>Querying Oracle</span></div></div>}<div ref={endRef}/></div>
   {emojiOpen&&<div className="emoji-picker"><div className="emoji-search"><Search size={15}/><input aria-label="Search emojis" placeholder="Search emojis" value={emojiSearch} onChange={e=>setEmojiSearch(e.target.value)}/><button aria-label="Close emoji picker" onClick={()=>{setEmojiOpen(false);setEmojiSearch('')}}><CloseIcon size={15}/></button></div><div className="emoji-categories">{emojiGroups.map(([name,icon])=><button key={name} title={name} className={!emojiSearch&&category===name?'selected':''} onClick={()=>{setEmojiSearch('');setCategory(name)}}>{icon}</button>)}</div><div className="emoji-results">{visibleGroups.map(([name,,items])=><div key={name}><small>{name}</small><div>{items.map((emoji,i)=><button key={`${emoji}-${i}`} aria-label={`Insert ${emoji}`} onClick={()=>addEmoji(emoji)}>{emoji}</button>)}</div></div>)}</div></div>}
   <form className="assistant-compose" onSubmit={send}><button type="button" className={emojiOpen?'chosen':''} title="Emoji" aria-label="Open emoji picker" onClick={()=>setEmojiOpen(v=>!v)}><Smile size={19}/></button><input ref={inputRef} aria-label="Message SDMS Assistant" value={value} maxLength={1200} onChange={e=>setValue(e.target.value)} placeholder="Ask about SDMS or Oracle data..."/><button className="assistant-send" aria-label="Send message" disabled={!value.trim()||typing}><Send size={17}/></button></form>
   <footer className="assistant-footer"><button type="button" onClick={reset} disabled={!chat.length}><Trash2 size={13}/> Clear conversation</button><span>SDMS · Oracle Database</span></footer>
  </section>}
  {open&&minimized&&<button className="assistant-minimized" onClick={()=>setMinimized(false)}><span className="assistant-avatar"><BotMessageSquare size={20}/></span><span><b>SDMS Assistant</b><small>Chat minimized</small></span><Maximize2 size={15}/></button>}
 </div>
}
function DemoDataTools({onReset}){const [busy,setBusy]=useState(false);async function confirmReset(){const value=window.prompt('This rebuilds the initial operational dataset and removes records added since the seed. Type RESET DEMO DATA to continue.');if(value!=='RESET DEMO DATA')return;setBusy(true);try{await onReset(value)}catch(e){window.alert(e.message||'Reseed failed.')}finally{setBusy(false)}}return <section className="panel demo-tools"><div><div className="eyebrow">DATA MANAGEMENT</div><h3>Restore initial operational dataset</h3><p>The initial records are created once and persist between application restarts. Restoring requires the exact confirmation phrase and replaces records added since the initial seed.</p></div><button className="outline-btn" type="button" disabled={busy} onClick={confirmReset}><RotateCcw size={15}/>{busy?'Restoring…':'Restore initial dataset'}</button></section>}
function SettingsPage({settings,setSettings,role,user,onUser,onToast,data,onData,dataMode}){
 const [tab,setTab]=useState('profile'),[profile,setProfile]=useState({name:user.name,email:user.email||'',phone:''}),[passwords,setPasswords]=useState({current:'',next:'',confirm:''}),[showPassword,setShowPassword]=useState(false)
 const patch=(key,value)=>setSettings(s=>({...s,[key]:value}))
 const saveProfile=async e=>{e.preventDefault();if(dataMode==='MOCK')return onToast('Oracle authentication profiles are read-only in demonstration mode.');if(!profile.name.trim())return onToast('Enter your name before saving');if(profile.email&&!/^\S+@\S+\.\S+$/.test(profile.email))return onToast('Enter a valid email address');try{const result=await updateAccountProfile(profile.name.trim(),profile.email.trim());setProfile(p=>({...p,name:result.fullName,email:result.email||''}));onUser({...user,name:result.fullName,email:result.email||''});onToast(result.message)}catch(error){onToast(error.message)}}
 const savePassword=async e=>{e.preventDefault();if(dataMode==='MOCK')return onToast('Oracle passwords are unchanged in demonstration mode.');if(passwords.next.length<10)return onToast('Use at least 10 characters for the new password');if(passwords.next!==passwords.confirm)return onToast('Password confirmation does not match');try{await changeAccountPassword(passwords.current,passwords.next);setPasswords({current:'',next:'',confirm:''});onToast('Password updated in Oracle')}catch(error){onToast(error.message)}}
 const exportData=()=>{const blob=new Blob([JSON.stringify({data,settings},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sdms-oracle-screen-snapshot.json';a.click();URL.revokeObjectURL(url);onToast('Current Oracle-backed screen snapshot exported')}
 const reset=()=>{if(!window.confirm('Reset interface preferences? Oracle business records will not be changed.'))return;setSettings({...defaultSettings});setProfile({name:user.name,email:user.email||'',phone:''});onToast('Preferences restored to defaults')}
 const tabs=[['profile','Profile',UserRound],['general','General',SlidersHorizontal],['security','Security',ShieldCheck],['notifications','Notifications',BellRing],['appearance','Appearance',Sun],['data','Data & backup',Download]]
 const select=(key,label,opts)=> <label className="setting-field">{label}<select value={settings[key]} onChange={e=>patch(key,e.target.value)}>{opts.map(x=><option key={x}>{x}</option>)}</select></label>
 const toggle=(key,title,desc)=><label className="settings-row setting-toggle"><span><b>{title}</b><small>{desc}</small></span><input type="checkbox" checked={!!settings[key]} onChange={e=>patch(key,e.target.checked)}/></label>
 return <div className="settings-grid"><section className="panel settings-nav"><h3>Settings</h3>{tabs.map(([id,label,Icon])=><button type="button" className={`settings-nav-item ${tab===id?'selected':''}`} key={id} onClick={()=>setTab(id)}><Icon size={17}/>{label}</button>)}<button className="outline-btn reset-settings" onClick={reset}><RotateCcw size={14}/> Reset defaults</button></section><section className="panel settings-section">
 {tab==='profile'&&<><div className="panel-head"><div><h3>Profile</h3><p>Profile details stored in Oracle</p></div></div><div className="profile-detail"><div className="avatar large">{(profile.name||'?').slice(0,1).toUpperCase()}</div><div><b>{profile.name}</b><span>{role}</span><small>{user.shop}</small></div></div><form onSubmit={saveProfile}><div className="form-grid"><label>Name<input required maxLength="100" value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})}/></label><label>Email<input type="email" value={profile.email} onChange={e=>setProfile({...profile,email:e.target.value})}/></label></div><div className="settings-row"><span><b>Account status</b><small>{role==='Central ADMIN'?'Authenticated against Oracle':'Profile status'}</small></span><Status value="Active"/></div><button className="primary-btn settings-save"><Save size={15}/> Save Oracle profile</button></form></>}
 {tab==='general'&&<><div className="panel-head"><div><h3>General preferences</h3><p>Choose regional and application defaults</p></div></div><label className="setting-field">Application name<input value={settings.applicationName} maxLength="60" onChange={e=>patch('applicationName',e.target.value)} /></label><div className="form-grid">{select('language','Language',['English','Kinyarwanda','French'])}{select('dateFormat','Date format',['DD MMM YYYY','YYYY-MM-DD','MM/DD/YYYY'])}{select('timeFormat','Time format',['24-hour','12-hour'])}{select('currency','Currency',['RWF','USD','EUR'])}</div><div className="notice settings-note"><AlertCircle size={17}/><div><b>Display preference</b><span>Currency and regional choices are saved locally. Changing display currency does not convert Oracle amounts.</span></div></div></>}
 {tab==='security'&&<><div className="panel-head"><div><h3>Security & access</h3><p>{'Update the authenticated Oracle account password'}</p></div></div><div className="notice settings-note"><LockKeyhole size={17}/><div><b>{role==='Central ADMIN'?'Oracle authentication':'Role access'}</b><span>{'Your new password is hashed with bcrypt and saved through the authenticated Express API.'}</span></div></div><form onSubmit={savePassword} className="security-form"><label>Current password<input required type={showPassword?'text':'password'} autoComplete="current-password" value={passwords.current} onChange={e=>setPasswords({...passwords,current:e.target.value})}/></label><label>New password<input required minLength="10" type={showPassword?'text':'password'} autoComplete="new-password" value={passwords.next} onChange={e=>setPasswords({...passwords,next:e.target.value})}/></label><label>Confirm new password<input required minLength="10" type={showPassword?'text':'password'} autoComplete="new-password" value={passwords.confirm} onChange={e=>setPasswords({...passwords,confirm:e.target.value})}/></label><label className="check-label"><input type="checkbox" checked={showPassword} onChange={e=>setShowPassword(e.target.checked)}/> Show passwords</label>{select('sessionTimeout','Session preference',['15 minutes','30 minutes','1 hour','4 hours'])}{toggle('rememberSession','Remember this device','Local interface preference')}<button className="primary-btn settings-save"><Save size={15}/> Update password</button></form></>}
 {tab==='notifications'&&<><div className="panel-head"><div><h3>Notifications</h3><p>Choose which local interface notifications are enabled</p></div></div>{toggle('notifications','In-app notifications','Show application feedback and alerts')}{toggle('saleNotifications','Sales activity','Preference for future sale alerts')}{toggle('membershipNotifications','Membership updates','Preference for future membership alerts')}{toggle('notificationSound','Notification sound','Sound playback is not configured')}</>}
 {tab==='appearance'&&<><div className="panel-head"><div><h3>Appearance</h3><p>Theme and interface preferences</p></div></div><div className="theme-options">{[['Light',Sun],['Dark',Moon],['System',Monitor]].map(([label,Icon])=><button type="button" key={label} className={`theme-option ${settings.theme===label?'chosen':''}`} onClick={()=>patch('theme',label)}><Icon size={20}/><b>{label}</b>{settings.theme===label&&<CheckCircle2 size={16}/>}</button>)}</div>{toggle('compactSidebar','Compact sidebar','Use a denser navigation layout') }<div className="notice settings-note"><Sparkles size={17}/><div><b>Theme applies immediately</b><span>Appearance preference is stored on this device and restored when the app reloads.</span></div></div></>}
 {tab==='data'&&<><div className="panel-head"><div><h3>Data & backup</h3><p>{role==='Central ADMIN'?'Oracle business data and local interface preferences':'Oracle business records'}</p></div></div><div className="notice settings-note"><AlertCircle size={17}/><div><b>{role==='Central ADMIN'?'No database backup service':'Oracle records only'}</b><span>{role==='Central ADMIN'?'The export is an API-loaded screen snapshot, not an Oracle backup. Database backup and restore are not configured.':'Database backup and restore are not configured.'}</span></div></div><div className="data-actions"><button className="primary-btn" onClick={exportData}><Download size={16}/> Export snapshot</button></div><div className="settings-row"><span><b>Database connection</b><small>Oracle through Express API</small></span><span className={`status ${(role==='Central ADMIN'&&adminDashboard||role!=='Central ADMIN'&&shopDashboard)?'active':'pending'}`}>{(role==='Central ADMIN'&&adminDashboard||role!=='Central ADMIN'&&shopDashboard)?'Connected':'Not connected'}</span></div></>}
 </section></div>
}
export default App


