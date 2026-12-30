const N=256;
const main=document.querySelector('main'),A=document.querySelector('#ambient'),a=A.getContext('2d'),C=document.querySelector('#signal'),c=C.getContext('2d');
const log=document.querySelector('#log'),form=document.querySelector('#form'),input=document.querySelector('#input'),drops=document.querySelector('#drops'),decisionPanel=document.querySelector('#decisionPanel'),mediaPanel=document.querySelector('#mediaPanel'),statusEl=document.querySelector('#status'),activity=document.querySelector('#activity'),activityText=document.querySelector('#activityText'),fabricLight=document.querySelector('#fabricLight'),cameraButton=document.querySelector('#cameraButton'),cameraInput=document.querySelector('#cameraInput');
const authGate=document.querySelector('#authGate'),authCode=document.querySelector('#authCode'),authCodeInline=document.querySelector('#authCodeInline');
let endpointAuthorized=false;
async function pollEndpointAuth(){try{const r=await fetch('/api/auth/status',{cache:'no-store'}),d=await r.json();if(d.authorized){endpointAuthorized=true;authGate.hidden=true;form?.removeAttribute('aria-disabled');return}endpointAuthorized=false;authGate.hidden=false;const code=String(d.pending?.code||'------');authCode.textContent=code;authCodeInline.textContent=code;form?.setAttribute('aria-disabled','true')}catch{authGate.hidden=false}setTimeout(pollEndpointAuth,1500)}
pollEndpointAuth();
function browserEndpointLabel(){
  const saved=localStorage.getItem('fabric-endpoint-label');if(saved)return saved;
  const ua=navigator.userAgent||'';
  if((/iPad/i.test(ua))||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1))return 'iPad';
  if(/iPhone/i.test(ua))return 'iPhone';
  if(/Android/i.test(ua))return 'Android browser';
  if(/Macintosh|Mac OS/i.test(ua))return 'Mac browser';
  return 'Browser';
}
let browserAudioUnlocked=false,pendingBrowserSpeech=[];
async function effectReceipt(actionId,state,detail=''){if(!actionId)return;try{await fetch('/api/endpoint/receipt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action_id:actionId,state,detail})})}catch{}}
function drainBrowserSpeech(){if(!browserAudioUnlocked)return;const q=pendingBrowserSpeech.splice(0);for(const a of q)browserSpeak(a)}
function unlockBrowserAudio(){if(browserAudioUnlocked)return;try{if('speechSynthesis'in window){const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.rate=10;u.onend=()=>{browserAudioUnlocked=true;event('FABRIC AUDIO · READY');drainBrowserSpeech()};speechSynthesis.speak(u);setTimeout(()=>{if(!browserAudioUnlocked){browserAudioUnlocked=true;event('FABRIC AUDIO · READY');drainBrowserSpeech()}},180)}}catch{browserAudioUnlocked=true;drainBrowserSpeech()}}
['pointerdown','touchend','keydown'].forEach(ev=>document.addEventListener(ev,unlockBrowserAudio,{passive:true}));
function speechProfile(name){const p=String(name||'albert').toLowerCase();const m={albert:[.96,1],warm:[.90,.92],crisp:[1.08,1.08],deep:[.88,.78],max:[1.12,1.16],philosopher:[.84,.90],pirate:[.90,.82],wopr:[.82,.55]};return m[p]||m.albert}
function browserSpeak(action){
  const payload=action?.payload||action||{},actionId=action?.id||'';const text=String(payload?.text||'').trim();effectReceipt(actionId,'received','browser runtime received action');
  if(!text||!('speechSynthesis'in window)){effectReceipt(actionId,'error','speech synthesis unavailable');event('FABRIC SPEAK ERROR · UNAVAILABLE');return}
  if(!browserAudioUnlocked){pendingBrowserSpeech.push(action);effectReceipt(actionId,'waiting','waiting for browser audio unlock');event('FABRIC AUDIO · TAP ONCE TO ENABLE');return}
  try{const u=new SpeechSynthesisUtterance(text);{const [rate,pitch]=speechProfile(payload?.voice_profile);u.rate=rate;u.pitch=pitch}u.onstart=()=>{effectReceipt(actionId,'started','speech synthesis started');event('FABRIC SPEAK · '+browserEndpointLabel())};u.onend=()=>effectReceipt(actionId,'ended','speech synthesis ended');u.onerror=e=>effectReceipt(actionId,'error',String(e?.error||'speech synthesis error'));speechSynthesis.cancel();speechSynthesis.speak(u)}catch(err){effectReceipt(actionId,'error',err.message);event('FABRIC SPEAK ERROR · '+err.message)}
}
async function pollEndpointActions(){
  if(!endpointAuthorized){setTimeout(pollEndpointActions,1500);return}
  try{const r=await fetch('/api/endpoint/poll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label:browserEndpointLabel(),capabilities:['display.output','audio.output','audio.speak','media.play','input.text'],metadata:{device:browserEndpointLabel(),platform:navigator.platform||'',audio_unlocked:browserAudioUnlocked}})});const d=await r.json();for(const a of (d.actions||[])){if(a.action==='audio.speak')browserSpeak(a)}}catch{}
  setTimeout(pollEndpointActions,900);
}
pollEndpointActions();
const signalSession=localStorage.getItem('signal-session')||crypto.randomUUID();
localStorage.setItem('signal-session',signalSession);
a.imageSmoothingEnabled=c.imageSmoothingEnabled=false;
let files=[],energy=.22,mood='quiet',particles=[],artQuietUntil=0,visualTurn=0;
let art={mode:'display',hold:75,fade:25,born:0,fadeStart:0,persist:false};
for(let i=0;i<260;i++)particles.push({x:Math.random()*N,y:Math.random()*N,v:3+Math.random()*12,p:Math.random()*12|0});

let events=[];
function event(text,busy=false){
 const stamp=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 events.push(`${stamp} ${String(text).toUpperCase()}`); if(events.length>8)events.shift();
 activityText.textContent=events.join('  →  ');
 activity.classList.toggle('busy',busy);
 activity.scrollLeft=activity.scrollWidth;
}
function line(cls,text){const near=log.scrollHeight-log.scrollTop-log.clientHeight<80,d=document.createElement('div');d.className=cls;d.textContent=text;log.append(d);if(near)log.scrollTop=log.scrollHeight}
function col(x){return /^#[0-9a-f]{6}$/i.test(x||'')?x:'#8fd6a2'} const q=n=>Math.max(0,Math.min(255,Number(n)||0));
function pts(arr){return (arr||[]).map(p=>[q(p[0]),q(p[1])])}
function stroke(color,width=1){c.strokeStyle=col(color);c.lineWidth=Math.max(.5,Math.min(16,Number(width)||1));c.lineCap='round';c.lineJoin='round'}

let last=performance.now(),acc=0; const DT=1/30;
function sim(dt){const quiet=performance.now()<artQuietUntil?.6:1;for(const p of particles){p.y+=p.v*dt*(.35+energy*1.7)*quiet;if(p.y>N+8){p.y=-8;p.x=Math.random()*N}if(Math.random()<dt*(1+energy*3))p.p=(p.p+1)%12}}
function render(){a.fillStyle='rgba(2,5,3,.20)';a.fillRect(0,0,N,N);const chars='01:+*·SIGNAL?';a.font='10px monospace';const quiet=performance.now()<artQuietUntil?.38:1;
 for(const p of particles){a.fillStyle=`rgba(105,190,125,${(.12+energy*.32+Math.random()*.08)*quiet})`;a.fillText(chars[p.p%chars.length],p.x,p.y)}}
function frame(t){acc+=Math.min(.1,(t-last)/1000);last=t;while(acc>=DT){sim(DT);acc-=DT}render();requestAnimationFrame(frame)}requestAnimationFrame(frame);

function state(s){if(!s)return;energy=Math.max(0,Math.min(1,Number(s.energy??energy)));mood=s.mood||mood}
function lifetime(d){
 d=d||{};const mode=['moment','display','persist'].includes(d.mode)?d.mode:'display';
 const defaults=mode==='moment'?[15,12]:mode==='persist'?[0,0]:[75,25];
 const minHold=mode==='moment'?12:mode==='display'?45:0;
 const requestedHold=Number(d.hold);
 const requestedFade=Number(d.fade);
 return {mode,hold:mode==='persist'?0:Math.max(minHold,Math.min(300,Number.isFinite(requestedHold)&&requestedHold>0?requestedHold:defaults[0])),
         fade:mode==='persist'?0:Math.max(8,Math.min(120,Number.isFinite(requestedFade)&&requestedFade>0?requestedFade:defaults[1])),
         persist:mode==='persist'};
}
function pathPoly(p,close=false){if(!p.length)return false;c.beginPath();c.moveTo(...p[0]);for(const x of p.slice(1))c.lineTo(...x);if(close)c.closePath();return true}

async function archiveSignal(scene){
 try{
  const snap=document.createElement('canvas');snap.width=N;snap.height=N;
  const x=snap.getContext('2d');x.imageSmoothingEnabled=false;
  x.fillStyle='#020503';x.fillRect(0,0,N,N);x.drawImage(A,0,0);x.drawImage(C,0,0);
  const image=snap.toDataURL('image/png');
  const r=await fetch('/api/snapshot',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image,scene})});
  const d=await r.json();
  if(r.ok&&d.saved)event('GALLERY SAVED · '+d.saved);
 }catch(err){event('GALLERY ERROR · '+err.message)}
}

function draw(s){if(!s)return;state(s.state);art={...lifetime(s.display),born:performance.now(),fadeStart:0};
 if(s.clear){c.fillStyle=col(s.clear);c.fillRect(0,0,N,N)}
 for(const o of (s.ops||[]).slice(0,512)){try{const k=o[0];
  if(k==='pixel'){c.fillStyle=col(o[3]);c.fillRect(q(o[1]),q(o[2]),1,1)}
  else if(k==='line'){stroke(o[5],o[6]);c.beginPath();c.moveTo(q(o[1]),q(o[2]));c.lineTo(q(o[3]),q(o[4]));c.stroke()}
  else if(k==='rect'){c.fillStyle=col(o[5]);stroke(o[5],o[7]);o[6]?c.fillRect(q(o[1]),q(o[2]),o[3],o[4]):c.strokeRect(q(o[1]),q(o[2]),o[3],o[4])}
  else if(k==='circle'){c.fillStyle=col(o[4]);stroke(o[4],o[6]);c.beginPath();c.arc(q(o[1]),q(o[2]),Math.max(0,o[3]),0,Math.PI*2);o[5]?c.fill():c.stroke()}
  else if(k==='ellipse'){c.fillStyle=col(o[5]);stroke(o[5],o[7]);c.beginPath();c.ellipse(q(o[1]),q(o[2]),Math.max(0,o[3]),Math.max(0,o[4]),0,0,Math.PI*2);o[6]?c.fill():c.stroke()}
  else if(k==='poly'){let p=pts(o[1]);c.fillStyle=col(o[2]);stroke(o[2],o[4]);if(pathPoly(p,true))o[3]?c.fill():c.stroke()}
  else if(k==='polyline'){let p=pts(o[1]);stroke(o[2],o[3]);if(pathPoly(p,false))c.stroke()}
  else if(k==='bezier'){stroke(o[9],o[10]);c.beginPath();c.moveTo(q(o[1]),q(o[2]));c.bezierCurveTo(q(o[3]),q(o[4]),q(o[5]),q(o[6]),q(o[7]),q(o[8]));c.stroke()}
  else if(k==='text'){c.font=`${Math.max(6,Math.min(48,Number(o[5])||12))}px monospace`;c.fillStyle=col(o[3]);c.fillText(String(o[4]).slice(0,42),q(o[1]),q(o[2]))}
  else if(k==='pulse'){stroke(o[4],1);for(let r=Math.max(1,o[3]-8);r<=o[3]+8;r+=8){c.beginPath();c.arc(q(o[1]),q(o[2]),r,0,Math.PI*2);c.stroke()}}
  else if(k==='dither'){const [x,y,w,h,ca,cb,d]=o.slice(1);for(let yy=0;yy<h;yy+=2)for(let xx=0;xx<w;xx+=2){c.fillStyle=Math.random()<(Number(d)||.5)?col(ca):col(cb);c.fillRect(q(x+xx),q(y+yy),2,2)}}
  else if(k==='noise'){c.fillStyle=col(o[5]);const amount=Math.min(2000,Math.max(0,Number(o[6])||100));for(let i=0;i<amount;i++)c.fillRect(q(o[1]+Math.random()*o[3]),q(o[2]+Math.random()*o[4]),1,1)}
 }catch{}}
 artQuietUntil=performance.now()+Math.max(4500,Math.min(10000,art.hold*300));
 event(`SIGNAL DRAW · ${art.persist?'PERSIST':Math.round(art.hold)+'S HOLD + '+Math.round(art.fade)+'S FADE'}`);
 requestAnimationFrame(()=>requestAnimationFrame(()=>archiveSignal(s)));
}
setInterval(()=>{
 if(!art.born || art.persist)return;
 const age=(performance.now()-art.born)/1000;
 if(age < art.hold)return;
 if(!art.fadeStart)art.fadeStart=performance.now();
 const alpha=Math.min(.08, 1/(Math.max(1,art.fade)*8));
 c.save();c.globalCompositeOperation='destination-out';c.fillStyle=`rgba(0,0,0,${alpha})`;c.fillRect(0,0,N,N);c.restore();
 if((performance.now()-art.fadeStart)/1000 >= art.fade){c.clearRect(0,0,N,N);art.born=0;event('SIGNAL FADED · READY')}
},125);

function layout(){const r=main.getBoundingClientRect(),w=r.width,h=r.height;let mode,size;
 if(w>h*1.18){mode=h<350?'compact':'wide';size=Math.floor(Math.min(h-(mode==='compact'?16:46),w*.38,420))}
 else {mode='stacked';size=Math.floor(Math.min(w-24,h*.43,420))}
 size=Math.max(96,size);main.classList.remove('mode-wide','mode-stacked','mode-compact');main.classList.add('mode-'+mode);main.style.setProperty('--signal-size',size+'px')}
new ResizeObserver(layout).observe(main);addEventListener('resize',layout);requestAnimationFrame(layout);

async function status(){try{const d=await(await fetch('/api/status')).json();statusEl.textContent=d.mode==='lo'?(d.lo?'LO':'LO !'):(d.ok?'OLLAMA':'OFFLINE');statusEl.title=JSON.stringify(d)}catch{statusEl.textContent='OFFLINE'}}status();
function chips(){drops.innerHTML='';for(const [i,f] of files.entries()){const x=document.createElement('span');x.className='chip'+(f.type?.startsWith('image/')?' image-chip':'');if(f.type?.startsWith('image/')&&f.encoding==='base64'){const img=document.createElement('img');img.className='chip-thumb';img.alt='';img.src=`data:${f.type||'image/jpeg'};base64,${f.content}`;x.append(img)}const label=document.createElement('span');label.textContent=f.path||f.name;x.append(label);x.title='Attached · tap to remove';x.onclick=()=>{files.splice(i,1);chips();input.focus()};drops.append(x)}}
function imageBase64(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(r.error||new Error('photo read failed'));r.onload=()=>{const value=String(r.result||'');const comma=value.indexOf(',');resolve(comma>=0?value.slice(comma+1):value)};r.readAsDataURL(file)})}
async function fileObj(file,path=file.name){
 if(file.type?.startsWith('image/')){if(file.size>12_000_000)throw Error('image is larger than 12 MB');return{name:file.name,path,size:file.size,type:file.type,encoding:'base64',content:await imageBase64(file)}}
 let content='';if(file.size<1_000_000){try{content=await file.text()}catch{content='[binary/unreadable]'}}else content=`[file omitted: ${file.size} bytes]`;return{name:file.name,path,size:file.size,type:file.type,content}
}
async function walk(entry,prefix=''){if(entry.isFile)return new Promise(r=>entry.file(async f=>r([await fileObj(f,prefix+f.name)])));if(entry.isDirectory){const rd=entry.createReader(),out=[];while(true){const b=await new Promise(r=>rd.readEntries(r));if(!b.length)break;for(const e of b)out.push(...await walk(e,prefix+entry.name+'/'))}return out}return[]}
cameraButton?.addEventListener('click',()=>cameraInput?.click());
cameraInput?.addEventListener('change',async()=>{const f=cameraInput.files?.[0];if(!f)return;try{const obj=await fileObj(f,f.name||`signal-camera-${Date.now()}.jpg`);files.push(obj);files=files.slice(-20);chips();event('CAMERA · PHOTO ATTACHED');try{const saved=await FabricBrowserViews.saveCamera(f);event('CAMERA · SAVED ON '+saved.host+' · '+(saved.shelf?'LK CLIP · ':'')+saved.path)}catch(error){event('CAMERA · attached to chat; save failed: '+error.message)}if(!input.value.trim()){input.value='what am I looking at?';input.focus();input.select()}else input.focus()}catch(err){event('CAMERA ERROR · '+err.message)}finally{cameraInput.value=''}});
addEventListener('dragover',e=>{e.preventDefault();document.body.classList.add('drag')});addEventListener('dragleave',()=>document.body.classList.remove('drag'));addEventListener('drop',async e=>{e.preventDefault();document.body.classList.remove('drag');const out=[];for(const item of e.dataTransfer.items||[]){const en=item.webkitGetAsEntry?.();if(en)out.push(...await walk(en));else{const f=item.getAsFile?.();if(f)out.push(await fileObj(f))}}files=out.slice(0,20);chips();input.focus()});
form.addEventListener('submit',async e=>{e.preventDefault();if(!endpointAuthorized)return;if(window.LookCurtain?.consume(input))return;const text=input.value.trim();if(!text&&!files.length)return;line('user','› '+(text||`[${files.length} dropped item${files.length===1?'':'s'}]`));input.value='';input.placeholder='say something · drop files';const sent=files;files=[];chips();
 if(/^\/(help|lk)$/i.test(text)){line('assistant','Signal commands: /fortune (print an illustrated fortune) · /help · /clear · /status · /gallery · /player · /mix (Mercury Mix decks) · /studio (four-track Tape) · /drums (step sequencer) · /museum (offline art collection) · /ytr (YouTube Radio; paste a link and say add this to YouTube Radio) · /reader or /books (or let’s continue reading TITLE) · /dash or /fabric (live Fabric dashboard) · /art ascii|image|off. Media output lives on the active player card; This Device streams to the current browser. CAM attaches an iPhone/rear-camera photo; Return accepts the prefilled vision prompt or typing replaces it. Everything else goes to LO.');return}
 if(FabricBrowserViews.loungeCommand(text)){line('assistant','Fabric Lounge: '+FabricBrowserViews.openLounge());return}
 if(FabricBrowserViews.gypsyCommand(text)){const url=FabricBrowserViews.openGypsy();line('assistant','Gypsy Astronaut TV: '+url);return}
 if(FabricBrowserViews.mixCommand(text)){const url=FabricBrowserViews.openMix(text);line('assistant','Mercury Mix: '+url);return}
 if(FabricBrowserViews.theaterCommand(text)){const url=FabricBrowserViews.openTheater();const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Open Fabric Theater ↗';log.append(link);return}
 if(FabricBrowserViews.museumCommand(text)){const url=FabricBrowserViews.openMuseum();const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Open LOOK Museum ↗';log.append(link);return}
 if(FabricBrowserViews.radioAddCommand(text)){try{line('assistant',await FabricBrowserViews.addRadio(FabricBrowserViews.radioAddCommand(text)))}catch(error){line('assistant','YouTube Radio: '+error.message)}return}
 if(FabricBrowserViews.radioCommand(text)){const url=FabricBrowserViews.openRadio(FabricBrowserViews.radioCommand(text));const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Open YouTube Radio ↗';log.append(link);return}
 if(FabricBrowserViews.booksCommand(text)){const url=FabricBrowserViews.openBooks(FabricBrowserViews.booksCommand(text));const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='Open Mercury Reader / Continue reading ↗';log.append(link);return}
 if(FabricBrowserViews.fabricCommand(text)){const url=FabricBrowserViews.openFabric(text);const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.textContent='↗ Open Fabric dashboard';link.className='artifact';log.append(link);event('FABRIC DASHBOARD');return}
 if(/^\/clear$/i.test(text)){log.innerHTML='';c.clearRect(0,0,N,N);art.born=0;fetch('/api/session/clear',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session:signalSession})}).catch(()=>{});event('CLEARED');return}
 if(/^\/status$/i.test(text)){status();line('system',statusEl.title||statusEl.textContent);return}
 if(/^\/gallery$/i.test(text)){try{const d=await(await fetch('/api/status')).json();line('system','Gallery: '+(d.gallery||'disabled'))}catch{line('system','Gallery unavailable')}return}
 if(/^\/art(?:\s+(ascii|image|high-res|off))?$/i.test(text)){const mode=(text.split(/\s+/)[1]||'ascii').toLowerCase();signalArtwork.setMode(mode==='high-res'?'image':mode);mediaDismissed=false;await pollMedia(true);line('system','Album art: '+signalArtwork.mode);return}
 if(/^\/player$/i.test(text)){mediaDismissed=false;await pollMedia(true);return}
 const imageView=FabricBrowserViews.beginImage(text);
 const imageController=imageView.wanted?new AbortController():null;
 const imageTimer=imageController?setTimeout(()=>imageController.abort(),imageView.timeoutMs):null;
 energy=.65;event('LO REQUEST',true);
 if(/^\s*(?:please\s+)?(?:play|put on|start)\b/i.test(text))event('MEDIA · SEARCHING',true);
 try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,files:sent,visual:false,session:signalSession,media_node:mediaNode,media_endpoint:selectedMediaOutput}),signal:imageController?.signal});const d=await r.json();if(!r.ok||d.error)throw Error(d.error||r.statusText);
 if(d.media){const routeTarget=selectedMediaOutput==='browser'?thisDeviceLabel():(targetNode(selectedMediaOutput)||String(d.media.node||mediaNode||'native'));const routePlayer=selectedMediaOutput==='browser'?'browser':String(d.media.player||'mpv');event(`MEDIA ROUTE · ${routeTarget} · ${routePlayer}`)}
 if(d.media&&selectedMediaOutput==='browser'&&Array.isArray(d.media.queue)&&d.media.queue.length){
   const source=String(d.media.node||mediaNode||'');
   browserMedia={active:false,sourceNode:source,index:Number(d.media.index||0),queue:d.media.queue.slice(),state:'loading',position:0,duration:0};
   mediaDismissed=false;const browserStarted=await browserPlayIndex(browserMedia.index);
   if(browserStarted&&source){fetch('/api/media/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',node:source})}).then(x=>{if(!x.ok)event('MEDIA WARNING · source stop failed')}).catch(()=>event('MEDIA WARNING · source stop failed'))}
 }
 if(d.text)line('assistant',d.text);if(Array.isArray(d.lo_events) && d.lo_events.length){
   for(const e of d.lo_events){
     const raw=String(e.event||'');
     const name=raw.replaceAll('_',' ');
     if(!name)continue;
     if(raw==='source_receipt'){
       const bits=[e.edge,e.source,e.confidence,e.as_of?('as of '+e.as_of):''].filter(Boolean);
       line('system','source › '+bits.join(' · '));
     }
     let detail=e.model||e.tool||e.tokens||e.message||e.edge||'';
     event(`LO ${name}${detail?' · '+detail:''}`);
   }
 } else event('LO RESPONSE');
 if(Array.isArray(d.artifacts))for(const x of d.artifacts){
   if(String(x.type||'').startsWith('image/')){const img=document.createElement('img');img.src=x.url;img.alt=x.name;img.className='artifact-image';log.append(img)}
   const a=document.createElement('a');a.href=x.url;a.target='_blank';a.rel='noopener';a.textContent='↗ '+x.name;a.className='artifact';log.append(a);event('ARTIFACT READY · '+x.name)}
 const imageResult=imageView.finish(d);
 if(imageResult.error)line('error',imageResult.error);
 if(imageResult.images.length&&!imageResult.opened)line('system','Image ready · use its ↗ link to open a new tab if your browser blocked automatic opening.');
 const myTurn=++visualTurn;
 if(text||d.text){event('SIGNAL COMPOSE',true);fetch('/api/visual',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,answer:d.text||'',events:d.lo_events||[]})}).then(r=>r.json()).then(vd=>{
   if(myTurn!==visualTurn)return;const vk=vd?.visual?.kind;
   if(vk==='draw'){const src=vd.visual.scene_source||'unknown',kind=vd.visual.fallback_kind||'';event(vd.visual.fallback?`SIGNAL FALLBACK · ${kind||src}`:`SIGNAL RESPONSE · ${src}`);draw(vd.signal)}
   else if(vk==='error')event('SIGNAL ERROR · '+(vd.visual.error||'UNKNOWN'));
 }).catch(err=>event('SIGNAL ERROR · '+err.message))}
 event('READY');pollMedia(true);energy=Math.max(.25,energy*.65)}
 catch(err){imageView.fail('No image result was confirmed. The worker may still be running. Signal reported: '+err.message);event('ERROR · '+err.message);line('error','! '+err.message);energy=.15}finally{if(imageTimer!==null)clearTimeout(imageTimer)}});

