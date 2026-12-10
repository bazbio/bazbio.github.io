// 해시계 파일럿 화면. SDK 없이 Supabase Auth·RPC를 직접 부른다. 권한 판정은 모두 DB 함수(hs_*)가 한다.
const $=id=>document.getElementById(id);
const KEY='haesigye-session';
let config,session,me;
const sections=['loading','login','apply','setpw','waiting','home','admin'];
const MESSAGES={
 LOGIN_REQUIRED:'로그인이 필요합니다.',NOT_APPROVED:'아직 승인되지 않았습니다.',FORBIDDEN:'관리자만 할 수 있습니다.',
 LOW_ACCURACY:'위치가 정확하지 않아요. 창가나 건물 밖에서 다시 시도해 주세요.',INVALID_LOCATION:'위치를 읽지 못했습니다.',
 NO_SITE:'등록된 근무지가 없습니다. 관리자에게 알려 주세요.',NO_CLOCK_IN:'오늘 출근 기록이 없어 퇴근할 수 없습니다.',
 CONSENT_REQUIRED:'위치정보 동의가 필요합니다.',INVALID_INPUT:'입력 내용을 확인해 주세요.',RATE_LIMITED:'신청이 많습니다. 잠시 후 다시 시도해 주세요.',
 REASON_REQUIRED:'사유를 적어 주세요.',SELF_DECISION:'본인 상태는 바꿀 수 없습니다.',HAS_ACCOUNT:'이 이메일은 이미 사내 로그인 계정이 있어 링크를 만들지 않습니다. 기존 비밀번호로 로그인하거나, 다른 앱 초대를 먼저 수락하게 해 주세요.',
 NOT_INVITABLE:'승인된 사람에게만 링크를 만들 수 있습니다.',LINK_FAILED:'링크를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.',
 GEO_DENIED:'위치 사용이 허용되지 않았습니다. 휴대폰 설정 > 브라우저 > 위치에서 「허용」으로 바꾼 뒤 다시 시도해 주세요.',
 NET_UNKNOWN:'접속한 인터넷 주소를 읽지 못했습니다. 잠시 후 다시 시도해 주세요.',NET_TAKEN:'이 인터넷은 이미 다른 근무지에 등록돼 있습니다. 그 근무지에서 먼저 해제해 주세요.',
 OFFNET:'회사 인터넷에 연결된 PC가 아니에요. 회사 인터넷에 연결한 뒤 다시 시도하거나, 휴대폰으로 열어 주세요.',
 NO_GEO:'이 브라우저는 위치를 지원하지 않습니다.',GEO_FAILED:'위치를 찾지 못했습니다. 잠시 후 다시 시도해 주세요.'
};
class ApiError extends Error{constructor(code,status){super(code);this.code=code;this.status=status;}}
const say=e=>MESSAGES[e?.code]||MESSAGES[e?.message]||(e?.status===400&&/invalid_grant|Invalid login/i.test(e?.message||'')?'이메일 또는 비밀번호가 맞지 않습니다.':'연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
function notice(text,error=false){$('notice').textContent=text||'';$('notice').classList.toggle('error',!!error);}
function show(name){for(const s of sections)$(s).hidden=s!==name;$('logout').hidden=!session||name==='login'||name==='apply';window.scrollTo(0,0);}
const fmtTime=t=>t?new Date(t).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'}):'—';
const fmtDay=d=>{const [y,m,dd]=String(d).split('-');const w='일월화수목금토'[new Date(Date.UTC(+y,+m-1,+dd)).getUTCDay()];return `${+m}월 ${+dd}일 (${w})`;};
const todayKST=()=>new Date(Date.now()+9*3600e3).toISOString().slice(0,10);

// ── 세션 ──
// 로그인은 탭(sessionStorage)에만 둔다. bazbio.github.io의 다른 앱 페이지와 같은 출처라 localStorage에 두면 공유 로그인 토큰이 그쪽에서도 읽힌다.
function save(v){if(v&&!v.expires_at)v.expires_at=Math.floor(Date.now()/1000)+Number(v.expires_in||3600);session=v;try{v?sessionStorage.setItem(KEY,JSON.stringify(v)):sessionStorage.removeItem(KEY);}catch{}}
function load(){try{return JSON.parse(sessionStorage.getItem(KEY)||'null');}catch{return null;}}
async function auth(path,body,method='POST',token){
 const r=await fetch(config.supabaseUrl+path,{method,headers:{apikey:config.publishableKey,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new ApiError(data.error_code||data.msg||data.error_description||data.message||'AUTH_FAILED',r.status);
 return data;
}
async function fresh(){
 if(!session)return null;
 if(session.expires_at-60>Date.now()/1000)return session.access_token;
 try{save(await auth('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token}));return session.access_token;}
 catch(e){if(e.status&&e.status<500)save(null);throw e;}
}
async function rpc(name,args={},{anon=false}={}){
 const token=anon?null:await fresh();
 const r=await fetch(config.supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+(token||config.publishableKey),'Content-Type':'application/json'},body:JSON.stringify(args),cache:'no-store'});
 const data=await r.json().catch(()=>null);
 if(!r.ok){const code=String(data?.message||'').match(/[A-Z_]{4,}/)?.[0]||'FAILED';throw new ApiError(code,r.status);}
 return data;
}

// ── 위치 ──
function position(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new ApiError('NO_GEO'));
  navigator.geolocation.getCurrentPosition(p=>resolve(p.coords),e=>reject(new ApiError(e.code===1?'GEO_DENIED':'GEO_FAILED')),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
 });
}
const geoMessage=say;

// ── 출퇴근 ──
const mobile=navigator.userAgentData?.mobile??/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
// 이 방법으로는 확인하지 못했다는 뜻의 오류. 다른 방법으로 넘어간다.
const SOFT=new Set(['NO_GEO','GEO_DENIED','GEO_FAILED','LOW_ACCURACY','INVALID_LOCATION','NO_SITE']);
async function send(name,args){
 for(let attempt=0;;attempt++){ // 같은 멱등키로 한 번 더 보내도 기록은 하나다
  try{return await rpc(name,args);}
  catch(e){if(attempt||e.status)throw e;}
 }
}
async function byGeo(kind,key){
 const c=await position();
 if(!(c.accuracy<=200))throw new ApiError('LOW_ACCURACY');
 return send('hs_clock',{p_kind:kind,p_lat:c.latitude,p_lng:c.longitude,p_accuracy:Math.round(c.accuracy),p_key:key});
}
const byNet=(kind,key)=>send('hs_clock_net',{p_kind:kind,p_key:key});
let clocking=false;
async function clock(kind){
 if(clocking)return;clocking=true;
 const key=crypto.randomUUID();
 $('clock-retry').hidden=true;$('clock-out').hidden=true;
 $('clock-state').textContent=mobile?'위치를 확인하고 있어요…':'회사 인터넷인지 확인하고 있어요…';$('clock-detail').textContent='';
 $('clock-card').dataset.state='busy';
 try{
  // 휴대폰은 위치 → 사내 인터넷, PC는 사내 인터넷 → 위치 순서로 확인한다. 어느 쪽이든 하나가 되면 등록된다.
  let r,soft;
  for(const m of mobile?[byGeo,byNet]:[byNet,byGeo]){
   let got;
   try{got=await m(kind,key);}
   catch(e){if(!SOFT.has(e.code))throw e;if(m===byGeo)soft=e;continue;}
   if(got.result==='saved'||got.result==='already'){r=got;break;}
   if(got.result==='out')r=got;
  }
  if(!r)throw (mobile&&soft)||new ApiError('OFFNET');
  if(r.result==='out'){
   $('clock-card').dataset.state='out';
   $('clock-state').textContent=`회사 위치가 아니에요`;
   $('clock-detail').textContent=`가장 가까운 ${r.site}에서 ${r.distance.toLocaleString('ko-KR')}m 떨어져 있어요 (반경 ${r.radius}m 안에서 ${kind}할 수 있어요)`;
   $('clock-retry').hidden=false;$('clock-retry').dataset.kind=kind;
  }else await refresh();
 }catch(e){
  $('clock-card').dataset.state='error';
  $('clock-state').textContent=`${kind}을 등록하지 못했어요`;
  $('clock-detail').textContent=geoMessage(e);
  $('clock-retry').hidden=false;$('clock-retry').dataset.kind=kind;
 }finally{clocking=false;}
}
function renderClock(){
 const card=$('clock-card'),past=me.openDay!==me.today;
 card.dataset.state='done';
 const label=past?`${fmtDay(me.openDay)} 근무 · `:'';
 $('clock-state').textContent=me.clockOut?`퇴근 ${fmtTime(me.clockOut)}`:`출근 ${fmtTime(me.clockIn)}`;
 $('clock-detail').textContent=label+(me.clockOut?`출근 ${fmtTime(me.clockIn)} · ${me.site||''}`:`${me.site||''}에서 출근했어요`);
 $('clock-out').hidden=false;$('clock-out').textContent=me.clockOut?'퇴근 다시 찍기':'퇴근하기';
 $('clock-in').hidden=!past; // 어제 근무가 아직 열려 있으면 오늘 출근은 직접 누른다
 $('clock-retry').hidden=true;
}
// 자동 출근: 열린 근무(20시간 안 출근)가 없을 때, 또는 지난 근무를 퇴근한 지 4시간이 지났을 때만.
// 자정 넘겨 퇴근한 직후 화면이 새 날 출근을 보내 아침 출근을 막는 일을 피한다.
const autoClockIn=()=>!me.clockIn||(me.openDay!==me.today&&me.clockOut&&Date.now()-new Date(me.clockOut).getTime()>4*3600e3);
async function refresh(){
 me=await rpc('hs_me');
 if(me.state==='none'){$('waiting-title').textContent='가입 신청 기록이 없어요';$('waiting-text').textContent='로그아웃한 뒤 「가입 신청」을 해 주세요. 신청한 이메일과 로그인한 이메일이 같아야 합니다.';return show('waiting');}
 if(me.state!=='승인'){
  const t={'신청':['승인을 기다리고 있어요','관리자가 확인하면 바로 쓸 수 있어요.'],'거절':['신청이 반려됐어요','관리자에게 사유를 확인한 뒤 다시 신청해 주세요.'],'중지':['사용이 중지됐어요','관리자에게 문의해 주세요.']}[me.state]||['확인이 필요해요',''];
  $('waiting-title').textContent=t[0];$('waiting-text').textContent=t[1];return show('waiting');
 }
 $('me-name').textContent=me.name;$('me-dept').textContent=me.dept;$('me-date').textContent=fmtDay(me.today);
 $('go-admin').hidden=!me.admin;
 show('home');
 const records=await rpc('hs_my_records',{p_days:14});
 $('my-records').replaceChildren(...(records.length?records.map(r=>{const li=document.createElement('li');li.innerHTML='<span></span><span></span>';li.children[0].textContent=fmtDay(r.day);li.children[1].textContent=`${fmtTime(r.in)} → ${fmtTime(r.out)}`;return li;}):[Object.assign(document.createElement('li'),{className:'muted',textContent:'아직 기록이 없어요'})]));
 if(autoClockIn())clock('출근'); // 접속하면 바로 위치를 확인해 출근을 등록한다
 else renderClock();
}

// ── 관리자 ──
function tab(name){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===name));for(const p of document.querySelectorAll('[data-pane]'))p.hidden=p.dataset.pane!==name;}
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e;};
async function loadMembers(){
 const list=await rpc('hs_admin_members');
 $('members').replaceChildren(...list.map(m=>{
  const actions=el('div',{className:'actions'});
  const act=(label,fn,cls='secondary')=>{const b=el('button',{type:'button',className:cls,textContent:label});b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){notice(say(e),true);}finally{b.disabled=false;}};actions.append(b);};
  const accountNote=a=>a==='확인'?' 기존 비밀번호로 로그인하면 됩니다.':a==='미확인'?' 다른 앱(Flowdesk 등)에서 받은 초대를 먼저 수락해 비밀번호를 정한 뒤 로그인하게 해 주세요.':' 「초대 링크」를 만들어 본인에게 직접 전달해 주세요.';
  if(!m.admin&&m.state!=='승인')act('승인',async()=>{const r=await rpc('hs_admin_decide',{p_member:m.id,p_decision:'승인'});notice(`${m.name} 님을 승인했습니다.`+accountNote(r.account));await loadMembers();},'primary');
  if(m.state==='신청')act('반려',async()=>{const reason=prompt('반려 사유');if(!reason)return;await rpc('hs_admin_decide',{p_member:m.id,p_decision:'거절',p_reason:reason});await loadMembers();});
  if(m.state==='승인'&&!m.admin)act('사용 중지',async()=>{const reason=prompt('중지 사유(예: 퇴사)');if(!reason)return;await rpc('hs_admin_decide',{p_member:m.id,p_decision:'중지',p_reason:reason});await loadMembers();});
  if(m.state==='승인'&&!m.linked&&!m.account)act('초대 링크',async()=>{
   const token=await fresh();
   const r=await fetch(config.inviteUrl||config.supabaseUrl+'/functions/v1/haesigye-invite',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({memberId:m.id}),cache:'no-store'});
   const data=await r.json().catch(()=>({}));if(!r.ok)throw new ApiError(data.message||'LINK_FAILED',r.status);
   const box=el('div',{className:'invite'},el('p',{textContent:`${m.name} 님에게 메신저로 보내 주세요. 한 번만 쓸 수 있습니다.`}),el('input',{value:data.link,readOnly:true}));
   const copy=el('button',{type:'button',className:'primary',textContent:'복사'});copy.onclick=async()=>{try{await navigator.clipboard.writeText(data.link);copy.textContent='복사됨';}catch{box.querySelector('input').select();}};
   box.append(copy);actions.after(box);
  });
  const state=el('span',{className:'badge s-'+m.state,textContent:m.state+(m.admin?' · 관리자':'')});
  return el('li',{},el('div',{className:'who'},el('b',{textContent:m.name}),el('span',{className:'muted',textContent:` ${m.dept} · ${m.email}`}),state),
   el('p',{className:'muted small',textContent:`신청 ${new Date(m.appliedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`+(m.reason?` · 사유: ${m.reason}`:'')+(m.state==='승인'?(m.linked?' · 접속함':m.account==='확인'?' · 기존 계정으로 로그인 가능':m.account==='미확인'?' · 다른 앱 초대 수락 필요':' · 초대 링크 필요'):'')}),actions);
 }));
 if(!list.length)$('members').append(el('li',{className:'muted',textContent:'신청이 없습니다.'}));
}
async function loadSites(){
 const list=await rpc('hs_admin_sites');
 $('sites').replaceChildren(...list.map(s=>{
  const toggle=el('button',{type:'button',className:'secondary',textContent:s.active?'끄기':'켜기'});
  toggle.onclick=async()=>{try{await rpc('hs_admin_site_set',{p_site:s.id,p_active:!s.active,p_radius:null});await loadSites();}catch(e){notice(say(e),true);}};
  const setNet=async on=>{try{await rpc('hs_admin_site_net',{p_site:s.id,p_on:on});await loadSites();notice(on?`「${s.name}」 사내 인터넷을 등록했습니다. 같은 인터넷을 쓰는 PC에서 출근할 수 있습니다.`:`「${s.name}」 사내 인터넷 등록을 지웠습니다.`);}catch(e){notice(say(e),true);}};
  const actions=el('div',{className:'actions'},toggle);
  if(!s.here){const add=el('button',{type:'button',className:'secondary',textContent:'이 인터넷 등록'});add.onclick=()=>{if(confirm(`지금 이 기기가 연결된 인터넷을 「${s.name}」 사내 인터넷으로 등록할까요?\n「${s.name}」 안에서 회사 인터넷에 연결한 상태일 때만 눌러 주세요.`))setNet(true);};actions.append(add);}
  if(s.nets){const del=el('button',{type:'button',className:'secondary',textContent:'사내 인터넷 해제'});del.onclick=()=>{if(confirm(`「${s.name}」에 등록된 사내 인터넷 ${s.nets}개를 모두 지울까요? PC 출근이 막힙니다.`))setNet(false);};actions.append(del);}
  const net=s.nets?` · 사내 인터넷 ${s.nets}개`+(s.here?'(지금 접속 중)':''):' · 사내 인터넷 없음';
  return el('li',{className:s.active?'':'off'},el('div',{className:'who'},el('b',{textContent:s.name}),el('span',{className:'muted',textContent:` 반경 ${s.radius}m · ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`+net+(s.active?'':' · 꺼짐')})),actions);
 }));
 if(!list.length)$('sites').append(el('li',{className:'muted',textContent:'근무지가 없습니다. 본사·공장에서 등록해 주세요.'}));
}
let lastRecords=[];
const METHOD={'위치':'휴대폰 위치','사내망':'사내 인터넷'};
async function loadRecords(){
 lastRecords=await rpc('hs_admin_records',{p_from:$('rec-from').value,p_to:$('rec-to').value});
 $('rec-table').tBodies[0].replaceChildren(...lastRecords.map(r=>el('tr',{},...[r.day,r.name,r.dept,fmtTime(r.in),fmtTime(r.out),r.site||'',METHOD[r.method]||''].map(v=>el('td',{textContent:v})))));
 if(!lastRecords.length)$('rec-table').tBodies[0].append(el('tr',{},el('td',{colSpan:7,className:'muted',textContent:'기록이 없습니다.'})));
}
function csv(){
 // 아마란스 「출퇴근엑셀업로드」 열(사원·근태일자·출근시간·퇴근시간)에 맞추되, 사번이 아직 없어 이메일·이름을 함께 둔다.
 // 엑셀이 수식으로 읽을 수 있는 첫 글자는 작은따옴표로 막는다. 퇴근이 자정을 넘기면 날짜가 달라지므로 시각은 날짜와 함께 쓴다.
 const q=v=>{let t=String(v??'');if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';};
 const at=t=>t?new Date(new Date(t).getTime()+9*3600e3).toISOString().slice(0,16).replace('T',' '):'';
 const rows=[['근태일자','성명','부서','이메일','출근일시','퇴근일시','근무지','출근 확인 방법','출근 GPS 정확도(m)'],...lastRecords.map(r=>[r.day,r.name,r.dept,r.email,at(r.in),at(r.out),r.site||'',METHOD[r.method]||'',r.accuracy??''])];
 const blob=new Blob(['﻿'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const a=el('a',{href:URL.createObjectURL(blob),download:`해시계_출퇴근_${$('rec-from').value}_${$('rec-to').value}.csv`});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function openAdmin(){show('admin');tab('members');try{await loadMembers();}catch(e){notice(say(e),true);}}

// ── 이벤트 ──
const guard=fn=>async ev=>{ev?.preventDefault?.();const b=ev?.submitter||ev?.currentTarget;if(b?.disabled)return;if(b)b.disabled=true;notice('');try{await fn(ev);}catch(e){notice(say(e),true);}finally{if(b)b.disabled=false;}};
$('login-form').onsubmit=guard(async()=>{save(await auth('/auth/v1/token?grant_type=password',{email:$('login-email').value.trim(),password:$('login-password').value}));$('login-password').value='';await refresh();});
$('go-apply').onclick=()=>{notice('');show('apply');};
$('back-login').onclick=()=>{notice('');show('login');};
$('apply-form').onsubmit=guard(async()=>{
 if(!$('apply-consent').checked)throw new ApiError('CONSENT_REQUIRED');
 await rpc('hs_apply',{p_name:$('apply-name').value.trim(),p_email:$('apply-email').value.trim(),p_dept:$('apply-dept').value.trim(),p_consent:'2026-11-29'},{anon:true});
 $('apply-form').reset();show('login');notice('신청했습니다. 관리자가 승인하면 메신저로 안내드립니다.');
});
$('setpw-form').onsubmit=guard(async()=>{
 if($('setpw-1').value!==$('setpw-2').value)throw new ApiError('PW_MISMATCH');
 await auth('/auth/v1/user',{password:$('setpw-1').value},'PUT',await fresh());$('setpw-form').reset();notice('비밀번호를 저장했습니다.');await refresh();
});
MESSAGES.PW_MISMATCH='두 비밀번호가 다릅니다.';MESSAGES.ADMIN_TARGET='관리자의 상태는 여기서 바꿀 수 없습니다.';MESSAGES.INVALID_TRANSITION='지금 상태에서는 할 수 없는 처리입니다.';
$('logout').onclick=async()=>{const old=session;save(null);me=null;show('login');notice('로그아웃했습니다.');if(old)fetch(config.supabaseUrl+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:config.publishableKey,Authorization:'Bearer '+old.access_token}}).catch(()=>{});};
$('waiting-refresh').onclick=guard(refresh);
$('clock-retry').onclick=()=>clock($('clock-retry').dataset.kind||'출근');
$('clock-out').onclick=()=>clock('퇴근');
$('clock-in').onclick=()=>clock('출근');
$('go-admin').onclick=openAdmin;
$('back-home').onclick=guard(refresh);
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=guard(async()=>{tab(b.dataset.tab);if(b.dataset.tab==='members')await loadMembers();if(b.dataset.tab==='sites')await loadSites();if(b.dataset.tab==='records')await loadRecords();});
$('site-form').onsubmit=guard(async()=>{
 const c=await position();
 if(c.accuracy>100)throw new ApiError('LOW_ACCURACY');
 const name=$('site-name').value.trim(),radius=Number($('site-radius').value);
 if(!confirm(`「${name}」을(를) 지금 위치(정확도 ${Math.round(c.accuracy)}m), 반경 ${radius}m로 등록할까요?`))return;
 await rpc('hs_admin_site_add',{p_name:name,p_lat:c.latitude,p_lng:c.longitude,p_radius:radius});$('site-form').reset();$('site-radius').value=100;await loadSites();notice('근무지를 등록했습니다.');
});
$('records-form').onsubmit=guard(loadRecords);
$('rec-csv').onclick=()=>{if(!lastRecords.length)return notice('먼저 기록을 불러와 주세요.',true);csv();};

// ── 시작 ──
(async()=>{
 try{
  const r=await fetch('./config.json',{cache:'no-store'});if(!r.ok)throw Error();config=await r.json();
  if(!/^https?:\/\//.test(config.supabaseUrl||'')||!config.publishableKey)throw Error();
 }catch{$('loading').textContent='설정을 불러오지 못했습니다.';return;}
 $('rec-from').value=$('rec-to').value=todayKST();
 // 초대 링크(#token_hash=…&type=invite|magiclink)로 들어오면 확인 후 비밀번호를 정한다.
 const hash=new URLSearchParams(location.hash.slice(1));
 if(hash.get('token_hash')&&hash.get('type')==='invite'&&(!load()||confirm('이미 로그인돼 있습니다. 링크의 계정으로 바꿀까요? 본인에게 온 링크가 아니면 「취소」를 누르세요.'))){
  history.replaceState(null,'',location.pathname+location.search);
  try{
   save(await auth('/auth/v1/verify',{type:'invite',token_hash:hash.get('token_hash')}));
   const u=await auth('/auth/v1/user',null,'GET',session.access_token).catch(()=>({}));
   $('setpw-email').textContent=u.email?`${u.email} 계정의 비밀번호를 정합니다. 본인 이메일이 아니면 이 화면을 닫고 관리자에게 알려 주세요.`:'';
   return show('setpw');
  }
  catch{session=load();if(!session){show('login');return notice('링크가 만료됐거나 이미 사용됐습니다. 관리자에게 새 링크를 요청해 주세요.',true);}}
 }
 session=session||load();
 if(!session)return show('login');
 try{await refresh();}catch(e){show('login');notice(session?say(e):'다시 로그인해 주세요.',!!session);}
})();
