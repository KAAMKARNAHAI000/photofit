// PhotoFit — everything in the browser. Photos never go to a server.
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];

function loadImage(file){return new Promise((res,rej)=>{const img=new Image();const url=URL.createObjectURL(file);
  img.onload=()=>{URL.revokeObjectURL(url);res(img)};img.onerror=rej;img.src=url;});}

// Center-crop to an exact pixel-size canvas on a white background
function drawSized(img,w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const x=c.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,w,h);
  const ta=w/h, ia=img.naturalWidth/img.naturalHeight;
  let sw,sh,sx,sy;
  if(ia>ta){sh=img.naturalHeight;sw=sh*ta;sx=(img.naturalWidth-sw)/2;sy=0;}
  else{sw=img.naturalWidth;sh=sw/ta;sx=0;sy=(img.naturalHeight-sh)/2;}
  x.imageSmoothingQuality='high';x.drawImage(img,sx,sy,sw,sh,0,0,w,h);
  return c;
}
const toBlob=(c,q)=>new Promise(r=>c.toBlob(r,'image/jpeg',q));

// Adjust JPEG quality into the exact KB range (below the minimum is also rejected!)
async function fitKB(canvas,minKB,maxKB){
  const min=minKB*1024,max=maxKB*1024;
  let c=canvas,best=null;
  for(let scale=0;scale<6;scale++){
    let lo=0.05,hi=1;best=null;
    for(let i=0;i<14;i++){
      const q=(lo+hi)/2,b=await toBlob(c,q);
      // Find the best quality inside the range; do not stop at the first match
      if(b.size>max){hi=q;}else{if(!best||b.size>best.size)best=b;lo=q;}
    }
    if(best)break;
    // Still too big at lowest quality (very noisy photo) — shrink dimensions a little
    const nc=document.createElement('canvas');
    nc.width=Math.max(60,Math.round(c.width*0.8));nc.height=Math.max(30,Math.round(c.height*0.8));
    const x=nc.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,nc.width,nc.height);
    x.drawImage(c,0,0,nc.width,nc.height);c=nc;
  }
  if(!best)best=await toBlob(c,0.05);
  if(best.size<min){
    const b=await toBlob(c,1);
    if(b.size>best.size&&b.size<=max)best=b;
  }
  if(best.size<min)best=await padJPEG(best,min+512);
  return best;
}
// If the file is below the minimum KB, pad with a JPEG comment (photo stays unchanged)
async function padJPEG(blob,target){
  const buf=new Uint8Array(await blob.arrayBuffer());
  let need=target-buf.length;if(need<=0)return blob;
  const parts=[buf.slice(0,2)]; // SOI
  while(need>0){
    let seg=Math.min(need,65533);
    if(need-seg>0&&need-seg<4)seg-=4-(need-seg); // last piece must not be under 4, or the JPEG will break
    if(seg<4){ // only 1-3 bytes needed — a comment segment is at least 4, pad a little extra
      const head=new Uint8Array(4);head[0]=0xFF;head[1]=0xFE;head[2]=0;head[3]=2;
      parts.push(head);break;
    }
    const head=new Uint8Array(4);head[0]=0xFF;head[1]=0xFE;
    head[2]=((seg-2)>>8)&0xFF;head[3]=(seg-2)&0xFF;
    parts.push(head,new Uint8Array(seg-4).fill(0x20));need-=seg;
  }
  parts.push(buf.slice(2));
  return new Blob(parts,{type:'image/jpeg'});
}
async function process(file,spec){
  const img=await loadImage(file);
  const canvas=drawSized(img,spec.w,spec.h);
  const blob=await fitKB(canvas,spec.minKB,spec.maxKB);
  return{blob,canvas,kb:blob.size/1024};
}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);}

// ---- Small ZIP maker (store method, no library) ----
const CRC=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0;}
  return buf=>{let c=0xFFFFFFFF;for(const b of buf)c=t[(c^b)&0xFF]^(c>>>8);return(c^0xFFFFFFFF)>>>0;};})();
