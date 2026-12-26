const sharp=require('sharp');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,createHash,scrypt,timingSafeEqual}=require('node:crypto');
const {promisify}=require('node:util');
const fs=require('node:fs');const path=require('node:path');
const derive=promisify(scrypt);const hash=s=>createHash('sha256').update(s).digest('hex');
const token=()=>randomBytes(32).toString('hex');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=(v,max=300)=>typeof v==='string'?v.trim().slice(0,max):'';
const integer=(v,min=0,max=100000000)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const email=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
async function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+(await derive(p,salt,64,{N:32768,maxmem:64*1024*1024})).toString('hex');}
async function passwordCheck(p,h){const [salt,digest]=h.split(':');const key=await derive(p,salt,64,{N:32768,maxmem:64*1024*1024});return timingSafeEqual(Buffer.from(digest,'hex'),key);}
function createBackend(options={}){
 const dataDir=options.dataDir||process.env.DATA_DIR||path.join(__dirname,'data');
 const production=options.production??process.env.NODE_ENV==='production';
 if(production&&(!process.env.DATA_DIR||!process.env.RAILWAY_VOLUME_MOUNT_PATH))throw Error('Persistent volume is required in production');
 fs.mkdirSync(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'commerce.sqlite'));db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
 db.exec(`CREATE TABLE IF NOT EXISTS categories(id TEXT PRIMARY KEY,name TEXT NOT NULL,image TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,sku TEXT NOT NULL UNIQUE,name TEXT NOT NULL,category_id TEXT NOT NULL REFERENCES categories(id),description TEXT NOT NULL DEFAULT '',image TEXT NOT NULL DEFAULT '',price INTEGER,stock INTEGER,active INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS admins(email TEXT PRIMARY KEY,password_hash TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,email TEXT NOT NULL REFERENCES admins(email),csrf TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,request_key TEXT NOT NULL UNIQUE,customer TEXT NOT NULL,company TEXT NOT NULL,email TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,note TEXT NOT NULL,items TEXT NOT NULL,status TEXT NOT NULL,shipping INTEGER NOT NULL DEFAULT 0,valid_until TEXT,admin_note TEXT NOT NULL DEFAULT '',tracking TEXT NOT NULL DEFAULT '',carrier TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,resource TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
 if(!db.prepare('PRAGMA table_info(products)').all().some(column=>column.name==='popular'))db.exec('ALTER TABLE products ADD COLUMN popular INTEGER NOT NULL DEFAULT 0 CHECK(popular IN (0,1))');
 if(!db.prepare('PRAGMA table_info(products)').all().some(column=>column.name==='images'))db.exec("ALTER TABLE products ADD COLUMN images TEXT NOT NULL DEFAULT ''");
 if(!db.prepare('PRAGMA table_info(quotes)').all().some(column=>column.name==='member_id'))db.exec('ALTER TABLE quotes ADD COLUMN member_id TEXT');
 for(const [column,ddl] of [['vat_rate','REAL NOT NULL DEFAULT 0'],['ref',"TEXT NOT NULL DEFAULT ''"]])if(!db.prepare('PRAGMA table_info(quotes)').all().some(c=>c.name===column))db.exec(`ALTER TABLE quotes ADD COLUMN ${column} ${ddl}`);
 if(!db.prepare('PRAGMA table_info(quotes)').all().some(column=>column.name==='request_source'))db.exec("ALTER TABLE quotes ADD COLUMN request_source TEXT NOT NULL DEFAULT 'website'");
 const now=()=>new Date().toISOString();
 const q=(sql,...args)=>db.prepare(sql).get(...args),all=(sql,...args)=>db.prepare(sql).all(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
 const audit=(actor,action,resource)=>run('INSERT INTO events(actor,action,resource,created_at) VALUES(?,?,?,?)',actor,action,resource,now());
 if(!q("SELECT 1 FROM settings WHERE key='seed-v1'")){transaction(()=>{const raw=fs.readFileSync(path.join(__dirname,'public/site-data.js'),'utf8');const data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));for(const c of data.categories)run('INSERT OR IGNORE INTO categories(id,name,image) VALUES(?,?,?)',c.slug,c.name,c.image);run('INSERT OR IGNORE INTO products(id,sku,name,category_id,description,image,price,stock,updated_at) VALUES(?,?,?,?,?,?,?,?,?)','suction-pad-10c-1n','10C-1N','Suction Pad 10C-1N','suction-pad','ลูกยางดูดจับชิ้นงาน ขนาด 10 มม. สูง 12 มม. สอบถามราคาและระยะเวลาจัดส่งก่อนสั่งซื้อ','https://bbioplast.com/wp-content/uploads/2023/09/10c-1N.jpg',null,null,now());run("INSERT INTO settings(key,value) VALUES('seed-v1','1')");});}
 const adminEmail=(options.adminEmail||process.env.ADMIN_EMAIL||'bbioplast@gmail.com').toLowerCase();
 const bootstrapHash=options.bootstrapHash||process.env.ADMIN_SETUP_HASH||'';
 const bootstrapExpires=Number(options.bootstrapExpires||process.env.ADMIN_SETUP_EXPIRES||0);
 const limits=new Map();
 function rate(req,key,max=30){const ip=req.socket.remoteAddress||'unknown';const k=key+':'+ip;const t=Date.now();let item=limits.get(k);if(!item||t>item.until)item={count:0,until:t+600000};item.count++;limits.set(k,item);if(limits.size>10000){for(const [k,v]of limits)if(v.until<t)limits.delete(k);}if(item.count>max)fail('คำขอมากเกินไป กรุณาลองใหม่ใน 10 นาที',429);}
 function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data));}
 async function body(req,maxBytes=150000){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))fail('ต้องส่งข้อมูลแบบ JSON',415);
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>maxBytes)fail('ข้อมูลมีขนาดใหญ่เกินไป',413);chunks.push(chunk);}
  let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{fail('ข้อมูลไม่ถูกต้อง');}
  if(data===null||typeof data!=='object'||Array.isArray(data))fail('ข้อมูลต้องเป็นออบเจ็กต์ JSON');
  return data;
 }
 function session(req){const cookies=(req.headers.cookie||'').split(';').map(v=>v.trim());const raw=cookies.find(v=>v.startsWith('bb_session='))?.slice(11);if(!raw)return null;return q('SELECT * FROM sessions WHERE hash=? AND expires>?',hash(raw),Date.now());}
 function auth(req){const s=session(req);if(!s)fail('กรุณาเข้าสู่ระบบ',401);if(!['GET','HEAD'].includes(req.method)&&req.headers['x-csrf-token']!==s.csrf)fail('กรุณารีเฟรชหน้าแล้วลองใหม่',403);return s;}
 function cookie(res,value,maxAge){res.setHeader('Set-Cookie',`bb_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${production?'; Secure':''}`);}
 const serialize=row=>{if(!row)return null;const {token_hash,request_key,member_id,...safe}=row;safe.items=JSON.parse(row.items);safe.itemCount=safe.items.length;safe.totalQuantity=safe.items.reduce((n,i)=>n+i.qty,0);safe.vatRate=row.vat_rate||0;if(safe.items.some(i=>i.unitPrice===null)){safe.vat=0;safe.total=null;}else{const base=safe.items.reduce((n,i)=>n+i.qty*i.unitPrice,0)+safe.shipping;safe.vat=Math.round(base*safe.vatRate);safe.total=base+safe.vat;}return safe;};
 const nextRef=()=>{const yy=String(new Date(Date.now()+7*3600000).getUTCFullYear()).slice(-2);let top=0;for(const {ref} of all("SELECT ref FROM quotes WHERE ref LIKE ?",'%/'+yy)){const n=parseInt(ref,10);if(n>top)top=n;}return (top||Number(q("SELECT value FROM settings WHERE key='quote-ref-start'")?.value)||10919)+1+'/'+yy;};
 const product=row=>({...row,images:productImages(row),active:!!row.active,popular:!!row.popular});
 function validateProduct(b){const p={sku:text(b.sku,80),name:text(b.name,160),category_id:text(b.category_id,100),description:text(b.description,5000),image:text(b.image,1500),price:b.price??null,stock:b.stock??null,active:b.active===true?1:0,popular:b.popular===true?1:0};if(!p.sku||!p.name||!q('SELECT 1 FROM categories WHERE id=?',p.category_id))fail('กรุณาระบุ SKU ชื่อ และหมวดสินค้าให้ครบ');if(p.price!==null&&!integer(p.price))fail('ราคาไม่ถูกต้อง');if(p.stock!==null&&!integer(p.stock,0,1000000))fail('สต็อกไม่ถูกต้อง');const rawImages=Array.isArray(b.images)?b.images:(p.image?[p.image]:[]);if(rawImages.length>MAX_PRODUCT_IMAGES)fail('อัปโหลดรูปได้ไม่เกิน '+MAX_PRODUCT_IMAGES+' รูปต่อสินค้า');const gallery=[];for(const raw of rawImages){const url=text(raw,1500);if(!url||gallery.includes(url))continue;const local=url.match(/^\/media\/([a-f0-9]{64})\.png$/);if(!local&&!/^https:\/\/[^\s]+$/i.test(url))fail('รูปภาพต้องเป็นไฟล์ที่อัปโหลดหรือลิงก์ที่ขึ้นต้นด้วย https://');if(local&&!q('SELECT 1 FROM cms_media WHERE id=? AND deleted_at IS NULL',local[1]))fail('ไม่พบรูปที่อัปโหลดไว้ กรุณาอัปโหลดใหม่');gallery.push(url);}p.images=JSON.stringify(gallery);p.image=gallery[0]||'';return p;}
 const skuKey=sku=>sku.trim().toLocaleLowerCase('en-US');
 function uniqueSku(sku,id){if(all('SELECT id,sku FROM products').some(p=>p.id!==id&&skuKey(p.sku)===skuKey(sku)))fail('SKU นี้ถูกใช้แล้ว',409);}
 const blog=require('./blog-backend')({db,auth,body,send,fail,audit});
 const cms=require('./cms-backend')({db,dataDir,auth,body,send,fail,audit,transaction,rate});
 const mailer=options.mailer||require('./mailer')();const {quotePdf}=require('./quote-pdf');
 const members=require('./member-auth')({db,options:{...options,mailer},production,hash,send,fail,body,rate,audit,transaction,passwordHash,passwordCheck});
 const productImport=require('./product-import')({db,auth,body,send,fail,audit,transaction,validateProduct});
  const quotePdfBytes=async row=>{const site=cms.readDoc('site')?.published||{},quote=serialize(row);quote.signer={name:site.signer_name||'',title:site.signer_title||''};for(const item of quote.items){const m=/^\/media\/([a-f0-9]{64}\.png)$/.exec(item.image||'');if(!m)continue;try{item.imageBuffer=await sharp(path.join(cms.mediaDir,m[1])).resize({width:240,height:240,fit:'inside'}).png().toBuffer();}catch{/* missing picture: the PDF simply leaves the cell empty */}}const logoMatch=/^\/media\/([a-f0-9]{64}\.png)$/.exec(site.header_logo||site.footer_logo||''),logoPath=logoMatch&&path.join(cms.mediaDir,logoMatch[1]);return {pdf:await quotePdf(quote,{...site,logoPath:logoPath&&fs.existsSync(logoPath)?logoPath:undefined}),quote,site};};
  const sendQuotePdf=async(res,row,forCustomer)=>{if(forCustomer&&row.status==='cancelled')fail('รายการนี้ถูกยกเลิกแล้ว',404);const {pdf}=await quotePdfBytes(row);res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="quotation-${(row.ref||row.id).replace(/[^A-Za-z0-9._-]/g,'-')}.pdf"`,'Content-Length':pdf.length,'Cache-Control':'private, no-store'});res.end(pdf);return true;};
  const quoteMail=async(row)=>{const {pdf,quote,site}=await quotePdfBytes(row),origin=(process.env.PUBLIC_ORIGIN||'').replace(/\/$/,''),money=c=>(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),until=new Date(quote.valid_until).toLocaleDateString('th-TH',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Bangkok'}),company=site.company||'B&B Bioplast Tech';
   await mailer.send({to:quote.email,subject:`ใบเสนอราคา ${quote.ref||quote.id} จาก ${company}`,text:`เรียน คุณ${quote.customer}\n\nทีมงานได้จัดทำใบเสนอราคาเลขที่ ${quote.ref||quote.id} ตามที่ท่านขอเรียบร้อยแล้ว (ไฟล์ PDF แนบมากับอีเมลนี้)\n\nยอดรวมทั้งสิ้น ${money(quote.total)} บาท\nราคามีผลถึงวันที่ ${until}\n${quote.admin_note?`\nเงื่อนไข: ${quote.admin_note}\n`:''}${origin?`\nดูสถานะและยืนยันใบเสนอราคาได้ที่ ${origin}/account\n`:''}\nขอบคุณที่ไว้วางใจ\n${company}`,attachments:[{filename:`quotation-${(quote.ref||quote.id).replace(/[^A-Za-z0-9._-]/g,'-')}.pdf`,content:pdf}]});};
  const tryQuoteMail=async row=>{if(!mailer.enabled)return 'disabled';try{await quoteMail(row);return 'sent';}catch(error){console.warn('[quote] e-mail not sent:',error.message);return 'failed';}};
 async function handle(req,res,url){if(!url.pathname.startsWith('/api/')){if(url.pathname.startsWith('/auth/google/')&&req.method==='GET'){await members.auth(req,res,url);return true;}return false;}
 try{
 const p=url.pathname,m=req.method;
 if(!['GET','HEAD'].includes(m)){const origin=req.headers.origin;const allowed=options.origin||process.env.PUBLIC_ORIGIN||`http://${req.headers.host}`;if(origin!==allowed||req.headers['x-requested-with']!=='BBWeb')fail('คำขอจากเว็บไซต์อื่นไม่ได้รับอนุญาต',403);}
 if(p.startsWith('/api/member/')&&await members.api(req,res,url))return true;
 if(await cms.handle(req,res,url))return true;
 if(await blog(req,res,url))return true;
 if(p.startsWith('/api/admin/products/import/')){rate(req,'product-import',30);return await productImport(req,res,url);}
 if(p==='/api/catalog'&&m==='GET'){send(res,200,{categories:all('SELECT * FROM categories ORDER BY name'),products:all('SELECT * FROM products WHERE active=1 ORDER BY name').map(product)});return true;}
 if(p==='/api/auth/status'&&m==='GET'){const s=session(req);send(res,200,{setupRequired:!q('SELECT 1 FROM admins'),email:s?.email||null,csrf:s?.csrf||null});return true;}
 if(p==='/api/auth/setup'&&m==='POST'){
  rate(req,'auth',10);const b=await body(req);if(q('SELECT 1 FROM admins'))fail('ตั้งค่าผู้ดูแลแล้ว',409);
  if(!bootstrapHash||Date.now()>bootstrapExpires||hash(text(b.token,200))!==bootstrapHash)fail('ลิงก์ตั้งค่าไม่ถูกต้องหรือหมดอายุ',403);
  if(text(b.email,254).toLowerCase()!==adminEmail)fail('อีเมลไม่ตรงกับผู้ดูแลที่กำหนด',403);
  if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)fail('รหัสผ่านต้องมี 12–128 ตัวอักษร');
  const digest=await passwordHash(b.password);transaction(()=>{if(q('SELECT 1 FROM admins'))fail('ตั้งค่าแล้ว',409);run('INSERT INTO admins VALUES(?,?,?)',adminEmail,digest,now());audit(adminEmail,'admin.setup','admin');});send(res,201,{ok:true});return true;
 }
 if(p==='/api/auth/login'&&m==='POST'){
  rate(req,'auth',15);const b=await body(req),a=q('SELECT * FROM admins WHERE email=?',text(b.email,254).toLowerCase());
  if(!a||typeof b.password!=='string'||b.password.length>128||!await passwordCheck(b.password,a.password_hash))fail('อีเมลหรือรหัสผ่านไม่ถูกต้อง',401);
  const raw=token(),csrf=token();
  transaction(()=>{
   // Password verification yields to other requests; a password change may have revoked access meanwhile.
   if(q('SELECT password_hash FROM admins WHERE email=?',a.email)?.password_hash!==a.password_hash)fail('อีเมลหรือรหัสผ่านไม่ถูกต้อง',401);
   run('DELETE FROM sessions WHERE expires<?',Date.now());
   run('INSERT INTO sessions VALUES(?,?,?,?)',hash(raw),a.email,csrf,Date.now()+8*3600000);
  });
  cookie(res,raw,8*3600);send(res,200,{email:a.email,csrf});return true;
 }
 if(p==='/api/auth/logout'&&m==='POST'){const s=auth(req);run('DELETE FROM sessions WHERE hash=?',s.hash);cookie(res,'',0);send(res,200,{ok:true});return true;}
 if(p==='/api/auth/password'&&m==='POST'){
  const s=auth(req);rate(req,'password',10);const b=await body(req),a=q('SELECT * FROM admins WHERE email=?',s.email);
  if(typeof b.current!=='string'||b.current.length>128||!await passwordCheck(b.current,a.password_hash))fail('รหัสผ่านปัจจุบันไม่ถูกต้อง',403);
  if(typeof b.password!=='string'||b.password.length<12||b.password.length>128)fail('รหัสผ่านต้องมี 12–128 ตัวอักษร');
  const digest=await passwordHash(b.password);
  transaction(()=>{
   if(session(req)?.hash!==s.hash||q('SELECT password_hash FROM admins WHERE email=?',s.email)?.password_hash!==a.password_hash)fail('บัญชีมีการเปลี่ยนแปลง กรุณาเข้าสู่ระบบใหม่',403);
   run('UPDATE admins SET password_hash=? WHERE email=?',digest,s.email);
   run('DELETE FROM sessions WHERE email=?',s.email);audit(s.email,'admin.password','admin');
  });
  cookie(res,'',0);send(res,200,{ok:true});return true;
 }
 if(p==='/api/quotes'&&m==='POST'){
  rate(req,'quote',30);const b=await body(req);if(b.website)fail('คำขอไม่ถูกต้อง');const ms=members.enabled?members.session(req):null;if(members.enabled){if(!ms)fail('กรุณาเข้าสู่ระบบก่อนส่งคำขอใบเสนอราคา',401);if(req.headers['x-csrf-token']!==ms.csrf)fail('กรุณารีเฟรชหน้าแล้วลองใหม่',403);if(!ms.member.registered_at)fail('กรุณาลงทะเบียนข้อมูลสมาชิกให้ครบก่อนส่งคำขอใบเสนอราคา',403);}if(!/^[a-zA-Z0-9-]{16,80}$/.test(b.requestKey||''))fail('รหัสคำขอไม่ถูกต้อง');
  if(!/^[a-f0-9]{64}$/.test(b.trackingToken||''))fail('รหัสติดตามไม่ถูกต้อง'); const prior=q('SELECT id,token_hash FROM quotes WHERE request_key=?',b.requestKey);if(prior){if(prior.token_hash!==hash(b.trackingToken))fail('คำขอซ้ำ',409);send(res,200,{id:prior.id,token:b.trackingToken});return true;}
  const customer=text(b.customer,120),company=text(b.company,160),em=text(b.email,254),phone=text(b.phone,40),address=text(b.address,1200),note=text(b.note,3000);
  if(!customer||!email(em)||phone.length<8||!address)fail('กรุณากรอกชื่อ อีเมล เบอร์โทร และที่อยู่ให้ครบ');
  const items=require('./quotation-items')(b.items,{fail,findProduct:id=>q('SELECT p.*,c.name AS category FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.active=1',id)});
  const id='BB-'+new Date().toISOString().slice(0,10).replaceAll('-','')+'-'+randomBytes(3).toString('hex').toUpperCase();const raw=b.trackingToken;run('INSERT INTO quotes(id,token_hash,request_key,customer,company,email,phone,address,note,items,status,created_at,updated_at,request_source,member_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',id,hash(raw),b.requestKey,customer,company,em,phone,address,note,JSON.stringify(items),'pending',now(),now(),b.source==='quotation-cart'?'quotation-cart':'website',ms?.member_id||null);if(ms)run("UPDATE members SET company=CASE WHEN company='' THEN ? ELSE company END,phone=CASE WHEN phone='' THEN ? ELSE phone END,address=CASE WHEN address='' THEN ? ELSE address END WHERE id=?",company,phone,address,ms.member_id);audit(ms?ms.member.email:'customer','quote.created',id);send(res,201,{id,token:raw});return true;
 }
 const publicMatch=p.match(/^\/api\/quote\/([a-f0-9]{64}|BB-\d{8}-[A-F0-9]{6})(?:\/(accept|pdf))?$/);
 if(publicMatch){rate(req,'track',100);let row;if(publicMatch[1].startsWith('BB-')){const ms=members.enabled?members.session(req):null;if(!ms)fail('กรุณาเข้าสู่ระบบก่อน',401);if(m!=='GET'&&req.headers['x-csrf-token']!==ms.csrf)fail('กรุณารีเฟรชหน้าแล้วลองใหม่',403);row=q('SELECT * FROM quotes WHERE id=? AND member_id=?',publicMatch[1],ms.member_id);}else row=q('SELECT * FROM quotes WHERE token_hash=?',hash(publicMatch[1]));if(!row)fail('ไม่พบรายการ',404);if(m==='GET'&&publicMatch[2]==='pdf')return await sendQuotePdf(res,row,true);if(m==='GET'&&!publicMatch[2]){send(res,200,serialize(row));return true;}if(m==='POST'&&publicMatch[2]==='accept'){const b=await body(req);const result=transaction(()=>{const r=q('SELECT * FROM quotes WHERE id=?',row.id);if(r.status!=='offered'||r.version!==b.version)fail('ใบเสนอราคามีการเปลี่ยนแปลง กรุณารีเฟรช',409);if(!r.valid_until||Date.now()>Date.parse(r.valid_until))fail('ใบเสนอราคาหมดอายุ กรุณาติดต่อทีมงาน',409);const items=JSON.parse(r.items);for(const i of items){if(!integer(i.unitPrice))fail('ยังไม่ได้กำหนดราคาครบ');if(i.productId){const item=q('SELECT * FROM products WHERE id=?',i.productId);if(!item||!item.active)fail('สินค้าบางรายการไม่พร้อมจำหน่าย',409);if(item.stock!==null){i.reserved=true;if(item.stock<i.qty)fail('สินค้าในสต็อกไม่เพียงพอ กรุณาติดต่อทีมงาน',409);run('UPDATE products SET stock=stock-?,version=version+1,updated_at=? WHERE id=?',i.qty,now(),i.productId);}}}run("UPDATE quotes SET items=?,status='confirmed',version=version+1,updated_at=? WHERE id=?",JSON.stringify(items),now(),r.id);audit('customer','order.confirmed',r.id);return serialize(q('SELECT * FROM quotes WHERE id=?',r.id));});send(res,200,result);return true;}}
 if(p.startsWith('/api/admin/')){
  const s=auth(req);
  if(p.startsWith('/api/admin/members')&&await members.admin(req,res,url,s))return true;
  if(p==='/api/admin/dashboard'&&m==='GET'){send(res,200,{products:q('SELECT COUNT(*) AS n FROM products').n,pending:q("SELECT COUNT(*) AS n FROM quotes WHERE status='pending'").n,offered:q("SELECT COUNT(*) AS n FROM quotes WHERE status='offered'").n,orders:q("SELECT COUNT(*) AS n FROM quotes WHERE status IN ('confirmed','processing','shipped','completed')").n,lowStock:all('SELECT id,name,stock FROM products WHERE active=1 AND stock IS NOT NULL AND stock<=5'),events:all('SELECT * FROM events ORDER BY id DESC LIMIT 20')});return true;}
  if(p==='/api/admin/catalog'&&m==='GET'){send(res,200,{categories:all('SELECT * FROM categories ORDER BY name'),products:all('SELECT * FROM products ORDER BY updated_at DESC').map(product)});return true;}
  if(p==='/api/admin/categories'&&m==='POST'){const b=await body(req);const name=text(b.name,120);if(!name)fail('ระบุชื่อหมวดสินค้า');const id='cat-'+randomBytes(6).toString('hex');run('INSERT INTO categories(id,name) VALUES(?,?)',id,name);audit(s.email,'category.created',id);send(res,201,{id});return true;}
  const cm=p.match(/^\/api\/admin\/categories\/([a-zA-Z0-9-]+)$/);if(cm&&m==='PUT'){const b=await body(req);const name=text(b.name,120);if(!name)fail('ระบุชื่อหมวดสินค้า');if(!run('UPDATE categories SET name=? WHERE id=?',name,cm[1]).changes)fail('ไม่พบหมวดสินค้า',404);audit(s.email,'category.updated',cm[1]);send(res,200,{ok:true});return true;}
  if(p==='/api/admin/products/bulk'&&m==='POST'){const b=await body(req),ids=Array.isArray(b.ids)?[...new Set(b.ids)]:[];if(!ids.length||ids.length>500||ids.some(i=>typeof i!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(i)))fail('กรุณาเลือกสินค้า 1–500 รายการ');if(!['delete','show','hide'].includes(b.action))fail('คำสั่งไม่ถูกต้อง');if(b.action==='delete'&&b.confirm!==true)fail('กรุณายืนยันการลบสินค้า');let count=0;transaction(()=>{for(const id of ids){const r=b.action==='delete'?run('DELETE FROM products WHERE id=?',id):run('UPDATE products SET active=?,version=version+1,updated_at=? WHERE id=?',b.action==='show'?1:0,now(),id);if(r.changes){count++;audit(s.email,'product.bulk.'+b.action,id);}}});send(res,200,{count});return true;}
  const pm=p.match(/^\/api\/admin\/products(?:\/([a-zA-Z0-9-]+))?$/);if(pm&&(m==='POST'||m==='PUT')){const b=await body(req),v=validateProduct(b);const id=pm[1]||'p-'+randomBytes(8).toString('hex');transaction(()=>{if(m==='PUT'){const current=q('SELECT * FROM products WHERE id=?',id);if(!current)fail('ไม่พบสินค้า',404);if(current.version!==b.version)fail('สินค้าถูกแก้ไขแล้ว กรุณาโหลดข้อมูลใหม่',409);if(skuKey(v.sku)!==skuKey(current.sku))uniqueSku(v.sku,id);run('UPDATE products SET sku=?,name=?,category_id=?,description=?,image=?,images=?,price=?,stock=?,active=?,popular=?,version=version+1,updated_at=? WHERE id=?',v.sku,v.name,v.category_id,v.description,v.image,v.images,v.price,v.stock,v.active,b.popular===undefined?current.popular:v.popular,now(),id);}else{uniqueSku(v.sku);run('INSERT INTO products(id,sku,name,category_id,description,image,images,price,stock,active,popular,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,v.sku,v.name,v.category_id,v.description,v.image,v.images,v.price,v.stock,v.active,v.popular,now());}audit(s.email,'product.saved',id);});send(res,200,{id});return true;}
  if(p==='/api/admin/quotes'&&m==='GET'){send(res,200,all("SELECT quotes.*,(SELECT name||' <'||email||'>' FROM members WHERE members.id=quotes.member_id) AS member_label FROM quotes ORDER BY created_at DESC LIMIT 1000").map(r=>({...serialize(r),member_label:r.member_label||null})));return true;}
  const qm=p.match(/^\/api\/admin\/quotes\/([A-Z0-9-]+)(?:\/(offer|status|share|pdf|resend))?$/);
  if(qm){const id=qm[1],action=qm[2];const row=q('SELECT * FROM quotes WHERE id=?',id);if(!row)fail('ไม่พบรายการ',404);if(m==='GET'&&!action){send(res,200,{...serialize(row),nextRef:nextRef()});return true;}if(m==='POST'&&action==='share'){const raw=token();run('UPDATE quotes SET token_hash=? WHERE id=?',hash(raw),id);audit(s.email,'quote.link_rotated',id);send(res,200,{token:raw});return true;}
   if(action==='pdf'&&m==='GET')return await sendQuotePdf(res,row,false);
  if(action==='resend'&&m==='POST'){if(row.status!=='offered'||serialize(row).total===null)fail('ส่งอีเมลได้เฉพาะใบเสนอราคาที่เสนอราคาแล้ว');const mail=await tryQuoteMail(row);audit(s.email,'quote.emailed:'+mail,id);send(res,200,{mail});return true;}
  if(m==='POST'&&action==='offer'){const b=await body(req);transaction(()=>{const r=q('SELECT * FROM quotes WHERE id=?',id);if(!['pending','offered'].includes(r.status)||r.version!==b.version)fail('สถานะเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่',409);const items=JSON.parse(r.items);if(!Array.isArray(b.prices)||b.prices.length!==items.length||!b.prices.every(v=>integer(v)))fail('กรุณากำหนดราคาทุกรายการ');if(!integer(b.shipping))fail('ค่าจัดส่งไม่ถูกต้อง');const expires=Date.parse(b.validUntil);if(!Number.isFinite(expires)||expires<Date.now()||expires>Date.now()+90*86400000)fail('วันหมดอายุต้องอยู่ภายใน 90 วัน');const optionalList=v=>v===undefined?null:(Array.isArray(v)&&v.length===items.length&&v.every(x=>typeof x==='string')?v:fail('ข้อมูลหน่วยหรือหมายเหตุรายการไม่ถูกต้อง'));const units=optionalList(b.units),remarks=optionalList(b.remarks);if(b.vat!==undefined&&typeof b.vat!=='boolean')fail('การคิดภาษีไม่ถูกต้อง');const vatRate=b.vat?0.07:0;let ref=row.ref;if(b.ref!==undefined){ref=text(b.ref,30);if(ref&&!/^[A-Za-z0-9][A-Za-z0-9\/._-]*$/.test(ref))fail('เลขที่ใบเสนอราคาใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข / - . _');}if(!ref)ref=nextRef();if(q('SELECT 1 FROM quotes WHERE ref=? AND id<>?',ref,id))fail('เลขที่ใบเสนอราคานี้ถูกใช้แล้ว',409);items.forEach((i,n)=>{i.unitPrice=b.prices[n];if(units)i.unit=text(units[n],20);if(remarks)i.remark=text(remarks[n],200);});const base=items.reduce((n,i)=>n+i.qty*i.unitPrice,0)+b.shipping,total=base+Math.round(base*vatRate);if(!Number.isSafeInteger(total)||total>10000000000)fail('ยอดรวมสูงเกินไป');run("UPDATE quotes SET items=?,shipping=?,vat_rate=?,ref=?,valid_until=?,admin_note=?,status='offered',version=version+1,updated_at=? WHERE id=?",JSON.stringify(items),b.shipping,vatRate,ref,new Date(expires).toISOString(),text(b.note,3000),now(),id);audit(s.email,'quote.offered',id);});const fresh=q('SELECT * FROM quotes WHERE id=?',id),mail=await tryQuoteMail(fresh);audit(s.email,'quote.emailed:'+mail,id);send(res,200,{...serialize(fresh),mail});return true;}
   if(m==='POST'&&action==='status'){const b=await body(req);transaction(()=>{const r=q('SELECT * FROM quotes WHERE id=?',id);if(r.version!==b.version)fail('สถานะเปลี่ยนแล้ว กรุณาโหลดข้อมูลใหม่',409);const allowed={pending:['cancelled'],offered:['cancelled'],confirmed:['processing','cancelled'],processing:['shipped','cancelled'],shipped:['completed'],completed:[],cancelled:[]};if(!allowed[r.status]?.includes(b.status))fail('ไม่สามารถเปลี่ยนสถานะนี้ได้',409);if(b.status==='shipped'&&(!text(b.tracking,150)||!text(b.carrier,100)))fail('กรุณาระบุผู้ขนส่งและเลขพัสดุ');if(b.status==='cancelled'&&['confirmed','processing'].includes(r.status)){for(const i of JSON.parse(r.items))if(i.productId&&i.reserved)run('UPDATE products SET stock=CASE WHEN stock IS NULL THEN NULL ELSE stock+? END,version=version+1,updated_at=? WHERE id=?',i.qty,now(),i.productId);}run('UPDATE quotes SET status=?,tracking=?,carrier=?,version=version+1,updated_at=? WHERE id=?',b.status,text(b.tracking,150)||r.tracking,text(b.carrier,100)||r.carrier,now(),id);audit(s.email,'order.'+b.status,id);});send(res,200,serialize(q('SELECT * FROM quotes WHERE id=?',id)));return true;}
  }
  if(p==='/api/admin/export'&&m==='GET'){send(res,200,{exportedAt:now(),posts:all('SELECT * FROM posts'),categories:all('SELECT * FROM categories'),products:all('SELECT * FROM products'),quotes:all('SELECT * FROM quotes').map(serialize),events:all('SELECT * FROM events'),cms:Object.fromEntries(['cms_documents','cms_revisions','cms_media','cms_portfolio','cms_banners','cms_blog_categories','cms_redirects','cms_migrations'].map(table=>[table,all('SELECT * FROM '+table)]))});return true;}
 }
 fail('ไม่พบข้อมูล',404);
 }catch(e){const status=e.status||((e.message||'').includes('UNIQUE constraint')?409:500);send(res,status,{error:status===500?'เกิดข้อผิดพลาด กรุณาลองใหม่':status===409&&!e.status?'SKU นี้ถูกใช้แล้ว':e.message});if(status===500)console.error('API failure:',e.message);}
 return true;
 }
 return {handle,db,cms,close:()=>db.close()};
}
const MAX_PRODUCT_IMAGES=10;
// `image` is always the cover; `images` (JSON) holds the whole gallery. If the cover was changed elsewhere (CSV import), it wins.
function productImages(row){let list=[];try{const parsed=JSON.parse(row.images||'[]');if(Array.isArray(parsed))list=parsed.filter(u=>typeof u==='string'&&u);}catch{}
 if(row.image)list=[row.image,...list.filter(u=>u!==row.image)];return list.slice(0,MAX_PRODUCT_IMAGES);}
module.exports={createBackend,passwordHash,hash,productImages,MAX_PRODUCT_IMAGES};
