const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {randomBytes}=require('node:crypto');const {spawnSync}=require('node:child_process');const {createBackend,hash}=require('../backend');const {quotePdf}=require('../quote-pdf');

async function harness(mailer){
 const wanted=mailer.enabled;mailer.enabled=false; // members stay off while the test files its request; the offer flow reads the flag live
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'bb-qpdf-')),setup=randomBytes(32).toString('hex');
 const backend=createBackend({dataDir,adminEmail:'admin@example.test',bootstrapHash:hash(setup),bootstrapExpires:Date.now()+60000,production:false,mailer});
 const server=http.createServer((req,res)=>backend.handle(req,res,new URL(req.url,'http://localhost')));await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let cookie='',csrf='';
 const raw=async(url,method='GET',data)=>{const r=await fetch(origin+url,{method,headers:{'Content-Type':'application/json','X-Requested-With':'BBWeb',Origin:origin,Cookie:cookie,'X-CSRF-Token':csrf},body:data===undefined?undefined:JSON.stringify(data)});const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return r;};
 const call=async(...a)=>{const r=await raw(...a);return {status:r.status,data:await r.json()};};
 await call('/api/auth/setup','POST',{email:'admin@example.test',password:'local-test-password-123',token:setup});
 csrf=(await call('/api/auth/login','POST',{email:'admin@example.test',password:'local-test-password-123'})).data.csrf;
 const product=(await call('/api/admin/catalog')).data.products[0];
 const created=await call('/api/quotes','POST',{requestKey:randomBytes(16).toString('hex'),trackingToken:randomBytes(32).toString('hex'),customer:'สมชาย ใจดี',company:'บริษัท ทดสอบ จำกัด',email:'customer@example.test',phone:'0812345678',address:'99 ถนนสุขุมวิท กรุงเทพฯ 10110',items:[{productId:product.id,qty:2,unitPrice:1}],note:''});
 if(created.status!==201){server.close();throw Error('create '+created.status+' '+JSON.stringify(created.data));}
 const quote=(await call('/api/admin/quotes/'+created.data.id)).data;const token=created.data.token;
 mailer.enabled=wanted;
 const offer=(extra={})=>call('/api/admin/quotes/'+quote.id+'/offer','POST',{version:quote.version,prices:[218212],shipping:5000,validUntil:new Date(Date.now()+5*86400000).toISOString(),note:'ชำระภายใน 7 วัน',...extra});
 return {call,raw,quote,token,offer,close:()=>server.close()};
}

test('offering a price e-mails the customer a Thai PDF quotation',async()=>{
 const sent=[];const h=await harness({enabled:true,send:async m=>{sent.push(m);}});
 try{
  assert.equal((await h.call('/api/admin/quotes/'+h.quote.id)).data.nextRef,'10920/'+String(new Date().getFullYear()).slice(-2));
  const offer=await h.offer({vat:true,units:['kg'],remarks:['ตรวจสอบสต็อกก่อนส่ง'],ref:'10919/26'});assert.equal(offer.status,200);assert.equal(offer.data.mail,'sent');
  assert.equal(offer.data.ref,'10919/26');assert.equal(offer.data.vat,30900);assert.equal(offer.data.total,472324);assert.equal(offer.data.items[0].unit,'kg');assert.equal(offer.data.items[0].remark,'ตรวจสอบสต็อกก่อนส่ง');
  assert.equal(sent.length,1);assert.equal(sent[0].to,'customer@example.test');assert.match(sent[0].subject,/10919\/26/);
  const [file]=sent[0].attachments;assert.equal(file.filename,'quotation-10919-26.pdf');assert.equal(file.content.subarray(0,5).toString(),'%PDF-');
  const pdf=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'bb-pdf-')),'q.pdf');fs.writeFileSync(pdf,file.content);
  const text=spawnSync('pdftotext',['-layout',pdf,'-'],{encoding:'utf8'});
  if(!text.error){assert.match(text.stdout,/10919\/26/);assert.match(text.stdout,/4,723\.24/);assert.match(text.stdout,/309\.00/);assert.match(text.stdout,/kg/);assert.match(text.stdout,/ใบเสนอราคา/);assert.match(text.stdout,/สมชาย/);}
  const view=await h.raw('/api/admin/quotes/'+h.quote.id+'/pdf');assert.equal(view.status,200);assert.equal(view.headers.get('content-type'),'application/pdf');assert.equal((await view.arrayBuffer()).byteLength>1000,true);
  const again=await h.call('/api/admin/quotes/'+h.quote.id+'/resend','POST',{});assert.equal(again.data.mail,'sent');assert.equal(sent.length,2);
 }finally{h.close();}
});