async function makeZip(files){ // [{name,blob}]
  const enc=new TextEncoder();let offset=0;const parts=[],central=[];
  for(const f of files){
    const data=new Uint8Array(await f.blob.arrayBuffer()),name=enc.encode(f.name),crc=CRC(data);
    const head=new DataView(new ArrayBuffer(30));
    head.setUint32(0,0x04034b50,true);head.setUint16(4,20,true);head.setUint32(14,crc,true);
    head.setUint32(18,data.length,true);head.setUint32(22,data.length,true);head.setUint16(26,name.length,true);
    parts.push(new Uint8Array(head.buffer),name,data);
    const cen=new DataView(new ArrayBuffer(46));
    cen.setUint32(0,0x02014b50,true);cen.setUint16(4,20,true);cen.setUint16(6,20,true);
    cen.setUint32(16,crc,true);cen.setUint32(20,data.length,true);cen.setUint32(24,data.length,true);
    cen.setUint16(28,name.length,true);cen.setUint32(42,offset,true);
    central.push(new Uint8Array(cen.buffer),name);
    offset+=30+name.length+data.length;
  }
  const cenSize=central.reduce((s,p)=>s+p.length,0);
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);
  end.setUint32(12,cenSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...central,new Uint8Array(end.buffer)],{type:'application/zip'});
}

// ---- Slot UI: choose file -> process instantly -> status ----
function setupSlot(el,spec,onDone){
  const input=el.querySelector('input[type=file]'),img=el.querySelector('img'),
        st=el.querySelector('.st'),btn=el.querySelector('.pick'),dlOne=el.querySelector('.dl-one'),
        pasteBtn=el.querySelector('.paste-one');
  btn.addEventListener('click',()=>{window._pfActiveSlot=el;input.click();});
  if(pasteBtn)pasteBtn.addEventListener('click',async()=>{
    window._pfActiveSlot=el;
    let file=null;
    try{
      if(navigator.clipboard?.read)for(const item of await navigator.clipboard.read()){
        const type=item.types.find(t=>t.startsWith('image/'));
        if(type){file=new File([await item.getType(type)],'pasted-photo.'+type.split('/')[1],{type});break;}
      }
    }catch(e){}
    if(file)el._handleFile(file);
    else{st.textContent='📋 Paste did not work — first copy a photo, then press Ctrl+V. Or use Select Photo.';st.className='st bad';}
  });
  // Separate download for every file — no need to open a ZIP on mobile
  if(dlOne)dlOne.addEventListener('click',()=>{if(el._result)download(el._result.blob,el._result.name);});
  input.addEventListener('change',()=>{
    const file=input.files[0];input.value=''; // choosing the same file again will still work
    if(file)el._handleFile(file);
  });
  el._handleFile=async(file)=>{
    // Clear the old result — so an old photo cannot download after an error
    el._result=null;el.classList.remove('filled');
    if(dlOne){dlOne.disabled=true;dlOne.textContent='⬇️ Download This File';}
    if(onDone)onDone();
    st.textContent='Making it…';st.className='st';
    try{
      const r=await process(file,spec);
      img.src=URL.createObjectURL(r.blob);img.style.display='block';
      el.classList.add('filled');
      const inRange=r.kb>=spec.minKB&&r.kb<=spec.maxKB;
      st.textContent=(inRange?'✅ Ready — ':'⚠️ Check the size — ')+r.kb.toFixed(1)+' KB ('+spec.w+'×'+spec.h+' px)';
      st.className='st '+(inRange?'ok':'bad');
      el._result={name:spec.file,blob:r.blob,canvas:r.canvas};
      if(dlOne){dlOne.disabled=false;dlOne.textContent='⬇️ Download '+spec.file;}
      if(onDone)onDone();
    }catch(e){st.textContent='❌ Could not open the photo — try a JPG or PNG photo (convert iPhone HEIC photos to JPG first)';st.className='st bad';}
  };
}
// Ctrl+V paste: into the last chosen slot, otherwise the first empty slot
document.addEventListener('paste',e=>{
  const slots=$$('.slot');if(!slots.length)return;
  const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));
  if(!f)return;
  const target=(window._pfActiveSlot&&document.contains(window._pfActiveSlot))?window._pfActiveSlot
    :(slots.find(s=>!s._result)||slots[0]);
  if(target._handleFile){e.preventDefault();target._handleFile(f);}
});
function slotHTML(icon,title,desc,accept='image/*'){
  return `<div class="slot"><div class="ic">${icon}</div><h4>${title}</h4><small>${desc}</small>
  <img alt=""><input type="file" accept="${accept}" hidden>
  <button class="btn pick" type="button">📷 Select Photo</button>
  <button class="btn ghost paste-one" type="button">📋 Paste Photo</button><div class="st"></div>
  <button class="btn small dl-one" type="button" disabled>⬇️ Download This File</button>
  <div class="dl-hint">📱 On mobile, tap this button — no need to open a ZIP</div></div>`;
}

