const englishFirstNames=['John','James','Michael','Daniel','David','William','Robert','Thomas','Henry','George','Alice','Sarah','Grace','Charlotte','Emily'];
const englishLastNames=['Smith','Wilson','Brown','Johnson','Williams','Miller','Davis','Taylor'];
const frenchFirstNames=['Jean','Marie','Pierre','Sophie','Antoine','Claire','Lucie','Louis','Camille','Amelie','Chloe','Lea','Hugo','Julien','Manon'];
const frenchLastNames=['Dupont','Laurent','Martin','Bernard','Moreau','Dubois','Petit','Robert'];
const SAMPLE_BRAND_BY_CATEGORY=Object.freeze({
  'baby care':'LittleSteps','bakery':'Golden Crust','beverages':'ClearSpring','canned foods':'Pantry Choice',
  'cleaning supplies':'HomeBright','cooking ingredients':'Daily Harvest','dairy':'DairyFresh',
  'fish and seafood':'Ocean Harvest','fruits and vegetables':'Fresh Valley','frozen foods':'FreezerFresh',
  'health essentials':'WellSpring','household goods':'HomeBright','meat and poultry':'FarmChoice',
  'personal care':'PureCare','pet supplies':'PawChoice',snacks:'SnackHouse',stationery:'OfficeBright',
  'staple foods':'Daily Harvest',toiletries:'PureCare','breakfast foods':'Daily Harvest'
});
const emailPart=value=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');

function sampleCustomerAt(index){
  if(!Number.isInteger(index)||index<0||index>=240)throw new RangeError('Expected a sample customer position from 0 through 239.');
  const french=index%2===1,ordinal=Math.floor(index/2),given=french?frenchFirstNames:englishFirstNames,family=french?frenchLastNames:englishLastNames;
  const firstName=given[Math.floor(ordinal/family.length)],lastName=family[ordinal%family.length];
  const base=`${emailPart(firstName)}.${emailPart(lastName)}`;
  const domain=index%4<2?'gmail.com':'yahoo.com';
  return {firstName,lastName,fullName:`${firstName} ${lastName}`,email:`${base}@${domain}`,locale:french?'French':'English'};
}

function uniqueSampleCustomers(count,existingEmails=[]){
  if(!Number.isInteger(count)||count<0||count>240)throw new RangeError('Expected between 0 and 240 sample customers.');
  const used=new Set(existingEmails.filter(Boolean).map(email=>String(email).trim().toLowerCase()));
  const customers=[];
  for(let index=0;index<count;index++){
    const customer=sampleCustomerAt(index),base=customer.email.slice(0,customer.email.lastIndexOf('@')),domain=customer.email.slice(customer.email.lastIndexOf('@')+1);
    let email=customer.email,suffix=2;while(used.has(email.toLowerCase()))email=`${base}${suffix++}@${domain}`;
    used.add(email.toLowerCase());customers.push({...customer,email});
  }
  return customers;
}

function productDisplayName(commodity,unit){
  const item=String(commodity||'').trim(),measure=String(unit||'').trim();
  if(!item||!measure)throw new Error('A verified commodity and unit of measure are required to create an English product label.');
  return `${item} (${measure})`;
}

function sampleBrandForCategory(category){
  const key=String(category||'').trim().toLowerCase(),brand=SAMPLE_BRAND_BY_CATEGORY[key];
  if(!brand)throw new Error(`No fictional sample brand mapping exists for category: ${key||'(blank)'}.`);
  return brand;
}

module.exports={sampleCustomerAt,uniqueSampleCustomers,productDisplayName,sampleBrandForCategory,SAMPLE_BRAND_BY_CATEGORY};
