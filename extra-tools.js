// PhotoFit extra tools — PDF / Audio / Video / Utility. All run in the browser.
(function(){
const $=s=>document.querySelector(s);
function dl(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},4000);}
function loadImg(file){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=URL.createObjectURL(file);});}

/* ---------- Image to PDF ---------- */
const pdfIn=$('#pdf-files');
if(pdfIn){
  let files=[];
  const list=$('#pdf-list'),btn=$('#pdf-make'),st=$('#pdf-status');
  pdfIn.addEventListener('change',()=>{
    files=[...pdfIn.files].filter(f=>f.type.startsWith('image/'));
    list.innerHTML=files.map((f,i)=>'<div>'+(i+1)+'. '+f.name.replace(/</g,'&lt;')+' <small>('+(f.size/1024).toFixed(0)+' KB)</small></div>').join('');
    btn.disabled=!files.length;
    st.textContent=files.length?files.length+' photo(s) ready — tap Make PDF.':'';
  });
  btn.addEventListener('click',async()=>{
    btn.disabled=true;st.textContent='Making your PDF…';
    try{
      const pages=[];
      for(const f of files){
        const img=await loadImg(f);
        const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
        const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);
        const c=document.createElement('canvas');c.width=w;c.height=h;
        const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);
        const url=c.toDataURL('image/jpeg',0.88);
        const bin=atob(url.split(',')[1]);const bytes=new Uint8Array(bin.length);
        for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
        pages.push({w,h,bytes});
      }
      // build PDF (A4, image fitted with margin)
      const enc=new TextEncoder();const chunks=[];let len=0;const off=[];
      const push=d=>{const b=typeof d==='string'?enc.encode(d):d;chunks.push(b);len+=b.length;};
      const obj=(n,body)=>{off[n]=len;push(n+' 0 obj\n');push(body);push('\nendobj\n');};
      push('%PDF-1.4\n');
      const nPages=pages.length,pageIds=[],contentIds=[],imgIds=[];
      pages.forEach((p,i)=>{pageIds.push(3+i*3);contentIds.push(4+i*3);imgIds.push(5+i*3);});
      obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
      obj(2,'<< /Type /Pages /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] /Count '+nPages+' >>');
      pages.forEach((p,i)=>{
        const PW=595,PH=842,M=36,availW=PW-2*M,availH=PH-2*M;
        const s=Math.min(availW/p.w,availH/p.h),dw=(p.w*s).toFixed(1),dh=(p.h*s).toFixed(1);
        const dx=((PW-dw)/2).toFixed(1),dy=((PH-dh)/2).toFixed(1);
        obj(pageIds[i],'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PW+' '+PH+'] /Resources << /XObject << /Im'+i+' '+imgIds[i]+' 0 R >> >> /Contents '+contentIds[i]+' 0 R >>');
        const content='q '+dw+' 0 0 '+dh+' '+dx+' '+dy+' cm /Im'+i+' Do Q';
        obj(contentIds[i],'<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream');
        off[imgIds[i]]=len;
        push(imgIds[i]+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+p.w+' /Height '+p.h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.bytes.length+' >>\nstream\n');
        push(p.bytes);push('\nendstream\nendobj\n');
      });
      const total=3+nPages*3,xref=len;
      let x='xref\n0 '+total+'\n0000000000 65535 f \n';
      for(let i=1;i<total;i++)x+=String(off[i]).padStart(10,'0')+' 00000 n \n';
      push(x+'trailer\n<< /Size '+total+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
      const blob=new Blob(chunks,{type:'application/pdf'});
      dl(blob,'photofit-images.pdf');
      st.textContent='✓ PDF ready — '+nPages+' page(s), '+(blob.size/1024).toFixed(0)+' KB. Download started.';
    }catch(e){st.textContent='Something went wrong with one photo. Try JPG or PNG photos.';}
    btn.disabled=false;
  });
}

/* ---------- Audio Trimmer ---------- */
const auIn=$('#audio-file');
if(auIn){
  const prev=$('#audio-prev'),start=$('#audio-start'),end=$('#audio-end'),btn=$('#audio-trim'),st=$('#audio-status'),out=$('#audio-out');
  let file=null;
  auIn.addEventListener('change',()=>{
    file=auIn.files[0];if(!file)return;
    prev.src=URL.createObjectURL(file);prev.style.display='block';
    prev.onloadedmetadata=()=>{end.value=Math.floor(prev.duration);end.max=Math.floor(prev.duration);start.max=Math.floor(prev.duration);
      st.textContent='Audio loaded — total '+prev.duration.toFixed(1)+' seconds. Set start and end, then tap Trim.';btn.disabled=false;};
  });
  function wavBlob(buffer){
    const ch=Math.min(2,buffer.numberOfChannels),sr=buffer.sampleRate,len=buffer.length;
    const bytes=44+len*ch*2,ab=new ArrayBuffer(bytes),v=new DataView(ab);
    const ws=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
    ws(0,'RIFF');v.setUint32(4,bytes-8,true);ws(8,'WAVEfmt ');v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,ch,true);v.setUint32(24,sr,true);
    v.setUint32(28,sr*ch*2,true);v.setUint16(32,ch*2,true);v.setUint16(34,16,true);
    ws(36,'data');v.setUint32(40,len*ch*2,true);
    const chans=[];for(let c=0;c<ch;c++)chans.push(buffer.getChannelData(c));
    let o=44;for(let i=0;i<len;i++)for(let c=0;c<ch;c++){
      let s=Math.max(-1,Math.min(1,chans[c][i]));v.setInt16(o,s<0?s*0x8000:s*0x7FFF,true);o+=2;}
    return new Blob([ab],{type:'audio/wav'});
  }
  btn.addEventListener('click',async()=>{
    if(!file)return;btn.disabled=true;st.textContent='Trimming…';
    try{
      const ctx=new (window.AudioContext||window.webkitAudioContext)();
      const buf=await ctx.decodeAudioData(await file.arrayBuffer());
      const s=Math.max(0,parseFloat(start.value)||0),e=Math.min(buf.duration,parseFloat(end.value)||buf.duration);
      if(e<=s)throw new Error('range');
      const sr=buf.sampleRate,from=Math.floor(s*sr),to=Math.floor(e*sr);
      const outBuf=ctx.createBuffer(buf.numberOfChannels,to-from,sr);
      for(let c=0;c<buf.numberOfChannels;c++)outBuf.getChannelData(c).set(buf.getChannelData(c).subarray(from,to));
      const blob=wavBlob(outBuf);
      out.src=URL.createObjectURL(blob);out.style.display='block';
      dl(blob,'photofit-trimmed.wav');
      st.textContent='✓ Trimmed audio ready — '+(e-s).toFixed(1)+' seconds. Download started.';
    }catch(err){st.textContent='Could not trim this file. Check start is before end, and try MP3/WAV/M4A.';}
    btn.disabled=false;
  });
}