// ================= PAGE: Form Pack (home) =================
const IBPS={photo:{w:200,h:230,minKB:20,maxKB:50,file:'photo.jpg'},
  signature:{w:140,h:60,minKB:10,maxKB:20,file:'signature.jpg'},
  thumb:{w:240,h:240,minKB:20,maxKB:50,file:'thumb-impression.jpg'},
  declaration:{w:800,h:400,minKB:50,maxKB:100,file:'declaration.jpg'}};
function initPack(){
  const box=$('#pack-slots');if(!box)return;
  box.innerHTML=slotHTML('🧑','Photo','20–50 KB • 200×230 px')
    +slotHTML('✍️','Signature','10–20 KB • 140×60 px')
    +slotHTML('👍','Thumb Impression','20–50 KB • 240×240 px')
    +slotHTML('📝','Declaration','50–100 KB • 800×400 px');
  const specs=[IBPS.photo,IBPS.signature,IBPS.thumb,IBPS.declaration];
  const slots=$$('#pack-slots .slot'),zipBtn=$('#zip-btn');
  const refresh=()=>{const done=slots.filter(s=>s._result).length;
    zipBtn.disabled=done===0;zipBtn.textContent=done?`📦 All Together as ZIP — for PC (${done} files)`:'📦 All Together as ZIP — for PC';};
  slots.forEach((el,i)=>setupSlot(el,specs[i],refresh));
  zipBtn.addEventListener('click',async()=>{
    const files=slots.filter(s=>s._result).map(s=>s._result);
    download(await makeZip(files),'photofit-pack.zip');
  });
}

// ================= PAGE: Signature Resize =================
const SIG_SPECS={ssc:{w:709,h:236,minKB:10,maxKB:20,file:'ssc-signature.jpg',label:'SSC Signature 10–20 KB'},
  ibps:{w:140,h:60,minKB:10,maxKB:20,file:'ibps-signature.jpg',label:'IBPS Signature 10–20 KB'},
  railway:{w:280,h:120,minKB:30,maxKB:49,file:'railway-signature.jpg',label:'Railway Signature 30–49 KB'},
  neet:{w:400,h:160,minKB:10,maxKB:100,file:'neet-signature.jpg',label:'NEET Signature 10–100 KB'},
  pan:{w:354,h:157,minKB:2,maxKB:10,file:'pan-signature.jpg',label:'PAN Signature max 10 KB'}};
function initSignature(){
  const box=$('#sig-slot');if(!box)return;
  const sel=$('#exam-sel');
  const render=()=>{box.innerHTML=slotHTML('✍️',SIG_SPECS[sel.value].label,'A signature in black pen on white paper works best');
    setupSlot(box.firstElementChild,SIG_SPECS[sel.value]);};
  sel.addEventListener('change',render);render();
}

// ================= PAGE: PAN =================
function initPAN(){
  const box=$('#pan-slots');if(!box)return;
  box.innerHTML=slotHTML('🧑','PAN Photo','Max 20 KB • 197×276 px')
    +slotHTML('✍️','PAN Signature','Max 10 KB • 354×157 px');
  const specs=[{w:197,h:276,minKB:5,maxKB:20,file:'pan-photo.jpg'},
               {w:354,h:157,minKB:2,maxKB:10,file:'pan-signature.jpg'}];
  const slots=$$('#pan-slots .slot'),btn=$('#pan-zip');
  const refresh=()=>{btn.disabled=!slots.some(s=>s._result);};
  slots.forEach((el,i)=>setupSlot(el,specs[i],refresh));
  btn.addEventListener('click',async()=>{
    download(await makeZip(slots.filter(s=>s._result).map(s=>s._result)),'pan-photofit.zip');});
}

