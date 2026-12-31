// PhotoFit new tools — all in the browser, photos never go to a server.
'use strict';
const $t=s=>document.querySelector(s);
function fmtKB(n){return n>=1024?(n/1024).toFixed(2)+' MB':n.toFixed(1)+' KB';}
function canvasOf(img,maxSide){
  let w=img.naturalWidth,h=img.naturalHeight;
  if(maxSide&&Math.max(w,h)>maxSide){const s=maxSide/Math.max(w,h);w=Math.round(w*s);h=Math.round(h*s);}
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(img,0,0,w,h);return c;
}
function whiteCanvas(img,maxSide){const c=canvasOf(img,maxSide);const x=c.getContext('2d');
  x.globalCompositeOperation='destination-over';x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);return c;}
const blobOf=(c,type,q)=>new Promise(r=>c.toBlob(r,type,q));
async function readClipboardImage(){
  try{
    if(!navigator.clipboard?.read)return null;
    for(const item of await navigator.clipboard.read()){
      const type=item.types.find(t=>t.startsWith('image/'));
      if(type)return new File([await item.getType(type)],'pasted-photo.'+type.split('/')[1],{type});
    }
  }catch(e){}
  return null;
}

// Generic single-tool shell: upload -> controls -> result + separate download button
function toolShell(rootId){
  const root=$t('#'+rootId);if(!root)return null;
  root.innerHTML=`
  <div class="drop" tabindex="0"><div class="ic">🖼️</div>
  <input type="file" accept="image/*" hidden>
  <button class="btn select-big" type="button">📷 Select Photo</button>
  <button class="btn ghost paste-btn" type="button">📋 Paste Photo</button>
  <div class="drop-hint">or drag and drop a photo here · copying and pressing Ctrl+V also works</div></div>
  <div class="tool-body" hidden>
    <div class="prev-row"><figure><img class="prev-orig" alt="Original photo"><figcaption class="orig-info"></figcaption></figure>
    <figure class="fig-out" hidden><div class="checker"><img class="prev-out" alt="Ready photo"></div><figcaption class="out-info"></figcaption></figure></div>
    <div class="controls"></div>
    <div class="st tool-st"></div>
    <button class="btn dl-main" type="button" disabled>⬇️ Download</button>
    <div class="dl-hint">📱 On mobile, tap this button — no need to open a ZIP</div>
  </div>`;
  const drop=root.querySelector('.drop'),input=root.querySelector('input[type=file]'),
    body=root.querySelector('.tool-body'),orig=root.querySelector('.prev-orig'),
    origInfo=root.querySelector('.orig-info'),figOut=root.querySelector('.fig-out'),
    out=root.querySelector('.prev-out'),outInfo=root.querySelector('.out-info'),
    controls=root.querySelector('.controls'),st=root.querySelector('.tool-st'),
    dl=root.querySelector('.dl-main');
  const api={root,controls,img:null,file:null,result:null,
    status(msg,cls){st.textContent=msg;st.className='st tool-st '+(cls||'');
      if(body.hidden&&msg)root.querySelector('.drop-hint').textContent=msg;},
    setResult(blob,name,info){
      api.result={blob,name};
      out.src=URL.createObjectURL(blob);figOut.hidden=false;
      outInfo.textContent=info||(name+' — '+fmtKB(blob.size/1024));
      dl.disabled=false;dl.textContent='⬇️ Download '+name+' ('+fmtKB(blob.size/1024)+')';
    },
    clearResult(){api.result=null;figOut.hidden=true;dl.disabled=true;dl.textContent='⬇️ Download';},
    onImage:null};
  dl.addEventListener('click',()=>{if(api.result)download(api.result.blob,api.result.name);});
  const pick=()=>input.click();
  drop.querySelector('.select-big').addEventListener('click',e=>{e.stopPropagation();pick();});
  drop.querySelector('.paste-btn').addEventListener('click',async e=>{
    e.stopPropagation();
    const f=await readClipboardImage();
    if(f)handle(f);
    else api.status('📋 Paste did not work — first copy a photo, then press Ctrl+V. Or use Select Photo.','bad');
  });
  document.addEventListener('paste',e=>{
    const f=[...(e.clipboardData?.files||[])].find(x=>x.type.startsWith('image/'));
    if(f){e.preventDefault();handle(f);}
  });
  drop.addEventListener('click',pick);
  drop.addEventListener('dragover',e=>{e.preventDefault();drop.classList.add('over');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');
    if(e.dataTransfer.files[0])handle(e.dataTransfer.files[0]);});
  input.addEventListener('change',()=>{const f=input.files[0];input.value='';if(f)handle(f);});
  async function handle(file){
    api.clearResult();api.status('Opening photo…');
    try{
      api.img=await loadImage(file);api.file=file;
      orig.src=URL.createObjectURL(file);
      origInfo.textContent=file.name+' — '+fmtKB(file.size/1024)+' • '+api.img.naturalWidth+'×'+api.img.naturalHeight+' px';
      body.hidden=false;api.status('');
      root.querySelector('.drop-hint').textContent='To use another photo, Select or Paste again';
      if(api.onImage)api.onImage(api.img,file);
      setTimeout(()=>body.scrollIntoView({behavior:'smooth',block:'start'}),350);
    }catch(e){api.status('❌ Could not open the photo — try a JPG or PNG photo (convert iPhone HEIC photos to JPG first)','bad');}
  }
  return api;
}
function ctlBtn(label,cls){const b=document.createElement('button');b.type='button';
  b.className='btn '+(cls||'');b.textContent=label;return b;}