test('the customer gets a blank-price template first, then the priced PDF',async()=>{
 const h=await harness({enabled:false,send:async()=>{}});
 try{
  const draft=await h.raw('/api/quote/'+h.token+'/pdf');assert.equal(draft.status,200);
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'bb-pdf-')),'d.pdf');fs.writeFileSync(file,Buffer.from(await draft.arrayBuffer()));
  const text=spawnSync('pdftotext',['-layout',file,'-'],{encoding:'utf8'});if(!text.error){assert.match(text.stdout,/QUOTATION/);assert.doesNotMatch(text.stdout,/\d+\.\d\d(?!\d)/);}
  assert.equal((await h.offer({vat:true})).status,200);
  const r=await h.raw('/api/quote/'+h.token+'/pdf');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/pdf');assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
  assert.equal((await h.raw('/api/quote/'+'0'.repeat(64)+'/pdf')).status,404);
 }finally{h.close();}
});

test('quote numbers are unique and a quote without VAT keeps the plain total',async()=>{
 const h=await harness({enabled:false,send:async()=>{}});
 try{
  const bad=await h.offer({ref:'bad ref!'});assert.equal(bad.status,400);
  const plain=await h.offer();assert.equal(plain.status,200);assert.equal(plain.data.total,441424);assert.equal(plain.data.vat,0);assert.match(plain.data.ref,/^10920\/\d\d$/);
  const kept=await h.call('/api/admin/quotes/'+h.quote.id+'/offer','POST',{version:plain.data.version,prices:[218212],shipping:5000,validUntil:new Date(Date.now()+5*86400000).toISOString(),note:''});assert.equal(kept.data.ref,plain.data.ref);
 }finally{h.close();}
});

test('a failing or missing mailer never blocks saving the offer',async()=>{
 const broken=await harness({enabled:true,send:async()=>{throw Error('provider down');}});
 try{const r=await broken.offer();assert.equal(r.status,200);assert.equal(r.data.status,'offered');assert.equal(r.data.mail,'failed');}finally{broken.close();}
 const off=await harness({enabled:false,send:async()=>{throw Error('must not be called');}});
 try{const r=await off.offer();assert.equal(r.status,200);assert.equal(r.data.mail,'disabled');}finally{off.close();}
});

test('the admin can preview an unpriced PDF and long item lists paginate',async()=>{
 const h=await harness({enabled:false,send:async()=>{}});
 try{assert.equal((await h.raw('/api/admin/quotes/'+h.quote.id+'/pdf')).status,200);}finally{h.close();}
 const items=Array.from({length:40},(_,n)=>({name:'สินค้าทดสอบรายการที่ '+(n+1),sku:'SKU-'+n,category:'หมวด',qty:n+1,unitPrice:10000+n}));
 const pdf=await quotePdf({id:'BB-X',customer:'ลูกค้า',company:'',email:'a@b.test',phone:'1',address:'x',items,shipping:0,valid_until:new Date().toISOString(),updated_at:new Date().toISOString(),admin_note:''},{company:'B&B'});
 assert.ok((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length>=2);
});
