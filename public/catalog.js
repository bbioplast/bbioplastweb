(()=>{
  const root=document.querySelector('#products'),search=root.querySelector('#catalog-search'),headerSearch=document.querySelector('#search'),results=root.querySelector('#catalog-results'),message=root.querySelector('#catalog-message'),categories=root.querySelector('#catalog-categories'),sort=root.querySelector('#catalog-sort');
  const dialog=document.querySelector('#product-dialog');
  function show(html){dialog.querySelector('#product-dialog-content').innerHTML=html;dialog.showModal();}
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
  search.value=new URLSearchParams(location.search).get('q')||'';
  let catalog={products:[],categories:[]},selected='',loaded=false,categoryNames=new Map(),categoryCounts=new Map(),searchText=new Map(),byName=[],byPopular=[];
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const name=id=>categoryNames.get(id)||'Automation';
  function categoryButtons(){categories.innerHTML=[{id:'',name:'สินค้าทั้งหมด'},...catalog.categories].map(c=>`<button type="button" data-category="${escape(c.id)}" aria-pressed="${selected===c.id}"><span>${escape(c.name)}</span><span class="catalog-category-count">${c.id?(categoryCounts.get(c.id)||0):catalog.products.length}</span></button>`).join('');}
  const PAGE=24;let matchList=[],shown=0,card=()=>'';
  const more=root.querySelector('#catalog-more');
  function showMore(){
    const next=matchList.slice(shown,shown+PAGE);
    results.insertAdjacentHTML('beforeend',next.map(card).join(''));
    results.querySelectorAll('.catalog-item:nth-last-child(-n+'+next.length+') img').forEach(img=>img.addEventListener('error',()=>{img.hidden=true;const fallback=document.createElement('span');fallback.className='catalog-placeholder';fallback.textContent='B&B';img.after(fallback);},{once:true}));
    shown+=next.length;
    const left=matchList.length-shown;
    more.hidden=matchList.length<=PAGE;
    more.querySelector('.catalog-more-status').textContent=`แสดง ${shown} จาก ${matchList.length} รายการ`;
    const btn=more.querySelector('button');btn.hidden=left<=0;btn.textContent=`แสดงเพิ่ม ${Math.min(PAGE,left)} รายการ`;
  }
  more.querySelector('button').addEventListener('click',()=>{const first=shown;showMore();const el=results.querySelectorAll('.catalog-item')[first];if(el){const a=el.querySelector('h3 a');if(a)a.focus({preventScroll:true});}});
  function render(){
    if(!loaded)return;
    const term=search.value.trim().toLocaleLowerCase();
    const matches=(sort.value==='popular'?byPopular:byName).filter(p=>(!selected||p.category_id===selected)&&searchText.get(p.id).includes(term));
    root.querySelector('#catalog-current').textContent=selected?name(selected):'สินค้าทั้งหมด';
    root.querySelector('#catalog-count').textContent=`พบ ${matches.length} รายการ จากสินค้าทั้งหมด ${catalog.products.length} รายการ`;
    root.querySelector('#catalog-clear').hidden=!search.value;
    categoryButtons();message.hidden=matches.length>0;
    root.querySelector('#catalog-retry').hidden=true;root.querySelector('#catalog-reset').hidden=false;
    if(!matches.length){message.querySelector('h3').textContent=term?'ไม่พบสินค้าที่ตรงกับคำค้นหา':'ยังไม่มีรุ่นสินค้าในหมวดนี้';message.querySelector('p').textContent='ลองเลือกหมวดหมู่อื่น หรือส่งรุ่นและคุณสมบัติที่ต้องการให้ทีมงานช่วยจัดหา';message.querySelector('a').href='/shop?request='+encodeURIComponent(search.value||(selected?name(selected):''));}
    card=p=>{const href='/products/'+encodeURIComponent(p.sku),status=p.stock===null?['จัดหาตามคำขอ','is-request']:p.stock===0?['สอบถามระยะเวลาจัดส่ง','is-wait']:['มีของพร้อมส่ง','is-ready'],hasImage=/^(https:\/\/|\/media\/[a-f0-9]{64}\.png$)/i.test(p.image);return `<article class="catalog-item"><div class="catalog-item-image"><a class="pc-image-link" href="${href}" tabindex="-1" aria-hidden="true">${hasImage?`<img src="${escape(p.image)}" alt="" loading="lazy" width="320" height="320">`:'<span class="catalog-placeholder">B&B<small>BIOPLAST TECH</small></span>'}</a><div class="pc-badges">${p.popular?'<span class="pc-pill is-popular">★ ยอดนิยม</span>':''}<span class="pc-pill ${status[1]}">${status[0]}</span></div></div><div class="catalog-item-copy"><h3><a href="${href}">${escape(p.name)}</a></h3><div class="pc-meta"><span class="catalog-item-sku">รหัสรุ่น ${escape(p.sku)}</span><span class="catalog-item-category">${escape(name(p.category_id))}</span></div><p class="catalog-item-description">${escape(p.description||'สอบถามรายละเอียดและคุณสมบัติสินค้าเพิ่มเติมกับทีมงาน')}</p><p class="quotation-reference pc-price">${QuoteCart.money(p.price)}${p.price===null?'':' <small>/ ชิ้น · ราคาอ้างอิง</small>'}</p>${QuoteCart.form(p,true)}</div></article>`;};
    matchList=matches;shown=0;results.innerHTML='';showMore();
  }
  function reset(){selected='';search.value='';if(headerSearch)headerSearch.value='';sort.value='name';render();}
  categories.addEventListener('click',event=>{const button=event.target.closest('[data-category]');if(!button)return;selected=button.dataset.category;render();});
  results.addEventListener('click',event=>{const button=event.target.closest('[data-details]');if(!button)return;const p=catalog.products.find(p=>p.id===button.dataset.details);if(!p)return;show(`${p.image?`<img class="detail-image" src="${escape(p.image)}" alt="${escape(p.name)}">`:''}<p class="eyebrow">${escape(name(p.category_id))}</p><h2>${escape(p.name)}</h2><p>รหัสรุ่น ${escape(p.sku)}</p><p style="white-space:pre-wrap">${escape(p.description||'สอบถามคุณสมบัติและรายละเอียดเพิ่มเติมกับทีมงาน')}</p><p>กรุณายืนยันราคาและระยะเวลาจัดส่งกับทีมงานก่อนสั่งซื้อ</p><p class="quotation-reference">${QuoteCart.money(p.price)}${p.price===null?'':' / ชิ้น · ราคาอ้างอิง'}</p>${QuoteCart.form(p)}<p><a class="text-button" href="/quotation-cart">ดูตะกร้าขอใบเสนอราคา →</a></p>`);});
  search.addEventListener('input',()=>{if(headerSearch)headerSearch.value=search.value;render();});headerSearch?.addEventListener('input',()=>{search.value=headerSearch.value;render();root.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});});sort.addEventListener('change',render);
  root.querySelector('#catalog-clear').onclick=()=>{search.value='';if(headerSearch)headerSearch.value='';render();search.focus();};root.querySelector('#catalog-reset').onclick=reset;
  async function load(){results.setAttribute('aria-busy','true');message.hidden=true;root.querySelector('#catalog-count').textContent='กำลังโหลดสินค้า…';try{const response=await fetch('/api/catalog');if(!response.ok)throw Error('Unavailable');catalog=await response.json();QuoteCart.setCatalog(catalog);categoryNames=new Map(catalog.categories.map(c=>[c.id,c.name]));{const wanted=new URLSearchParams(location.search).get('category');if(wanted&&categoryNames.has(wanted))selected=wanted;}categoryCounts=new Map();searchText=new Map();for(const p of catalog.products){categoryCounts.set(p.category_id,(categoryCounts.get(p.category_id)||0)+1);searchText.set(p.id,[p.name,p.sku,p.description,name(p.category_id)].join(' ').toLocaleLowerCase());}byName=[...catalog.products].sort((a,b)=>a.name.localeCompare(b.name,'th',{numeric:true}));byPopular=[...byName].sort((a,b)=>Number(!!b.popular)-Number(!!a.popular));loaded=true;render();}catch{loaded=false;root.querySelector('#catalog-count').textContent='ยังโหลดรายการสินค้าไม่ได้';message.hidden=false;message.querySelector('h3').textContent='โหลดรายการสินค้าไม่สำเร็จ';message.querySelector('p').textContent='ลองใหม่อีกครั้ง หรือส่งรายการที่ต้องการให้ทีมงานช่วยดูแล';root.querySelector('#catalog-reset').hidden=true;root.querySelector('#catalog-retry').hidden=false;}finally{results.setAttribute('aria-busy','false');}}
  root.querySelector('#catalog-retry').onclick=load;load();
})();
