const statusNames={pending:'รอเสนอราคา',offered:'เสนอราคาแล้ว',confirmed:'ยืนยันสั่งซื้อ',processing:'กำลังดำเนินการ',shipped:'จัดส่งแล้ว',completed:'เสร็จสมบูรณ์',cancelled:'ยกเลิก'};
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>n===null?'ขอใบเสนอราคา':new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(n/100);
const date=s=>s?new Date(s).toLocaleString('th-TH',{dateStyle:'medium',timeStyle:'short'}):'—';
const pill=s=>`<span class="pill ${escape(s)}">${escape(statusNames[s]||s)}</span>`;
let csrf='';
const googleLogo='<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
const googleButton=(next='/account')=>`<a class="google-btn" href="/auth/google/start?next=${encodeURIComponent(next)}">${googleLogo}<span>เข้าสู่ระบบด้วย Google</span></a>`;
async function api(url,method='GET',data){const response=await fetch(url,{method,headers:{'Content-Type':'application/json','X-Requested-With':'BBWeb','X-CSRF-Token':csrf},body:data===undefined?undefined:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Object.assign(new Error(result.error||'เกิดข้อผิดพลาด'),{status:response.status});return result;}
function errorAt(el,error){el.hidden=false;el.className='notice error';el.textContent=error.message||error;}
function cents(v){if(v===''||v===null)return null;const n=Number(v);if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100)))throw Error('กรุณากรอกราคาให้ถูกต้อง');return Math.round(n*100);}