// ============ COMPRESS IMAGE (+ Photo 20KB / 50KB pages) ============
function initCompress(){
  const root=$t('#compress-tool');if(!root)return;
  const preset=+root.dataset.preset||0;
  const api=toolShell('compress-tool');if(!api)return;
  api.controls.innerHTML=`
    <label class="fl">Within how many KB do you want the photo?</label>
    <div class="preset-row" role="group">
      ${[20,50,100,200].map(k=>`<button type="button" class="preset${k===preset?' on':''}" data-kb="${k}">${k} KB</button>`).join('')}
      <button type="button" class="preset${preset?'':' on'}" data-kb="custom">Custom</button>
    </div>
    <div class="custom-row" ${preset?'hidden':''}><label class="fl">Custom size (KB)</label>
    <input type="number" class="custom-kb" min="5" max="5000" value="50"></div>`;
  let target=preset||50;
  const go=ctlBtn('🗜️ Compress');api.controls.appendChild(go);
  api.controls.querySelectorAll('.preset').forEach(b=>b.addEventListener('click',()=>{
    api.controls.querySelectorAll('.preset').forEach(x=>x.classList.remove('on'));b.classList.add('on');
    const custom=b.dataset.kb==='custom';
    api.controls.querySelector('.custom-row').hidden=!custom;
    target=custom?+api.controls.querySelector('.custom-kb').value:+b.dataset.kb;
  }));
  api.controls.querySelector('.custom-kb').addEventListener('input',e=>{target=+e.target.value||50;});
  go.addEventListener('click',async()=>{
    if(!api.img)return;
    if(!(target>=5)){api.status('⚠️ Please keep at least 5 KB.','bad');return;}
    go.disabled=true;api.status('Compressing…');
    try{
      const canvas=whiteCanvas(api.img,2400);
      const blob=await fitKB(canvas,Math.max(2,target*0.7),target);
      const kb=blob.size/1024;
      api.setResult(blob,'photofit-'+target+'kb.jpg',
        'Ready — '+fmtKB(kb)+' ('+canvas.width+'×'+canvas.height+' px)');
      api.status(kb<=target?'✅ Done — photo is within '+target+' KB.':'⚠️ Check the size — '+fmtKB(kb),'ok');
    }catch(e){api.status('❌ Something went wrong, please try another photo.','bad');}
    go.disabled=false;
  });
  api.onImage=()=>go.click();
}