let mediaNode='',mediaOutputs=[],lastMediaState=null,nodeMediaState=null;
const browserAudio=new Audio();browserAudio.preload='metadata';
// Full screen changes presentation only: the playing media element stays attached.
function createMediaFullscreen(doc){
 let host=null,previousFocus=null,nativeVideo=null,playingVideo=null,oldControls=false;
 const active=target=>host===target;
 function refresh(){
  for(const button of doc.querySelectorAll('[data-media-fullscreen]')){
   const target=button.closest('.media')||button.closest('#mediaPanel');
   const on=active(target);button.textContent=on?'Exit full screen':'Full screen';
   button.setAttribute('aria-pressed',String(on));
  }
 }
 function finish(){
  const old=host;host=null;
  if(old)old.classList.remove('media-fullscreen');if(playingVideo)playingVideo.controls=oldControls;playingVideo=null;
  nativeVideo=null;doc.body.classList.remove('media-fullscreen-open');refresh();
  if(previousFocus?.isConnected)previousFocus.focus();else old?.querySelector('[data-media-fullscreen]')?.focus();previousFocus=null;
 }
 async function exit(){
  try{
   if(nativeVideo?.webkitDisplayingFullscreen)nativeVideo.webkitExitFullscreen();
   else if(doc.fullscreenElement||doc.webkitFullscreenElement)await (doc.exitFullscreen?.()||doc.webkitExitFullscreen?.());
  }finally{finish()}
 }
 async function toggle(target){
  if(!target)return;
  if(active(target)){await exit();return}
  if(host)await exit();
  host=target;previousFocus=doc.activeElement;const video=target.querySelector('video');
  playingVideo=video;oldControls=video?.controls||false;if(video)video.controls=true;
  target.classList.add('media-fullscreen');doc.body.classList.add('media-fullscreen-open');refresh();
  if(video&&!video.dataset.fullscreenBound){
   video.dataset.fullscreenBound='1';video.addEventListener('webkitendfullscreen',finish);
  }
  try{
   const request=target.requestFullscreen||target.webkitRequestFullscreen;
   if(request){await request.call(target);return}
   if(video?.webkitEnterFullscreen){nativeVideo=video;video.webkitEnterFullscreen();return}
  }catch{
   // Some iOS browsers expose the API but only permit native video full screen.
   try{if(video?.webkitEnterFullscreen){nativeVideo=video;video.webkitEnterFullscreen();return}}catch{nativeVideo=null}
  }
  target.querySelector('[data-media-fullscreen]')?.focus();
 }
 function changed(){if(host&&!doc.fullscreenElement&&!doc.webkitFullscreenElement&&!nativeVideo)finish()}
 doc.addEventListener('fullscreenchange',changed);doc.addEventListener('webkitfullscreenchange',changed);
 doc.addEventListener('keydown',event=>{
  if(!host)return;
  if(event.key==='Escape'){event.preventDefault();exit().catch(finish)}
  if(event.key==='Tab'){
   const buttons=[...host.querySelectorAll('button,a[href],input,select,video[controls],audio[controls]')].filter(el=>!el.disabled&&!el.hidden&&(!el.getClientRects||el.getClientRects().length));
   if(!buttons.length)return;
   const first=buttons[0],last=buttons[buttons.length-1];
   if(event.shiftKey&&(doc.activeElement===first||!host.contains(doc.activeElement))){event.preventDefault();last.focus()}
   else if(!event.shiftKey&&(doc.activeElement===last||!host.contains(doc.activeElement))){event.preventDefault();first.focus()}
  }
 });
 return {toggle,exit,active,refresh,closeWithin(root){if(host&&(root===host||root.contains(host)))exit().catch(finish)}};
}

