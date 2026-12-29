(()=>{
const openLightbox=(imgs,start,onClose)=>{
 let n=start;const box=document.createElement('div');box.className='work-lightbox';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','ดูรูปภาพขนาดเต็ม');
 const many=imgs.length>1;
 box.innerHTML='<button type="button" class="work-lightbox-close" aria-label="ปิด">×</button>'+(many?'<button type="button" class="work-lightbox-nav prev" aria-label="รูปก่อนหน้า">‹</button><button type="button" class="work-lightbox-nav next" aria-label="รูปถัดไป">›</button><span class="work-lightbox-count"></span>':'')+'<img alt="">';
 const img=box.querySelector('img'),count=box.querySelector('.work-lightbox-count');
 const show=i=>{n=(i+imgs.length)%imgs.length;img.src=imgs[n].currentSrc||imgs[n].src;img.alt=imgs[n].alt||'';if(count)count.textContent=(n+1)+' / '+imgs.length;};
 const close=()=>{document.removeEventListener('keydown',key);box.remove();document.body.classList.remove('work-lightbox-open');previous?.focus?.();onClose&&onClose(n);};
 const key=e=>{if(e.key==='Escape')close();else if(many&&e.key==='ArrowLeft')show(n-1);else if(many&&e.key==='ArrowRight')show(n+1);};
 const previous=document.activeElement;
 box.onclick=e=>{if(e.target===box||e.target.closest('.work-lightbox-close'))close();else if(e.target.closest('.prev'))show(n-1);else if(e.target.closest('.next'))show(n+1);};
 let x0=null;box.addEventListener('touchstart',e=>{x0=e.touches[0].clientX;},{passive:true});box.addEventListener('touchend',e=>{if(x0===null||!many)return;const dx=e.changedTouches[0].clientX-x0;x0=null;if(Math.abs(dx)>50)show(n+(dx<0?1:-1));});
 document.addEventListener('keydown',key);document.body.classList.add('work-lightbox-open');document.body.append(box);show(n);box.querySelector('.work-lightbox-close').focus();
};
for(const root of document.querySelectorAll('[data-work-gallery]')){
 const track=root.querySelector('.work-gallery-track'),slides=[...track.children],urls=slides.map(f=>f.querySelector('.work-gallery-main')),thumbs=[...root.querySelectorAll('.work-gallery-thumb')],prev=root.querySelector('.prev'),next=root.querySelector('.next'),count=root.querySelector('.work-gallery-count');
 const lightbox=n=>openLightbox(urls,n,i=>{if(slides.length>1)go(i);});
 slides.forEach((f,i)=>{f.querySelector('.work-gallery-main').onclick=()=>lightbox(i);});
 if(slides.length<2)continue;
 let index=0;
 const go=n=>{n=Math.max(0,Math.min(slides.length-1,n));track.scrollTo({left:slides[n].offsetLeft-track.offsetLeft,behavior:'smooth'});};
 const sync=()=>{const w=track.clientWidth||1;index=Math.max(0,Math.min(slides.length-1,Math.round(track.scrollLeft/w)));count.textContent=(index+1)+' / '+slides.length;thumbs.forEach((t,i)=>t.classList.toggle('active',i===index));const box=thumbs[index]?.parentElement,t=thumbs[index];if(box&&t)box.scrollTo({left:t.offsetLeft-box.clientWidth/2+t.offsetWidth/2,behavior:'smooth'});prev.disabled=index===0;next.disabled=index===slides.length-1;};
 prev.hidden=next.hidden=false;
 prev.onclick=()=>go(index-1);next.onclick=()=>go(index+1);
 thumbs.forEach((t,i)=>t.onclick=()=>go(i));
 track.addEventListener('scroll',()=>{clearTimeout(track._t);track._t=setTimeout(sync,60);},{passive:true});
 root.tabIndex=0;root.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();go(index-1);}if(e.key==='ArrowRight'){e.preventDefault();go(index+1);}});
 sync();
}})();