// ============ RESIZE IMAGE ============
function initResize(){
  const api=toolShell('resize-tool');if(!api)return;
  api.controls.innerHTML=`
    <div class="row2"><div><label class="fl">Width (px)</label><input type="number" class="rw" min="1"></div>
    <div><label class="fl">Height (px)</label><input type="number" class="rh" min="1"></div></div>
    <label class="check"><input type="checkbox" class="lock" checked> Lock ratio (photo will not stretch)</label>
    <label class="fl">Shrink by percentage</label>
    <div class="preset-row">${[25,50,75].map(p=>`<button type="button" class="preset" data-p="${p}">${p}%</button>`).join('')}</div>
    <label class="fl">Format</label>
    <select class="rfmt"><option value="image/jpeg">JPG</option><option value="image/png">PNG</option></select>`;
  const rw=api.controls.querySelector('.rw'),rh=api.controls.querySelector('.rh'),
    lock=api.controls.querySelector('.lock'),rfmt=api.controls.querySelector('.rfmt');
  const go=ctlBtn('📐 Resize');api.controls.appendChild(go);
  let ratio=1;
  api.onImage=img=>{rw.value=img.naturalWidth;rh.value=img.naturalHeight;ratio=img.naturalWidth/img.naturalHeight;go.click();};
  rw.addEventListener('input',()=>{if(lock.checked&&+rw.value)rh.value=Math.max(1,Math.round(+rw.value/ratio));});
  rh.addEventListener('input',()=>{if(lock.checked&&+rh.value)rw.value=Math.max(1,Math.round(+rh.value*ratio));});
  api.controls.querySelectorAll('[data-p]').forEach(b=>b.addEventListener('click',()=>{
    if(!api.img)return;const p=+b.dataset.p/100;
    rw.value=Math.max(1,Math.round(api.img.naturalWidth*p));
    rh.value=Math.max(1,Math.round(api.img.naturalHeight*p));go.click();
  }));
  go.addEventListener('click',async()=>{
    if(!api.img)return;
    const w=Math.min(8000,Math.max(1,+rw.value||0)),h=Math.min(8000,Math.max(1,+rh.value||0));
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const x=c.getContext('2d');x.imageSmoothingQuality='high';
    if(rfmt.value==='image/jpeg'){x.fillStyle='#fff';x.fillRect(0,0,w,h);}
    x.drawImage(api.img,0,0,w,h);
    const blob=await blobOf(c,rfmt.value,0.92);
    api.setResult(blob,'photofit-resized.'+(rfmt.value==='image/png'?'png':'jpg'),
      'Ready — '+w+'×'+h+' px • '+fmtKB(blob.size/1024));
    api.status('✅ Resize done.','ok');
  });
}

// ============ CONVERTERS ============
function initConvert(){
  const root=$t('#convert-tool');if(!root)return;
  const to=root.dataset.to; // 'png' or 'jpg'
  const api=toolShell('convert-tool');if(!api)return;
  const go=ctlBtn(to==='png'?'🔄 Make PNG':'🔄 Make JPG');api.controls.appendChild(go);
  go.addEventListener('click',async()=>{
    if(!api.img)return;go.disabled=true;api.status('Converting…');
    const canvas=to==='jpg'?whiteCanvas(api.img,4000):canvasOf(api.img,4000);
    const blob=await blobOf(canvas,to==='png'?'image/png':'image/jpeg',0.94);
    const base=(api.file.name||'photo').replace(/\.[^.]+$/,'');
    api.setResult(blob,base+'.'+to,'Ready — '+canvas.width+'×'+canvas.height+' px • '+fmtKB(blob.size/1024));
    api.status('✅ Conversion done.','ok');go.disabled=false;
  });
  api.onImage=()=>go.click();
}

