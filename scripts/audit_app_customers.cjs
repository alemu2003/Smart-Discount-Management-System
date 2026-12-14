// Read-only audit of APP_CUSTOMERS. Output contains counts only, never contact values.
require('dotenv').config({ path: process.env.SDMS_ENV_FILE || require('node:path').resolve(__dirname, '../.env'), quiet: true });
const fs=require('node:fs');const path=require('node:path');const oracledb=require('oracledb');
const {parsePhoneNumberFromString}=require('libphonenumber-js/max');
const countryRows=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../backend/src/countries.json'),'utf8'));
const internalDemoPhones=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../backend/src/seed-phone-numbers.json'),'utf8'));
const countryByName=new Map(countryRows.map(row=>[String(row.name).trim().toLowerCase(),row]));
const validEmail=value=>typeof value==='string'&&value.length<=320&&/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value);
async function main(){
  const c=await oracledb.getConnection({user:process.env.DB_USER,password:process.env.DB_PASSWORD,connectString:process.env.DB_CONNECT_STRING});
  try{
    const options={outFormat:oracledb.OUT_FORMAT_OBJECT};
    const context=(await c.execute(`SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') CURRENT_SCHEMA,SYS_CONTEXT('USERENV','SERVICE_NAME') SERVICE_NAME FROM DUAL`,{},options)).rows[0];
    if(context.CURRENT_SCHEMA!=='SMARTDISCOUNT'||String(context.SERVICE_NAME).toLowerCase()!=='xepdb1')throw new Error('Refusing audit outside SMARTDISCOUNT/XEPDB1.');
    const [columns,constraints,indexes,rows]=await Promise.all([
      c.execute(`SELECT COLUMN_ID,COLUMN_NAME,DATA_TYPE,DATA_LENGTH,NULLABLE FROM USER_TAB_COLUMNS WHERE TABLE_NAME='APP_CUSTOMERS' ORDER BY COLUMN_ID`,{},options),
      c.execute(`SELECT CONSTRAINT_NAME,CONSTRAINT_TYPE,STATUS,VALIDATED FROM USER_CONSTRAINTS WHERE TABLE_NAME='APP_CUSTOMERS' ORDER BY CONSTRAINT_NAME`,{},options),
      c.execute(`SELECT I.INDEX_NAME,I.UNIQUENESS,I.STATUS,LISTAGG(C.COLUMN_NAME,',') WITHIN GROUP(ORDER BY C.COLUMN_POSITION) COLUMNS FROM USER_INDEXES I JOIN USER_IND_COLUMNS C ON C.INDEX_NAME=I.INDEX_NAME WHERE I.TABLE_NAME='APP_CUSTOMERS' GROUP BY I.INDEX_NAME,I.UNIQUENESS,I.STATUS ORDER BY I.INDEX_NAME`,{},options),
      c.execute(`SELECT CUSTOMER_ID,FULL_NAME,EMAIL,PHONE,COUNTRY,CITY FROM APP_CUSTOMERS ORDER BY CUSTOMER_ID`,{},options)
    ]);
    let emailMissing=0,emailMalformed=0,testDomainEmails=0,phoneMissing=0,phoneInvalid=0,phoneInternalDemo=0,phoneImpossible=0,unknownCountry=0,phoneCountryMismatch=0,cityReferenceCandidates=0;
    const emails=new Map(),countryCounts=new Map(),invalidPhoneCounts=new Map(),emailDomainCounts=new Map();
    for(const row of rows.rows){
      const email=String(row.EMAIL||'').trim();if(!email)emailMissing++;else if(!validEmail(email))emailMalformed++;
      if(email){const key=email.toLowerCase();emails.set(key,(emails.get(key)||0)+1);const domain=key.split('@').pop();emailDomainCounts.set(domain,(emailDomainCounts.get(domain)||0)+1);if(domain==='example.test'||domain.endsWith('.example.test'))testDomainEmails++}
      const countryName=String(row.COUNTRY||'').trim().toLowerCase(),country=countryByName.get(countryName);if(countryName&&!country)unknownCountry++;
      const countryKey=country?.code||'(unknown)';countryCounts.set(countryKey,(countryCounts.get(countryKey)||0)+1);
      // The bundled city lists are incomplete and contain questionable pairings;
      // these are candidates only and are not grounds for changing a location.
      if(row.CITY&&country?.cities?.length&&!country.cities.some(city=>String(city).trim().toLowerCase()===String(row.CITY).trim().toLowerCase()))cityReferenceCandidates++;
      if(!row.PHONE){phoneMissing++;continue;}
      let parsed;
      try{parsed=parsePhoneNumberFromString(String(row.PHONE).trim(),country?.code)}catch{}
      if(parsed&&!parsed.isValid()&&parsed.isPossible()&&parsed.country===country?.code&&parsed.format('E.164')===String(row.PHONE).trim()&&(internalDemoPhones[row.COUNTRY]||[]).includes(String(row.PHONE).trim())){phoneInternalDemo++;continue;}
      if(!parsed||!parsed.isValid()){phoneInvalid++;if(parsed&&!parsed.isPossible())phoneImpossible++;const key=country?.code||'(unknown)';invalidPhoneCounts.set(key,(invalidPhoneCounts.get(key)||0)+1);continue;}
      if(country?.code&&parsed.country&&parsed.country!==country.code)phoneCountryMismatch++;
    }
    const duplicateGroups=[...emails.values()].filter(count=>count>1).length;
    const duplicateRows=[...emails.values()].filter(count=>count>1).reduce((sum,count)=>sum+count,0);
    const result={target:{schema:context.CURRENT_SCHEMA,service:context.SERVICE_NAME},recordsReviewed:rows.rows.length,
      columns:columns.rows,constraints:constraints.rows,indexes:indexes.rows,
      contactAudit:{emailMissing,emailMalformed,testDomainEmails,emailDomainCounts:[...emailDomainCounts].map(([domain,records])=>({domain,records})).sort((a,b)=>a.domain.localeCompare(b.domain)),duplicateEmailGroups:duplicateGroups,rowsInDuplicateGroups:duplicateRows,
        phoneMissing,phoneInvalid,phoneInternalDemo,phoneImpossible,phoneCountryMismatch,unrecognizedCountryValues:unknownCountry,
        invalidPhonesByCountry:[...invalidPhoneCounts].map(([countryCode,count])=>({countryCode,records:count})).sort((a,b)=>a.countryCode.localeCompare(b.countryCode)),
        cityValuesOutsideBundledExamples:cityReferenceCandidates,
        cityCountryPairsNotIndependentlyVerified:rows.rows.filter(row=>row.CITY&&row.COUNTRY).length,
        note:'No individual contact values are printed. Customer IDs, names and city-country pairs were not changed. Bundled city metadata is not authoritative enough to correct location values.'},
      countryCounts:[...countryCounts].map(([code,count])=>({countryCode:code,records:count})).sort((a,b)=>a.countryCode.localeCompare(b.countryCode)),
      emailUniqueIndexPresent:indexes.rows.some(index=>index.UNIQUENESS==='UNIQUE'&&(/EMAIL/i.test(index.COLUMNS)||index.INDEX_NAME==='APP_UQ_CUSTOMER_EMAIL_CI')),readOnly:true};
    console.log(JSON.stringify(result,null,2));
  }finally{await c.close();}
}
main().catch(error=>{console.error(`APP customer audit failed safely (${error.code||error.name}): ${error.message}`);process.exitCode=1;});
