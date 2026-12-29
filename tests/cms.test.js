const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),sharp=require('sharp'),cheerio=require('cheerio');
const {createServer}=require('../server'),{hash}=require('../backend');
async function fixture(fn){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bb-cms-'));const options={dataDir:dir,production:false,adminEmail:'cms@example.test',bootstrapHash:hash('cms-test'),bootstrapExpires:Date.now()+60000};const app=createServer(options);await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+app.server.address().port;let cookie='',csrf='';const call=async(p,m='GET',data,headers={})=>{const response=await fetch(origin+p,{method:m,redirect:'manual',headers:{Origin:origin,'Content-Type':'application/json','X-Requested-With':'BBWeb',Cookie:cookie,'X-CSRF-Token':csrf,...headers},body:data===undefined?undefined:JSON.stringify(data)});if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];const text=await response.text();let result;try{result=JSON.parse(text);}catch{result=text;}return {status:response.status,data:result,headers:response.headers};};const login=async()=>{await call('/api/auth/setup','POST',{email:'cms@example.test',password:'cms-local-test-password',token:'cms-test'});csrf=(await call('/api/auth/login','POST',{email:'cms@example.test',password:'cms-local-test-password'})).data.csrf;};try{await fn({app,call,login,dir,origin});}finally{await new Promise(r=>app.server.close(r));app.backend.close();fs.rmSync(dir,{recursive:true,force:true});}}

test('CMS shares authentication; drafts, previews, publication, section order, SEO and revisions persist',async()=>fixture(async({app,call,login})=>{
 for(const p of ['/api/admin/cms/dashboard','/api/admin/cms/documents/site','/api/admin/cms/media','/api/admin/cms/portfolio','/api/admin/cms/banners'])assert.equal((await call(p)).status,401,p);
 assert.equal((await call('/api/admin/cms/preview','POST',{page:'home'})).status,401);await login();
 const catalog=(await call('/api/admin/catalog')).data;const d=(await call('/api/admin/cms/dashboard')).data;assert.equal(d.pages,5);assert.equal(d.works,8);
 let doc=(await call('/api/admin/cms/documents/page-home')).data;assert.ok(doc.page.sections.length>=8);const data=doc.draft,hero=data.sections.find(s=>s.id==='home'),definition=doc.page.sections.find(s=>s.id==='home'),title=definition.fields.find(f=>f.label==='หัวข้อ');hero.fields.find(f=>f.key===title.key).value='หัวข้อใหม่ <script>doNotRun()</script>';
 assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data,version:doc.version},{'X-CSRF-Token':''})).status,403);
 assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data,version:doc.version},{Origin:'https://untrusted.test'})).status,403);
 let saved=await call('/api/admin/cms/documents/page-home','PUT',{data,version:doc.version,publish:false});assert.equal(saved.status,200);assert.ok(!(await call('/')).data.includes('หัวข้อใหม่'));
 const preview=await call('/api/admin/cms/preview','POST',{page:'home',data});assert.equal(preview.status,200);assert.ok(preview.data.html.includes('หัวข้อใหม่'));assert.equal(cheerio.load(preview.data.html)('script').length,0);assert.ok(preview.data.html.includes('&lt;script&gt;'));
 assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data,version:doc.version})).status,409);
 data.sections.find(s=>s.id==='partners').visible=false;{const first=data.sections.find(s=>s.id==='products');data.sections=[first,...data.sections.filter(s=>s!==first)];}data.seo={title:'SEO หน้าแรกใหม่',description:'คำอธิบายใหม่',og_title:'แชร์หน้าแรก',og_image:''};
 assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data,version:saved.data.version,publish:true})).status,400);
 saved=await call('/api/admin/cms/documents/page-home','PUT',{data,version:saved.data.version,publish:true,confirm:true});assert.equal(saved.status,200);
 const $=cheerio.load((await call('/')).data);assert.equal($('title').text(),'SEO หน้าแรกใหม่');assert.equal($('meta[property="og:title"]').attr('content'),'แชร์หน้าแรก');assert.equal($('main > section').first().attr('id'),'products');assert.ok($('#partners').is('[hidden]'));assert.ok($('h1').text().includes('<script>'));assert.equal($('h1 script').length,0);
 const rev=(await call('/api/admin/cms/revisions?key=page-home')).data.revisions;assert.equal(rev.length,2);
 const bad=structuredClone(data);bad.sections[0].fields[0].key='invalid';assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data:bad,version:saved.data.version})).status,400);
 assert.deepEqual((await call('/api/admin/catalog')).data,catalog);assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM cms_migrations').get().n,6);
 const global=(await call('/api/admin/cms/documents/seo')).data;global.draft.title='ชื่อเว็บไซต์เริ่มต้น';global.draft.description='คำอธิบายเริ่มต้น';global.draft.canonical='https://bbioplastweb-production.up.railway.app/';assert.equal((await call('/api/admin/cms/documents/seo','PUT',{data:global.draft,version:global.version,publish:true,confirm:true})).status,200);
 assert.equal(cheerio.load((await call('/')).data)('title').text(),'SEO หน้าแรกใหม่');data.seo.title='';data.seo.description='';assert.equal((await call('/api/admin/cms/documents/page-home','PUT',{data,version:saved.data.version,publish:true,confirm:true})).status,200);assert.equal(cheerio.load((await call('/')).data)('title').text(),'ชื่อเว็บไซต์เริ่มต้น');assert.equal(cheerio.load((await call('/contact')).data)('link[rel=canonical]').attr('href'),'https://bbioplastweb-production.up.railway.app/contact');
}));