// ============ CROP IMAGE ============
function initCrop(){
  const api=toolShell('crop-tool');if(!api)return;
  api.controls.innerHTML=`
    <label class="fl">Pick a crop shape, then drag a box on the photo</label>
    <div class="preset-row">
      <button type="button" class="preset on" data-r="0">Free</button>
      <button type="button" class="preset" data-r="1">Square 1:1</button>
      <button type="button" class="preset" data-r="1.7778">16:9</button>
      <button type="button" class="preset" data-r="1.3333">4:3</button>
      <button type="button" class="preset" data-r="0.75">3:4</button>
    </div>
    <div class="crop-stage"><img class="crop-img" alt="Photo to crop"><div class="crop-box"><span class="crop-handle"></span></div></div>
    <label class="fl">Format</label>
    <select class="cfmt"><option value="image/jpeg">JPG</option><option value="image/png">PNG</option></select>`;
  const stage=api.controls.querySelector('.crop-stage'),cimg=api.controls.querySelector('.crop-img'),
    box=api.controls.querySelector('.crop-box'),cfmt=api.controls.querySelector('.cfmt');
  const go=ctlBtn('✂️ Crop');api.controls.appendChild(go);
  let ratio=0,rect={x:.1,y:.1,w:.8,h:.8}; // 0-1 relative to the stage
  function paint(){
    const W=stage.clientWidth,H=stage.clientHeight;if(!W||!H)return;
    box.style.left=rect.x*W+'px';box.style.top=rect.y*H+'px';
    box.style.width=rect.w*W+'px';box.style.height=rect.h*H+'px';
  }
  function fitRatio(){
    if(!ratio||!stage.clientWidth)return;
    const W=stage.clientWidth,H=stage.clientHeight;
    let w=rect.w*W,h=w/ratio;
    if(h>H*0.95){h=H*0.95;w=h*ratio;}
    rect.w=w/W;rect.h=h/H;
    rect.x=Math.min(Math.max(0,rect.x),1-rect.w);rect.y=Math.min(Math.max(0,rect.y),1-rect.h);
    paint();
  }
  api.controls.querySelectorAll('[data-r]').forEach(b=>b.addEventListener('click',()=>{
    api.controls.querySelectorAll('[data-r]').forEach(x=>x.classList.remove('on'));b.classList.add('on');
    ratio=+b.dataset.r;fitRatio();
  }));
  api.onImage=(img,file)=>{
    cimg.src=URL.createObjectURL(file);
    cimg.onload=()=>{rect={x:.1,y:.1,w:.8,h:.8};fitRatio();paint();go.click();};
  };
  let drag=null;
  box.addEventListener('pointerdown',e=>{
    e.preventDefault();box.setPointerCapture(e.pointerId);
    drag={mode:e.target.classList.contains('crop-handle')?'resize':'move',
      sx:e.clientX,sy:e.clientY,r:{...rect}};
  });
  box.addEventListener('pointermove',e=>{
    if(!drag)return;
    const W=stage.clientWidth,H=stage.clientHeight;
    const dx=(e.clientX-drag.sx)/W,dy=(e.clientY-drag.sy)/H;
    if(drag.mode==='move'){
      rect.x=Math.min(Math.max(0,drag.r.x+dx),1-rect.w);
      rect.y=Math.min(Math.max(0,drag.r.y+dy),1-rect.h);
    }else{
      rect.w=Math.min(Math.max(.05,drag.r.w+dx),1-rect.x);
      rect.h=ratio?rect.w*W/ratio/H:Math.min(Math.max(.05,drag.r.h+dy),1-rect.y);
      if(rect.y+rect.h>1){rect.h=1-rect.y;if(ratio)rect.w=rect.h*H*ratio/W;}
    }
    paint();
  });
  box.addEventListener('pointerup',()=>drag=null);
  window.addEventListener('resize',paint);
  go.addEventListener('click',async()=>{
    if(!api.img)return;
    const iw=api.img.naturalWidth,ih=api.img.naturalHeight;
    const sx=Math.round(rect.x*iw),sy=Math.round(rect.y*ih),
      sw=Math.max(1,Math.round(rect.w*iw)),sh=Math.max(1,Math.round(rect.h*ih));
    const c=document.createElement('canvas');c.width=sw;c.height=sh;
    const x=c.getContext('2d');x.imageSmoothingQuality='high';
    if(cfmt.value==='image/jpeg'){x.fillStyle='#fff';x.fillRect(0,0,sw,sh);}
    x.drawImage(api.img,sx,sy,sw,sh,0,0,sw,sh);
    const blob=await blobOf(c,cfmt.value,0.94);
    api.setResult(blob,'photofit-crop.'+(cfmt.value==='image/png'?'png':'jpg'),
      'Ready — '+sw+'×'+sh+' px • '+fmtKB(blob.size/1024));
    api.status('✅ Crop done.','ok');
  });
}

