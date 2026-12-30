/* Shared by Signal and Albert: browser-local views, never compute-worker windows. */
(function(root){
  const IMAGE_WAIT_MS=15*60*1000,CHAT_WAIT_MS=185000;
  function imageRequest(text){
    const value=String(text||'');
    return ((/\b(generate|draw|render|paint|illustrate|create|make)\b/i.test(value)&&
      /\b(image|picture|photo|photograph|illustration|artwork|drawing|painting|portrait|poster|logo|sketch|wallpaper)\b/i.test(value))||
      /^(?:please\s+)?(?:draw|paint|illustrate)\s+/i.test(value)||
      (/^(?:please\s+)?generate\s+/i.test(value)&&!/\b(code|script|report|summary|password|key|backup|playlist|note)\b/i.test(value)))&&
      !/\b(?:don't|do not|never)\s+(?:generate|draw|render|paint|create|make)\b/i.test(value);
  }
  function imageArtifacts(payload){
    const found=[];const seen=new Set();
    function add(item){
      const type=String(item?.type||item?.mime||'');
      if(type!=='image'&&!type.startsWith('image/'))return;
      try{
        const url=new URL(item.url||item.src,root.location.href);
        if(!/^https?:$/.test(url.protocol)||url.origin!==root.location.origin||
           !/^\/(?:api\/present\/|v1\/artifacts\/|api\/artifact\?)/.test(url.pathname+url.search)||seen.has(url.href))return;
        seen.add(url.href);found.push({url:url.href,name:String(item.name||item.title||'Generated image')});
      }catch{}
    }
    function visit(value){
      if(!value||typeof value!=='object')return;
      if(Array.isArray(value)){value.forEach(visit);return}
      add(value);(value.artifacts||[]).forEach(add);
      if(value.items)visit(value.items);if(value.result)visit(value.result);if(value.fold)visit(value.fold);
    }
    visit(payload);return found;
  }
  function beginImage(text){
    const wanted=imageRequest(text);let tab=null;
    // Reserve during the submit gesture; opening after a long generation is
    // otherwise blocked by Safari and other browsers' transient activation rules.
    if(wanted){try{tab=root.open('about:blank','_blank');if(tab){tab.opener=null;tab.document.title='Generating image';tab.document.body.textContent='Generating your image… This tab will display it when it is ready.'}}catch{}}
    return {
      wanted,
      // Scope long waits to image work; ordinary requests keep their own budget.
      timeoutMs:wanted?IMAGE_WAIT_MS:CHAT_WAIT_MS,
      finish(payload){
        const images=imageArtifacts(payload);
        if(!wanted)return {images,opened:false};
        if(!images.length){const error='No image file was received. Generation is not confirmed; check the response in Signal or Albert for the worker error.';this.fail(error);return {images,opened:false,error}}
        try{if(tab&&!tab.closed){tab.location.replace(images[0].url);tab=null;return {images,opened:true}}}catch{}
        return {images,opened:false};
      },
      fail(message){try{if(tab&&!tab.closed){tab.document.title='Image result not confirmed';tab.document.body.textContent=String(message||'No image result was confirmed. The worker may still be running. Return to Signal or Albert for details.')}}catch{}},
      cancel(){try{if(tab&&!tab.closed)tab.close()}catch{}tab=null}
    };
  }
  function loungeCommand(text){return /^\/(?:lounge|vr)$/i.test(String(text||'').trim())}
  function openLounge(){const url=new URL('/lounge',root.location.href).href;root.open(url,'_blank','noopener');return url}
  function gypsyCommand(text){return /^\/gypsy$/i.test(String(text||'').trim())}
  function openGypsy(){const url=new URL('/gypsy',root.location.href).href;try{root.open(url,'_blank','noopener')}catch{}return url}
  async function saveCamera(file){
    const url=URL.createObjectURL(file),image=new Image();
    try{
      image.src=url;await image.decode();
      const canvas=document.createElement('canvas'),ratio=Math.min(1,1920/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      while(blob&&blob.size>3145728&&canvas.width>320){
        const small=document.createElement('canvas');small.width=Math.round(canvas.width*.8);small.height=Math.round(canvas.height*.8);
        small.getContext('2d').drawImage(canvas,0,0,small.width,small.height);canvas.width=small.width;canvas.height=small.height;canvas.getContext('2d').drawImage(small,0,0);
        blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      }
      if(!blob||blob.size>3145728)throw Error('Could not prepare this photo for LK Clip');
      const response=await root.fetch('/api/photo',{method:'POST',headers:{'Content-Type':'image/png'},body:blob});
      const result=await response.json();if(!response.ok)throw Error(result.error||'Photo save failed');return result;
    }finally{URL.revokeObjectURL(url)}
  }
  function mixCommand(text){return /^(?:\/(?:mix|mixer|studio|drums)|(?:open|launch) mercury (?:mix|studio))[.!]?$/i.test(String(text||'').trim())}
  function openMix(text=''){const base=/studio/i.test(text)?'/mix#tape':/drums/i.test(text)?'/mix#drums':'/mix';const url=new URL(base,root.location.href).href;root.open(url,'_blank','noopener');return url}
  function theaterCommand(text){return /^\/theater$/i.test(String(text||'').trim())}
  function openTheater(){const url=new URL('/theater',root.location.href).href;root.open(url,'_blank','noopener');return url}
  function museumCommand(text){return /^\/museum$/i.test(String(text||'').trim())}
  function openMuseum(){const url=new URL('/museum',root.location.href).href;try{root.open(url,'_blank','noopener')}catch{}return url}
  function radioCommand(text){
    const match=String(text||'').trim().match(/^\/ytr(?:\s+(https?:\/\/\S+))?$/i);
    return match?{url:match[1]||''}:null;
  }
  function radioAddCommand(text){
    const value=String(text||'').trim();
    const links=value.match(/https?:\/\/[^\s<>]+/gi)||[];
    const words=value.replace(/https?:\/\/[^\s<>]+/gi,' ').replace(/[<>"“”()[\]]/g,' ').replace(/\s+/g,' ').trim().replace(/[.!?:,]+$/,'');
    if(!/^(?:(?:please|can you|could you)\s+)?(?:add|queue|save)\s+(?:(?:this|that|it|this video|this link|this youtube video|the video|the link)\s+)?(?:to|in|for)\s+(?:(?:my|our|the)\s+)?(?:youtube\s+radio|ytr)(?:\s+queue)?(?:\s+please)?$/i.test(words))return null;
    if(links.length!==1)return {error:'Paste one YouTube video link in the same message, followed by “add this to YouTube Radio”.'};
    return {url:links[0].replace(/[).,!?:;]+$/,'')};
  }
  async function addRadio(command){
    if(command.error)throw Error(command.error);
    let owner;
    try{owner=JSON.parse(root.localStorage.getItem('look-ytr-owner'))}catch{}
    if(typeof owner!=='string'||!owner){
      const response=await root.fetch('/api/ytr/config');const config=await response.json();
      if(!response.ok||!config.owner)throw Error(config.error||'Could not find the YouTube Radio queue owner');
      owner=config.owner;
    }
    const response=await root.fetch('/api/ytr?'+new URLSearchParams({target:owner}),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'add',url:command.url})});
    const data=await response.json();
    if(!response.ok||!data.ok)throw Error(data.error||'The queue did not confirm this addition');
    const receipt=data.radio_added,item=data.items?.find(item=>item.id===receipt?.id);
    if(!item)throw Error('The queue did not return an addition receipt. Check /ytr before retrying.');
    return (receipt.already_present?'Already in':'Added to')+' YouTube Radio on '+data.node+': '+(item.title||item.url)+'. Playback has not started.';
  }
  function openRadio(command){
    const url=new URL('/ytr',root.location.href);if(command?.url)url.searchParams.set('url',command.url);
    try{root.open(url.href,'_blank','noopener')}catch{}
    return url.href;
  }
  function fabricCommand(text){return /^(?:\/(?:fabric(?:\s+update)?|dash|dashboard)|(?:please\s+)?(?:show|open)(?:\s+(?:me|our|the))?\s+fabric(?:\s+(?:dash|dashboard|status))?)[.!?]?$/i.test(String(text||'').trim())}
  function openFabric(text=""){
    const url=new URL('/fabric.html'+(/\bfabric\s+update\b/i.test(text)?'?update=1':''),root.location.href).href;
    try{root.open(url,'_blank','noopener')}catch{}
    return url;
  }
  function createBookAhead({read,audio,createURL=blob=>URL.createObjectURL(blob),revokeURL=url=>URL.revokeObjectURL(url)}){
    let entry=null;
    function clear(){
      const old=entry;entry=null;if(!old)return;
      old.controller.abort();if(old.url)revokeURL(old.url);
    }
    return {
      clear,
      prepare(key,readRoute,audioRoute){
        if(entry?.key===key)return entry.promise;
        clear();const current={key,controller:new AbortController(),url:''};entry=current;
        current.promise=Promise.all([read(readRoute,current.controller.signal),audio(audioRoute,current.controller.signal)]).then(([value,blob])=>{
          if(current.controller.signal.aborted)return null;
          current.url=createURL(blob);return {value,url:current.url};
        }).catch(()=>{if(entry===current)clear();return null});
        return current.promise;
      },
      take(key){
        if(!entry||entry.key!==key){clear();return null}
        // Keep an unfinished handoff cancelable if the reader seeks again.
        const current=entry;
        return current.promise.then(result=>{if(entry===current)entry=null;return result});
      }
    };
  }
  function bookPosition(chapters,chapter,paragraph,delta=1){
    let c=chapter,p=paragraph+delta;
    if(p>=chapters[c].paragraphs){c++;p=0}
    if(p<0){c--;if(c>=0)p=chapters[c].paragraphs-1}
    return c<0||c>=chapters.length?null:{chapter:c,paragraph:p};
  }
  function bookQuery(value){
    value=String(value||'').trim().replace(/^[ .!?]+|[ .!?]+$/g,'');
    if(/^["“].*["”]$/.test(value))return value.slice(1,-1);
    if(/\s+book$/i.test(value))value=value.replace(/\s+book$/i,'').replace(/^(?:the|a|an)\s+/i,'');
    return value.replace(/^(?:the\s+)?book\s+/i,'').trim();
  }
  function booksCommand(text){
    const value=String(text||'').trim().replace(/[.!?]+$/,'').replace(/\s+/g,' ').replace(/^(?:(?:well|okay|ok|let['’]?s|let us|can we|could we|can you|could you|please|I want to|I'd like to)[,\s]+)+/i,'');
    if (/^\/(?:books|reader|mercury-reader)$/i.test(value)||/^(?:open\s+)?mercury reader$/i.test(value)||/^(?:(?:show|open|list) (?:my |our |the )?(?:books|bookshelf|book library)|what books (?:do we|do I) have)$/i.test(value))return {query:'',resume:false};
    if (/^(?:continue|resume) (?:reading|listening)(?:\s+please)?$/i.test(value))return {query:'',resume:true};
    const match=value.match(/^(?:read(?: (?:some(?: more)?|more)(?: of)?)?|try reading|try to read|start reading|continue(?: reading| listening)?|resume(?: reading| listening)?|listen to)\s+(.+?)(?:\s+please)?$/i);
    if(!match||/^(?:(?:my|our|the)\s+)?(?:notes?|files?|articles?|webpages?|messages?|clipboard|music|playback|songs?|tracks?|albums?|playlists?|podcasts?|videos?|movies?)\b|^(?:this|that|it|with|writing|working|from|on|about|up on)\b/i.test(match[1]))return null;
    return {query:bookQuery(match[1].replace(/^to\s+/i,'')),resume:true};
  }
  function bookMatches(query,rows){
    const fold=text=>String(text||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase();
    const terms=fold(bookQuery(query)).split(/\s+/).filter(Boolean);
    const exact=rows.filter(row=>terms.every(term=>fold(row.title+' '+(row.author||'')).includes(term)));
    if(exact.length)return {status:'matched',entries:exact};
    function similar(a,b){
      if(Math.min(a.length,b.length)<4)return 0;
      const right=Array.from({length:b.length-1},(_,i)=>b.slice(i,i+2));let common=0;
      for(let i=0;i<a.length-1;i++){const index=right.indexOf(a.slice(i,i+2));if(index>=0){common++;right.splice(index,1)}}
      return 2*common/Math.max(1,a.length+b.length-2);
    }
    const scored=rows.map(row=>{
      const words=fold(row.title+' '+(row.author||'')).match(/[\p{L}\p{N}_]+/gu)||[];
      return {row,score:terms.length?Math.min(...terms.map(term=>Math.max(0,...words.map(word=>similar(term,word))))):0};
    }).filter(item=>item.score>=.65).sort((a,b)=>b.score-a.score);
    return {status:scored.length?'suggestions':'no_match',entries:scored.slice(0,8).map(item=>item.row)};
  }
  function openBooks(command){
    const url=new URL('/reader',root.location.href);
    if(command.query)url.searchParams.set('query',command.query);
    if(command.resume)url.searchParams.set('resume','1');
    try{root.open(url.href,'_blank','noopener')}catch{}
    return url.href;
  }
  root.FabricBrowserViews={loungeCommand,openLounge,mixCommand,openMix,saveCamera,theaterCommand,openTheater,gypsyCommand,openGypsy,museumCommand,openMuseum,radioAddCommand,addRadio,radioCommand,openRadio,beginImage,imageArtifacts,imageRequest,fabricCommand,openFabric,booksCommand,openBooks,bookQuery,bookMatches,createBookAhead,bookPosition};
})(globalThis);


// Books uses the same authorized host gateway in Signal and Albert.
(async function(){
  if(typeof document==='undefined'||!document.getElementById?.('books-app'))return;
  const $=id=>document.getElementById(id),audio=$('audio');
  let libraryGeneration=0,shelfQuery='',discovery=null,sortOrder='title',collectionFilter='pool',collectionNames=[];
  let downloadOwner='';
  try{sortOrder=localStorage.getItem('look-books-shelf-sort')||'title'}catch{}
  if(!['title','author','opened','added'].includes(sortOrder))sortOrder='title';
  let catalog=[],book=null,model=null,chapter=0,paragraph=0,generation=0,lastSave=0,saving=Promise.resolve();
  let activeAudioURL='',playbackIntent=false,switchingAudio=false,requestedPosition=null;
  const MAX_AHEAD_AUDIO_BYTES=8*1024*1024;
  const ahead=FabricBrowserViews.createBookAhead({
    read:(route,signal)=>api(route,undefined,signal),
    audio:async(route,signal)=>{
      const response=await fetch(route,{signal,cache:'no-store'});
      if(!response.ok||Number(response.headers.get('Content-Length'))>MAX_AHEAD_AUDIO_BYTES)throw Error('Next narration unavailable');
      const blob=await response.blob();if(blob.size>MAX_AHEAD_AUDIO_BYTES)throw Error('Next narration too large');return blob;
    }
  });
  function releaseAudio(){if(activeAudioURL)URL.revokeObjectURL(activeAudioURL);activeAudioURL=''}
  function narrationRoute(c,p){return '/api/books/audio?'+params({chapter:c,paragraph:p,pauses,...((selectedVoice||defaultVoice)?{voice:selectedVoice||defaultVoice}:{})})}
  function prepareNext(){
    if(!book||!model||audio.paused||audio.ended)return;
    const next=FabricBrowserViews.bookPosition(model.chapters,chapter,paragraph);
    if(!next){ahead.clear();return}
    const route=narrationRoute(next.chapter,next.paragraph);
    ahead.prepare(route,'/read?'+params({...next,content:next.chapter===chapter?'0':'1'}),route);
  }
  let content=null,follow=true,fontSize=21,theme='paper',speed=1,selectedVoice='',defaultVoice='',voiceByOwner={},pauses='natural',desktopQuiet=false;
  try{const prefs=JSON.parse(localStorage.getItem('look-books-appearance')||'{}');
    fontSize=Math.max(16,Math.min(32,Number(prefs.fontSize)||21));theme=prefs.theme==='dark'?'dark':'paper';follow=prefs.follow!==false;
    speed=Math.max(.5,Math.min(2,Number(prefs.speed)||1));
    desktopQuiet=prefs.desktopQuiet===true;
    if(['voice','natural','relaxed'].includes(prefs.pauses))pauses=prefs.pauses;
    if(prefs.voices&&typeof prefs.voices==='object')voiceByOwner=prefs.voices;
  }catch{}
  function appearance(){
    document.documentElement.dataset.theme=theme;document.documentElement.style.setProperty('--reading-size',fontSize+'px');
    $('theme').textContent=theme==='dark'?'Paper theme':'Dark theme';$('theme').setAttribute('aria-pressed',String(theme==='dark'));
    $('font-size').textContent=fontSize;$('font-smaller').disabled=fontSize<=16;$('font-larger').disabled=fontSize>=32;
    $('follow').setAttribute('aria-pressed',String(follow));
    $('speech-speed').value=speed;$('speech-speed-value').textContent=Number(speed.toFixed(2))+'×';
    $('pauses').value=pauses;
    syncControls();
    audio.defaultPlaybackRate=speed;audio.playbackRate=speed;
    try{localStorage.setItem('look-books-appearance',JSON.stringify({theme,fontSize,follow,speed,pauses,desktopQuiet,voices:voiceByOwner}))}catch{}
  }
  const compactMedia=matchMedia('(max-width:1100px), (max-height:600px), (hover: none) and (pointer: coarse)');
  const preferences=document.querySelector('.preferences');
  function syncControls(){
    const compact=$('books-app').classList.contains('compact-reader');
    $('books-app').classList.toggle('desktop-quiet',!compact&&desktopQuiet);
    $('controls-toggle').textContent=compact?'Controls':desktopQuiet?'Show controls':'Hide controls';
    $('controls-toggle').setAttribute('aria-expanded',String(compact?$('books-app').classList.contains('controls-open'):!desktopQuiet));
    $('compact-previous').textContent=compact?'←':'← Previous';
    $('compact-next').textContent=compact?'→':'Next →';
  }
  function dismissDrawer(restoreFocus=false){
    $('books-app').classList.remove('controls-open');syncControls();
    if(restoreFocus)$('controls-toggle').focus();
  }
  function controlsOpen(open,restoreFocus=false){
    const compact=$('books-app').classList.contains('compact-reader');
    if(!compact){desktopQuiet=!open;appearance();focusPassage();return}
    $('books-app').classList.toggle('controls-open',open);syncControls();
    if(open)$('controls-close').focus();else if(restoreFocus)$('controls-toggle').focus();
  }
  function syncTransport(){
    $('compact-play').textContent=playbackIntent?'Pause':'Play';
    $('compact-play').setAttribute('aria-label',playbackIntent?'Pause narration':'Play narration');
    $('compact-play').setAttribute('aria-pressed',String(playbackIntent));
    $('compact-play').disabled=!book||!model;
    const position=requestedPosition||{chapter,paragraph};
    $('compact-previous').disabled=!model||!FabricBrowserViews.bookPosition(model.chapters,position.chapter,position.paragraph,-1);
    $('compact-next').disabled=!model||!FabricBrowserViews.bookPosition(model.chapters,position.chapter,position.paragraph);
  }
  function readerLayout(){
    const compact=compactMedia.matches&&$('books-app').classList.contains('reading');
    $('books-app').classList.toggle('compact-reader',compact);
    // Move the existing controls, retaining their state, handlers and unique IDs.
    const home=compact?$('reader-appearance'):$('appearance-home');
    if(preferences.parentElement!==home)home.append(preferences);
    if(!compact)dismissDrawer();
    syncControls();
    syncTransport();focusPassage();
  }
  compactMedia.addEventListener('change',readerLayout);
  function focusPassage(smooth=false){
    const active=$('passage').querySelector('[aria-current="true"]');if(!active||!follow)return;
    const viewport=$('reading-body'),a=active.getBoundingClientRect(),v=viewport.getBoundingClientRect();
    viewport.scrollTo({top:viewport.scrollTop+a.top-v.top-Math.max(0,(viewport.clientHeight-active.offsetHeight)/2),
      behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'auto'});
  }
  function highlight(){
    $('passage').querySelectorAll('[data-paragraph]').forEach(element=>{
      const active=Number(element.dataset.paragraph)===paragraph;
      if(active)element.setAttribute('aria-current','true');else element.removeAttribute('aria-current');
    });
    focusPassage(true);
  }
  function renderChapter(){
    const elements=[],images=content.images||[];
    for(let i=0;i<=content.paragraphs.length;i++){
      images.filter(image=>image.before===i).forEach(image=>{
        const figure=document.createElement('figure'),picture=document.createElement('img');
        picture.alt=image.alt||'Book illustration';picture.loading='lazy';picture.decoding='async';
        picture.src='/api/books/image?'+params({chapter,image:image.index});figure.append(picture);
        picture.onload=()=>focusPassage();
        picture.onerror=()=>{picture.remove();caption.textContent='Illustration unavailable'+(image.alt?': '+image.alt:'.')};
        const caption=document.createElement('figcaption');caption.textContent=image.alt||'';figure.append(caption);elements.push(figure);
      });
      if(i===content.paragraphs.length)break;
      const index=i+(content.start||0),p=document.createElement('p');p.className='reading-paragraph';p.dataset.paragraph=index;p.tabIndex=0;p.textContent=content.paragraphs[i];
      const select=()=>{const autoplay=playbackIntent;save();load(chapter,index,autoplay).then(()=>save()).catch(e=>status(e.message))};
      p.onclick=select;p.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select()}};elements.push(p);
    }
    $('passage').replaceChildren(...elements);
  }
  function libraryView(){dismissDrawer();++generation;playbackIntent=false;requestedPosition=null;ahead.clear();audio.pause();save();$('reader').hidden=true;$('library').hidden=false;$('books-app').classList.remove('reading');readerLayout()}
  function status(text){$('status').textContent=text}
  async function api(route='',payload,signal){
    const response=await fetch('/api/books'+route,payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal}:{cache:'no-store',signal});
    const value=await response.json();if(!response.ok||value.error)throw Error(value.error||'Books request failed');return value;
  }
  function params(extra={}){return new URLSearchParams({target:book.node||'local',id:book.id,...extra})}
  function save(finished=false){
    if(!book||!model)return;
    const route='/progress?'+params(),id=book.id,fields={chapter,paragraph,offset:Number.isFinite(audio.currentTime)?audio.currentTime:0,finished};
    book.reading={...fields,updated:Date.now()/1000};
    saving=saving.catch(()=>{}).then(()=>api(route,{id,fields})).catch(error=>status('Progress not saved: '+error.message));
  }
  async function load(c,p,autoplay=false,resumeOffset=0){
    requestedPosition=c===undefined?null:{chapter:c,paragraph:p};
    const preparedTask=c===undefined?null:ahead.take(narrationRoute(c,p));
    if(c===undefined)ahead.clear();
    const mine=++generation;playbackIntent=autoplay;switchingAudio=true;syncTransport();audio.pause();audio.removeAttribute('src');audio.load();releaseAudio();
    status('Preparing your reading position…');
    const needContent=!content||content.legacy||c===undefined||c!==chapter;
    const prepared=preparedTask?await preparedTask:null;
    if(mine!==generation){if(prepared?.url)URL.revokeObjectURL(prepared.url);return}
    const value=prepared?.value||await api('/read?'+params({...(c===undefined?{}:{chapter:c,paragraph:p}),content:needContent?'1':'0'}));
    if(mine!==generation){if(prepared?.url)URL.revokeObjectURL(prepared.url);return}
    model=value;chapter=value.chapter;paragraph=value.paragraph;requestedPosition=null;
    $('reader').hidden=false;$('library').hidden=true;$('books-app').classList.add('reading');$('title').textContent=book.title;readerLayout();
    if(value.content){content=value.content;renderChapter()}
    else if(needContent){content={paragraphs:[value.text],images:[],start:paragraph,legacy:true};renderChapter()}
    highlight();
    $('where').textContent=`${value.chapters[chapter].title} · paragraph ${paragraph+1}/${value.chapters[chapter].paragraphs}`;
    $('chapters').replaceChildren(...value.chapters.map((row,i)=>{const o=document.createElement('option');o.value=i;o.textContent=row.title;return o}));$('chapters').value=chapter;
    const coverURL='/api/books/cover?'+params();
    if($('cover').getAttribute('src')!==coverURL){
      $('cover').hidden=false;$('cover').onerror=()=>{$('cover').hidden=true};$('cover').src=coverURL;
    }
    activeAudioURL=prepared?.url||'';
    audio.src=activeAudioURL||narrationRoute(chapter,paragraph);switchingAudio=false;
    audio.playbackRate=speed;
    const offset=c===undefined?(value.reading.offset||0):resumeOffset;
    audio.onloadedmetadata=()=>{if(mine!==generation)return;audio.playbackRate=speed;if(offset&&offset<audio.duration)audio.currentTime=offset};
    audio.onerror=()=>{if(mine!==generation)return;playbackIntent=false;syncTransport();status('Narration unavailable. Check that the book owner is reachable and has a speech voice and ffmpeg installed.')};
    status('Ready. Press Play to prepare narration and listen on this device.');
    syncTransport();
    if(playbackIntent){status('Preparing narration…');await audio.play().catch(()=>{if(mine===generation){playbackIntent=false;syncTransport();status('Tap Play to continue listening.')}})}
  }
  async function open(row){
    ++libraryGeneration;dismissDrawer();playbackIntent=false;requestedPosition=null;ahead.clear();audio.pause();if(book)save();book=row;$('book-favorite').setAttribute('aria-label',row.favorite?'Remove from Favorites':'Add to Favorites');$('book-favorite').title=row.favorite?'Remove from Favorites':'Add to Favorites';$('book-favorite').setAttribute('aria-pressed',String(!!row.favorite));$('book-reject').hidden=!row.starter_managed&&!row.removal_due;$('book-reject').textContent=row.removal_due?'↶':'👎';$('book-reject').setAttribute('aria-label',row.removal_due?'Undo removal':'Thumbs down');$('book-reject').title=row.removal_due?'Undo removal':'Thumbs down · remove in 48 hours';model=null;content=null;const mine=++generation;
    status('Loading narration voices…');
    let options;try{options=await api('/voices?'+params())}catch{options={voices:[]}}
    if(mine!==generation)return;
    const voices=options.voices||[];
    defaultVoice=options.default?.id||'';
    selectedVoice=voices.some(voice=>voice.id===voiceByOwner[book.node||'local'])?voiceByOwner[book.node||'local']:'';
    const standards=Object.entries(options.standard||{}).filter(([,voice])=>voice).map(([kind,voice])=>({...voice,name:'British '+kind+' — '+voice.name}));
    $('voice').replaceChildren(...[{id:'',name:options.default?'Default — '+options.default.name:'Default voice'},...standards,...voices.filter(voice=>!standards.some(row=>row.id===voice.id))].map(voice=>{
      const option=document.createElement('option');option.value=voice.id;option.textContent=voice.name+(voice.locale?' · '+voice.locale:'');return option;
    }));$('voice').value=selectedVoice;$('voice').disabled=!voices.length;
    await load();window.scrollTo({top:0,behavior:'auto'});focusPassage();
  }
  async function move(delta,autoplay=false){
    if(!model)return;save();const start=requestedPosition||{chapter,paragraph};
    const next=FabricBrowserViews.bookPosition(model.chapters,start.chapter,start.paragraph,delta);
    if(!next){if(delta>0){playbackIntent=false;ahead.clear();save(true);syncTransport();status('Book finished.')}return}
    await load(next.chapter,next.paragraph,autoplay);save();
  }
  function button(label,click){const b=document.createElement('button');b.textContent=label;b.onclick=()=>Promise.resolve().then(click).catch(e=>status(e.message));return b}
  function gutenbergId(row){
    if(/^[1-9]\d{0,8}$/.test(String(row.gutenberg_id||'')))return String(row.gutenberg_id);
    for(const key of ['source_url','url','identifier'])for(const value of String(row[key]||'').split('; ')){
      try{const u=new URL(value);if(!['www.gutenberg.org','gutenberg.org'].includes(u.hostname))continue;
        const m=u.pathname.match(/^\/ebooks\/([1-9]\d*)(?:\.opds|\.epub(?:\d)?(?:\.images|\.noimages)?)?\/?$/)||u.pathname.match(/^\/(?:cache\/epub|files)\/([1-9]\d*)\//);
        if(m)return m[1];
      }catch{}
    }
    return '';
  }
  async function curate(row,action,extra={}){
    return api('/'+action+'?'+new URLSearchParams({target:row.node||'local'}),{id:row.id,...extra});
  }
  async function favoriteBook(row){
    const selected=!row.favorite;
    await curate(row,'favorite',{selected});
    await shelf(shelfQuery);
    status(selected?'Saved to Favorites — use 👍 Favorites to find it; kept on your Fabric, not deleted.':'Removed from Favorites — still available in To explore and All books.');
  }
  function rating(icon,label,pressed,action){const b=button(icon,action);b.className='rating';b.title=label;b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(pressed));return b}
  async function rejectBook(row){
    const action=row.removal_due?'restore':'reject';
    if(action==='reject'&&!confirm('Hide “'+row.title+'” now and remove its downloaded file after 48 hours? You can undo in Pending removals. It will not be chosen for automatic refill again.'))return;
    await curate(row,action);await shelf(shelfQuery);
    status(action==='restore'?'Book restored.':'Hidden · undo within 48 hours in Pending removals.');
  }
  function collectionOptions(){
    const select=$('collection-filter');
    select.replaceChildren(...[['pool','To explore'],['favorites','Favorites'],['all','All books'],['rejected','Pending removals'],...collectionNames.map(n=>['c:'+n,n])].map(([value,label])=>{const o=document.createElement('option');o.value=value;o.textContent=label;return o}));
    if(![...select.options].some(o=>o.value===collectionFilter))collectionFilter='pool';select.value=collectionFilter;
  }
  async function addCollection(row){
    const name=prompt('Collection name'+(collectionNames.length?' · existing: '+collectionNames.join(', '):''));
    if(!name?.trim())return;
    await curate(row,'collect',{name:name.trim(),selected:true});await shelf(shelfQuery);status('Added to '+name.trim());
  }
  function downloadOwners(value){
    const owners=[...new Set([...(value.owners||[]),...(value.entries||[]).map(r=>r.node),value.node].filter(n=>typeof n==='string'&&n))];
    if(!owners.length)owners.push('local');
    let saved=downloadOwner;try{saved=saved||localStorage.getItem('look-books-download-owner')}catch{}
    downloadOwner=owners.includes(saved)?saved:owners.includes(value.download_owner)?value.download_owner:owners[0];
    $('download-owner').replaceChildren(...owners.map(name=>{const option=document.createElement('option');option.value=name;option.textContent=name;return option}));
    $('download-owner').value=downloadOwner;
  }
  function show(rows,discover=false){
    $('result-count').textContent=rows.length+(discover?(rows.length===1?' result':' results'):(rows.length===1?' book':' books'));
    $('items').replaceChildren(...rows.map(row=>{
      const id=gutenbergId(row),owned=discover&&id?catalog.find(book=>gutenbergId(book)===id):null;
      const b=button(row.title+(row.author?' — '+row.author:''),async()=>{
        if(row.kind==='subject')return discoverMode('subject',row.subject);
        if(!discover||owned)return open(owned||row);
        const target=downloadOwner;
        if(!target)throw Error('Choose a download owner first.');
        if(!confirm('Download '+row.title+' to '+target+'’s books library?'))return;
        b.disabled=true;
        try{
          status('Downloading book to '+target+'…');
          const value=await api('/fetch?'+new URLSearchParams({target}),{url:row.url});
          if(!value.book?.id)throw Error('Download was not confirmed. Refresh the shelf before retrying.');
          collectionFilter='all';$('query').value=value.book.title;await shelf(value.book.title);
          if(!catalog.some(r=>r.id===value.book.id))throw Error('Book saved on '+(value.node||target)+', but the shelf refresh could not find it. Reconnect that owner and refresh My shelf.');
          status('Verified on '+(value.node||target)+': '+value.book.title+' · showing the downloaded book in All books.');
        }finally{b.disabled=false}
      });
      if(owned){b.classList.add('owned');const badge=document.createElement('small');badge.textContent='Already on your shelf · Read';b.append(badge)}
      if(row.kind!=='subject'&&(!discover||id)){
        const thumb=document.createElement('span');thumb.className='book-thumb';thumb.setAttribute('aria-hidden','true');
        const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';
        img.src=discover?'/api/books/discovery-cover?id='+id:'/api/books/cover?'+new URLSearchParams({target:row.node||'local',id:row.id});
        img.onerror=()=>{img.remove();thumb.textContent='BOOK'};thumb.append(img);b.prepend(thumb);
      }
      if(discover)return b;
      const card=document.createElement('div');card.className='book-card';card.append(b);
      const actions=document.createElement('div');actions.className='book-actions';card.append(actions);
      actions.append(rating('👍',row.favorite?'Remove from Favorites':'Add to Favorites',!!row.favorite,()=>favoriteBook(row)));
      if(row.starter_managed||row.removal_due)actions.append(rating(row.removal_due?'↶':'👎',row.removal_due?'Undo removal':'Thumbs down',!!row.removal_due,()=>rejectBook(row)));
      else{const protectedBook=rating('👎','Removal unavailable: manually imported book',false,()=>{});protectedBook.disabled=true;protectedBook.title='Manually imported books are protected from automatic removal.';actions.append(protectedBook)}
      const detail=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Collections'+(row.collections?.length?' · '+row.collections.join(', '):'');detail.append(summary);
      detail.addEventListener('toggle',()=>{if(!detail.open||detail.dataset.ready)return;detail.dataset.ready='true';
      for(const name of collectionNames){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=(row.collections||[]).includes(name);label.append(check,document.createTextNode(' '+name));detail.append(label);check.onchange=()=>curate(row,'collect',{name,selected:check.checked}).then(()=>shelf(shelfQuery)).catch(e=>status(e.message))}
      detail.append(button('New collection…',()=>addCollection(row)));});actions.append(detail);
      if(row.removal_due){const due=document.createElement('small');due.textContent='Removal after '+new Date(row.removal_due*1000).toLocaleString();actions.append(due)}
      return card;
    }));
  }
  function shelfRows(){
    const terms=shelfQuery.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return catalog.filter(row=>(collectionFilter!=='pool'||!row.favorite)&&(collectionFilter!=='favorites'||row.favorite)&&(collectionFilter==='rejected'?!!row.removal_due:!row.removal_due)&&(collectionFilter.startsWith('c:')?(row.collections||[]).includes(collectionFilter.slice(2)):true)).filter(row=>terms.every(term=>(row.title+' '+(row.author||'')).toLocaleLowerCase().includes(term))).sort((a,b)=>{
      const title=()=>String(a.title).localeCompare(String(b.title),undefined,{numeric:true,sensitivity:'base'});
      if(sortOrder==='opened')return (b.reading?.updated||0)-(a.reading?.updated||0)||title();
      if(sortOrder==='added')return (b.added||0)-(a.added||0)||title();
      if(sortOrder==='author')return String(a.author||'').localeCompare(String(b.author||''),undefined,{sensitivity:'base'})||title();
      return title();
    });
  }
  function libraryControls(isShelf){
    $('shelf-sort').hidden=$('sort-label').hidden=!isShelf;
    for(const id of ['collection-label','collection-filter','collection-new','refill-settings'])$(id).hidden=!isShelf;
    $('shelf').setAttribute('aria-pressed',String(isShelf&&collectionFilter==='pool'));$('favorites').setAttribute('aria-pressed',String(isShelf&&collectionFilter==='favorites'));$('discover').setAttribute('aria-pressed',String(!isShelf));
    $('load-more').hidden=true;
  }
  function renderShelf(){const rows=shelfRows();libraryControls(true);show(rows);$('shelf').textContent='My shelf ('+catalog.filter(r=>!r.favorite&&!r.removal_due).length+')';$('favorites').textContent='👍 Favorites ('+catalog.filter(r=>r.favorite&&!r.removal_due).length+')';status(rows.length?'Choose a book or continue reading.':collectionFilter==='pool'?'Your discovery pool is empty. Favorites are saved separately; daily refill can bring new books.':collectionFilter==='favorites'?'Use 👍 on a book to save it here.':collectionFilter==='rejected'?'No books pending removal.':collectionFilter.startsWith('c:')?'This collection is empty. Choose All books, then use Collections on a title.':'No matching book on your Fabric shelf. Use Search Gutenberg to find new books.')}
  async function shelf(query=''){
    const mine=++libraryGeneration;discovery=null;shelfQuery=query;libraryView();libraryControls(true);status('Loading Fabric shelf…');
    const value=await api();if(mine!==libraryGeneration)return;catalog=value.entries||[];downloadOwners(value);collectionNames=[...new Set([...(value.collections||[]),...catalog.flatMap(r=>r.collections||[])])].sort();collectionOptions();renderShelf();
    if(value.errors?.length)status('Some book owners are unavailable. Showing the reachable shelf.');
  }
  async function discoverMode(mode,subject='',query='',more=false){
    const mine=++libraryGeneration;libraryView();libraryControls(false);status('Browsing Project Gutenberg…');
    const cursor=more?discovery?.next_index:1;
    if(!cursor)return;
    const [value,shelfValue]=await Promise.all([api('/discover?'+new URLSearchParams({mode,subject,query,start_index:cursor})),api()]);
    if(mine!==libraryGeneration)return;
    catalog=shelfValue.entries||[];downloadOwners(shelfValue);
    const rows=more?[...discovery.entries,...(value.entries||[])]:value.entries||[];
    discovery={mode,subject,query,entries:rows,next_index:value.next_index};show(rows,true);
    $('load-more').hidden=!value.next_index;
    const label=mode==='subject'?subject:mode==='search'?'Search: '+query:mode==='new'?'New arrivals':mode==='subjects'?'Subjects':mode==='surprise'?'Surprise me':'Popular';
    status((value.warning?value.warning+' ':'')+'Project Gutenberg · '+label+' · '+(rows.length?(mode==='subjects'?'Choose a subject.':'Select a title to download; dimmed titles are already on your shelf.'):'No matching books.')+(shelfValue.errors?.length?' Some book owners are unavailable; ownership checks are incomplete.':''));
  }
  async function resume(query=''){
    await shelf();const match=FabricBrowserViews.bookMatches(query,catalog.filter(r=>!r.removal_due));
    const rows=match.entries.filter(row=>query||!row.reading?.finished).sort((a,b)=>(b.reading?.updated||0)-(a.reading?.updated||0));
    if(match.status==='suggestions'){show(rows);status('Closest books on your Fabric shelf — choose the one you meant.');return}
    if(!rows.length){status('No matching book on your Fabric shelf. Use Search Gutenberg to find new books.');return}
    if(query&&new Set(rows.map(r=>r.id)).size>1){show(rows);status('Choose the book you meant.');return}
    if(!query&&!rows[0].reading?.updated){show(rows);status('Choose a book to begin reading.');return}
    await open(rows[0]);
  }
  $('collection-filter').onchange=()=>{collectionFilter=$('collection-filter').value;renderShelf()};
  $('collection-new').onclick=async()=>{try{
    const name=prompt('New collection name');if(!name?.trim())return;
    const owners=[...new Set(catalog.map(r=>r.node||'local'))];const target=owners.length>1?prompt('Library owner: '+owners.join(', '),owners[0]):owners[0]||'local';if(!target)return;
    if(owners.length&&!owners.includes(target))throw Error('Choose a listed library owner');
    await api('/collection?'+new URLSearchParams({target}),{name:name.trim()});collectionFilter='c:'+name.trim();await shelf();
  }catch(e){status(e.message)}};
  $('refill-settings').onclick=async()=>{try{
    const owners=[...new Set(catalog.map(r=>r.node||'local'))];const target=owners.length>1?prompt('Library owner: '+owners.join(', '),owners[0]):owners[0]||'local';if(!target)return;
    if(owners.length&&!owners.includes(target))throw Error('Choose a listed library owner');
    const text=prompt('Daily discovery-pool refill on '+target+': target book count (1–10000), or 0 to turn off. Downloads stay on this owner.','1000');if(text===null)return;
    const count=Number(text);if(!Number.isInteger(count)||count<0||count>10000)throw Error('Choose 0–10000');
    if(!confirm(count?'Keep '+count+' undecided books plus Favorites on '+target+' with daily Gutenberg downloads? Rejected IDs stay excluded.':'Disable daily refill on '+target+'?'))return;
    await api('/refill?'+new URLSearchParams({target}),{enabled:count>0,target:count||1000});collectionFilter='pool';await shelf();status(count?'Daily refill set to '+count+' discovery books on '+target+'. Checks once a day; Favorites stay separate. No download is needed when the pool is already full.':'Daily refill disabled');
  }catch(e){status(e.message)}};
  $('book-favorite').onclick=()=>{if(book)favoriteBook(book).catch(e=>status(e.message))};
  $('book-collect').onclick=()=>{if(book)addCollection(book).catch(e=>status(e.message))};
  $('book-reject').onclick=()=>{if(book)rejectBook(book).catch(e=>status(e.message))};
  $('shelf-sort').value=sortOrder;
  $('shelf-sort').onchange=()=>{sortOrder=$('shelf-sort').value;try{localStorage.setItem('look-books-shelf-sort',sortOrder)}catch{}renderShelf()};
  $('discover').onclick=()=>discoverMode('popular').catch(e=>status(e.message));
  $('load-more').onclick=()=>{if(discovery)discoverMode(discovery.mode,discovery.subject,discovery.query,true).catch(e=>{status(e.message);$('load-more').hidden=!discovery?.next_index})};
  $('favorites').onclick=()=>{collectionFilter='favorites';shelf().catch(e=>status(e.message))};
  $('download-owner').onchange=()=>{downloadOwner=$('download-owner').value;try{localStorage.setItem('look-books-download-owner',downloadOwner)}catch{}};
  $('shelf').onclick=()=>{collectionFilter='pool';shelf().catch(e=>status(e.message))};$('continue').onclick=()=>resume().catch(e=>status(e.message));
  $('library-back').onclick=()=>shelf().catch(e=>status(e.message));
  $('theme').onclick=()=>{theme=theme==='dark'?'paper':'dark';appearance()};
  $('font-smaller').onclick=()=>{fontSize=Math.max(16,fontSize-1);appearance();focusPassage()};
  $('font-larger').onclick=()=>{fontSize=Math.min(32,fontSize+1);appearance();focusPassage()};
  $('follow').onclick=()=>{follow=!follow;appearance();focusPassage()};appearance();
  $('speech-speed').oninput=()=>{speed=Number($('speech-speed').value);appearance()};
  audio.onratechange=()=>{const rate=Math.max(.5,Math.min(2,audio.playbackRate));if(rate!==speed||rate!==audio.playbackRate){speed=rate;appearance()}};
  $('pauses').onchange=()=>{pauses=$('pauses').value;appearance();if(!book||!model)return;const position=requestedPosition||{chapter,paragraph};save();load(position.chapter,position.paragraph,playbackIntent).then(()=>save()).catch(e=>status(e.message))};
  $('voice').onchange=()=>{if(!book||!model)return;const autoplay=playbackIntent;
    selectedVoice=$('voice').value;voiceByOwner[book.node||'local']=selectedVoice;appearance();
    const position=requestedPosition||{chapter,paragraph};
    save();load(position.chapter,position.paragraph,autoplay).then(()=>save()).catch(e=>status(e.message));
  };
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>discoverMode(b.dataset.mode).catch(e=>status(e.message)));
  $('search').onsubmit=e=>{e.preventDefault();const query=$('query').value.trim();if(query&&e.submitter?.value!=='gutenberg')collectionFilter='all';(e.submitter?.value==='gutenberg'?discoverMode('search','',query):shelf(query)).catch(e=>status(e.message))};
  $('controls-toggle').onclick=()=>controlsOpen($('books-app').classList.contains('compact-reader')?!$('books-app').classList.contains('controls-open'):desktopQuiet);
  $('controls-close').onclick=()=>controlsOpen(false,true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('books-app').classList.contains('controls-open')){event.preventDefault();controlsOpen(false,true)}});
  document.addEventListener('pointerdown',event=>{if($('books-app').classList.contains('controls-open')&&!$('reader-head').contains(event.target))controlsOpen(false)});
  $('compact-previous').onclick=()=>move(-1,playbackIntent).catch(e=>status(e.message));
  $('compact-next').onclick=()=>move(1,playbackIntent).catch(e=>status(e.message));
  $('compact-play').onclick=()=>{
    if(playbackIntent){playbackIntent=false;audio.pause();syncTransport();return}
    playbackIntent=true;syncTransport();if(switchingAudio)return;
    const mine=generation;audio.play().catch(()=>{if(mine===generation){playbackIntent=false;syncTransport();status('Tap Play or Retry narration in Controls to try again.')}});
  };
  $('previous').onclick=()=>move(-1,playbackIntent).catch(e=>status(e.message));$('next').onclick=()=>move(1,playbackIntent).catch(e=>status(e.message));
  $('retry').onclick=()=>load(chapter,paragraph,true,audio.currentTime||0).catch(e=>status(e.message));
  $('chapters').onchange=()=>{const autoplay=playbackIntent;save();load(Number($('chapters').value),0,autoplay).then(()=>save()).catch(e=>status(e.message))};
  audio.onplay=()=>{if(audio.paused)return;playbackIntent=true;syncTransport();status('Preparing / playing narration…');save();focusPassage()};audio.onplaying=()=>{status('Reading on this device.');prepareNext()};
  audio.onpause=()=>{if(switchingAudio||!audio.paused)return;if(!audio.ended)playbackIntent=false;syncTransport();save();if(audio.currentSrc&&!audio.ended)status('Paused. Press Play to continue from here.')};
  audio.ontimeupdate=()=>{if(Date.now()-lastSave>5000){lastSave=Date.now();save();prepareNext()}};
  audio.onended=()=>move(1,true).catch(e=>status(e.message));
  window.addEventListener('pagehide',()=>{ahead.clear();releaseAudio();if(book&&model)fetch('/api/books/progress?'+params(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:book.id,fields:{chapter,paragraph,offset:audio.currentTime||0}}),keepalive:true}).catch(()=>{})});
  readerLayout();
  try{await shelf();const q=new URLSearchParams(location.search);if(q.has('id')){const row=catalog.filter(row=>row.id===q.get('id')).sort((a,b)=>Number(b.node===q.get('target'))-Number(a.node===q.get('target')))[0];if(row)await open(row);else status('This book is unavailable on the reachable Fabric shelf. Refresh the shelf or reconnect its owner.')}else if(q.has('resume')||q.has('query'))await resume(q.get('query')||'')}catch(e){status(e.message)}
})();