// ================= PAGE: Passport =================
function initPassport(){
  const box=$('#pass-slot');if(!box)return;
  box.innerHTML=slotHTML('🪪','Passport Photo','35×45 mm • 630×810 px');
  const sheetBtn=$('#sheet-dl'),sheet=$('#sheet');
  setupSlot(box.firstElementChild,{w:630,h:810,minKB:20,maxKB:200,file:'passport-photo.jpg'},()=>{
    sheetBtn.disabled=!box.firstElementChild._result;});
  sheetBtn.addEventListener('click',async()=>{
    const r=box.firstElementChild._result;if(!r||!r.canvas)return;
    // The same photo that is ready — a sheet is never made from an old photo
    const lastCanvas=document.createElement('canvas');lastCanvas.width=413;lastCanvas.height=531; // 35x45mm @300dpi
    lastCanvas.getContext('2d').drawImage(r.canvas,0,0,413,531);
    const W=2480,H=3508,c=document.createElement('canvas');c.width=W;c.height=H; // A4 @300dpi
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);
    const pw=413,ph=531,gap=40,cols=4,rows=2;
    const ox=(W-(cols*pw+(cols-1)*gap))/2,oy=180;
    for(let r=0;r<rows;r++)for(let col=0;col<cols;col++)
      x.drawImage(lastCanvas,ox+col*(pw+gap),oy+r*(ph+gap));
    sheet.width=W/3;sheet.height=H/3;sheet.getContext('2d').drawImage(c,0,0,sheet.width,sheet.height);
    sheet.style.display='block';
    download(await toBlob(c,0.92),'passport-print-sheet-8.jpg');
  });
}

// ================= PAGE: Age Calculator =================
function initAge(){
  const btn=$('#age-btn');if(!btn)return;
  btn.addEventListener('click',()=>{
    const dob=new Date($('#dob').value),cut=new Date($('#cutoff').value||Date.now());
    const out=$('#age-out');
    if(isNaN(dob)){out.className='result show';out.innerHTML='⚠️ Please enter your date of birth first.';return;}
    if(isNaN(cut)){out.className='result show';out.innerHTML='⚠️ Please enter a valid cut-off date.';return;}
    if(cut<dob){out.className='result show';out.innerHTML='⚠️ The cut-off date is before the date of birth — please check both dates.';return;}
    let y=cut.getFullYear()-dob.getFullYear(),m=cut.getMonth()-dob.getMonth(),d=cut.getDate()-dob.getDate();
    if(d<0){m--;d+=new Date(cut.getFullYear(),cut.getMonth(),0).getDate();}
    if(m<0){y--;m+=12;}
    const min=+($('#min-age').value||0),max=+($('#max-age').value||0);
    let verdict='';
    if(min||max){const ok=(!min||y>=min)&&(!max||y<=max);
      verdict=`<br>${ok?'✅ <b>You are eligible</b> as per this age limit.':'❌ <b>Not eligible</b> as per this age limit.'} <small>(Always check the form notice — category relaxation is separate.)</small>`;}
    out.className='result show';
    out.innerHTML=`Age on the cut-off date: <b class="big">${y} years ${m} months ${d} days</b>${verdict}`;
  });
}
document.addEventListener('DOMContentLoaded',()=>{initPack();initSignature();initPAN();initPassport();initAge();});