test('CMS media validates and reencodes raster/SVG, deduplicates, blocks referenced deletion and updates company only on publish',async()=>fixture(async({app,call,login})=>{
 await login();const png=await sharp({create:{width:30,height:20,channels:4,background:'#006bdd'}}).png().toBuffer();
 const upload=()=>call('/api/admin/cms/media','POST',{name:'logo.png',data:png.toString('base64'),alt:'บริษัท'});const first=await upload();assert.equal(first.status,201);assert.equal(first.data.width,30);assert.equal((await upload()).data.id,first.data.id);assert.equal((await call('/api/admin/cms/media')).data.media.length,1);
 assert.equal((await call('/api/admin/cms/media','POST',{name:'evil.svg',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')})).status,400);
 assert.equal((await call('/api/admin/cms/media','POST',{name:'evil.svg',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.test/a"/></svg>').toString('base64')})).status,400);
 assert.equal((await call('/api/admin/cms/media','POST',{name:'bad.png',data:Buffer.from('<script>hello</script>').toString('base64')})).status,400);
 const svg=await call('/api/admin/cms/media','POST',{name:'safe.svg',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="blue"/></svg>').toString('base64')});assert.equal(svg.status,201);assert.equal(svg.data.mime,'image/png');
 let doc=(await call('/api/admin/cms/documents/site')).data;doc.draft.header_logo=first.data.url;doc.draft.footer_logo=first.data.url;doc.draft.favicon=first.data.url;doc.draft.company='บริษัท ทดสอบ CMS';doc.draft.phone='02-123-4567';doc.draft.email='contact@example.test';doc.draft.social=[{name:'YouTube',url:'https://youtube.com/@example'}];
 let saved=await call('/api/admin/cms/documents/site','PUT',{data:doc.draft,version:doc.version});assert.equal(saved.status,200);let page=(await call('/contact')).data;assert.equal(cheerio.load(page)('header .cms-logo').length,0);
 assert.equal((await call('/api/admin/cms/media/'+first.data.id,'DELETE',{confirm:true})).status,409);
 saved=await call('/api/admin/cms/documents/site','PUT',{data:doc.draft,version:saved.data.version,publish:true,confirm:true});assert.equal(saved.status,200);page=(await call('/contact')).data;const $=cheerio.load(page);assert.equal($('header .cms-logo').attr('src'),first.data.url);assert.equal($('footer .cms-logo').attr('src'),first.data.url);assert.ok(page.includes('contact@example.test'));assert.ok(page.includes('02-123-4567'));assert.equal($('link[rel=icon]').attr('href'),first.data.url);
 assert.equal((await call('/api/admin/cms/media/'+first.data.id,'PUT',{alt:'โลโก้บริษัท'})).status,200);assert.equal((await call('/api/admin/cms/media')).data.media.find(m=>m.id===first.data.id).alt,'โลโก้บริษัท');
 const media=await fetch('http://127.0.0.1:'+app.server.address().port+first.data.url);assert.equal(media.status,200);assert.equal(media.headers.get('content-type'),'image/png');assert.equal(media.headers.get('x-content-type-options'),'nosniff');
 assert.equal((await call('/api/admin/cms/media/'+svg.data.id,'DELETE',{confirm:true})).status,200);
 const bad=structuredClone(doc.draft);bad.header_logo='javascript:alert(1)';assert.equal((await call('/api/admin/cms/documents/site','PUT',{data:bad,version:saved.data.version})).status,400);
}));

test('portfolio drafts, gallery, safe details, slug redirects, banners and reversible deletion',async()=>fixture(async({app,call,login})=>{
 await login();const initial=(await call('/api/portfolio')).data.works;assert.equal(initial.length,8);assert.ok(initial.every(w=>w.source_url.startsWith('https://bbioplast.com/')));
 const input={title:'งานที่ทีมงานเพิ่ม',slug:'real-work',category:'ติดตั้ง',cover:'https://example.test/cover.png',gallery:[{url:'https://example.test/detail.png',alt:'รายละเอียด'}],content:'<h2>งานจริง</h2><p>รายละเอียด</p><img src="x" onerror="alert(1)"><script>alert(1)</script>',excerpt:'คำอธิบาย',project_date:'2569',status:'draft',sort_order:0,seo:{title:'SEO ผลงาน'}};
 let result=await call('/api/admin/cms/portfolio','POST',input);assert.equal(result.status,200);let w=result.data;assert.equal((await call('/works/real-work')).status,404);assert.equal((await call('/api/portfolio')).data.works.length,8);assert.equal((await call('/api/admin/cms/portfolio','POST',input)).status,409);
 assert.equal((await call('/api/admin/cms/portfolio/'+w.id,'PUT',{...w,status:'published'})).status,400);w=(await call('/api/admin/cms/portfolio/'+w.id,'PUT',{...w,status:'published',confirm:true})).data;assert.ok(!w.content.includes('onerror'));assert.ok(!w.content.includes('<script'));
 let $=cheerio.load((await call('/works/real-work')).data);assert.equal($('title').text(),'SEO ผลงาน');assert.equal($('.work-gallery-main').length,1);assert.ok($('.blog-prose').text().includes('งานจริง'));assert.equal((await call('/api/portfolio/real-work')).status,200);
 w=(await call('/api/admin/cms/portfolio/'+w.id,'PUT',{...w,slug:'real-work-new',confirm:true})).data;const redir=await call('/works/real-work');assert.equal(redir.status,301);assert.equal(redir.headers.get('location'),'/works/real-work-new');assert.equal((await call('/api/admin/cms/portfolio/'+w.id,'PUT',{...w,slug:'real-work',confirm:true})).status,409);
 const banner={title:'แบนเนอร์ใหม่',description:'แสดงบนหน้าปกเดิม',image:'https://example.test/banner.png',mobile_image:'https://example.test/mobile.png',button:'ติดต่อเรา',url:'/contact',page:'home',active:false,sort_order:0};assert.equal((await call('/api/admin/cms/banners','POST',banner)).status,200);assert.ok(!(await call('/')).data.includes('แบนเนอร์ใหม่'));
 let b=(await call('/api/admin/cms/banners')).data.banners[0];assert.equal((await call('/api/admin/cms/banners/'+b.id,'PUT',{...b,active:true})).status,400);assert.equal((await call('/api/admin/cms/banners/'+b.id,'PUT',{...b,active:true,confirm:true})).status,200);$=cheerio.load((await call('/')).data);assert.equal($('#home h1').text(),'แบนเนอร์ใหม่');assert.ok($('#home').hasClass('cms-custom-banner'));assert.equal($('main > section').length,8);
 b=(await call('/api/admin/cms/banners')).data.banners[0];assert.equal((await call('/api/admin/cms/banners/'+b.id,'DELETE',{version:b.version,confirm:true})).status,200);assert.equal((await call('/api/admin/cms/portfolio/'+w.id,'DELETE',{version:w.version,confirm:true})).status,200);assert.equal((await call('/works/real-work-new')).status,404);assert.ok(app.backend.db.prepare('SELECT deleted_at FROM cms_portfolio WHERE id=?').get(w.id).deleted_at);
}));

test('existing blog gains rich text, categories, scheduled publication and redirects without leaking drafts',async()=>fixture(async({app,call,login})=>{
 await login();assert.equal((await call('/api/admin/post-categories','POST',{name:'เทคนิค'})).status,200);
 let post=(await call('/api/admin/posts','POST',{title:'ความรู้',slug:'cms-blog',content:'<h2>หัวข้อ</h2><p><strong>เนื้อหา</strong><a href="javascript:alert(1)">ลิงก์</a></p><img src="https://example.test/a.png" onerror="alert(1)"><script>alert(1)</script>',format:'html',status:'published',category:'เทคนิค',published_at:new Date(Date.now()+3600000).toISOString(),seo:{title:'SEO บทความ',description:'รายละเอียด SEO',og_title:'แชร์บทความ'}})).data;
 assert.ok(post.id);assert.ok(!post.content.includes('onerror'));assert.ok(!post.content.includes('javascript:'));assert.equal((await call('/blog/cms-blog')).status,404);assert.equal((await call('/api/blog')).data.posts.length,0);
 post=(await call('/api/admin/posts/'+post.id,'PUT',{...post,seo:JSON.parse(post.seo),published_at:new Date(Date.now()-1000).toISOString()})).data;assert.equal((await call('/blog/cms-blog')).status,200);const $=cheerio.load((await call('/blog/cms-blog')).data);assert.equal($('title').text(),'SEO บทความ');assert.equal($('.blog-prose h2').text(),'หัวข้อ');assert.equal($('.blog-prose img').attr('onerror'),undefined);assert.equal($('meta[property="og:title"]').attr('content'),'แชร์บทความ');
 post=(await call('/api/admin/posts/'+post.id,'PUT',{...post,seo:JSON.parse(post.seo),slug:'cms-blog-new'})).data;assert.equal((await call('/blog/cms-blog')).headers.get('location'),'/blog/cms-blog-new');
 assert.equal((await call('/api/admin/post-categories/'+encodeURIComponent('เทคนิค'),'DELETE',{confirm:true})).status,409);assert.equal((await call('/api/admin/post-categories/'+encodeURIComponent('เทคนิค'),'PUT',{name:'ความรู้โรงงาน'})).status,200);post=(await call('/api/admin/posts')).data.posts[0];assert.equal(post.category,'ความรู้โรงงาน');
 assert.equal((await call('/api/admin/posts/'+post.id,'DELETE',{version:post.version,confirm:true})).status,200);assert.equal((await call('/api/blog')).data.posts.length,0);assert.ok(app.backend.db.prepare('SELECT deleted_at FROM posts WHERE id=?').get(post.id).deleted_at);
}));

test('CMS additive migration preserves an existing post and is idempotent after restart',()=>{
 const {DatabaseSync}=require('node:sqlite'),{createBackend}=require('../backend');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bb-cms-migration-'));const db=new DatabaseSync(path.join(dir,'commerce.sqlite'));db.exec("CREATE TABLE posts(id TEXT PRIMARY KEY,slug TEXT NOT NULL UNIQUE,title TEXT NOT NULL,excerpt TEXT NOT NULL DEFAULT '',content TEXT NOT NULL,cover TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'draft',version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,published_at TEXT)");db.prepare('INSERT INTO posts(id,slug,title,content,status,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?)').run('0123456789abcdef','old-post','บทความเดิม','# เนื้อหาเดิม','published','2025-01-01','2025-01-01','2025-01-01');db.close();let b;try{b=createBackend({dataDir:dir,production:false});assert.equal(b.db.prepare('SELECT content FROM posts WHERE slug=?').get('old-post').content,'# เนื้อหาเดิม');b.close();b=createBackend({dataDir:dir,production:false});assert.equal(b.db.prepare('SELECT COUNT(*) n FROM cms_migrations').get().n,6);assert.equal(b.db.prepare('SELECT COUNT(*) n FROM cms_portfolio').get().n,8);assert.equal(b.db.prepare('SELECT COUNT(*) n FROM posts').get().n,1);}finally{b?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('CMS text changes preserve inline typography, button icons and unchanged line breaks',()=>{
 const {inspect,applyPage}=require('../cms-pages');
 const html='<html><body><main><section id="home"><h1>อุปกรณ์ Automation<br class="desktop">สำหรับโรงงานพลาสติก</h1><p><strong>20+</strong><b>Years Experience</b><small>เริ่มธุรกิจ พ.ศ. 2548</small></p><a href="/products">ดูสินค้าทั้งหมด <span aria-hidden="true">→</span></a></section></main></body></html>';
 const {sections}=inspect(html),data={sections:sections.map(s=>({...s,fields:s.fields.map(f=>({...f,value:f.value.replace('20+','25+').replace('Automation','Robot').replace('ดูสินค้าทั้งหมด','เลือกอุปกรณ์')}))}))};
 const $=cheerio.load(applyPage(html,'home',data));assert.equal($('p strong').text(),'25+');assert.equal($('p b').text(),'Years Experience');assert.equal($('p small').text(),'เริ่มธุรกิจ พ.ศ. 2548');assert.equal($('h1 br.desktop').length,1);assert.ok($('h1').text().includes('Robot'));assert.equal($('a span[aria-hidden=true]').text(),'→');assert.equal($('a').text(),'เลือกอุปกรณ์ →');
 data.sections[0].fields.find(f=>f.value.includes('Robot')).value='<script>alert(1)</script>\nข้อความใหม่';const safe=cheerio.load(applyPage(html,'home',data));assert.equal(safe('h1 script').length,0);assert.ok(safe('h1').text().includes('<script>alert(1)</script>'));assert.equal(safe('h1 br').length,1);
});

test('CMS rejects invalid upload metadata before writing files and recovers an interrupted file registration',async()=>fixture(async({app,call,login,dir})=>{
 await login();const png=await sharp({create:{width:19,height:17,channels:4,background:'#e10092'}}).png().toBuffer(),data=png.toString('base64'),uploads=path.join(dir,'uploads');
 assert.equal((await call('/api/admin/cms/media','POST',{name:'valid.png',data,alt:'x'.repeat(251)})).status,400);assert.equal((await call('/api/admin/cms/media','POST',{name:'x'.repeat(181)+'.png',data})).status,400);assert.deepEqual(fs.readdirSync(uploads),[]);assert.equal(app.backend.db.prepare('SELECT COUNT(*) n FROM cms_media').get().n,0);
 const normalized=await sharp(png,{limitInputPixels:25000000,failOn:'warning'}).rotate().png().toBuffer(),id=require('node:crypto').createHash('sha256').update(normalized).digest('hex');fs.writeFileSync(path.join(uploads,id+'.png'),normalized);
 const saved=await call('/api/admin/cms/media','POST',{name:'valid.png',data,alt:'ภาพบริษัท'});assert.equal(saved.status,201);assert.equal(saved.data.id,id);assert.equal(saved.data.alt,'ภาพบริษัท');assert.equal(fs.readdirSync(uploads).length,1);assert.equal((await call('/api/admin/cms/media','POST',{name:'valid.png',data})).data.id,id);
}));

test('slow CMS and blog responses cannot overwrite the admin page selected later',async()=>{
 const vm=require('node:vm');for(const [loader,args,data]of [
  ['cmsDashboard',[],{}],['cmsSiteEditor',[undefined],{draft:{}}],['cmsPageList',[],{pages:[]}],['cmsPageEditor',['home'],{page:{}}],['cmsSEO',[],{draft:{}}],['cmsMedia',[],{media:[],used:0}],['cmsPortfolio',[],{works:[]}],['cmsBanners',[],{banners:[],pages:[]}],['renderBlogAdmin',[],{posts:[],categories:[]}]
 ]){let resolve,current=true,writes=0;const response=new Promise(r=>resolve=r),context=vm.createContext({window:{addEventListener(){}},view:{set innerHTML(value){writes++;}},api:()=>response});vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/admin-cms.js'),'utf8'),context);vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/admin-blog.js'),'utf8'),context);const pending=context[loader](...args,()=>current);current=false;resolve(data);await pending;assert.equal(writes,0,loader);}
});

test('new portfolio works get a date automatically and show newest first; editing keeps date and position',async()=>fixture(async({call,login})=>{
 await login();
 const mk=title=>({title,category:'x',cover:'',gallery:[],content:'<p>a</p>',excerpt:'',status:'published',confirm:true,seo:{}});
 const a=(await call('/api/admin/cms/portfolio','POST',mk('Auto A'))).data;
 assert.match(a.project_date,/^\d{4}-\d{2}-\d{2}$/);assert.equal(a.sort_order,0);
 await new Promise(r=>setTimeout(r,1100));
 const b=(await call('/api/admin/cms/portfolio','POST',mk('Auto B'))).data;
 let titles=(await call('/api/portfolio')).data.works.map(w=>w.title);
 assert.deepEqual(titles.slice(0,2),['Auto B','Auto A']);
 const edited=(await call('/api/admin/cms/portfolio/'+a.id,'PUT',{...a,title:'Auto A edited',confirm:true})).data;
 assert.equal(edited.project_date,a.project_date);assert.equal(edited.sort_order,a.sort_order);
 titles=(await call('/api/portfolio')).data.works.map(w=>w.title);
 assert.deepEqual(titles.slice(0,2),['Auto B','Auto A edited']);
}));

test('every cms* function called by the admin scripts is defined',()=>{
 const src=fs.readdirSync('public').filter(f=>/^admin.*\.js$/.test(f)).map(f=>fs.readFileSync(path.join('public',f),'utf8')).join('\n');
 const defined=new Set([...src.matchAll(/(?:function|const|let|var)\s+(cms[A-Za-z0-9_]*)/g)].map(m=>m[1]));
 const missing=[...new Set([...src.matchAll(/\b(cms[A-Za-z0-9_]*)\s*\(/g)].map(m=>m[1]))].filter(n=>!defined.has(n));
 assert.deepEqual(missing,[]);
});

test('rich text sanitizer keeps tables, quotes, rules, colours and YouTube embeds but drops everything unsafe',()=>{
 const {richHtml}=require('../cms-content');
 assert.equal(richHtml('<table><thead><tr><th>A</th></tr></thead><tbody><tr><td onclick="x()">1</td></tr></tbody></table>'),'<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>');
 assert.equal(richHtml('<blockquote>q</blockquote><hr>'),'<blockquote>q</blockquote><hr />');
 assert.equal(richHtml('<span style="color: rgb(214, 43, 58); font-size:99px; background:url(x)">x</span>'),'<span style="color:rgb(214, 43, 58)">x</span>');
 assert.equal(richHtml('<span style="color:expression(alert(1))">x</span>'),'<span>x</span>');
 assert.match(richHtml('<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" onload="x()"></iframe>'),/^<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/);
 assert.equal(richHtml('<iframe src="https://evil.example/x"></iframe>'),'');
 assert.equal(richHtml('<iframe src="https://www.youtube-nocookie.com/embed/../x"></iframe>'),'');
 assert.equal(richHtml('<script>alert(1)</script><p onclick="x()">ok</p>'),'<p>ok</p>');
 assert.equal(richHtml('<b><u><strike style="color: rgb(214, 43, 58);">x</strike></u></b>'),'<strong><u><s style="color:rgb(214, 43, 58)">x</s></u></strong>');
 assert.equal(richHtml('<div>one</div><div>two</div>'),'<p>one</p><p>two</p>');
 assert.equal(richHtml('<i>a</i>'),'<em>a</em>');
});
