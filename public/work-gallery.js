(()=>{for(const root of document.querySelectorAll('[data-work-gallery]')){
 const track=root.querySelector('.work-gallery-track'),slides=[...track.children],thumbs=[...root.querySelectorAll('.work-gallery-thumb')],prev=root.querySelector('.prev'),next=root.querySelector('.next'),count=root.querySelector('.work-gallery-count');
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