/* ---------- Video Thumbnail ---------- */
const viIn=$('#video-file');
if(viIn){
  const vid=$('#video-prev'),time=$('#video-time'),btn=$('#video-capture'),st=$('#video-status'),img=$('#video-img');
  viIn.addEventListener('change',()=>{
    const f=viIn.files[0];if(!f)return;
    vid.src=URL.createObjectURL(f);vid.style.display='block';
    vid.onloadedmetadata=()=>{time.max=Math.floor(vid.duration*10)/10;
      st.textContent='Video loaded — '+vid.duration.toFixed(1)+' seconds, '+vid.videoWidth+'×'+vid.videoHeight+'. Play or set the second, then tap Capture.';btn.disabled=false;};
  });
  time.addEventListener('change',()=>{const t=parseFloat(time.value);if(!isNaN(t)&&vid.duration)vid.currentTime=Math.min(t,vid.duration-0.05);});
  btn.addEventListener('click',()=>{
    if(!vid.videoWidth)return;
    const c=document.createElement('canvas');c.width=vid.videoWidth;c.height=vid.videoHeight;
    c.getContext('2d').drawImage(vid,0,0);
    c.toBlob(b=>{img.src=URL.createObjectURL(b);img.style.display='block';dl(b,'photofit-thumbnail.jpg');
      st.textContent='✓ Thumbnail ready at '+vid.currentTime.toFixed(1)+'s — download started.';},'image/jpeg',0.92);
  });
}

/* ---------- EMI Calculator ---------- */
const emiBtn=$('#emi-calc');
if(emiBtn){
  const calc=()=>{
    const P=parseFloat($('#emi-amount').value)||0,R=(parseFloat($('#emi-rate').value)||0)/1200,N=(parseFloat($('#emi-years').value)||0)*12;
    const box=$('#emi-result');
    if(P<=0||N<=0){box.innerHTML='Enter loan amount and years.';box.classList.add('show');return;}
    const emi=R>0?P*R*Math.pow(1+R,N)/(Math.pow(1+R,N)-1):P/N;
    const total=emi*N,interest=total-P,fmt=n=>'₹'+Math.round(n).toLocaleString('en-IN');
    box.innerHTML='Monthly EMI<br><b class="big">'+fmt(emi)+'</b><br>Total interest: <b>'+fmt(interest)+'</b> · Total payment: <b>'+fmt(total)+'</b>';
    box.classList.add('show');
  };
  emiBtn.addEventListener('click',calc);
  ['emi-amount','emi-rate','emi-years'].forEach(id=>document.getElementById(id).addEventListener('input',calc));
}

/* ---------- Password Generator ---------- */
const pwBtn=$('#pw-gen');
if(pwBtn){
  const out=$('#pw-out'),len=$('#pw-len'),lenVal=$('#pw-len-val');
  len.addEventListener('input',()=>lenVal.textContent=len.value);
  const gen=()=>{
    let chars='abcdefghjkmnpqrstuvwxyz';
    if($('#pw-upper').checked)chars+='ABCDEFGHJKMNPQRSTUVWXYZ';
    if($('#pw-num').checked)chars+='23456789';
    if($('#pw-sym').checked)chars+='!@#$%^&*()-_=+';
    const n=+len.value,arr=new Uint32Array(n);crypto.getRandomValues(arr);
    out.value=[...arr].map(x=>chars[x%chars.length]).join('');
  };
  pwBtn.addEventListener('click',gen);gen();
  $('#pw-copy').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(out.value);$('#pw-status').textContent='✓ Copied.';}
    catch(e){out.select();document.execCommand('copy');$('#pw-status').textContent='✓ Copied.';}
  });
}

/* ---------- Word Counter ---------- */
const wc=$('#wc-text');
if(wc){
  const upd=()=>{
    const t=wc.value,words=(t.trim().match(/\S+/g)||[]).length;
    $('#wc-words').textContent=words;
    $('#wc-chars').textContent=t.length;
    $('#wc-nospace').textContent=t.replace(/\s/g,'').length;
    $('#wc-sent').textContent=(t.match(/[.!?]+(\s|$)/g)||[]).length;
    $('#wc-read').textContent=words?Math.max(1,Math.round(words/200))+' min':'0 min';
  };
  wc.addEventListener('input',upd);upd();
}
})();