// ============ BG REMOVER ============
// Remove plain/white background: treat the edge colour as background and make similar pixels transparent.
function removePlainBG(img,tolerance,feather){
  const c=canvasOf(img,1600),x=c.getContext('2d');
  const W=c.width,H=c.height,data=x.getImageData(0,0,W,H),px=data.data;
  // Average colour of all four corners = background
  const corners=[[2,2],[W-3,2],[2,H-3],[W-3,H-3]];
  let br=0,bg=0,bb=0;
  corners.forEach(([cx,cy])=>{const i=(cy*W+cx)*4;br+=px[i];bg+=px[i+1];bb+=px[i+2];});
  br/=4;bg/=4;bb/=4;
  const tol=tolerance*2.55; // 0-100 slider -> 0-255
  for(let i=0;i<px.length;i+=4){
    const d=Math.sqrt((px[i]-br)**2+(px[i+1]-bg)**2+(px[i+2]-bb)**2)/1.732;
    if(d<tol)px[i+3]=0;
    else if(feather&&d<tol+30)px[i+3]=Math.round(255*(d-tol)/30);
  }
  x.putImageData(data,0,0);return c;
}
function initBG(){
  const api=toolShell('bg-tool');if(!api)return;
  api.controls.innerHTML=`
    <div class="note">💡 As soon as you select a photo, the plain background will be removed. For any background, tap the ✨ AI button (about 40 MB download the first time).</div>
    <label class="fl">How strong should the cleanup be? (tolerance)</label>
    <input type="range" class="tol" min="5" max="80" value="32">
    <div class="preset-row"></div>`;
  const tol=api.controls.querySelector('.tol'),row=api.controls.querySelector('.preset-row');
  const aiBtn=ctlBtn('✨ Remove Background with AI');row.appendChild(aiBtn);
  const plainBtn=ctlBtn('🧹 Remove Plain Background','ghost');row.appendChild(plainBtn);
  const whiteBtn=ctlBtn('⬜ White Background JPG','ghost');whiteBtn.disabled=true;row.appendChild(whiteBtn);
  let lastCanvas=null;
  function show(canvas,msg){
    lastCanvas=canvas;whiteBtn.disabled=false;
    canvas.toBlob(b=>{
      api.setResult(b,'photofit-no-bg.png','Ready — transparent PNG • '+fmtKB(b.size/1024));
      api.status(msg,'ok');
    },'image/png');
  }
  plainBtn.addEventListener('click',()=>{
    if(!api.img)return;
    show(removePlainBG(api.img,+tol.value,true),
      '✅ Background removed. If colour remains at the edges, increase tolerance and tap again.');
  });
  tol.addEventListener('change',()=>{if(api.img&&lastCanvas)plainBtn.click();});
  api.onImage=()=>plainBtn.click();
  whiteBtn.addEventListener('click',async()=>{
    if(!lastCanvas)return;
    const c=document.createElement('canvas');c.width=lastCanvas.width;c.height=lastCanvas.height;
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
    x.drawImage(lastCanvas,0,0);
    download(await blobOf(c,'image/jpeg',0.94),'photofit-white-bg.jpg');
  });
  aiBtn.addEventListener('click',async()=>{
    if(!api.img||!api.file)return;
    aiBtn.disabled=true;plainBtn.disabled=true;
    api.status('✨ AI model is loading… the first time may take 1-2 minutes, please do not close the page.');
    try{
      const mod=await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.5/+esm');
      const blob=await mod.removeBackground(api.file,{
        progress:(key,cur,tot)=>{if(tot)api.status('✨ AI is getting ready… '+Math.round(cur/tot*100)+'%');}});
      const img=await loadImage(new File([blob],'bg.png',{type:'image/png'}));
      show(canvasOf(img,0),'✅ Background removed with AI — transparent PNG is ready.');
    }catch(e){
      api.status('⚠️ The AI method did not work on this phone/browser. Tap "Remove Plain Background" below — it works instantly on a white/plain background.','bad');
    }
    aiBtn.disabled=false;plainBtn.disabled=false;
  });
}

document.addEventListener('DOMContentLoaded',()=>{
  initCompress();initResize();initConvert();initCrop();initBG();
});
