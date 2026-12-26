const descriptions={ 'suction-pad':['Suction Pad','ลูกยางดูดจับชิ้นงานสำหรับโรบอทและระบบสุญญากาศ'],'air-nipper':['Air Nipper','กรรไกรลมและอุปกรณ์ตัดแต่งชิ้นงานพลาสติก'],'runner-chuck':['Runner Chuck','อุปกรณ์จับชิ้นงานและรันเนอร์สำหรับโรงงานพลาสติก'],'minichuck':['Mini Chuck','อุปกรณ์ช่วยจับชิ้นงานขนาดเล็ก'],'air-cylinder':['Air Cylinder','กระบอกลมสำหรับเครื่องจักรและระบบนิวเมติก'],'sensor':['Sensor','เซ็นเซอร์ตรวจจับสำหรับระบบอัตโนมัติ'],'aluminium-profile':['Aluminium Profile','อลูมิเนียมโปรไฟล์และอุปกรณ์ประกอบโครงสร้าง'],'vacuum-generator':['Vacuum Generator','อุปกรณ์กำเนิดสุญญากาศสำหรับงานจับชิ้นงาน'],'suction-stem':['Suction Stem','ก้านจับลูกยางและอุปกรณ์เสริมสำหรับถ้วยดูด'],'bracket-support':['Bracket Support','ขายึดและอุปกรณ์รองรับชุดจับชิ้นงาน'],'fitting-specifications':['Fitting','ข้อต่อสำหรับระบบลมและนิวเมติก'],'limit-switch':['Limit Switch','ลิมิตสวิตช์สำหรับตรวจจับตำแหน่ง'],'manifold':['Manifold','ชุดแยกและกระจายลมสำหรับอุปกรณ์'],'shock-absorbers':['Shock Absorbers','อุปกรณ์ดูดซับแรงกระแทกสำหรับเครื่องจักร']};
const products=siteData.categories.map(p=>({...p,name:descriptions[p.slug][0],desc:descriptions[p.slug][1]}));
const modal=document.querySelector('#modal'),content=document.querySelector('#modal-content');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const external=(url,label,cls='button light')=>`<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const picture=(url,label,cls='catalog-image')=>`<img class="${cls}" src="${esc(url)}" alt="${esc(label)}" loading="lazy" decoding="async">`;
function show(html,wide=false){if(modal.open)modal.close();modal.classList.toggle('wide',wide);content.innerHTML=html;modal.showModal();}
function detail(p){show(`${picture(p.image,p.name,'detail-image')}<p class="eyebrow">INDUSTRIAL PRODUCTS</p><h2>${esc(p.name)}</h2><p>${esc(p.desc)}</p><p>เลือกชมรุ่นสินค้าและรายละเอียดในแคตตาล็อก หรือติดต่อทีมงานเพื่อตรวจสอบขนาด ราคา และสต็อกก่อนสั่งซื้อ</p><div class="dialog-actions">${external(p.url,'ดูแคตตาล็อกสินค้า →')}<button class="button" id="product-quote">ขอใบเสนอราคา</button></div>`);document.querySelector('#product-quote').onclick=()=>contact(p.name);}
function contact(product=''){const company=window.CMSSite||{company:'ห้างหุ้นส่วนจำกัด บี แอนด์ บี ไบโอพลาสเทค',phone:'02-288-0520',mobile:'087-482-5089',address:'85/20 หมู่ 5 ต.บางพูน อ.เมืองปทุมธานี จ.ปทุมธานี 12000',hours:'จันทร์–ศุกร์ 10:00–16:00 น. ยกเว้นวันหยุดนักขัตฤกษ์',line:'https://lin.ee/v1GsH8N',facebook:'https://www.facebook.com/BB.BioplastTech'};show(`<p class="eyebrow">B&B BIOPLAST TECH</p><h2>ปรึกษาและขอใบเสนอราคา</h2><p>ติดต่อฝ่ายบริการลูกค้า ${esc(company.hours)}</p>${product?`<p class="selected-product">สินค้าที่สนใจ: <strong>${esc(product)}</strong></p>`:''}<div class="dialog-actions">${external(company.line||'/contact','สอบถามทาง LINE →','button')}<a class="button light" href="tel:${esc(company.mobile.replace(/[^+0-9]/g,''))}">โทร ${esc(company.mobile)}</a></div><div class="dialog-actions"><a class="button" href="/shop?request=${encodeURIComponent(product)}">ส่งคำขอใบเสนอราคาออนไลน์ →</a></div><div class="contact-info"><p><strong>โทรศัพท์ / แฟกซ์</strong><br><a href="tel:${esc(company.phone.replace(/[^+0-9]/g,''))}">${esc(company.phone)}</a></p><p><strong>${esc(company.company)}</strong><br>${esc(company.address)}</p>${external(company.facebook||'/contact','ติดตามข่าวสารทาง Facebook →','text-button')}</div>`);}
function info(type){if(type==='articles'){show(`<p class="eyebrow">KNOWLEDGE & NEWS</p><h2>บทความและข่าวประชาสัมพันธ์</h2><div class="article-list">${siteData.articles.map(a=>external(a.url,a.title+' →','article-link')).join('')}</div><div class="dialog-actions">${external('https://bbioplast.com/blog/','ข่าวประชาสัมพันธ์ทั้งหมด →')}</div>`);return;}const messages={privacy:['ความเป็นส่วนตัว','ระบบขอใบเสนอราคาเก็บชื่อ บริษัท อีเมล โทรศัพท์ ที่อยู่ และรายละเอียดคำขอเพื่อให้ทีมงานติดต่อและดำเนินการสั่งซื้อ บัญชีผู้ดูแลใช้คุกกี้สำหรับเข้าสู่ระบบ คุณสามารถติดต่อทีมงานเพื่อขอแก้ไขหรือลบข้อมูลได้ ปุ่ม LINE, Facebook และแคตตาล็อกจะเปิดบริการภายนอก ซึ่งมีนโยบายความเป็นส่วนตัวของตนเอง เว็บไซต์โหลดภาพสินค้าจาก bbioplast.com และแบบอักษรจาก Google Fonts ผู้ให้บริการโฮสติ้งอาจเก็บบันทึกการเข้าถึงเพื่อการทำงานและความปลอดภัย'],terms:['เงื่อนไขการใช้งาน','ข้อมูลสินค้าและบริษัทอ้างอิงจาก bbioplast.com กรุณาตรวจสอบรุ่น ขนาด คุณสมบัติ ราคา สต็อก และเงื่อนไขการซื้อกับทีมงานก่อนสั่งซื้อ ข้อมูลในเว็บไซต์ไม่ใช่ใบเสนอราคา']};show(`<h2>${messages[type][0]}</h2><p>${messages[type][1]}</p>`);}
document.querySelectorAll('[data-contact]').forEach(b=>b.onclick=()=>contact());document.querySelectorAll('[data-info]').forEach(b=>b.onclick=()=>info(b.dataset.info));
document.querySelector('.close').onclick=()=>modal.close();modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();}});
let current=0;const categoryCounts=new Map(),categoryCovers=new Map();const featureProducts=products.slice(0,8);function feature(index){current=(index+featureProducts.length)%featureProducts.length;const p=featureProducts[current];document.querySelector('#feature-category').href='/products?category='+encodeURIComponent(p.slug);document.querySelector('#feature-name').textContent=p.name.toUpperCase();document.querySelector('#feature-subtitle').textContent=p.desc;const pic=document.querySelector('#feature-picture');pic.setAttribute('aria-label',p.name);pic.style.background='none';pic.innerHTML=picture(categoryCovers.get(p.slug)||p.image,p.name,'featured-product-image');const count=categoryCounts.get(p.slug);document.querySelector('#feature-specs').innerHTML='<div><dt>หมวดหมู่</dt><dd>: &nbsp; '+p.name+'</dd></div><div><dt>สินค้าในหมวด</dt><dd>: &nbsp; '+(count===undefined?'ดูในหน้าสินค้า':count.toLocaleString('th-TH')+' รายการ')+'</dd></div>';window.homeCategory={slug:p.slug,name:p.name};document.dispatchEvent(new CustomEvent('home-category',{detail:window.homeCategory}));document.querySelector('#feature-dots').innerHTML=featureProducts.map((p,i)=>`<button class="${i===current?'selected':''}" data-slide="${i}" aria-label="แสดง ${p.name}" aria-pressed="${i===current}"></button>`).join('');document.querySelectorAll('[data-slide]').forEach(b=>b.onclick=()=>feature(Number(b.dataset.slide)));}
document.querySelector('.prev').onclick=()=>feature(current-1);document.querySelector('.next').onclick=()=>feature(current+1);feature(0);fetch('/api/catalog').then(r=>r.ok?r.json():Promise.reject()).then(c=>{for(const p of c.products){categoryCounts.set(p.category_id,(categoryCounts.get(p.category_id)||0)+1);if(!categoryCovers.has(p.category_id)&&/^(https:\/\/|\/media\/[a-f0-9]{64}\.png$)/i.test(p.image||''))categoryCovers.set(p.category_id,p.image);}feature(current);}).catch(()=>{});


const designViewer=document.querySelector('#design-3d spline-viewer,#design-3d model-viewer');const designStatus=document.querySelector('.design-status');let designLoading=false;function loadDesignViewer(){if(designLoading)return;designLoading=true;const script=document.createElement('script');script.type='module';const own=designViewer.localName==='model-viewer';script.src=own?'/vendor/model-viewer.min.js':'https://unpkg.com/@splinetool/viewer@0.9.434/build/spline-viewer.js';script.onerror=()=>{designStatus.hidden=false;designStatus.innerHTML=own?'โหลดโมเดลไม่สำเร็จ':'โหลดโมเดลไม่สำเร็จ &nbsp; <a href="https://bbioplast.com/" target="_blank" rel="noopener noreferrer">ดูบนเว็บไซต์ต้นฉบับ</a>';};if(own){designStatus.hidden=false;designStatus.textContent='กำลังโหลดโมเดล 3D…';}if(own)designViewer.addEventListener('error',()=>{designStatus.hidden=false;designStatus.textContent='โหลดโมเดลไม่สำเร็จ';},{once:true});designViewer.addEventListener('load',()=>{designStatus.hidden=true;},{once:true});document.head.append(script);}if(designViewer){if('IntersectionObserver' in window){const designObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){loadDesignViewer();designObserver.disconnect();}},{rootMargin:'300px'});designObserver.observe(designViewer);}else{loadDesignViewer();}}

// Toolbar for the home-page 3D model (only for our own GLB viewer, not the Spline fallback).
(() => {
  const viewer = document.querySelector('#design-3d model-viewer');
  if (!viewer) return;
  const box = viewer.parentElement;
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const icons = {
    in: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5M8 11h6M11 8v6',
    out: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4.5 4.5M8 11h6',
    reset: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5',
    play: 'M8 5.5 18.5 12 8 18.5Z',
    pause: 'M8 5v14M16 5v14',
    full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'
  };
  const bar = document.createElement('div');
  bar.className = 'model-tools';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'เครื่องมือดูโมเดล 3 มิติ');
  bar.hidden = true;
  const button = (action, label, content) => `<button type="button" data-tool="${action}" aria-label="${label}" title="${label}">${content}</button>`;
  bar.innerHTML = button('in', 'ซูมเข้า', icon(icons.in)) + button('out', 'ซูมออก', icon(icons.out)) + '<span class="model-tools-gap"></span>' +
    button('front', 'มุมด้านหน้า', 'หน้า') + button('side', 'มุมด้านข้าง', 'ข้าง') + button('top', 'มุมด้านบน', 'บน') + '<span class="model-tools-gap"></span>' +
    button('spin', 'หมุนอัตโนมัติ', '') + button('reset', 'รีเซ็ตมุมมอง', icon(icons.reset)) +
    (document.fullscreenEnabled ? button('full', 'เต็มจอ', icon(icons.full)) : '');
  box.append(bar);

  const spin = bar.querySelector('[data-tool="spin"]');
  const spinsByDefault = viewer.hasAttribute('auto-rotate');
  const setSpin = on => {
    viewer.toggleAttribute('auto-rotate', on);
    spin.setAttribute('aria-pressed', String(on));
    spin.innerHTML = icon(on ? icons.pause : icons.play);
  };
  setSpin(spinsByDefault);
  const aim = orbit => {
    viewer.cameraOrbit = orbit;
    viewer.cameraTarget = 'auto auto auto';
    viewer.fieldOfView = 'auto';
    viewer.resetTurntableRotation?.(0);
  };
  const views = { front: '0deg 90deg auto', side: '90deg 90deg auto', top: '0deg 0deg auto' };
  const actions = {
    in: () => viewer.zoom(5),
    out: () => viewer.zoom(-5),
    spin: () => setSpin(!viewer.hasAttribute('auto-rotate')),
    reset: () => { aim('0deg 75deg auto'); setSpin(spinsByDefault); },
    full: () => { if (document.fullscreenElement) document.exitFullscreen(); else box.requestFullscreen().catch(() => {}); }
  };
  bar.addEventListener('click', event => {
    const tool = event.target.closest('[data-tool]')?.dataset.tool;
    if (!tool) return;
    viewer.interactionPrompt = 'none'; // the wiggling hand hint would fight the chosen view
    if (views[tool]) { setSpin(false); aim(views[tool]); } else actions[tool]();
  });
  viewer.addEventListener('load', () => { bar.hidden = false; }, { once: true });
})();