// ================= HOME: Tool search + category filter =================
function initToolSearch(){
  const input=$('#tool-search'),grid=$('#tool-grid');if(!input||!grid)return;
  const cards=$$('#tool-grid .tcard'),chips=$$('#cat-chips .chip'),tiles=$$('.cat-tile'),none=$('#no-result');
  const kicker=$('#tools-kicker'),title=$('#tools-title'),sub=$('#tools-sub'),showAll=$('#show-all'),catShowAll=$('#cat-show-all');
  const NAMES={all:'All Tools',image:'Image Tools',form:'Form Tools',pdf:'PDF Tools',audio:'Audio Tools',video:'Video Tools',utility:'Utilities'};
  let cat='all';
  const apply=()=>{
    const q=input.value.trim().toLowerCase();let shown=0;
    cards.forEach(c=>{
      const okCat=cat==='all'||(c.dataset.cat||'').split(' ').includes(cat);
      const okQ=!q||((c.dataset.search||'')+' '+c.textContent.toLowerCase()).includes(q);
      const show=okCat&&okQ;c.style.display=show?'':'none';if(show){shown++;c.classList.add('in');}
    });
    if(none)none.hidden=shown>0;
    if(kicker)kicker.textContent=NAMES[cat]||'All Tools';
    if(title)title.textContent=cat==='all'?'Pick exactly what you need':NAMES[cat];
    if(sub)sub.textContent=cat==='all'&&!q
      ?'Every tool really works — nothing is here just for show. Search or filter by category.'
      :shown+(shown===1?' tool':' tools')+(cat==='all'?' found':' in '+NAMES[cat])+' — tap any tool to open it.';
    if(showAll)showAll.hidden=!(cat!=='all'||q);
    chips.forEach(x=>x.classList.toggle('on',x.dataset.cat===cat));
    tiles.forEach(t=>{const on=t.dataset.cat===cat;t.classList.toggle('active',on);t.setAttribute('aria-pressed',on?'true':'false');});
  };
  const selectCat=(next,scroll)=>{
    cat=NAMES[next]?next:'all';input.value='';apply();
    try{history.replaceState(null,'',cat==='all'?'#categories':'#category-'+cat);}catch(e){}
    if(scroll)document.getElementById('tools').scrollIntoView({behavior:'smooth',block:'start'});
  };
  input.addEventListener('input',apply);
  chips.forEach(ch=>ch.addEventListener('click',()=>selectCat(ch.dataset.cat,true)));
  tiles.forEach(t=>t.addEventListener('click',()=>selectCat(t.dataset.cat,true)));
  [showAll,catShowAll].forEach(b=>{if(b)b.addEventListener('click',()=>selectCat('all',b===showAll));});
  const fromHash=(location.hash||'').match(/^#category-([a-z]+)$/);
  if(fromHash&&NAMES[fromHash[1]])selectCat(fromHash[1],false);else apply();
}
document.addEventListener('DOMContentLoaded',initToolSearch);

// v6: mobile bottom bar + back-to-top button (own style)
document.addEventListener('DOMContentLoaded',()=>{
  const page=(location.pathname.split('/').pop()||'index.html');
  const items=[['index.html','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/></svg>','Home'],['compress-image.html','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H5a1 1 0 00-1 1v4M15 4h4a1 1 0 011 1v4M9 20H5a1 1 0 01-1-1v-4M15 20h4a1 1 0 001-1v-4"/></svg>','Compress'],['signature-resize.html','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17c3-7 5-10 6-10 1.5 0-1 8 1 8 1.2 0 2.5-4 4-4 1 0 1 2 3 2h4"/><path d="M3 21h18"/></svg>','Signature'],['bg-remover.html','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19L15.5 8.5M17 3l.7 1.8 1.8.7-1.8.7L17 8l-.7-1.8L14.5 5.5l1.8-.7z"/></svg>','BG Remove']];
  const bar=document.createElement('nav');bar.className='bottombar';bar.setAttribute('aria-label','Quick tool');
  bar.innerHTML=items.map(([h,i,t])=>`<a href="${h}" class="${page===h?'on':''}"><b>${i}</b>${t}</a>`).join('');
  document.body.appendChild(bar);
  const top=document.createElement('button');top.className='to-top';top.textContent='↑';top.setAttribute('aria-label','Go to top');
  top.onclick=()=>window.scrollTo({top:0,behavior:'smooth'});document.body.appendChild(top);
  addEventListener('scroll',()=>top.classList.toggle('show',scrollY>650),{passive:true});
});

// v9: scroll reveal (page generates as you scroll) + counters + category tiles
document.addEventListener('DOMContentLoaded',()=>{
  document.querySelectorAll('#tool-grid .tcard').forEach((c,i)=>c.style.setProperty('--i',i%6));
  const io=('IntersectionObserver' in window)?new IntersectionObserver(es=>{
    es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}});
  },{threshold:.08,rootMargin:'0px 0px -6% 0px'}):null;
  document.querySelectorAll('.reveal:not(.in)').forEach(el=>{ if(io)io.observe(el); else el.classList.add('in'); });
  // animated counters
  document.querySelectorAll('[data-count]').forEach(el=>{
    const end=+el.dataset.count,suf=el.dataset.suffix||'';let t0=null;
    const step=t=>{ if(!t0)t0=t; const p=Math.min(1,(t-t0)/1100);
      el.textContent=Math.round(end*(1-Math.pow(1-p,3)))+suf;
      if(p<1)requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  const go=document.getElementById('search-go'),inp=document.getElementById('tool-search');
  if(go&&inp)go.addEventListener('click',()=>{document.getElementById('tools').scrollIntoView({behavior:'smooth'});});
  if(inp)inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.getElementById('tools').scrollIntoView({behavior:'smooth'});}});
});