/* Fabric PIN curtain. This covers the page; it does not lock the browser or OS. */
(function(){
  if(typeof document==='undefined'||typeof window==='undefined')return;
  function mount(){
    const style=document.createElement('style');style.textContent=`
      #lk-curtain{position:fixed;inset:0;z-index:2147483646;background:#101719;color:#ebc47a;font-family:monospace;display:none}
      #lk-curtain canvas{position:absolute;inset:0;width:100%;height:100%}
      #lk-curtain form{box-sizing:border-box;position:absolute;bottom:8vh;left:50%;transform:translateX(-50%);width:min(90vw,420px);padding:20px;background:#101719ee;border:1px solid #9dbbd7;text-align:center}
      #lk-curtain input{width:8em;max-width:80%;padding:10px;background:#1d292d;color:#e6e6cf;border:1px solid #9dbbd7;font:20px monospace;text-align:center}
      #lk-curtain button{padding:9px 16px;background:#344348;color:#e6e6cf;border:1px solid #9dbbd7;border-radius:5px;cursor:pointer}
      #lk-curtain p{font:12px monospace;color:#e6e6cf}
    `;document.head.append(style);
    const layer=document.createElement('section');layer.id='lk-curtain';layer.setAttribute('aria-label','Fabric PIN curtain');
    layer.innerHTML='<canvas aria-hidden="true"></canvas><form><label for="lk-curtain-pin">LOOK CURTAIN · PIN</label><p>Ambient curtain · not an OS lock</p><input id="lk-curtain-pin" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" aria-label="Four-digit PIN" required> <button>Unlock</button><p role="status"></p></form>';
    document.body.append(layer);
    const canvas=layer.querySelector('canvas'),ctx=canvas.getContext('2d'),form=layer.querySelector('form'),pin=layer.querySelector('input'),notice=layer.querySelector('[role=status]');
    let locked=false,configured=false,busy=false,frame=0,captions=[],variant="standard",variantEpoch=0,shutdownStart=null,shutdownImage=null,previousFocus=null;
    const gypsy=document.createElement('img');gypsy.alt='Gypsy Astronaut animation';gypsy.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none';layer.insertBefore(gypsy,form);
    let gypsyRows=[],gypsyStep=-1,gypsyBusy=false,gypsyBag=[],gypsyLast=null;
    const gypsyPhase=crypto.getRandomValues(new Uint32Array(1))[0]%2500;let gypsyStarted=null;
    function nextGypsy(){
      if(!gypsyBag.length){gypsyBag=gypsyRows.slice();for(let i=gypsyBag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[gypsyBag[i],gypsyBag[j]]=[gypsyBag[j],gypsyBag[i]];}
        if(gypsyBag.length>1&&gypsyBag[gypsyBag.length-1].id===gypsyLast)[gypsyBag[0],gypsyBag[gypsyBag.length-1]]=[gypsyBag[gypsyBag.length-1],gypsyBag[0]];}
      const row=gypsyBag.pop();gypsyLast=row.id;return row;
    }
    async function gypsyFrame(step){
      if(gypsyBusy||step===gypsyStep)return;gypsyBusy=true;gypsyStep=step;
      try{if(!gypsyRows.length){const response=await fetch('/api/gypsy');if(!response.ok)throw Error('Archive unavailable');const data=await response.json();gypsyRows=Object.values(data.items||{}).filter(row=>row.sha256);}
        if(gypsyRows.length){const row=nextGypsy();gypsy.src='/api/gypsy/image?id='+encodeURIComponent(row.id);gypsyStep=step;}
      }catch(_){}finally{gypsyBusy=false;}
    }
    const words=['LISTEN','ORBIT','AWAIT','SIGNAL','RETURN','DREAM','DRIFT','ALIGN'];
    const phrases=['OBEY','CONSUME','REPRODUCE','SLEEP','CONFORM','SUBMIT','STAY ASLEEP','DO NOT QUESTION'];
    function shufflePhrases(){for(let i=phrases.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[phrases[i],phrases[j]]=[phrases[j],phrases[i]];}}
    shufflePhrases();
    function draw(stamp){
      if(shutdownStart!==null){
        const progress=Math.min(1,(stamp-shutdownStart)/650),w=canvas.width,h=canvas.height;
        const sx=progress<.65?1:Math.max(0,(1-(progress-.65)/.35)**2),sy=progress<.65?Math.max(.004,(1-progress/.65)**2):.004;
        ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
        if(progress<.65)ctx.drawImage(shutdownImage,w*(1-sx)/2,h*(1-sy)/2,w*sx,h*sy);
        else if(progress<1){ctx.fillStyle='#fff';ctx.fillRect(w*(1-sx)/2,h*(1-sy)/2,w*sx,h*sy);}
        if(progress<1){frame=requestAnimationFrame(draw);return;}
        shutdownStart=null;shutdownImage=null;layer.style.display='none';frame=0;previousFocus?.focus?.();return;
      }
      if(!locked){frame=0;return;}
      const w=canvas.width=innerWidth,h=canvas.height=innerHeight,page=Math.floor(stamp/8000),ink=['#ebc47a','#b5d6a4','#9dbbd7'][Math.floor(stamp/20000)%3],inverse=page%2;
      gypsy.style.display=variant==='gypsy'?'block':'none';
      if(variant==='gypsy'){ctx.fillStyle='#080d13';ctx.fillRect(0,0,w,h);if(gypsyStarted===null)gypsyStarted=stamp;gypsyFrame(Math.max(0,Math.floor((stamp-gypsyStarted-gypsyPhase)/10000)));frame=requestAnimationFrame(draw);return;}
      if(variant==='they-live'){
        const text=phrases[Math.floor(Math.max(0,Date.now()-variantEpoch)/12000)%phrases.length];
        ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.fillStyle='#000';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 100px Arial, sans-serif';
        const size=Math.max(1,Math.min(h*.6,100*w*.88/ctx.measureText(text).width));ctx.font=`900 ${size}px Arial, sans-serif`;ctx.fillText(text,w/2,h/2);
        ctx.textBaseline='alphabetic';frame=requestAnimationFrame(draw);return;
      }
      ctx.fillStyle='#101719';ctx.fillRect(0,0,w,h);ctx.fillStyle=ink;ctx.fillRect(0,20,w,48);
      ctx.fillStyle='#101719';ctx.font='bold 18px monospace';ctx.textAlign='center';ctx.fillText('FLIGHT DECK / FABRIC WATCH',w/2,50);
      if(inverse){ctx.fillStyle=ink;ctx.fillRect(0,h*.22,w,h*.32);}
      ctx.fillStyle=inverse?'#101719':ink;ctx.font=`bold ${Math.min(w/7.5,h/5)}px monospace`;ctx.fillText(words[page%words.length],w/2,h*.45);
      ctx.fillStyle=ink;ctx.font='16px monospace';ctx.fillText(captions[page%Math.max(1,captions.length)]||'DISTANT SIGNAL / QUIET WATCH',w/2,h*.61, w-30);
      frame=requestAnimationFrame(draw);
    }
    function update(state){
      const priorVariant=variant;variant=state.variant||'standard';variantEpoch=Number(state.revision||0)/1e6;
      if(priorVariant!==variant)form.style.display=variant==='they-live'?'none':'';
      configured=!!state.configured;captions=state.captions||captions;
      const next=!!state.locked;if(next===locked)return;locked=next;
      if(!locked&&variant==='they-live'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        shutdownImage=document.createElement('canvas');shutdownImage.width=canvas.width;shutdownImage.height=canvas.height;
        shutdownImage.getContext('2d').drawImage(canvas,0,0);shutdownStart=performance.now();form.style.display='none';pin.value='';notice.textContent='';return;
      }
      if(locked){shutdownStart=null;shutdownImage=null;gypsyStarted=null;gypsyStep=-1;shufflePhrases();}
      layer.style.display=locked?'block':'none';
      if(locked){previousFocus=document.activeElement;pin.value='';form.style.display=variant==='they-live'?'none':'';if(variant!=='they-live')pin.focus();else{layer.tabIndex=-1;layer.focus();}if(!frame)frame=requestAnimationFrame(draw);}
      else{if(frame)cancelAnimationFrame(frame);frame=0;pin.value='';notice.textContent='';previousFocus?.focus?.();}
    }
    async function request(action,fields={}){
      const response=await fetch('/api/curtain',{method:action?'POST':'GET',headers:action?{'Content-Type':'application/json'}:{},body:action?JSON.stringify({action,...fields}):undefined,signal:AbortSignal.timeout(15000)});
      const data=await response.json();if(!response.ok||data.error)throw Error(data.error||'Curtain unavailable');return data;
    }
    async function cover(variant="standard"){
      if(busy)return;if(!configured){alert('Choose your four-digit PIN first in a terminal: lk lock setup');return;}
      busy=true;try{const data=await request('lock',{variant});update(data);notice.textContent=data.ok?'':'Some nodes were unreachable. Run lk lock again when they reconnect.';}
      catch(error){alert(error.message);}finally{busy=false;}
    }
    pin.addEventListener('input',()=>{if(/^[0-9]{4}$/.test(pin.value)&&!busy)form.requestSubmit();});
    form.onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;notice.textContent='Checking…';const value=pin.value;pin.value='';try{const data=await request('unlock',{pin:value});update(data);if(!data.ok)alert('This curtain opened, but some nodes were unreachable. Retry lk unlock when connected.');}catch(error){notice.textContent=error.message;pin.focus();}finally{busy=false;}};
    function revealPin(){form.style.display='';pin.focus();}
    layer.addEventListener('click',()=>{if(locked&&variant==='they-live')revealPin();});
    layer.addEventListener('keydown',event=>{if(variant==='they-live'&&form.style.display==='none'){event.preventDefault();revealPin();return;}if(event.key==='Escape'){event.preventDefault();pin.focus();}if(event.key==='Tab'){const button=form.querySelector('button');if(event.shiftKey&&document.activeElement===pin){event.preventDefault();button.focus();}else if(!event.shiftKey&&document.activeElement===button){event.preventDefault();pin.focus();}}});
    // Explicit commands only: do not infer locking from ordinary conversation.
    function command(target){const text=String(target?.value||'').trim().toLowerCase();return ['/lock','lk lk','/lock gypsy','lk lk gypsy','/lktl','lk lktl','/unlock','lk unlock'].includes(text)?text:null;}
    function consume(target){const text=command(target);if(!text)return false;target.value='';if(text.includes('unlock')){if(locked)revealPin();}else cover(text.includes('gypsy')?'gypsy':text.includes('lktl')?'they-live':'standard');return true;}
    window.LookCurtain={consume};
    document.addEventListener('keydown',event=>{if(event.key!=='Enter'||event.shiftKey||!['input','ask'].includes(event.target.id)||!command(event.target))return;event.preventDefault();event.stopImmediatePropagation();consume(event.target);},true);
    async function poll(){try{if(!busy)update(await request());}catch(_){/* Keep the curtain visible during disconnection. */}finally{setTimeout(poll,1500);}}
    poll();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