const signalFullscreen=createMediaFullscreen(document);
const browserVideo=document.createElement('video');browserVideo.preload='metadata';browserVideo.controls=true;browserVideo.playsInline=true;browserVideo.className='media-video';
let browserElement=browserAudio,browserPlayGeneration=0;
function browserIsVideo(entry){return String(entry?.media_type||'').startsWith('video/')||/\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(String(entry?.path||entry?.title||''))}
function stopBrowserElement(el){try{el.pause();el.removeAttribute('src');el.load()}catch{}}
let browserMedia={active:false,sourceNode:'',index:0,queue:[],state:'stopped',position:0,duration:0};
let selectedMediaOutput='browser',mediaHandoff=false,mediaPickerActive=false;
function thisDeviceLabel(){return /iPhone/i.test(navigator.userAgent)?'This iPhone':/iPad/i.test(navigator.userAgent)?'This iPad':'This Device'}
function nodeTarget(node){return `node:${String(node||'')}`}
function targetNode(target){return String(target||'').startsWith('node:')?String(target).slice(5):''}
async function pollMediaOutputs(){try{const r=await fetch('/api/media/outputs',{cache:'no-store'});if(!r.ok)return;const d=await r.json();mediaOutputs=Array.isArray(d.outputs)?d.outputs:[];
 // Browser endpoints belong to themselves by default. A Fabric node becomes the
 // output only after the user explicitly chooses it in OUT for this page session.
 if(selectedMediaOutput==='browser')return;
 const selected=targetNode(selectedMediaOutput)||mediaNode;
 if(selected&&mediaOutputs.some(x=>String(x.node||'')===selected)){mediaNode=selected;selectedMediaOutput=nodeTarget(selected);return}
 selectedMediaOutput='browser';mediaNode=''
}catch{}}
let mediaDismissed=false,mediaExpanded=false,lastMediaKey='';
function mediaTime(v){v=Number(v);if(!Number.isFinite(v)||v<0)return '--:--';v=Math.floor(v);return v>=3600?`${Math.floor(v/3600)}:${String(Math.floor(v%3600/60)).padStart(2,'0')}:${String(v%60).padStart(2,'0')}`:`${Math.floor(v/60)}:${String(v%60).padStart(2,'0')}`}
function mediaButton(label,title,action,index=null){const b=document.createElement('button');b.type='button';b.className='media-button';b.textContent=label;b.title=title;b.onclick=()=>mediaControl(action,index);return b}
const signalArtwork=new SignalArtwork(document,globalThis.localStorage);
function mediaCoverUrl(entry,node){return signalArtwork.url(entry,node||browserMedia.sourceNode||mediaNode)}
function browserSnapshot(){const queue=browserMedia.queue||[],index=Math.max(0,Math.min(browserMedia.index,Math.max(0,queue.length-1)));return{available:true,active:browserMedia.active,state:browserMedia.state,index,count:queue.length,queue,entry:{...(queue[index]||{}),artwork_url:mediaCoverUrl(queue[index]||{})},position:browserElement.currentTime||0,duration:browserElement.duration||0,node:'browser',output_id:'browser'}}
async function browserMediaUrl(entry,index){const direct=String(entry?.url||entry?.stream_url||'');if(/^https?:\/\//i.test(direct))return direct;const itemId=String(entry?.id||'');const digest=String(entry?.digest||'');const node=String(entry?.node||browserMedia.sourceNode||'');let qs;if(itemId){qs=new URLSearchParams({kind:browserIsVideo(entry)?'video':'audio',node,id:itemId,index:String(index)})}else if(digest){qs=new URLSearchParams({kind:'artifact',node,digest})}else{throw Error('media item has no stream identity')}const r=await fetch('/api/media/ticket?'+qs.toString(),{cache:'no-store'});let d={};try{d=await r.json()}catch{}if(!r.ok||!d.url)throw Error(d.error||'media ticket failed');return d.url+`&t=${Date.now()}`}
async function browserPlayIndex(index){const queue=browserMedia.queue||[];if(!queue.length)throw Error('browser queue is empty');const generation=++browserPlayGeneration;index=Math.max(0,Math.min(Number(index)||0,queue.length-1));browserMedia.index=index;const entry=queue[index]||{};const hint=String(entry?.playability?.status||'');if(hint==='protected_or_restricted')throw Error('protected/restricted media · choose another item or a native output');const next=browserIsVideo(entry)?browserVideo:browserAudio;if(browserElement!==next)stopBrowserElement(browserElement);browserElement=next;browserMedia.state='loading';browserMedia.active=false;renderMedia(browserSnapshot(),true);const url=await browserMediaUrl(entry,index);if(generation!==browserPlayGeneration||browserElement!==next)return false;next.src=url;next.load();try{await next.play()}catch(err){if(generation!==browserPlayGeneration||err?.name==='AbortError'){event('MEDIA · PLAY SUPERSEDED');return false}const code=Number(browserElement.error?.code||0),detail=code===1?'aborted':code===2?'network/source':code===3?'decode':code===4?'unsupported source/codec':(err?.name||'playback');const advice=code===3||code===4?' · try another item or a native output':'';throw Error(`${detail} · ${err?.message||'media play failed'}${advice}`)}if(generation!==browserPlayGeneration)return false;browserMedia.active=true;browserMedia.state='playing';renderMedia(browserSnapshot(),true);return true}
async function selectMediaOutput(next,selectEl){const previous=selectedMediaOutput;if(!next||next===previous)return;const sourceState=nodeMediaState;
 try{
  if(next==='browser'){
   if(!sourceState?.queue?.length)throw Error('no node media queue to hand off');
   const source=String(sourceState.node||mediaNode||'');if(!source)throw Error('source media node unavailable');
   // Do not rebuild the native <select> while iOS is dismissing its picker.
   // The selected target is authoritative immediately; polling is suspended until
   // Safari either accepts playback or the transaction rolls back.
   selectedMediaOutput='browser';mediaHandoff=true;browserMedia={active:false,sourceNode:source,index:Number(sourceState.index||0),queue:sourceState.queue.slice(),state:'loading',position:0,duration:0};mediaDismissed=false;event(`MEDIA · MOVE ${source} → ${thisDeviceLabel()}`,true);
   await browserPlayIndex(browserMedia.index);mediaHandoff=false;
   const stop=await fetch('/api/media/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'stop',node:source})});if(!stop.ok)event('MEDIA WARNING · source stop failed');
   event(`MEDIA · MOVED → ${thisDeviceLabel()}`);renderMedia(browserSnapshot(),true);return
  }
  const nextNode=targetNode(next);if(!nextNode)throw Error('invalid media output');
  if(selectedMediaOutput==='browser'){
   event(`MEDIA · MOVE ${thisDeviceLabel()} → ${nextNode}`,true);
   const r=await fetch('/api/media/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:browserMedia.sourceNode,target:nextNode,index:browserMedia.index})});const d=await r.json();if(!r.ok||d.error)throw Error(d.error||r.statusText);
   stopBrowserElement(browserElement);browserMedia.active=false;browserMedia.state='stopped';mediaNode=nextNode;selectedMediaOutput=next;nodeMediaState=d;event(`MEDIA · MOVED → ${nextNode}`);renderMedia(d,true);return
  }
  const source=targetNode(previous)||mediaNode;
  if(sourceState?.active&&source&&source!==nextNode){event(`MEDIA · MOVE ${source} → ${nextNode}`,true);const r=await fetch('/api/media/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source,target:nextNode,index:sourceState.index})});const d=await r.json();if(!r.ok||d.error)throw Error(d.error||r.statusText);nodeMediaState=d;event(`MEDIA · MOVED → ${nextNode}`)}
  mediaNode=nextNode;selectedMediaOutput=next;mediaDismissed=false;await pollMedia(true)
 }catch(err){mediaHandoff=false;selectedMediaOutput=previous;if(next==='browser'){browserElement.pause();browserMedia.active=false;browserMedia.state='stopped'}event('MEDIA MOVE ERROR · '+err.message);renderMedia(previous==='browser'?browserSnapshot():(nodeMediaState||lastMediaState),true)}}
const signalMediaSession=new SignalMediaSession(navigator,globalThis.MediaMetadata,browserSnapshot,mediaControl);
function mediaPlaybackLabel(d,entry){return selectedMediaOutput==='browser'&&d.state==='loading'&&browserIsVideo(entry)?'Preparing / loading video · first playback may take a few minutes':selectedMediaOutput==='browser'&&d.state==='error'?'Video could not load · retry or check the source computer':`${mediaTime(d.position)} / ${mediaTime(d.duration)}`}
function renderMedia(d,force=false){
 signalMediaSession.update(selectedMediaOutput==='browser');
 lastMediaState=d||null;if(selectedMediaOutput!=='browser'&&d?.node&&d.node!=='browser')nodeMediaState=d;
 // Native iOS select pickers are tied to the exact DOM element that opened them.
 // Media polling may update state while the picker is open, but must not replace
 // the card/select until Safari finishes the interaction.
 if(mediaPickerActive)return;
 const queue=Array.isArray(d?.queue)?d.queue:[],active=Boolean(d?.active),entry=d?.entry||{};const key=[selectedMediaOutput,d?.state,d?.index,d?.count,entry.artist,entry.album,entry.title,queue.map(row=>row.id||row.path||row.url||row.title).join(','),mediaExpanded,signalArtwork.mode].join('|');const unchanged=key===lastMediaKey;if(key!==lastMediaKey){if(active)mediaDismissed=false;lastMediaKey=key}
 if(!d?.available||!queue.length||mediaDismissed){signalFullscreen.closeWithin(mediaPanel);mediaPanel.hidden=true;mediaPanel.innerHTML='';return}
 // Time ticks update only progress; rebuilding art/controls restarts animations
 // and interrupts touch interactions even though the media item did not change.
 if(!force&&unchanged&&!mediaPanel.hidden){
   const fill=mediaPanel.querySelector('.media-progress-bar i'),clock=mediaPanel.querySelector('.media-progress span');
   if(fill)fill.style.width=(Number(d.duration)>0?Math.max(0,Math.min(1,Number(d.position||0)/Number(d.duration)))*100:0).toFixed(1)+'%';
   if(clock)clock.textContent=mediaPlaybackLabel(d,entry);
   return;
 }
 mediaPanel.hidden=false;mediaPanel.dataset.playback=d.state||'';mediaPanel.dataset.video=String(browserIsVideo(entry));
 // Keep an active <video> attached while rebuilding the surrounding controls.
 // Chromium aborts play() when the media element itself is removed from the DOM;
 // Safari is more forgiving, which hid this lifecycle bug during the first demo.
 const keepVideo=selectedMediaOutput==='browser'&&browserIsVideo(entry)&&browserVideo.parentNode===mediaPanel;
 if(keepVideo){for(const child of [...mediaPanel.children])if(child!==browserVideo)child.remove()}
 else mediaPanel.innerHTML='';
 const head=document.createElement('div');head.className='media-head';const tag=document.createElement('span');tag.textContent='NOW PLAYING';const state=document.createElement('span');state.className='media-state';state.textContent=String(d.state||'').toUpperCase();head.append(tag,state);
 const title=document.createElement('div');title.className='media-title';title.textContent=entry.title||'Media';const artist=document.createElement('div');artist.className='media-artist';artist.textContent=[entry.artist,entry.album].filter(Boolean).join(' · ');
 const progress=document.createElement('div');progress.className='media-progress';const ratio=(Number(d.duration)>0)?Math.max(0,Math.min(1,Number(d.position||0)/Number(d.duration))):0;const bar=document.createElement('div');bar.className='media-progress-bar';const fill=document.createElement('i');fill.style.width=(ratio*100).toFixed(1)+'%';bar.append(fill);const clock=document.createElement('span');clock.textContent=mediaPlaybackLabel(d,entry);progress.append(bar,clock);
 const controls=document.createElement('div');controls.className='media-controls';controls.append(mediaButton('◀◀','Previous','prev'),mediaButton(d.state==='paused'?'▶':'❚❚',d.state==='paused'?'Play':'Pause','toggle'),mediaButton('▶▶','Next','next'));
 const outputRow=document.createElement('div');outputRow.className='media-output-row';const outLabel=document.createElement('span');outLabel.textContent='OUT';const outMenu=document.createElement('div');outMenu.className='media-output-menu';
 const choices=[{target:'browser',label:thisDeviceLabel(),available:true},...mediaOutputs.map(row=>({target:nodeTarget(row.node),label:String(row.node||'local'),available:row.available!==false,reason:String(row.reason||row.error||'').trim()}))];
 for(const choice of choices){const b=document.createElement('button');b.type='button';b.className='media-output-choice'+(choice.target===selectedMediaOutput?' selected':'');b.disabled=!choice.available;b.textContent=choice.label+(choice.target===selectedMediaOutput?' ●':'')+(!choice.available&&choice.reason?` · ${choice.reason}`:'');b.onclick=()=>selectMediaOutput(choice.target,b);outMenu.append(b)}
 outputRow.append(outLabel,outMenu);
 const shownOutput=selectedMediaOutput==='browser'?thisDeviceLabel():(targetNode(selectedMediaOutput)||d.node||mediaNode||'local');const meta=document.createElement('div');meta.className='media-meta';const playability=String(entry?.playability?.status||'');const playHint=playability&&playability!=='browser_candidate'?` · ${playability.replaceAll('_',' ')}`:'';const playerHint=selectedMediaOutput==='browser'?'browser':String(d.player||'mpv');meta.textContent=`${shownOutput} · ${playerHint} · queue ${d.count||queue.length} tracks · ${Number(d.index||0)+1}/${d.count||queue.length}${playHint}`;
 const actions=document.createElement('div');actions.className='media-actions';const q=document.createElement('button');q.type='button';q.className='media-link';q.textContent=mediaExpanded?'Hide queue':'Queue';q.onclick=()=>{mediaExpanded=!mediaExpanded;renderMedia(selectedMediaOutput==='browser'?browserSnapshot():d,true)};const stop=mediaButton('Stop','Stop playback','stop');stop.classList.add('media-link');const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='media-link';dismiss.textContent='Dismiss';dismiss.onclick=()=>{signalFullscreen.closeWithin(mediaPanel);mediaDismissed=true;mediaPanel.hidden=true};const artMode=document.createElement('div');artMode.className='media-art-modes';artMode.setAttribute('role','group');artMode.setAttribute('aria-label','Album art style');for(const [value,label] of [['ascii','ASCII'],['image','Image'],['off','Art off']]){const b=document.createElement('button');b.type='button';b.className='media-link';b.textContent=label;b.setAttribute('aria-pressed',String(value===signalArtwork.mode));b.onclick=()=>{signalArtwork.setMode(value);renderMedia(selectedMediaOutput==='browser'?browserSnapshot():d,true)};artMode.append(b)};const full=document.createElement('button');full.type='button';full.className='media-fullscreen-button';full.textContent='Full screen';full.dataset.mediaFullscreen='';full.onclick=()=>signalFullscreen.toggle(mediaPanel).catch(err=>event('FULL SCREEN · '+err.message));head.append(full);actions.append(q,artMode,stop,dismiss);
 if(keepVideo){mediaPanel.insertBefore(head,browserVideo);mediaPanel.insertBefore(title,browserVideo);mediaPanel.insertBefore(artist,browserVideo)}
 else{mediaPanel.append(head,title,artist);if(selectedMediaOutput==='browser'&&browserIsVideo(entry))mediaPanel.append(browserVideo)}
 if(!browserIsVideo(entry)){const art=signalArtwork.render(mediaCoverUrl(entry,d.node==='browser'?browserMedia.sourceNode:d.node));if(art)mediaPanel.append(art);const ambient=document.createElement('div');ambient.className='media-ambient';ambient.setAttribute('aria-label','Ambient audio visualization');for(let i=0;i<16;i++){const bar=document.createElement('i');bar.style.setProperty('--bar',i);ambient.append(bar)}mediaPanel.append(ambient)}
 mediaPanel.append(progress,controls,outputRow,meta,actions);signalFullscreen.refresh();if(mediaExpanded){const list=document.createElement('div');list.className='media-queue';queue.forEach((row,i)=>{const b=document.createElement('button');b.type='button';b.className='media-queue-row'+(i===Number(d.index)?' current':'');b.onclick=()=>mediaControl('jump',i);const n=document.createElement('span');n.textContent=String(i+1).padStart(2,'0');const t=document.createElement('span');t.textContent=[row.artist,row.title].filter(Boolean).join(' — ')||'Media';b.append(n,t);list.append(b)});mediaPanel.append(list)}}
async function mediaControl(action,index=null){try{event('MEDIA · '+action.toUpperCase(),true);if(selectedMediaOutput==='browser'){
 if(action==='play'){await browserElement.play();browserMedia.active=true;browserMedia.state='playing'}else if(action==='pause'){browserElement.pause();browserMedia.state='paused'}else if(action==='seek'){const duration=browserElement.duration;if(Number.isFinite(duration)&&Number.isFinite(Number(index)))browserElement.currentTime=Math.max(0,Math.min(Number(index),duration))}else if(action==='toggle'){if(browserElement.paused){await browserElement.play();browserMedia.active=true;browserMedia.state='playing'}else{browserElement.pause();browserMedia.state='paused'}}else if(action==='next'){await browserPlayIndex(browserMedia.index+1)}else if(action==='prev'){await browserPlayIndex(browserMedia.index-1)}else if(action==='jump'){await browserPlayIndex(index)}else if(action==='stop'){browserPlayGeneration++;browserElement.pause();browserMedia.active=false;browserMedia.state='stopped';signalMediaSession.update(false);signalFullscreen.closeWithin(mediaPanel);mediaPanel.hidden=true}else throw Error('unsupported browser media control');if(browserMedia.active)renderMedia(browserSnapshot(),true);event('MEDIA · '+action.toUpperCase());return}
 const node=targetNode(selectedMediaOutput)||mediaNode;const r=await fetch('/api/media/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,index,node})});const d=await r.json();if(!r.ok||d.error)throw Error(d.error||r.statusText);nodeMediaState=d;mediaDismissed=false;renderMedia(d,true);event('MEDIA · '+action.toUpperCase())}catch(err){event('MEDIA ERROR · '+err.message)}}
async function pollMedia(force=false){if(mediaHandoff)return;if(selectedMediaOutput==='browser'){renderMedia(browserSnapshot(),force);return}const node=targetNode(selectedMediaOutput)||mediaNode;try{const r=await fetch('/api/media?node='+encodeURIComponent(node||''),{cache:'no-store'});if(!r.ok)return;const d=await r.json();nodeMediaState=d;renderMedia(d,force)}catch{}}
for(const el of [browserAudio,browserVideo]){el.addEventListener('error',()=>{if(selectedMediaOutput==='browser'&&browserElement===el){browserMedia.state='error';browserMedia.active=false;renderMedia(browserSnapshot())}});el.addEventListener('timeupdate',()=>{if(selectedMediaOutput==='browser'&&browserElement===el)renderMedia(browserSnapshot())});el.addEventListener('pause',()=>{if(selectedMediaOutput==='browser'&&browserElement===el&&browserMedia.active){browserMedia.state='paused';renderMedia(browserSnapshot())}});el.addEventListener('playing',()=>{if(selectedMediaOutput==='browser'&&browserElement===el){browserMedia.active=true;browserMedia.state='playing';renderMedia(browserSnapshot())}});el.addEventListener('ended',()=>{if(selectedMediaOutput!=='browser'||browserElement!==el)return;if(browserMedia.index+1<browserMedia.queue.length)browserPlayIndex(browserMedia.index+1).catch(err=>event('MEDIA ERROR · '+err.message));else{browserMedia.state='stopped';browserMedia.active=false;signalMediaSession.update(false);signalFullscreen.closeWithin(mediaPanel);mediaPanel.hidden=true}})}
setInterval(()=>pollMedia(false),1000);pollMediaOutputs().then(()=>pollMedia(true));setInterval(pollMediaOutputs,8000);

let activeDecisionKey='';
function renderDecision(d){
 if(!d){decisionPanel.hidden=true;decisionPanel.innerHTML='';activeDecisionKey='';return}
 const key=String(d.node||'local')+':'+String(d.id||'');
 const left=Math.max(0,Math.ceil((Number(d.expires||0)*1000-Date.now())/1000));
 decisionPanel.hidden=false;decisionPanel.innerHTML='';
 const head=document.createElement('div');head.className='decision-head';
 const who=document.createElement('span');who.textContent=`FABRIC INPUT · ${d.node||d.origin||'local'}`;
 const timer=document.createElement('span');timer.textContent=`${left}s`;head.append(who,timer);
 const q=document.createElement('div');q.className='decision-question';q.textContent=String(d.question||'Decision required');
 const choices=document.createElement('div');choices.className='decision-choices';
 for(const choice of (d.choices||[])){const b=document.createElement('button');b.type='button';b.className='decision-choice';b.textContent=String(choice.label||choice.value);b.onclick=()=>answerDecision(d,choice.value);choices.append(b)}
 const meta=document.createElement('div');meta.className='decision-meta';
 const fallback=String(d.fallback||'defer');meta.textContent=`${d.profile||'workspace'} · ${Math.round(Number(d.confidence||0)*100)}% · timeout: ${fallback}`;
 decisionPanel.append(head,q,choices,meta);
 if(key!==activeDecisionKey){event('FABRIC INPUT REQUEST');activeDecisionKey=key}
}
async function answerDecision(d,selected){
 try{const r=await fetch('/api/fabric/decisions/answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({node:d.node,id:d.id,selected})});const out=await r.json();if(!r.ok||out.error)throw Error(out.error||r.statusText);event(`FABRIC INPUT · ${selected}`);activeDecisionKey='';await pollDecisions();input.focus()}catch(err){event('DECISION ERROR · '+err.message)}
}
async function pollDecisions(){
 try{const r=await fetch('/api/fabric/decisions',{cache:'no-store'});if(!r.ok)return;const d=await r.json();const rows=Array.isArray(d.decisions)?d.decisions:[];renderDecision(rows[0]||null)}catch{}
}
setInterval(pollDecisions,750);pollDecisions();

let lastFabricLight='';

// Reminder content is text, so saved notes never become executable browser markup.
let notebookReminderKey='';
const notebookReminderPanel=document.createElement('section');
notebookReminderPanel.setAttribute('aria-label','Due reminders');
notebookReminderPanel.style.cssText='position:fixed;bottom:16px;right:16px;max-width:420px;max-height:50vh;overflow:auto;z-index:10000;background:Canvas;color:CanvasText;border:1px solid currentColor;border-radius:8px;padding:12px;box-shadow:0 4px 24px #0003';
notebookReminderPanel.hidden=true;
document.body.appendChild(notebookReminderPanel);
const reminderAlertsSeen=new Set();
let reminderAlertsEnabled=false,reminderAudio=null;
function enableReminderAlerts(){
 reminderAlertsEnabled=true;
 const Audio=window.AudioContext||window.webkitAudioContext;
 if(Audio){reminderAudio=reminderAudio||new Audio();reminderAudio.resume().catch(()=>{})}
 if('Notification' in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{});
 notebookReminderKey='';
}
function alertReminder(row){
 if(!reminderAlertsEnabled||reminderAlertsSeen.has(row.event_id))return;
 reminderAlertsSeen.add(row.event_id);
 if('Notification' in window&&Notification.permission==='granted'){
  try{new Notification('Fabric reminder',{body:String(row.title),tag:row.event_id})}catch{}
 }
 if(reminderAudio&&reminderAudio.state==='running'){
  const oscillator=reminderAudio.createOscillator(),gain=reminderAudio.createGain();
  oscillator.connect(gain);gain.connect(reminderAudio.destination);
  oscillator.frequency.value=880;gain.gain.setValueAtTime(.07,reminderAudio.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001,reminderAudio.currentTime+.3);
  oscillator.start();oscillator.stop(reminderAudio.currentTime+.3);
 }
}
function renderNotebookReminders(rows){
 const key=rows.map(row=>row.event_id+':'+row.revision).join('|');
 if(key===notebookReminderKey)return;
 notebookReminderKey=key;
 notebookReminderPanel.replaceChildren();
 notebookReminderPanel.hidden=!rows.length;
 if(rows.length){const enable=document.createElement('button');enable.textContent=reminderAlertsEnabled?'Browser alerts enabled':'Enable browser sound / notifications';enable.disabled=reminderAlertsEnabled;enable.onclick=enableReminderAlerts;notebookReminderPanel.appendChild(enable)}
 for(const row of rows){
  alertReminder(row);
  const card=document.createElement('article'),heading=document.createElement('strong');
  const overdue=Date.now()/1000-row.remind_at>60;
  heading.textContent=(overdue?'Overdue · ':'Reminder · ')+row.title;
  card.appendChild(heading);
  const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('pre');
  summary.textContent='Open note';body.textContent=row.body;
  body.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:inherit';
  details.append(summary,body);card.appendChild(details);
  for(const choice of ['done','snooze']){
   const button=document.createElement('button');
   button.textContent=choice==='done'?'Done':'Snooze 10 minutes';
   button.style.margin='6px';
   button.onclick=async()=>{
    button.disabled=true;
    try{
     const response=await fetch('/api/notebook/answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:row.id,revision:row.revision,choice})});
     const result=await response.json();
     if(!response.ok||result.ok===false||result.error)throw Error(result.error||'Could not update reminder');
     card.remove();if(notebookReminderPanel.children.length<=1){notebookReminderPanel.hidden=true;notebookReminderPanel.replaceChildren()};
     notebookReminderKey='';
    }catch(error){button.disabled=false;button.title=error.message;button.textContent='Retry · '+error.message}
   };
   card.appendChild(button);
  }
  notebookReminderPanel.appendChild(card);
 }
}
async function pollFabricLight(){
 try{const r=await fetch('/api/fabric/lights',{cache:'no-store'});if(!r.ok)return;const d=await r.json();renderNotebookReminders(d.reminders||[]);const light=d.light||null;const color=String(light?.color||'off');const key=(light?.show_id||light?.id||'')+':'+color;
  const css={red:'#7b1717',green:'#176b35',blue:'#173d7b',white:'#d8e4dc',off:'transparent'}[color]||'transparent';
  fabricLight.style.background=css;fabricLight.style.opacity=color==='off'?'0':'0.82';
  if(light&&key!==lastFabricLight){event(`FABRIC ${String(light.pattern||'LIGHT').toUpperCase()} · ${color.toUpperCase()}`);lastFabricLight=key}
  if(!light){fabricLight.style.opacity='0';lastFabricLight=''}
 }catch{}
}
setInterval(pollFabricLight,400);pollFabricLight();

input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit()}});
