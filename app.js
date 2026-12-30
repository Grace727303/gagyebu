'use strict';
const KEY='gagyebu_vault',PREV='gagyebu_before',ITER=310000,IDLE=10*60*1000;
const $=s=>document.querySelector(s);
let D=null,CK=null,SALT=null,tab='home',view={},last=Date.now();

/* ---------- 도구 ---------- */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const won=n=>Math.round(n).toLocaleString('ko-KR')+'원';
const num=v=>Math.round(Number(String(v??'').replace(/[^\d.-]/g,''))||0);
const uid=()=>Date.now().toString(36)+Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('');
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>ymd(new Date());
const month=()=>today().slice(0,7);
const dim=(y,m)=>new Date(y,m+1,0).getDate();
const dayIn=(y,m,day)=>{const f=new Date(y,m,1);return ymd(new Date(f.getFullYear(),f.getMonth(),Math.min(day,dim(f.getFullYear(),f.getMonth()))))};
const addM=(s,n,day)=>{const[y,m,d]=s.split('-').map(Number);return dayIn(y,m-1+n,day||d)};
const prevM=m=>addM(m+'-01',-1).slice(0,7);
const sum=(a,f)=>a.reduce((t,x)=>t+f(x),0);
const toast=m=>{const t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(()=>t.style.display='none',3000)};

/* ---------- 암호화 ---------- */
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const unb=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function derive(pw,salt){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:ITER,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(obj,key,salt){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const c=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({app:'gagyebu',version:1,salt:b64(salt),iv:b64(iv),data:b64(new Uint8Array(c))});
}
async function open_(text,pw){
  const o=JSON.parse(text);if(o.app!=='gagyebu')throw Error('형식');
  const salt=unb(o.salt),key=await derive(pw,salt);
  const p=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb(o.iv)},key,unb(o.data));
  return{data:JSON.parse(new TextDecoder().decode(p)),key,salt};
}
let chain=Promise.resolve();
function save(){
  chain=chain.then(async()=>{if(!D)return;localStorage.setItem(KEY,await seal(D,CK,SALT))})
   .catch(()=>alert('저장하지 못했습니다. 저장 공간을 확인하고 더보기에서 백업해 주세요.'));
  return chain;
}

/* ---------- 자료 ---------- */
function fresh(){
  const a=(id,name)=>({id,name,opening:0,m:0});
  return upgrade({created:today(),deleted:[],tx:[],cards:[],subs:[],loans:[],quick:[],manual:[],
    accounts:[a('a-cash','현금'),a('a-bank','생활비 통장'),a('a-save','적금'),a('a-coupay','쿠페이머니'),a('a-npay','네이버페이')],
    set:{budget:0,food:0,lastBackup:'',shopPay:{},m:0,
      cats:['식비','식자재','생필품','교통','의료','통신','주거','보험','문화','경조사','교육','기타'],
      incomes:['급여','용돈','부수입','환급','기타']}});
}
const SHOPS=['쿠팡','네이버쇼핑'];
function upgrade(d){const s=d.set;s.foodCats??=['식자재','생필품'];s.gone??={cats:[],incomes:[]};s.shops??=[...SHOPS];s.shopCat??={'쿠팡':'식자재','네이버쇼핑':'식자재'};s.shopPay??={};return d}
const find=(list,id)=>D[list].find(x=>x.id===id);
const nameOf=(list,id)=>find(list,id)?.name??'(삭제됨)';
const payName=p=>!p?'':nameOf(p[0]==='c'?'cards':'accounts',p.slice(2));
const payAcct=p=>{if(!p)return null;if(p[0]==='a')return p.slice(2);const c=find('cards',p.slice(2));return c&&c.type==='check'?c.account:null};
const creditCard=p=>{if(!p||p[0]!=='c')return null;const c=find('cards',p.slice(2));return c&&c.type==='credit'?c:null};
function firstPay(date,c){
  const[y,m]=date.split('-').map(Number);
  let close=dayIn(y,m-1,c.closeDay);if(close<date)close=addM(close,1,c.closeDay);
  const[cy,cm]=close.split('-').map(Number);
  let p=dayIn(cy,cm-1,c.payDay);if(p<=close)p=addM(p,1,c.payDay);
  return p;
}
function put(list,obj){obj.m=Date.now();const i=D[list].findIndex(x=>x.id===obj.id);i<0?D[list].push(obj):D[list][i]=obj}
function del(list,id){D[list]=D[list].filter(x=>x.id!==id);D.deleted.push(id)}

/* ---------- 계산 ---------- */
const roundAmt=(t,k)=>{const n=t.months||1,a=Math.abs(t.amount),base=Math.floor(a/n);return(t.type==='refund'?-1:1)*(k===1?a-base*(n-1):base)};
function paidSet(end){const s=new Set();for(const p of D.tx)if(p.type==='cardpay'&&(!end||p.date<=end))p.parts.forEach(x=>s.add(x.t+'#'+x.k));return s}
function dues(cardId,end){
  const paid=paidSet(end),out=[];
  for(const t of D.tx){
    if(!t.card||t.card!==cardId||t.type==='cardpay'||(end&&t.date>end))continue;
    for(let k=(t.paidBefore||0)+1;k<=(t.months||1);k++)
      if(!paid.has(t.id+'#'+k))out.push({t:t.id,k,date:addM(t.first,k-1,t.payDay),amt:roundAmt(t,k),n:t.months||1});
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
const nextDue=cardId=>{const d=dues(cardId);if(!d.length)return null;const date=d[0].date,parts=d.filter(x=>x.date===date);return{date,parts,sum:sum(parts,x=>x.amt)}};
function delta(t,a){
  const mine=payAcct(t.pay)===a.id;
  if((t.type==='income'||t.type==='refund')&&mine)return t.amount;
  if(t.type==='expense'&&mine)return-t.amount;
  if(t.type==='transfer')return(t.to===a.id?t.amount:0)-(t.from===a.id?t.amount:0);
  if(t.type==='loan'&&t.acct===a.id)return-(t.principal+t.interest);
  if(t.type==='cardpay'&&t.acct===a.id)return-t.amount;
  if(t.type==='adjust'&&t.acct===a.id)return t.amount;
  return 0;
}
const balance=(a,end)=>a.opening+sum(D.tx.filter(t=>!end||t.date<=end),t=>delta(t,a));
const shift=(s,n)=>{const[y,m,d]=s.split('-').map(Number);return ymd(new Date(y,m-1,d+n))};
const loanBal=(l,end)=>l.opening-sum(D.tx.filter(t=>t.type==='loan'&&t.loan===l.id&&(!end||t.date<=end)),t=>t.principal);
const cardDebt=end=>sum(D.cards.filter(c=>c.type==='credit'),c=>sum(dues(c.id,end),x=>x.amt));
function manualAt(m){const e=D.manual.filter(x=>x.month<=m).sort((a,b)=>b.month.localeCompare(a.month))[0];return e||null}
function worth(m){
  const end=m?m+'-31':null,man=manualAt(m||'9999-99');
  const acc=D.accounts.map(a=>({name:a.name,v:balance(a,end)}));
  const assets=[...acc.filter(x=>x.v>0),...(man?man.items.filter(i=>i.kind==='asset').map(i=>({name:i.name,v:i.amount})):[])];
  const debts=[...acc.filter(x=>x.v<0).map(x=>({name:x.name+'(마이너스)',v:-x.v})),
    {name:'신용카드 미결제·할부잔액',v:cardDebt(end)},
    ...D.loans.map(l=>({name:l.name,v:loanBal(l,end)})),
    ...(man?man.items.filter(i=>i.kind==='debt').map(i=>({name:i.name,v:i.amount})):[])].filter(x=>x.v);
  const A=sum(assets,x=>x.v),L=sum(debts,x=>x.v);
  return{assets,debts,A,L,E:A-L};
}
/* 지출 줄: 분류 나누기와 환불을 반영 */
function lines(m){
  const out=[],hit=typeof m==='function'?m:d=>d.startsWith(m);
  for(const t of D.tx){
    if(!hit(t.date))continue;
    const b={id:t.id,date:t.date,pay:t.pay||(t.acct?'a:'+t.acct:''),memo:t.memo};
    if(t.type==='expense'&&!t.existing){
      (t.splits||[{cat:t.cat,amount:t.amount}]).forEach(s=>out.push({...b,cat:s.cat,amt:s.amount,shop:t.shop}));
    }else if(t.type==='refund'){
      const o=find('tx',t.ref);const sp=o?.splits||[{cat:t.cat,amount:o?.amount||t.amount}];
      let left=t.amount;
      sp.forEach((s,i)=>{const v=i===sp.length-1?left:Math.round(t.amount*s.amount/(o?.amount||t.amount));left-=v;out.push({...b,cat:s.cat,amt:-v,shop:t.shop})});
    }else if(t.type==='loan'&&t.interest)out.push({...b,cat:'대출이자',amt:t.interest});
    else if(t.type==='cardpay'&&t.amount!==t.sum)out.push({...b,cat:'카드이자·수수료',amt:t.amount-t.sum});
  }
  return out;
}
const income=m=>sum(D.tx.filter(t=>t.type==='income'&&t.date.startsWith(m)),t=>t.amount);
const spent=m=>sum(lines(m),x=>x.amt);
const isFood=x=>D.set.foodCats.includes(x.cat);
const liveSubs=()=>D.subs.filter(s=>!s.canceled).sort((a,b)=>a.next.localeCompare(b.next));
const monthly=s=>s.cycle==='y'?s.amount/12:s.amount;

/* ---------- 화면 부품 ---------- */
const opt=(v,label,sel)=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(label)}</option>`;
const payOpts=sel=>`<optgroup label="카드">${D.cards.map(c=>opt('c:'+c.id,c.name+(c.type==='check'?' (체크)':''),sel)).join('')}</optgroup><optgroup label="통장·현금">${D.accounts.map(a=>opt('a:'+a.id,a.name,sel)).join('')}</optgroup>`;
const catOpts=(list,sel)=>[...new Set([...list,sel].filter(Boolean))].map(c=>opt(c,c,sel)).join('');
const acctOpts=sel=>D.accounts.map(a=>opt(a.id,a.name,sel)).join('');
const field=(label,name,attrs='',val='')=>`<label>${label}<input name="${name}" value="${esc(val)}" ${attrs}></label>`;
const money=(label,name,val='')=>field(label,name,'inputmode="numeric" data-money autocomplete="off"',val===''?'':Number(val).toLocaleString('ko-KR'));
const select=(label,name,html)=>`<label>${label}<select name="${name}">${html}</select></label>`;
const btn=(a,label,id='',cls='sm')=>`<button type="button" class="${cls}" data-a="${a}" data-id="${esc(id)}">${label}</button>`;
const row=(l,r,cls='')=>`<div class="row ${cls}"><span>${l}</span><span class="num">${r}</span></div>`;
const bar=(v,max,cls='')=>`<div class="bar"><i class="${cls}" style="width:${max>0?Math.min(100,Math.max(0,v/max*100)):0}%"></i></div>`;

/* ---------- 홈 ---------- */
function home(){
  const m=month(),inc=income(m),out=spent(m),subs=liveSubs(),t=today();
  let h=`<div class="card"><div class="sub">${+m.slice(5)}월 남은 돈 (수입 - 지출)</div><div class="big ${inc-out<0?'minus':''}">${won(inc-out)}</div>${row(tag('수입')+' 이번 달',won(inc),'plus')}${row(tag('지출')+' 이번 달',won(out),'minus')}
  ${D.set.budget?row('예산 '+won(D.set.budget),'남은 예산 '+won(D.set.budget-out))+bar(out,D.set.budget,out>D.set.budget?'over':''):''}</div>`;
  h+=`<div class="chips">${btn('go','월간 가계부 저장·인쇄','report')}${btn('go','카드 현황','card')}${btn('go','기간 보기','period')}</div>`;
  const lb=D.set.lastBackup;
  if(D.tx.length&&(!lb||(Date.parse(t)-Date.parse(lb))/864e5>=7))h+=`<div class="card warn">${lb?'마지막 백업: '+lb:'아직 백업한 적이 없습니다.'} ${btn('backup','지금 백업')}</div>`;
  if(!D.cards.length)h+=`<div class="card warn"><b>처음 설정</b><br>더보기에서 통장 시작 잔액, 카드, 대출을 먼저 등록해 주세요. ${btn('tab','설정하러 가기','more')}</div>`;
  const cards=D.cards.filter(c=>c.type==='credit').map(c=>({c,d:nextDue(c.id)})).filter(x=>x.d);
  h+=`<div class="card"><h2>카드 결제 예정 ${tag('부채')}</h2>${cards.map(({c,d})=>`<div class="item">${row(who(c)+esc(c.name)+`<div class="sub">${d.date}${d.date<=t?' · 결제일 지남':''}</div>`,won(d.sum))}${btn('paycard',d.date<=t?'결제 확인':'미리 결제 처리',c.id)}</div>`).join('')||'<div class="sub">예정된 결제가 없습니다.</div>'}</div>`;
  const ofKind=k=>subs.filter(s=>s.kind===k);
  for(const[k,title]of[['sub','구독료'],['fixed','고정지출']]){
    const l=ofKind(k);
    h+=`<div class="card"><h2>${title}</h2>${l.length?row('월 합계',won(sum(l,monthly)))+row('1년 환산',won(sum(l,monthly)*12))+row('다음 결제일',l[0].next+' '+esc(l[0].name))+`<details><summary>항목별 보기 (${l.length}건)</summary>${l.map(s=>`<div class="item">${row(esc(s.name)+`<div class="sub">${s.cycle==='y'?'매년':'매월'} · 다음 ${s.next} · ${esc(payName(s.pay))}</div>`,won(s.amount))}</div>`).join('')}</details>`:'<div class="sub">등록된 항목이 없습니다.</div>'}
    ${l.map(s=>{const due=s.next<=t,trial=s.trialEnd&&s.trialEnd>=t;return due||trial?`<div class="item">${row(esc(s.name)+`<div class="sub">${due?s.next+' 결제 확인 필요':''}${trial?' 무료체험 종료 '+s.trialEnd:''}</div>`,won(s.amount))}${due?`<div class="chips">${btn('subok','지출로 기록',s.id)}${btn('subskip','이번은 건너뛰기',s.id)}</div>`:''}</div>`:''}).join('')}</div>`;
  }
  return h;
}

/* ---------- 입력 ---------- */
function entry(){
  const e=view.edit?find('tx',view.edit):null;
  if(e&&(e.existing||['refund','cardpay','opening','adjust'].includes(e.type)))return fixForm(e);
  const type=e?e.type:(view.type||'expense');
  let h=e?'<h2>내역 수정</h2>':`<div class="chips">${[['expense','지출'],['income','수입'],['transfer','이체·충전'],['loan','대출 상환']].map(([v,l])=>`<button type="button" data-a="type" data-id="${v}" class="${v===type?'on':''}">${l}</button>`).join('')}</div>`;
  h+=`<form data-f="${type}" class="card" autocomplete="off">`;
  if(type==='expense'){
    const pay=e?.pay||view.pay||D.set.lastPay||'a:a-cash',cat=e?.cat||view.cat||D.set.cats[0];
    if(!e)h+=`${D.quick.length?'<div class="sub">자주 쓰는 지출</div><div class="chips">'+D.quick.map(q=>btn('quick',esc(q.label),q.id)).join('')+'</div>':''}`;
    h+=`<div class="sub">구매처</div><div class="chips">${[...new Set([...D.set.shops,e?.shop||view.shop].filter(Boolean))].map(s=>`<button type="button" data-a="shop" data-id="${esc(s)}" class="${(e?e.shop:view.shop)===s?'on':''}">${esc(s)}</button>`).join('')}<button type="button" class="sm" data-a="newshop">+ 구매처</button></div>
    <input type="hidden" name="shop" value="${esc(e?e.shop:view.shop||'')}">
    ${money('금액','amount',e?e.amount:view.amount??'')}
    ${select('분류','cat',catOpts(D.set.cats,cat))}<button type="button" class="sm" data-a="newcat">+ 분류 추가</button>
    ${select('결제수단','pay',payOpts(pay))}
    <details ${e?.splits||e?.months>1||view.months?'open':''}><summary>더 입력 (날짜·메모·나누기·할부)</summary>
    ${field('날짜','date','type="date" required',e?.date||today())}
    ${field('메모','memo','maxlength="100"',e?.memo||view.memo||'')}
    ${money('나누기: 위 금액 중 이만큼은','splitAmt',e?.splits?e.splits[1].amount:'')}
    ${select('나눈 금액의 분류','splitCat',catOpts(D.set.cats,e?.splits?e.splits[1].cat:'생필품'))}
    <div class="sub" id="rest"></div>
    ${field('할부 개월 수 (신용카드만, 일시불은 1)','months','type="number" min="1" max="60" inputmode="numeric"',e?.months||1)}
    ${e?'':'<label><input type="checkbox" name="quick"> 자주 쓰는 지출로 저장</label>'}
    </details>`;
  }else if(type==='income'){
    h+=money('금액','amount',e?e.amount:'')+select('분류','cat',catOpts(D.set.incomes,e?.cat))+select('받은 곳','acct',acctOpts(e?e.pay.slice(2):'a-bank'))+field('날짜','date','type="date" required',e?.date||today())+field('메모','memo','maxlength="100"',e?.memo||'');
  }else if(type==='transfer'){
    h+='<div class="sub">통장 이동, 적금, 쿠페이머니·네이버페이 충전은 지출로 세지 않습니다.</div>'+money('금액','amount',e?e.amount:'')+select('보내는 곳','from',acctOpts(e?e.from:'a-bank'))+select('받는 곳','to',acctOpts(e?e.to:'a-save'))+field('날짜','date','type="date" required',e?.date||today())+field('메모','memo','maxlength="100"',e?.memo||'');
  }else{
    if(!D.loans.length)return h+'먼저 더보기에서 대출을 등록해 주세요.</form>';
    h+=select('대출','loan',D.loans.map(l=>opt(l.id,l.name,e?.loan)).join(''))+money('갚은 원금','principal',e?e.principal:'')+money('이자 (이 금액만 지출)','interest',e?e.interest:'')+select('출금 통장','acct',acctOpts(e?e.acct:'a-bank'))+field('날짜','date','type="date" required',e?.date||today())+field('메모','memo','maxlength="100"',e?.memo||'');
  }
  return h+`<button class="pri">${e?'수정 저장':'저장'}</button>${e?btn('cancel','취소','','pri'):''}</form>`+(e?'':recent());
}

/* ---------- 내역 ---------- */
const TYPE={income:'수입',expense:'지출',refund:'환불',transfer:'이체',loan:'대출 상환',cardpay:'카드대금',adjust:'잔액 맞춤',opening:'기존 카드 미결제'};
function describe(t){
  if(t.type==='transfer')return`${esc(nameOf('accounts',t.from))} → ${esc(nameOf('accounts',t.to))}`;
  if(t.type==='loan')return`${esc(nameOf('loans',t.loan))} (이자 ${won(t.interest)})`;
  if(t.type==='cardpay')return esc(nameOf('cards',t.card));
  if(t.type==='adjust')return esc(nameOf('accounts',t.acct));
  if(t.type==='opening')return esc(nameOf('cards',t.card));
  return`${esc(t.splits?t.splits.map(s=>s.cat+' '+won(s.amount)).join(' + '):t.cat)} · ${esc(payName(t.pay))}${t.shop?' · '+esc(t.shop):''}${t.months>1?' · '+t.months+'개월 할부':''}`;
}
const acts=id=>`<div class="chips noprint">${btn('edit','수정',id)}${btn('deltx','삭제',id,'sm danger')}</div>`;
function recent(){
  const l=D.tx.slice().sort((a,b)=>(b.m||0)-(a.m||0)).slice(0,5);
  if(!l.length)return'';
  return`<div class="card"><h2>최근 입력한 것</h2>${l.map(t=>`<div class="item">${row(`${t.date.slice(5)} ${TYPE[t.type]}<div class="sub">${describe(t)}${t.memo?' · '+esc(t.memo):''}</div>`,won(t.type==='loan'?t.principal+t.interest:t.amount))}${acts(t.id)}</div>`).join('')}</div>`;
}
function listRows(){
  const q=(view.q||'').trim(),m=view.month||month();
  const l=D.tx.filter(t=>q?(describe(t)+esc(t.memo||'')+TYPE[t.type]+t.date+t.amount).includes(esc(q)):t.date.startsWith(m)).sort((a,b)=>b.date.localeCompare(a.date)||b.m-a.m);
  return l.map(t=>{
    const amt=t.type==='loan'?t.principal+t.interest:t.amount;
    const sign=t.type==='income'||t.type==='refund'?'plus':t.type==='expense'?'minus':'';
    return`<div class="item">${row(`${t.date.slice(5)} ${TYPE[t.type]}<div class="sub">${describe(t)}${t.memo?' · '+esc(t.memo):''}</div>`,won(amt),sign)}<div class="chips">${btn('edit','수정',t.id)}${t.type==='expense'&&!t.existing?btn('refund','환불',t.id):''}${btn('deltx','삭제',t.id,'sm danger')}</div></div>`;
  }).join('')||'<div class="sub">내역이 없습니다.</div>';
}
function list(){
  return`<div class="card">${field('월 선택','month','type="month" data-live="month"',view.month||month())}${field('검색 (전체 기간)','q','data-live="q" placeholder="예: 쿠팡, 교통, 병원"',view.q||'')}<div id="rows">${listRows()}</div></div>`;
}

/* ---------- 내역 보기 선택 ---------- */
const OWNERS=['본인','남편','공동'];
const ownerOpts=sel=>opt('','지정 안 함',sel)+OWNERS.map(o=>opt(o,o,sel)).join('');
const tag=k=>`<span class="tag">${k}</span>`;
const who=x=>x.owner?`[${esc(x.owner)}] `:'';
const MODES=[['list','목록'],['period','기간 보기'],['acct','통장별'],['card','카드 현황'],['report','월간 가계부']];
function listPage(){
  const mode=view.mode||'list';
  const chips=`<div class="chips">${MODES.map(([v,l])=>`<button type="button" data-a="mode" data-id="${v}" class="sm ${v===mode?'on':''}">${l}</button>`).join('')}</div>`;
  return chips+{list,period:periodPage,acct:acctPage,card:cardPage,report:reportPage}[mode]();
}
function range(){const m=month();return{from:view.from||m+'-01',to:view.to||dayIn(+m.slice(0,4),+m.slice(5)-1,31)}}
const rangeFields=()=>{const r=range();return`<div class="two">${field('시작일','from','type="date" required',r.from)}${field('끝나는 날','to','type="date" required',r.to)}</div>
  <div class="chips">${[['today','오늘 하루'],['this','이번 달'],['last','지난달']].map(([v,l])=>btn('quickrange',l,v)).join('')}</div>`};
const printBox=()=>`<div class="card warn noprint"><button type="button" class="pri" data-a="print" data-id="">PDF 저장 · 인쇄</button><div class="sub">열리는 창에서 "PDF로 저장"을 고르면 파일로, 프린터를 고르면 종이로 나옵니다. PDF와 종이는 <b>암호화되지 않으니</b> 보관에 주의해 주세요.</div></div>`;
const report=(title,sub,body)=>`<div class="report" data-title="${esc(title)}"><h2 class="rt">${esc(title)}</h2><div class="sub">${esc(sub)}</div>${body}</div>`;
const table=(head,rows,foot='',cls='')=>`<table class="${cls}"><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${head.length}">내역이 없습니다.</td></tr>`}${foot}</tbody></table>`;
const total=(label,v,span,after)=>`<tr class="total"><td colspan="${span}">${label}</td><td>${v}</td>${after?`<td colspan="${after}"></td>`:''}</tr>`;
const dayText=(d,long)=>long?d:d.slice(5);

/* ---------- 기간 보기 ---------- */
const incomeLines=f=>D.tx.filter(t=>t.type==='income'&&f(t.date)).map(t=>({id:t.id,date:t.date,cat:t.cat,amt:t.amount,pay:t.pay,memo:t.memo,shop:''}));
function detail(rows,label,long,edit){
  rows=rows.slice().sort((a,b)=>a.date.localeCompare(b.date));
  return table(['날짜',label+' 내역','금액','비고'],rows.map(x=>[dayText(x.date,long),esc([x.cat,x.shop].filter(Boolean).join(' · '))+(x.pay?`<div class="sub">${esc(payName(x.pay))}</div>`:''),won(x.amt),esc(x.memo||'')+(edit?acts(x.id):'')]),total(label+' 합계',won(sum(rows,x=>x.amt)),2,1),'detail');
}
function periodData(){
  const{from,to}=range(),inR=d=>d>=from&&d<=to,kind=view.kind||'all';
  const match=x=>(!view.fcat||x.cat===view.fcat)&&(!view.fshop||x.shop===view.fshop)&&(!view.fpay||x.pay===view.fpay);
  return{from,to,kind,inc:incomeLines(inR).filter(match),out:lines(inR).filter(match)};
}
function periodPage(){
  const{from,to,kind,inc,out}=periodData(),long=from.slice(0,4)!==to.slice(0,4);
  const cats=[...new Set([...D.set.cats,...D.set.incomes,...lines(()=>true).map(x=>x.cat)])];
  const conds=[view.fcat,view.fshop,view.fpay&&payName(view.fpay)].filter(Boolean);
  const I=sum(inc,x=>x.amt),O=sum(out,x=>x.amt);
  let body=kind==='all'?row('수입 합계',won(I))+row('지출 합계',won(O))+row('수입 - 지출',won(I-O)):'';
  if(kind!=='out')body+='<h3>수입</h3>'+detail(inc,'수입',long,true);
  if(kind!=='in')body+='<h3>지출</h3>'+detail(out,'지출',long,true);
  return`<form class="card noprint" data-f="period">${rangeFields()}
  ${select('구분','kind',opt('all','수입과 지출',kind)+opt('out','지출만',kind)+opt('in','수입만',kind))}
  <details ${conds.length?'open':''}><summary>항목 골라 보기</summary>
  ${select('분류','fcat',opt('','전체',view.fcat||'')+cats.map(c=>opt(c,c,view.fcat)).join(''))}
  ${select('구매처','fshop',opt('','전체',view.fshop||'')+D.set.shops.map(c=>opt(c,c,view.fshop)).join(''))}
  ${select('결제수단 (수입은 받은 곳)','fpay',opt('','전체',view.fpay||'')+payOpts(view.fpay))}</details>
  <button class="pri">보기</button></form>${printBox()}
  ${report('기간별 가계부',`${from} ~ ${to}${conds.length?' · 고른 항목: '+conds.join(', '):''}`,body)}`;
}

/* ---------- 통장별 ---------- */
const cell=n=>`<span class="nw">${Math.round(n).toLocaleString('ko-KR')}</span>`;
function acctPage(){
  const{from,to}=range(),long=from.slice(0,4)!==to.slice(0,4),before=shift(from,-1);
  const list=D.accounts.filter(a=>!view.acct||a.id===view.acct);
  let T={s:0,i:0,o:0,e:0},body='';
  for(const a of list){
    const s=balance(a,before),e=balance(a,to);
    const mv=D.tx.filter(t=>t.date>=from&&t.date<=to).map(t=>({t,d:delta(t,a)})).filter(x=>x.d).sort((x,y)=>x.t.date.localeCompare(y.t.date)||x.t.m-y.t.m);
    let run=s;const rows=mv.map(({t,d})=>{run+=d;return[dayText(t.date,long),TYPE[t.type]+`<div class="sub">${describe(t)}${t.memo?' · '+esc(t.memo):''}</div>`+acts(t.id),d>0?cell(d):'',d<0?cell(-d):'',cell(run)]});
    const i=sum(mv.filter(x=>x.d>0),x=>x.d),o=sum(mv.filter(x=>x.d<0),x=>-x.d);
    T.s+=s;T.e+=e;
    for(const x of mv)if(view.acct||x.t.type!=='transfer')x.d>0?T.i+=x.d:T.o-=x.d;
    body+=`<h3>${who(a)}${esc(a.name)}</h3>${row('기간 시작 잔액',won(s))}${row('들어온 돈',won(i))}${row('나간 돈',won(o))}${row('기간 끝 잔액',won(e))}${table(['날짜','내역','입금(원)','출금(원)','잔액(원)'],rows,'','detail five')}`;
  }
  if(!view.acct)body=`<h3>전체 통장 합산</h3>${row('기간 시작 잔액',won(T.s))}${row('들어온 돈 (통장끼리 이체 제외)',won(T.i))}${row('나간 돈 (통장끼리 이체 제외)',won(T.o))}${row('기간 끝 잔액',won(T.e))}`+body;
  return`<form class="card noprint" data-f="period">${rangeFields()}${select('통장','acct',opt('','전체 통장',view.acct||'')+acctOpts(view.acct))}<button class="pri">보기</button></form>${printBox()}${report('통장별 내역',`${from} ~ ${to}`,body)}`;
}

/* ---------- 카드 현황 ---------- */
const usage=(c,f)=>D.tx.filter(t=>t.pay==='c:'+c.id&&(t.type==='expense'&&!t.existing||t.type==='refund')&&f(t.date));
const signed=t=>t.type==='refund'?-t.amount:t.amount;
function payState(t,c,paid){
  if(c.type==='check')return'바로 출금';
  const n=t.months||1;let done=t.paidBefore||0;
  for(let k=done+1;k<=n;k++)if(paid.has(t.id+'#'+k))done++;
  return done>=n?'결제 완료':done?`일부 (${done}/${n}회)`:'미결제';
}
const byOwner=list=>[...OWNERS,''].map(o=>({o,l:list.filter(x=>(x.owner||'')===o)})).filter(g=>g.l.length);
function cardPage(){
  const{from,to}=range(),long=from.slice(0,4)!==to.slice(0,4),paid=paidSet(),inR=d=>d>=from&&d<=to;
  let body='',allDue=0,allInst=0,allUse=0;
  for(const{o,l}of byOwner(D.cards)){
    let due=0,use=0;body+=`<h3>${o?o+' 카드':'누구 것인지 지정 안 한 카드'}</h3>`;
    for(const c of l){
      const d=c.type==='credit'?dues(c.id):[],n=c.type==='credit'?nextDue(c.id):null,u=usage(c,inR).sort((a,b)=>a.date.localeCompare(b.date));
      const left=sum(d,x=>x.amt),inst=sum(d.filter(x=>x.n>1),x=>x.amt),used=sum(u,signed);
      due+=left;use+=used;allInst+=inst;
      const old=D.tx.filter(t=>t.card===c.id&&(t.existing||t.type==='opening'));
      body+=`<div class="item"><b>${esc(c.name)}${c.type==='check'?' (체크)':''}</b>${c.type==='credit'?row('다음 결제'+(n?' '+n.date:''),n?won(n.sum):'없음')+row('남은 미결제 총액 '+tag('부채'),won(left))+row('이 중 할부잔액',won(inst)):''}${row('기간 사용액',won(used))}
      <details class="uses" open><summary>사용 내역</summary>${table(['날짜','내역','금액','상태'],u.map(t=>[dayText(t.date,long),esc(t.memo||t.shop||t.cat)+(t.months>1?` (${t.months}개월)`:'')+acts(t.id),won(signed(t)),t.type==='refund'?'환불':payState(t,c,paid)]),'','detail')}
      ${old.length?'<b>등록해 둔 기존 미결제·할부</b>'+table(['이름','금액','상태'],old.map(t=>[esc(t.memo||TYPE[t.type])+acts(t.id),won(t.amount),payState(t,c,paid)])):''}</details></div>`;
    }
    allDue+=due;allUse+=use;
    body+=row(`${o||'미지정'} 합계 · 남은 미결제`,won(due),'sumline')+row(`${o||'미지정'} 합계 · 기간 사용액`,won(use),'sumline');
  }
  if(!D.cards.length)body='<p>등록된 카드가 없습니다.</p>';
  else body=`<h3>전체</h3>${row('남은 미결제 총액 '+tag('부채'),won(allDue))}${row('이 중 할부잔액',won(allInst))}${row('기간 사용액',won(allUse))}`+body;
  return`<form class="card noprint" data-f="period">${rangeFields()}<button class="pri">보기</button></form>${printBox()}${report('카드 현황',`사용 내역 기간 ${from} ~ ${to} · 미결제 금액은 ${today()} 기준`,body)}`;
}

/* ---------- 월간 가계부 ---------- */
function reportPage(){
  const m=view.rmonth||month(),inM=d=>d.startsWith(m),end=m+'-31';
  const L=lines(m),P=lines(prevM(m)),inc=income(m),out=spent(m),w=worth(m);
  const group=k=>{const keys=[...new Set([...L,...P].map(x=>x[k]).filter(Boolean))];return keys.map(n=>({n,c:sum(L.filter(x=>x[k]===n),x=>x.amt),p:sum(P.filter(x=>x[k]===n),x=>x.amt)})).sort((a,b)=>b.c-a.c).map(g=>[esc(g.n),won(g.c),won(g.p)])};
  const mm=+m.slice(5)+'월';
  let body=`<h3>이번 달 요약</h3>${row('수입',won(inc))}${row('지출',won(out))}${row('남은 돈 (수입 - 지출)',won(inc-out),'sumline')}${D.set.budget?row('예산 '+won(D.set.budget)+' 중 남은 금액',won(D.set.budget-out)):''}
  <h3>분류별 지출</h3>${table(['분류',mm,'전달'],group('cat'),`<tr class="total"><td>합계</td><td>${won(out)}</td><td>${won(spent(prevM(m)))}</td></tr>`)}
  <h3>구매처별 지출</h3>${table(['구매처',mm,'전달'],group('shop'))}
  <h3>통장 잔액 (월말 기준)</h3>${table(['통장','잔액'],D.accounts.map(a=>[who(a)+esc(a.name),won(balance(a,end))]),total('합계',won(sum(D.accounts,a=>balance(a,end))),1))}
  <h3>카드 · 할부</h3>${table(['카드',mm+' 사용','미결제 (부채)','이 중 할부'],byOwner(D.cards).flatMap(g=>g.l).map(c=>{const d=c.type==='credit'?dues(c.id,end):[];return[who(c)+esc(c.name)+(c.type==='check'?' (체크)':''),won(sum(usage(c,inM),signed)),won(sum(d,x=>x.amt)),won(sum(d.filter(x=>x.n>1),x=>x.amt))]}))}
  <h3>자산 · 부채 · 자본 (월말 기준)</h3>${table(['구분','항목','금액'],[...w.assets.map(x=>['자산',esc(x.name),won(x.v)]),...w.debts.map(x=>['부채',esc(x.name),won(x.v)])],`<tr class="total"><td colspan="2">자산 합계</td><td>${won(w.A)}</td></tr><tr class="total"><td colspan="2">부채 합계</td><td>${won(w.L)}</td></tr><tr class="total"><td colspan="2">자본 (자산 - 부채)</td><td>${won(w.E)}</td></tr>`)}`;
  if(view.full)body+='<h3>수입 상세</h3>'+detail(incomeLines(inM),'수입',false,true)+'<h3>지출 상세</h3>'+detail(L,'지출',false,true);
  return`<form class="card noprint" data-f="rmonth">${field('월 선택','rmonth','type="month" required',m)}<label><input type="checkbox" name="full" ${view.full?'checked':''}> 상세 내역도 넣기</label><button class="pri">보기</button></form>${printBox()}${report(`${m.slice(0,4)}년 ${mm} 가계부`,`작성일 ${today()}`,body)}`;
}

/* ---------- 기록 고치기 (이체·대출 제외) ---------- */
const paidTx=id=>D.tx.some(p=>p.type==='cardpay'&&p.parts.some(x=>x.t===id));
function fixForm(t){
  const k=t.existing?'existing':t.type;
  let h=`<h2>${k==='existing'?'기존 할부':TYPE[t.type]} 수정</h2><form class="card" data-f="fix" autocomplete="off">`;
  if(k==='existing')h+=field('이름','memo','required',t.memo)+money('처음 총액','amount',t.amount)+field('전체 개월 수','months','type="number" min="2" max="60" required',t.months)+field('등록할 때 이미 낸 회차','paid','type="number" min="0" required',t.paidBefore)+field('등록 후 첫 결제일','next','type="date" required',addM(t.first,t.paidBefore,t.payDay));
  else{
    h+=money(k==='adjust'?'맞춘 차액 (줄었으면 앞에 - )':'금액','amount',t.amount);
    if(k==='cardpay')h+=select('출금 통장','acct',acctOpts(t.acct));
    h+=field('날짜','date','type="date" required',t.date)+field('메모','memo','maxlength="100"',t.memo||'');
  }
  return h+`<button class="pri">수정 저장</button>${btn('cancel','취소','','pri')}</form>`;
}

/* ---------- 자산 ---------- */
function trend(){
  const ms=[];let m=month();
  for(let i=0;i<12&&m>=D.created.slice(0,7);i++){ms.unshift(m);m=prevM(m)}
  const v=ms.map(x=>worth(x).E),max=Math.max(0,...v),min=Math.min(0,...v),span=max-min||1;
  const H=120,y=n=>10+(max-n)/span*H,w=300/ms.length;
  return`<svg viewBox="0 0 320 160" role="img" aria-label="월별 순자산">${ms.map((x,i)=>{const cx=10+w*i+w/2;return`<rect x="${cx-Math.min(w*.3,14)}" y="${Math.min(y(v[i]),y(0))}" width="${Math.min(w*.6,28)}" height="${Math.max(2,Math.abs(y(v[i])-y(0)))}" fill="${v[i]<0?'#b3362b':'#0f6e66'}"/><text x="${cx}" y="152" text-anchor="middle" font-size="10">${+x.slice(5)}월</text>`}).join('')}<line x1="10" x2="310" y1="${y(0)}" y2="${y(0)}" stroke="#888"/></svg>`+ms.slice().reverse().map((x,i)=>row(x,won(v[v.length-1-i]))).join('');
}
function assets(){
  const w=worth(),max=Math.max(w.A,w.L,Math.abs(w.E));
  const inst=D.cards.flatMap(c=>{const d=dues(c.id);return D.tx.filter(t=>t.card===c.id&&t.months>1&&t.type==='expense').map(t=>({t,c,left:d.filter(x=>x.t===t.id)})).filter(x=>x.left.length)});
  const man=manualAt(month()),items=man?man.items:[];
  return`<div class="card"><h2>자산 · 부채 · 자본</h2>${row(tag('자산')+' 합계',won(w.A))}${bar(w.A,max)}${row(tag('부채')+' 합계',won(w.L))}${bar(w.L,max,'debt')}${row('자본 (자산 - 부채)',won(w.E))}${bar(w.E,max,w.E<0?'over':'')}
  <details><summary>상세 보기</summary><b>자산</b>${w.assets.map(x=>row(tag('자산')+' '+esc(x.name),won(x.v))).join('')}<b>부채</b>${w.debts.map(x=>row(tag('부채')+' '+esc(x.name),won(x.v))).join('')||'<div class="sub">없음</div>'}</details></div>
  <div class="card"><h2>남은 할부 (부채)</h2>${inst.map(({t,c,left})=>`<div class="item">${row(esc(t.memo||t.cat)+`<div class="sub">${esc(c.name)} · ${t.months-left.length}/${t.months}회 납부 · ${left[left.length-1].date.slice(0,7)} 끝</div>`,won(sum(left,x=>x.amt)))}${bar(t.months-left.length,t.months)}<div class="chips">${btn('pre1','1회차 선결제',t.id)}${btn('preall','남은 전액 선결제',t.id)}</div>${acts(t.id)}</div>`).join('')||'<div class="sub">남은 할부가 없습니다.</div>'}</div>
  <div class="card"><h2>월별 순자산 (자산 - 부채)</h2>${trend()}</div>
  <form class="card" data-f="manual"><h2>월말 잔액 (한 달에 한 번)</h2><div class="sub">통장·카드·대출은 자동 계산됩니다. 여기에는 보증금, 주식, 보험 해약환급금처럼 따로 있는 것만 적어 주세요. 지난달 값이 미리 채워져 있습니다.</div>
  ${field('기준 월','month','type="month" required',month())}
  ${[...items,{},{}].map((it,i)=>`<div class="item">${field('이름','n'+i,'',it.name||'')}${money('금액','v'+i,it.amount??'')}${select('구분','k'+i,opt('asset','자산',it.kind)+opt('debt','부채',it.kind))}${it.name?btn('delmanual','이 항목 삭제',String(i),'sm danger'):''}</div>`).join('')}
  <input type="hidden" name="count" value="${items.length+2}"><button class="pri">저장</button></form>`;
}

/* ---------- 더보기 ---------- */
function more(){
  const sec=(id,title,body)=>`<details class="card" data-sec="${id}" ${view.sec===id?'open':''}><summary>${title}</summary>${body}</details>`;
  const e=view.subEdit?find('subs',view.subEdit):null;
  return sec('backup','백업 · 불러오기',`<div class="sub">마지막 백업: ${D.set.lastBackup||'없음'}</div>${btn('backup','백업 파일 저장','','pri')}
   <form data-f="restore">${field('백업 파일 선택','file','type="file" accept=".json,application/json" required')}${field('그 백업의 비밀번호','pw','type="password" required autocomplete="off"')}${select('방식','mode',opt('merge','합치기 (같은 내역은 한 번만)')+opt('replace','백업 내용으로 바꾸기'))}<button class="pri">불러오기</button></form>
   ${localStorage.getItem(PREV)?btn('undo','불러오기 전으로 되돌리기','','pri'):''}${btn('csv','엑셀용 저장 (암호화 안 됨)','','pri')}`)
  +sec('acct','통장 · 시작 잔액','<div class="sub">통장마다 따로 저장 버튼을 눌러 주세요.</div>'+D.accounts.map(a=>`<form data-f="acct" class="item"><input type="hidden" name="id" value="${a.id}">${a.id.startsWith('a-')?'<div class="sub">기본으로 넣어 둔 예시입니다. 이름을 바꾸거나, 안 쓰면 삭제하세요.</div>':''}${field('이름','name','required',a.name)}${select('누구 통장','owner',ownerOpts(a.owner||''))}${money('시작 잔액','opening',a.opening)}<div class="sub">${tag(balance(a)<0?'부채':'자산')} 현재 잔액 ${won(balance(a))}</div>${money('실제 잔액과 다르면 실제 금액 입력','actual')}<div class="chips"><button class="sm">저장</button>${btn('delacct','삭제',a.id,'sm danger')}</div></form>`).join('')+`<form data-f="acct" class="item"><b>새 통장 추가</b>${field('이름','name','required')}${select('누구 통장','owner',ownerOpts(''))}${money('시작 잔액','opening')}<button class="sm">추가</button></form>`)
  +sec('card','카드',D.cards.map(c=>`<div class="item">${row(who(c)+esc(c.name)+`<div class="sub">${c.type==='credit'?`신용 · 마감 ${c.closeDay===31?'말일':c.closeDay+'일'} · 결제 ${c.payDay}일 · 이번 달 사용 ${won(sum(usage(c,d=>d.startsWith(month())),signed))}`:'체크 · '+esc(nameOf('accounts',c.account))}</div>`,'')}<div class="chips">${btn('cardedit','수정',c.id)}${btn('delcard','삭제',c.id,'sm danger')}</div></div>`).join('')
   +cardForm()
   +(D.cards.some(c=>c.type==='credit')?`<form data-f="oldinst" class="item"><b>기존 할부 등록</b>${select('카드','card',D.cards.filter(c=>c.type==='credit').map(c=>opt(c.id,c.name)).join(''))}${field('이름','memo','required')}${money('처음 총액','amount')}${field('전체 개월 수','months','type="number" min="2" max="60" required')}${field('이미 낸 회차','paid','type="number" min="0" required')}${field('다음 결제일','next','type="date" required')}<button class="pri">할부 등록</button></form>`:'')
   +`<form data-f="shoppay" class="item"><b>구매처별 평소 카드와 분류</b><div>${D.set.shops.map(n=>`<div class="item" data-n="${esc(n)}"><div class="dh"><button type="button" class="handle" data-drag="shops" aria-label="끌어서 옮기기">≡</button><b>${esc(n)}</b></div><div class="chips">${btn('shopup','▲ 위로',n)}${btn('shopdown','▼ 아래로',n)}${btn('shopname','이름 수정',n)}${btn('delshop','삭제',n,'sm danger')}</div>${select('평소 결제수단','s:'+n,opt('','마지막에 쓴 것')+payOpts(D.set.shopPay[n]))}${select('평소 분류','c:'+n,opt('','바꾸지 않음')+D.set.cats.map(c=>opt(c,c,D.set.shopCat[n])).join(''))}</div>`).join('')}</div>${field('새 구매처 이름 (선택)','newshop','maxlength="20"')}<button class="sm">저장</button></form>`)
  +sec('sub','구독료 · 고정지출',D.subs.map(s=>`<div class="item">${row(esc(s.name)+`<div class="sub">${s.kind==='sub'?'구독':'고정지출'} · ${s.cycle==='y'?'매년':'매월'} · ${s.canceled?'해지':'다음 '+s.next} · ${esc(payName(s.pay))}</div>`,won(s.amount))}<div class="chips">${btn('subedit','수정',s.id)}${btn('subcancel',s.canceled?'다시 사용':'해지 표시',s.id)}${btn('delsub','삭제',s.id,'sm danger')}</div></div>`).join('')
   +`<form data-f="sub" class="item"><b>${e?'수정':'새로 등록'}</b><input type="hidden" name="id" value="${e?.id||''}">${select('구분','kind',opt('sub','구독료',e?.kind)+opt('fixed','고정지출(통신비·보험료·월세)',e?.kind))}${field('이름','name','required',e?.name||'')}${money('금액','amount',e?.amount??'')}${select('주기','cycle',opt('m','매월',e?.cycle)+opt('y','매년',e?.cycle))}${field('다음 결제일','next','type="date" required',e?.next||today())}${select('결제수단','pay',payOpts(e?.pay||'a:a-bank'))}${select('분류','cat',D.set.cats.map(c=>opt(c,c,e?.cat||'문화')).join(''))}${field('무료체험 종료일 (있으면)','trialEnd','type="date"',e?.trialEnd||'')}<button class="pri">저장</button></form>`)
  +sec('loan','대출',D.loans.map(l=>row(tag('부채')+' '+esc(l.name),won(loanBal(l)))+`<div class="chips">${btn('loanedit','수정',l.id)}${btn('delloan','삭제',l.id,'sm danger')}</div>`).join('')+loanForm())
  +sec('set','예산 · 분류',setBody())
  +sec('stat','장보기 · 분류별 통계',stats())
  +sec('pw','비밀번호',`<div class="sub">비밀번호를 잊으면 복구할 수 없습니다. 바꾸기 전에 만든 백업은 예전 비밀번호로 열립니다.</div><form data-f="pw">${field('새 비밀번호 (6자 이상)','p1','type="password" minlength="6" required autocomplete="new-password"')}${field('새 비밀번호 확인','p2','type="password" required autocomplete="new-password"')}<button class="pri">바꾸기</button></form>`)
  +btn('lock','지금 잠그기','','pri')+'<p class="sub">앱 버전 5</p>';
}
function catList(kind,title){
  const l=D.set[kind];
  return`<h3>${title}</h3><div>${l.map((n,i)=>`<div class="item" data-n="${esc(n)}"><div class="dh"><button type="button" class="handle" data-drag="${kind}" aria-label="끌어서 옮기기">≡</button><b><span class="no">${i+1}. </span>${esc(n)}</b></div><div class="chips">${btn('catup','▲ 위로',kind+'|'+n)}${btn('catdown','▼ 아래로',kind+'|'+n)}${btn('catname','수정',kind+'|'+n)}${btn('catdel','삭제',kind+'|'+n,'sm danger')}</div></div>`).join('')}</div>`;
}
function quickList(){
  if(!D.quick.length)return'';
  const e=view.quickEdit?find('quick',view.quickEdit):null;
  return'<h3>자주 쓰는 지출</h3>'+D.quick.map(q=>`<div class="item">${esc(q.label)}<div class="chips">${btn('quickedit','수정',q.id)}${btn('delquick','삭제',q.id,'sm danger')}</div></div>`).join('')
   +(e?`<form data-f="quickfix" class="item"><b>수정</b><input type="hidden" name="id" value="${e.id}">${field('이름','name','required maxlength="40"',e.label.replace(/ [\d,-]+원$/,''))}${money('금액','amount',e.amount)}${select('분류','cat',catOpts(D.set.cats,e.cat))}${select('결제수단','pay',payOpts(e.pay))}<button class="pri">수정 저장</button>${btn('canceledit','취소','set','pri')}</form>`:'');
}
function setBody(){
  return`<form data-f="settings">${money('월 전체 예산','budget',D.set.budget||'')}${money('장보기 예산','food',D.set.food||'')}<button class="pri">예산 저장</button></form>
  <div class="sub">맨 위에 있는 지출 분류가 입력 화면에서 처음 선택됩니다.</div>${catList('cats','지출 분류')}${catList('incomes','수입 분류')}
  <form data-f="addcat" class="item">${select('추가할 곳','kind',opt('cats','지출 분류')+opt('incomes','수입 분류'))}${field('새 분류 이름','name','required maxlength="20"')}<button class="sm">분류 추가</button></form>${quickList()}`;
}
/* 분류·구매처 이름이 바뀌면 지난 내역도 함께 바꿉니다 */
function renameCat(kind,from,to){
  const swap=o=>o===from?to:o;
  if(kind==='incomes'){for(const t of D.tx.filter(t=>t.type==='income'&&t.cat===from))put('tx',{...t,cat:to});return}
  for(const t of D.tx.filter(t=>t.type!=='income'&&(t.cat===from||t.splits?.some(x=>x.cat===from))))
    put('tx',{...t,cat:swap(t.cat),...(t.splits?{splits:t.splits.map(x=>({...x,cat:swap(x.cat)}))}:{})});
  for(const list of['subs','quick'])for(const x of D[list].filter(x=>x.cat===from))put(list,{...x,cat:to});
  for(const k in D.set.shopCat)D.set.shopCat[k]=swap(D.set.shopCat[k]);
}
const usedCat=(kind,n)=>kind==='incomes'?D.tx.filter(t=>t.type==='income'&&t.cat===n).length
  :D.tx.filter(t=>t.type!=='income'&&(t.cat===n||t.splits?.some(x=>x.cat===n))).length+D.subs.filter(x=>x.cat===n).length+D.quick.filter(x=>x.cat===n).length;
const cleanName=v=>String(v??'').trim().replace(/,/g,' ').slice(0,20);
const keepName=(kind,n)=>{D.set.gone[kind]=D.set.gone[kind].filter(x=>x!==n)};
function move(list,n,step){
  const i=list.indexOf(n),j=i+step;
  if(i<0||j<0||j>=list.length)return false;
  [list[i],list[j]]=[list[j],list[i]];D.set.m=Date.now();
}
function stats(){
  const m=month(),a=lines(m),b=lines(prevM(m));
  const group=(k,f)=>{const keys=[...new Set([...a,...b].filter(f).map(x=>x[k]).filter(Boolean))];return keys.map(n=>{const c=sum(a.filter(x=>f(x)&&x[k]===n),x=>x.amt),p=sum(b.filter(x=>f(x)&&x[k]===n),x=>x.amt);return row(esc(n)+`<div class="sub">지난달 ${won(p)}</div>`,won(c))}).join('')||'<div class="sub">내역 없음</div>'};
  const food=sum(a.filter(isFood),x=>x.amt);
  return`<div class="item"><b>장보기</b>${row('이번 달',won(food))}${row('지난달',won(sum(b.filter(isFood),x=>x.amt)))}${D.set.food?row('남은 장보기 예산',won(D.set.food-food))+bar(food,D.set.food,food>D.set.food?'over':''):''}</div><div class="item"><b>구매처별 (전체 분류)</b>${group('shop',x=>x.shop)}</div><div class="item"><b>분류별</b>${group('cat',()=>true)}</div>`;
}

const openings=id=>D.tx.filter(t=>t.type==='opening'&&t.card===id);
const nextPayDate=day=>{const[y,m]=today().split('-').map(Number),d=dayIn(y,m-1,day);return d>=today()?d:dayIn(y,m,day)};
const dateField=v=>field('일시불 미결제액의 결제 예정일','unpaidDate','type="date"',v);
function unpaidField(e){
  if(!e)return money('지금 남아 있는 일시불 미결제액','unpaid')+dateField('')+'<div class="sub">비워 두면 결제일 기준 가장 가까운 날로 잡힙니다.</div>';
  const all=openings(e.id),open=all.filter(t=>!paidTx(t.id));
  if(all.length&&!open.length)return'<div class="sub">등록한 일시불 미결제액은 결제 처리가 끝났습니다.</div>';
  if(open.length>1)return'<div class="sub">일시불 미결제액은 내역 → 카드 현황에서 하나씩 고쳐 주세요.</div>';
  return money('지금 남아 있는 일시불 미결제액','unpaid',open[0]?.amount??'')+dateField(open[0]?addM(open[0].first,0,open[0].payDay):nextPayDate(e.payDay||14))+'<div class="sub">신용카드만 해당합니다. 지우면(빈칸) 미결제 기록이 삭제됩니다.</div>';
}
function cardForm(){
  const e=view.cardEdit?find('cards',view.cardEdit):null;
  return`<form data-f="card" class="item"><b>${e?'카드 수정: '+esc(e.name):'카드 추가'}</b> <div class="sub">카드번호는 입력하지 마세요.</div><input type="hidden" name="id" value="${e?.id||''}">${field('별명','name','required maxlength="20"',e?.name||'')}${select('누구 카드','owner',ownerOpts(e?.owner||''))}${select('종류','type',opt('credit','신용카드',e?.type)+opt('check','체크카드',e?.type))}${select('결제(출금) 통장','account',acctOpts(e?.account||'a-bank'))}${field('결제일 (신용)','payDay','type="number" min="1" max="31"',e?.payDay||14)}${field('이용기간 마지막 날 (신용, 말일은 31)','closeDay','type="number" min="1" max="31"',e?.closeDay||31)}<div class="sub">예: 결제일 14일에 "전월 1일~말일" 사용분이 나가면 31. 카드사 앱의 이용기간을 확인하세요.</div>${unpaidField(e)}<button class="pri">${e?'카드 수정 저장':'카드 등록'}</button>${e?btn('canceledit','취소','card','pri'):''}</form>`;
}
function loanForm(){
  const e=view.loanEdit?find('loans',view.loanEdit):null;
  return`<form data-f="loanadd" class="item"><input type="hidden" name="id" value="${e?.id||''}">${field('대출 이름','name','required',e?.name||'')}${money(e?'처음 등록할 때의 남은 원금':'지금 남은 원금','opening',e?.opening??'')}<button class="pri">${e?'대출 수정 저장':'대출 등록'}</button>${e?btn('canceledit','취소','loan','pri'):''}</form>`;
}

/* ---------- 그리기 ---------- */
function render(){
  if(!D)return lockScreen();
  const pages={home,entry,list:listPage,assets,more};
  $('#app').innerHTML=`<header><h1>내 가계부</h1><span class="sub">${today()}</span></header>${pages[tab]()}<nav>${[['home','홈'],['entry','입력'],['list','내역'],['assets','자산·부채'],['more','더보기']].map(([v,l])=>`<button type="button" data-a="tab" data-id="${v}" class="${v===tab?'on':''}">${l}</button>`).join('')}</nav>`;
}
function lockScreen(){
  const has=!!localStorage.getItem(KEY);
  $('#app').innerHTML=`<header><h1>내 가계부</h1></header>`+(has
   ?`<form class="card" data-f="unlock">${field('비밀번호','pw','type="password" required autocomplete="current-password"')}<button class="pri">열기</button></form><details class="card"><summary>비밀번호를 잊었어요</summary><p>복구할 수 없습니다. 이 기기의 내역을 모두 지우고 새로 시작할 수만 있습니다.</p>${btn('wipe','모두 지우기','','sm danger')}</details>`
   :`<div class="card warn"><b>꼭 읽어 주세요.</b> 비밀번호를 잊으면 내역과 백업 파일을 <b>복구할 수 없습니다.</b> 종이에 적어 안전한 곳에 보관하세요.</div>
   <form class="card" data-f="create"><h2>처음 시작</h2>${field('비밀번호 만들기 (6자 이상)','p1','type="password" minlength="6" required autocomplete="new-password"')}${field('비밀번호 확인','p2','type="password" required autocomplete="new-password"')}<button class="pri">시작하기</button></form>
   <form class="card" data-f="startFrom"><h2>다른 기기의 백업으로 시작</h2>${field('백업 파일','file','type="file" accept=".json,application/json" required')}${field('백업 비밀번호','pw','type="password" required')}<button class="pri">불러와서 시작</button></form>`);
}
function lock(){D=null;CK=null;SALT=null;view={};tab='home';lockScreen()}

/* ---------- 파일 ---------- */
function download(name,text,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function merge(cur,inc){
  const gone=new Set([...cur.deleted,...inc.deleted]),out={...cur,deleted:[...gone]};
  for(const k of['tx','accounts','cards','subs','loans','quick','manual']){
    const map=new Map();
    for(const x of[...cur[k],...inc[k]]){const o=map.get(x.id);if(!o||(x.m||0)>(o.m||0))map.set(x.id,x)}
    out[k]=[...map.values()].filter(x=>!gone.has(x.id));
  }
  const[newer,older]=(inc.set.m||0)>(cur.set.m||0)?[inc.set,cur.set]:[cur.set,inc.set];
  const both=k=>[...new Set([...newer[k],...older[k].filter(x=>!newer.gone[k].includes(x))])];
  out.set={...newer,lastBackup:cur.set.lastBackup,cats:both('cats'),incomes:both('incomes')};
  out.created=cur.created<inc.created?cur.created:inc.created;
  return out;
}
const valid=d=>d&&['tx','accounts','cards','subs','loans','quick','manual','deleted'].every(k=>Array.isArray(d[k]))&&d.set&&['tx','accounts','cards','subs','loans','quick','manual'].every(k=>d[k].every(x=>x&&/^[\w-]+$/.test(x.id)));

/* ---------- 저장 처리 ---------- */
const need=(v,msg='금액을 입력해 주세요.')=>{if(!(v>0))throw Error(msg);return v};
const forms={
  async create(f){if(f.p1!==f.p2)throw Error('비밀번호가 서로 다릅니다.');SALT=crypto.getRandomValues(new Uint8Array(16));CK=await derive(f.p1,SALT);D=fresh();await save();navigator.storage?.persist?.()},
  async unlock(f){try{const r=await open_(localStorage.getItem(KEY),f.pw);D=upgrade(r.data);CK=r.key;SALT=r.salt;last=Date.now()}catch{throw Error('비밀번호가 맞지 않습니다.')}},
  async startFrom(f){let r;try{r=await open_(await f.file.text(),f.pw);if(!valid(r.data))throw 0}catch{throw Error('파일이나 비밀번호를 확인해 주세요.')}D=upgrade(r.data);CK=r.key;SALT=r.salt;await save();navigator.storage?.persist?.()},
  async restore(f){
    let r;try{r=await open_(await f.file.text(),f.pw);if(!valid(r.data))throw 0}catch{throw Error('파일이나 비밀번호를 확인해 주세요.')}
    if(!confirm(f.mode==='merge'?'백업 내역을 지금 내역과 합칠까요?':'지금 내역을 백업 내용으로 바꿀까요?'))return false;
    await save();localStorage.setItem(PREV,localStorage.getItem(KEY));
    D=f.mode==='merge'?merge(D,upgrade(r.data)):upgrade(r.data);toast('불러왔습니다.');
  },
  expense(f){
    const amount=need(num(f.amount)),old=view.edit?find('tx',view.edit):null;
    const months=Math.max(1,Math.min(60,num(f.months)||1)),card=creditCard(f.pay);
    if(months>1&&!card)throw Error('할부는 신용카드만 가능합니다.');
    const s=num(f.splitAmt);if(s&&(s<0||s>=amount))throw Error('나눈 금액은 전체 금액보다 작아야 합니다.');
    const paid=old&&paidTx(old.id);
    if(paid){
      if(amount!==old.amount||f.date!==old.date||f.pay!==old.pay||months!==(old.months||1))throw Error('카드대금 결제가 끝난 내역은 금액·날짜·결제수단·개월 수를 바꿀 수 없습니다. 바꾸려면 그 카드대금 기록을 먼저 삭제해 주세요.');
      if(!confirm('카드대금 결제가 처리된 내역입니다. 분류·구매처·메모를 수정할까요?'))return false;
    }
    if(old&&D.tx.some(x=>x.ref===old.id)&&amount!==old.amount)throw Error('환불이 있는 내역은 금액을 바꿀 수 없습니다. 환불을 먼저 삭제해 주세요.');
    const t={...(old||{id:uid()}),type:'expense',date:f.date,amount,cat:f.cat,pay:f.pay,shop:f.shop,memo:f.memo.trim(),months};
    delete t.splits;delete t.card;delete t.first;delete t.payDay;
    if(s)t.splits=[{cat:f.cat,amount:amount-s},{cat:f.splitCat,amount:s}];
    if(paid){if(old.card){t.card=old.card;t.first=old.first;t.payDay=old.payDay}}
    else if(card){t.card=card.id;t.first=firstPay(f.date,card);t.payDay=card.payDay}
    put('tx',t);D.set.lastPay=f.pay;
    if(f.quick)put('quick',{id:uid(),label:(t.memo||t.shop||t.cat)+' '+won(amount),amount,cat:t.cat,pay:t.pay,shop:t.shop,memo:t.memo});
    toast('저장했습니다.');view={};if(old)tab='list';
  },
  income(f){const old=view.edit?find('tx',view.edit):null;put('tx',{...(old||{id:uid()}),type:'income',amount:need(num(f.amount)),cat:f.cat,pay:'a:'+f.acct,date:f.date,memo:f.memo.trim()});toast('저장했습니다.');view={type:'income'};if(old)tab='list'},
  transfer(f){if(f.from===f.to)throw Error('보내는 곳과 받는 곳이 같습니다.');const old=view.edit?find('tx',view.edit):null;put('tx',{...(old||{id:uid()}),type:'transfer',amount:need(num(f.amount)),from:f.from,to:f.to,date:f.date,memo:f.memo.trim()});toast('저장했습니다.');if(old){tab='list';view={}}},
  loan(f){const p=num(f.principal),i=num(f.interest);need(p+i);if(p<0||i<0)throw Error('금액을 확인해 주세요.');const old=view.edit?find('tx',view.edit):null;put('tx',{...(old||{id:uid()}),type:'loan',loan:f.loan,principal:p,interest:i,amount:p+i,acct:f.acct,date:f.date,memo:f.memo.trim()});toast('저장했습니다.');if(old){tab='list';view={}}},
  fix(f){
    const old=find('tx',view.edit),t={...old,memo:f.memo.trim()},paid=paidTx(old.id);
    if(old.existing){
      const months=num(f.months),done=num(f.paid);
      if(done<0||done>=months)throw Error('낸 회차를 확인해 주세요.');
      const day=+f.next.slice(8),first=addM(f.next,-done,day);
      Object.assign(t,{amount:need(num(f.amount)),months,paidBefore:done,first});
      if(paid&&(t.amount!==old.amount||months!==old.months||done!==old.paidBefore||first!==old.first))throw Error('결제 처리한 회차가 있어 이름만 바꿀 수 있습니다. 금액·회차를 바꾸려면 그 카드대금 기록을 먼저 삭제해 주세요.');
    }else{
      t.amount=num(f.amount);t.date=f.date;
      if(old.type!=='adjust')need(t.amount);
      if(old.type==='cardpay'){t.acct=f.acct;if(!confirm('결제 처리한 기록을 수정할까요? 통장 잔액이 함께 바뀝니다.'))return false}
      else if(paid&&(t.amount!==old.amount||t.date!==old.date))throw Error('카드대금 결제가 끝난 기록은 메모만 바꿀 수 있습니다.');
      if(old.type==='refund'){
        const o=find('tx',old.ref),others=sum(D.tx.filter(x=>x.ref===old.ref&&x.id!==old.id),x=>x.amount);
        if(o&&t.amount>o.amount-others)throw Error('환불 금액이 원래 금액보다 큽니다.');
      }
      const c=old.card&&find('cards',old.card);
      if(c&&!paid&&old.type!=='cardpay'&&t.date!==old.date)t.first=firstPay(old.type==='opening'?addM(t.date,-1):t.date,c);
    }
    put('tx',t);toast('수정했습니다.');tab='list';view={};
  },
  period(f){Object.assign(view,f)},
  rmonth(f){view.rmonth=f.rmonth;view.full=f.full},
  addcat(f){const n=f.name.trim().replace(/,/g,' ');if(!n)throw Error('이름을 적어 주세요.');if(D.set[f.kind].includes(n))throw Error('이미 있는 분류입니다.');D.set[f.kind].push(n);keepName(f.kind,n);D.set.m=Date.now();toast('분류를 추가했습니다.')},
  acct(f){
    const a=f.id?find('accounts',f.id):{id:uid()};
    put('accounts',{...a,name:f.name.trim(),owner:f.owner,opening:num(f.opening)});
    if(f.actual){const diff=num(f.actual)-balance(find('accounts',a.id));if(diff)put('tx',{id:uid(),type:'adjust',acct:a.id,amount:diff,date:today()})}
    toast('저장했습니다.');
  },
  card(f){
    const old=f.id?find('cards',f.id):null;
    const c={...(old||{id:uid()}),name:f.name.trim(),owner:f.owner,type:f.type,account:f.account,payDay:num(f.payDay),closeDay:num(f.closeDay)};
    if(/\d{6,}/.test(c.name.replace(/[\s-]/g,'')))throw Error('카드번호는 입력하지 말고 별명만 적어 주세요.');
    if(c.type==='credit'&&!(c.payDay>=1&&c.payDay<=31&&c.closeDay>=1&&c.closeDay<=31))throw Error('결제일과 이용기간을 확인해 주세요.');
    if(old){
      const used=D.tx.some(t=>t.card===c.id||t.pay==='c:'+c.id);
      if(used&&old.type!==c.type)throw Error('이미 사용 내역이 있는 카드는 신용/체크 종류를 바꿀 수 없습니다.');
      const changed=c.type==='credit'&&(old.payDay!==c.payDay||old.closeDay!==c.closeDay);
      if(changed&&used&&confirm('아직 한 번도 결제 처리하지 않은 사용 내역에도 새 결제일·이용기간을 적용할까요?\n(기존 할부 등록분은 바뀌지 않습니다)'))
        for(const t of D.tx.filter(t=>t.card===c.id&&!t.existing&&t.type!=='cardpay'&&t.type!=='opening'&&!paidTx(t.id)))put('tx',{...t,first:firstPay(t.date,c),payDay:c.payDay});
      if('unpaid' in f&&c.type==='credit'){
        const o=openings(c.id).find(t=>!paidTx(t.id)),v=num(f.unpaid);
        if(v<0)throw Error('미결제액을 확인해 주세요.');
        if(o&&!v)del('tx',o.id);
        else if(o&&v){const d=f.unpaidDate||addM(o.first,0,o.payDay);put('tx',{...o,amount:v,first:d,payDay:+d.slice(8)})}
        else if(!o&&v){const d=f.unpaidDate||nextPayDate(c.payDay);put('tx',{id:uid(),type:'opening',amount:v,date:today(),card:c.id,first:d,payDay:+d.slice(8),months:1})}
      }
      put('cards',c);delete view.cardEdit;toast('카드를 수정했습니다.');return;
    }
    put('cards',c);const u=num(f.unpaid);
    if(u>0&&c.type==='credit'){const d=f.unpaidDate||nextPayDate(c.payDay);put('tx',{id:uid(),type:'opening',amount:u,date:today(),card:c.id,first:d,payDay:+d.slice(8),months:1})}
    toast('카드를 등록했습니다.');
  },
  oldinst(f){
    const c=find('cards',f.card),months=num(f.months),paid=num(f.paid);
    if(paid<0||paid>=months)throw Error('낸 회차를 확인해 주세요.');
    const day=+f.next.slice(8);
    put('tx',{id:uid(),type:'expense',existing:true,amount:need(num(f.amount)),cat:'기타',pay:'c:'+c.id,card:c.id,date:today(),memo:f.memo.trim(),months,paidBefore:paid,first:addM(f.next,-paid,day),payDay:c.payDay});
    toast('할부를 등록했습니다.');
  },
  shoppay(f){
    D.set.shops.forEach(n=>{D.set.shopPay[n]=f['s:'+n];D.set.shopCat[n]=f['c:'+n]});
    const n=f.newshop.trim();if(n&&!D.set.shops.includes(n))D.set.shops.push(n);
    D.set.m=Date.now();toast('저장했습니다.');
  },
  sub(f){
    const o=f.id?find('subs',f.id):{id:uid(),canceled:false};
    put('subs',{...o,kind:f.kind,name:f.name.trim(),amount:need(num(f.amount)),cycle:f.cycle,next:f.next,day:o.next===f.next?o.day:+f.next.slice(8),pay:f.pay,cat:f.cat,trialEnd:f.trialEnd});
    delete view.subEdit;toast('저장했습니다.');
  },
  loanadd(f){const old=f.id?find('loans',f.id):{id:uid()};put('loans',{...old,name:f.name.trim(),opening:need(num(f.opening))});delete view.loanEdit},
  settings(f){Object.assign(D.set,{budget:num(f.budget),food:num(f.food),m:Date.now()});toast('저장했습니다.')},
  quickfix(f){
    const q=find('quick',f.id),amount=need(num(f.amount));
    put('quick',{...q,label:f.name.trim()+' '+won(amount),amount,cat:f.cat,pay:f.pay});delete view.quickEdit;toast('수정했습니다.');
  },
  manual(f){
    const items=[];for(let i=0;i<+f.count;i++)if(f['n'+i].trim())items.push({name:f['n'+i].trim(),amount:num(f['v'+i]),kind:f['k'+i]});
    put('manual',{id:'man-'+f.month,month:f.month,items});D.deleted=D.deleted.filter(x=>x!=='man-'+f.month);toast('저장했습니다.');
  },
  async pw(f){if(f.p1!==f.p2)throw Error('비밀번호가 서로 다릅니다.');SALT=crypto.getRandomValues(new Uint8Array(16));CK=await derive(f.p1,SALT);localStorage.removeItem(PREV);toast('비밀번호를 바꿨습니다. 새로 백업해 두세요.')}
};
function advance(s){s.next=addM(s.next,s.cycle==='y'?12:1,s.day);put('subs',s)}
function payCard(cardId,parts,date){
  const c=find('cards',cardId),total=sum(parts,x=>x.amt);
  const v=prompt('통장에서 실제로 나간 금액을 확인해 주세요.\n(이자·수수료가 붙었으면 그 금액을 포함해 수정)',total);
  if(v===null)return false;
  put('tx',{id:'cp-'+cardId+'-'+parts[0].t+'-'+parts[0].k,type:'cardpay',card:cardId,acct:c.account,amount:num(v),sum:total,parts:parts.map(x=>({t:x.t,k:x.k})),date});
  D.deleted=D.deleted.filter(x=>x!=='cp-'+cardId+'-'+parts[0].t+'-'+parts[0].k);
}
const actions={
  tab(id){tab=id;view={};scrollTo(0,0)},
  type(id){view={type:id}},
  edit(id){
    const t=find('tx',id);
    if(t.type==='refund'&&!find('tx',t.ref)){alert('원래 내역이 없어 수정할 수 없습니다.');return false}
    view={edit:t.id,back:{tab,view:{...view}}};tab='entry';scrollTo(0,0);
  },
  cancel(){const b=view.back;tab=b?b.tab:'list';view=b?{...b.view}:{};scrollTo(0,0)},
  mode(id){view={mode:id};scrollTo(0,0)},
  go(id){tab='list';view={mode:id};scrollTo(0,0)},
  quickrange(id){
    const m=id==='last'?prevM(month()):month();
    view.from=id==='today'?today():m+'-01';view.to=id==='today'?today():dayIn(+m.slice(0,4),+m.slice(5)-1,31);
  },
  print(){
    const r=$('.report'),old=document.title;document.title=r.dataset.title.replace(/ /g,'_')+'_'+today();
    addEventListener('afterprint',()=>setTimeout(()=>document.title=old,1000),{once:true});
    print();return false;
  },
  cardedit(id){view={sec:'card',cardEdit:id}},
  loanedit(id){view={sec:'loan',loanEdit:id}},
  canceledit(id){view={sec:id}},
  delshop(id){if(!confirm(id+' 구매처 버튼을 삭제할까요? 기록한 내역은 남습니다.'))return false;D.set.shops=D.set.shops.filter(x=>x!==id);delete D.set.shopPay[id];delete D.set.shopCat[id];D.set.m=Date.now()},
  catup(id){const[k,n]=id.split('|');return move(D.set[k],n,-1)},
  catdown(id){const[k,n]=id.split('|');return move(D.set[k],n,1)},
  catname(id){
    const[k,n]=id.split('|'),v=prompt('새 분류 이름\n(지난 내역도 새 이름으로 바뀝니다)',n);if(v===null)return false;
    const to=cleanName(v);if(!to||to===n)return false;
    if(D.set[k].includes(to)){alert('이미 있는 분류입니다.');return false}
    renameCat(k,n,to);D.set[k][D.set[k].indexOf(n)]=to;
    D.set.gone[k].push(n);keepName(k,to);
    if(k==='cats')D.set.foodCats=D.set.foodCats.map(x=>x===n?to:x);
    D.set.m=Date.now();toast('바꿨습니다.');
  },
  catdel(id){
    const[k,n]=id.split('|'),rest=D.set[k].filter(x=>x!==n);
    if(!rest.length){alert('분류는 하나 이상 있어야 합니다.');return false}
    const used=usedCat(k,n);
    if(used){
      const to=prompt(`'${n}' 분류를 쓴 기록이 ${used}건 있습니다.\n옮길 분류 이름을 적고 확인을 누르면 옮긴 뒤 삭제합니다.\n(${rest.join(', ')})`,rest.includes('기타')?'기타':rest[0]);
      if(to===null)return false;
      if(!rest.includes(to.trim())){alert('목록에 있는 분류 이름을 적어 주세요.');return false}
      renameCat(k,n,to.trim());
    }else if(!confirm(`'${n}' 분류를 삭제할까요?`))return false;
    else if(k==='cats')for(const s in D.set.shopCat)if(D.set.shopCat[s]===n)D.set.shopCat[s]='';
    D.set[k]=rest;D.set.gone[k].push(n);
    if(k==='cats')D.set.foodCats=D.set.foodCats.filter(x=>x!==n);
    D.set.m=Date.now();toast('삭제했습니다.');
  },
  shopup(id){return move(D.set.shops,id,-1)},
  shopdown(id){return move(D.set.shops,id,1)},
  shopname(id){
    const v=prompt('새 구매처 이름\n(지난 내역도 새 이름으로 바뀝니다)',id);if(v===null)return false;
    const to=cleanName(v);if(!to||to===id)return false;
    if(D.set.shops.includes(to)){alert('이미 있는 구매처입니다.');return false}
    D.set.shops[D.set.shops.indexOf(id)]=to;
    for(const list of['tx','quick'])for(const x of D[list].filter(x=>x.shop===id))put(list,{...x,shop:to});
    for(const key of['shopPay','shopCat']){D.set[key][to]=D.set[key][id];delete D.set[key][id]}
    D.set.m=Date.now();toast('바꿨습니다.');
  },
  quickedit(id){view={sec:'set',quickEdit:id}},
  delmanual(i){
    const man=manualAt(month());if(!man||!man.items[+i])return false;
    if(!confirm(`'${man.items[+i].name}' 항목을 삭제할까요?`))return false;
    const m=month();put('manual',{id:'man-'+m,month:m,items:man.items.filter((_,n)=>n!==+i)});D.deleted=D.deleted.filter(x=>x!=='man-'+m);
  },
  quick(id){const q=find('quick',id);view={amount:q.amount,cat:q.cat,pay:q.pay,shop:q.shop,memo:q.memo}},
  refund(id){
    const t=find('tx',id),left=t.amount-sum(D.tx.filter(x=>x.ref===id),x=>x.amount);
    if(left<=0){alert('이미 전액 환불했습니다.');return false}
    const v=prompt('환불 금액 (전액이면 그대로 확인)',left);if(v===null)return false;
    const a=num(v);if(!(a>0&&a<=left)){alert('금액을 확인해 주세요.');return false}
    const r={id:uid(),type:'refund',ref:id,amount:a,cat:t.cat,shop:t.shop,pay:t.pay,date:today(),memo:t.memo};
    const c=creditCard(t.pay);if(c){r.card=c.id;r.first=firstPay(r.date,c);r.payDay=c.payDay;r.months=1}
    put('tx',r);toast('환불을 기록했습니다.');
  },
  deltx(id){
    const t=find('tx',id);
    if(t.type!=='cardpay'&&D.tx.some(p=>p.type==='cardpay'&&p.parts.some(x=>x.t===id))){alert('카드대금 결제가 처리된 내역입니다. 그 카드대금 기록을 먼저 삭제해 주세요.');return false}
    if(!confirm('이 내역을 삭제할까요?'))return false;
    D.tx.filter(x=>x.ref===id).forEach(x=>del('tx',x.id));
    if(t.sub){const s=find('subs',t.sub);if(s&&t.due<s.next){s.next=t.due;put('subs',s)}}
    del('tx',id);
  },
  paycard(id){const d=nextDue(id);return payCard(id,d.parts,today())},
  pre1(id){const t=find('tx',id);return payCard(t.card,dues(t.card).filter(x=>x.t===id).slice(0,1),today())},
  preall(id){const t=find('tx',id);return payCard(t.card,dues(t.card).filter(x=>x.t===id),today())},
  subok(id){
    const s=find('subs',id),v=prompt(s.name+' 결제 금액',s.amount);if(v===null)return false;
    const a=num(v);if(!(a>0))return false;
    const tid='sub-'+id+'-'+s.next,t={id:tid,sub:id,due:s.next,type:'expense',date:s.next,amount:a,cat:s.cat,pay:s.pay,shop:'',memo:s.name,months:1};
    const c=creditCard(s.pay);if(c){t.card=c.id;t.first=firstPay(t.date,c);t.payDay=c.payDay}
    if(!find('tx',tid)){D.deleted=D.deleted.filter(x=>x!==tid);put('tx',t)}
    advance(s);
  },
  subskip(id){if(!confirm('이번 결제를 건너뛸까요?'))return false;advance(find('subs',id))},
  subedit(id){view={sec:'sub',subEdit:id}},
  subcancel(id){const s=find('subs',id);s.canceled=!s.canceled;put('subs',s)},
  delsub(id){if(!confirm('삭제할까요? 이미 기록한 지출은 남습니다.'))return false;del('subs',id)},
  delquick(id){if(!confirm('자주 쓰는 지출에서 삭제할까요? 기록한 내역은 남습니다.'))return false;del('quick',id)},
  delcard(id){if(D.tx.some(t=>t.card===id||t.pay==='c:'+id)||D.subs.some(s=>s.pay==='c:'+id)){alert('이 카드를 쓴 내역이나 구독이 있어 삭제할 수 없습니다.');return false}if(!confirm('카드를 삭제할까요?'))return false;del('cards',id)},
  delacct(id){if(D.accounts.length<2){alert('통장은 하나 이상 있어야 합니다.');return false}if(D.tx.some(t=>[t.from,t.to,t.acct].includes(id)||t.pay==='a:'+id)||D.cards.some(c=>c.account===id)||D.subs.some(s=>s.pay==='a:'+id)){alert('사용 중인 통장은 삭제할 수 없습니다.');return false}if(!confirm('통장을 삭제할까요?'))return false;del('accounts',id)},
  delloan(id){if(D.tx.some(t=>t.loan===id)){alert('상환 내역이 있어 삭제할 수 없습니다.');return false}if(!confirm('대출을 삭제할까요?'))return false;del('loans',id)},
  async backup(){const prev=D.set.lastBackup;D.set.lastBackup=today();try{download('가계부백업-'+today()+'.json',await seal(D,CK,SALT),'application/json');toast('다운로드 폴더에 백업 파일을 저장했습니다.')}catch(e){D.set.lastBackup=prev;throw e}},
  async undo(){
    if(!confirm('불러오기 전 상태로 되돌릴까요? 그 뒤에 입력한 내역은 사라집니다.'))return false;
    const pw=prompt('비밀번호를 입력해 주세요.');if(!pw)return false;
    try{const r=await open_(localStorage.getItem(PREV),pw);D=upgrade(r.data);CK=r.key;SALT=r.salt;localStorage.removeItem(PREV)}catch{alert('비밀번호가 맞지 않습니다.');return false}
  },
  csv(){
    if(!confirm('엑셀용 파일은 암호화되지 않아 누구나 열어볼 수 있습니다. 저장할까요?'))return false;
    const q=v=>{let s=String(v??'');if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'};
    const rows=[['날짜','종류','금액','분류','결제수단','구매처','메모'],...D.tx.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(t=>[t.date,TYPE[t.type],t.amount,t.splits?t.splits.map(s=>s.cat+' '+s.amount).join(' / '):t.cat||'',t.type==='transfer'?nameOf('accounts',t.from)+' → '+nameOf('accounts',t.to):t.pay?payName(t.pay):t.card?nameOf('cards',t.card):t.acct?nameOf('accounts',t.acct):'',t.shop||'',t.memo||''])];
    download('가계부-'+today()+'.csv','\ufeff'+rows.map(r=>r.map(q).join(',')).join('\r\n'),'text/csv');return false;
  },
  lock(){lock();return false},
  wipe(){if(confirm('이 기기의 가계부 내역을 모두 지울까요? 되돌릴 수 없습니다.')){localStorage.removeItem(KEY);localStorage.removeItem(PREV);lockScreen()}return false}
};

/* 더보기에서 한 칸을 저장해도 다른 칸에 적던 내용을 남깁니다 */
const formKey=f=>f.dataset.f+'|'+(f.elements.id?.value||'');
const changed=i=>i.type==='file'||i.type==='hidden'?false:i.type==='checkbox'?i.checked!==i.defaultChecked:i.tagName==='SELECT'?[...i.options].some(o=>o.selected!==o.defaultSelected)&&i.selectedIndex!==Math.max(0,[...i.options].findIndex(o=>o.defaultSelected)):i.value!==i.defaultValue;
function keepRender(done,fresh){
  const kept=[];
  if(tab==='more'&&!fresh)for(const f of document.querySelectorAll('form[data-f]'))if(f!==done)for(const i of f.elements)if(i.name&&changed(i))kept.push([formKey(f),i.name,i.value]);
  render();
  for(const[k,n,v]of kept){const f=[...document.querySelectorAll('form[data-f]')].find(x=>formKey(x)===k);if(f?.elements[n])f.elements[n].value=v}
}

/* ---------- 이벤트 ---------- */
let busy=false;
document.addEventListener('submit',async ev=>{
  ev.preventDefault();if(busy)return;busy=true;
  const el=ev.target,name=el.dataset.f,f={};
  for(const i of el.elements)if(i.name)f[i.name]=i.type==='checkbox'?i.checked:i.type==='file'?i.files[0]:i.value;
  try{
    const back=view.edit?view.back:null;
    const r=await forms[name](f);
    if(r!==false){if(back){tab=back.tab;view={...back.view}}const sec=el.closest('[data-sec]')?.dataset.sec;if(sec)view.sec=sec;if(D&&!['unlock','period','rmonth'].includes(name))await save();keepRender(el)}
  }catch(e){alert(e.message)}finally{busy=false}
});
document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-a]');if(!b||busy)return;
  const a=b.dataset.a,id=b.dataset.id;
  if(a==='shop'){
    const form=b.closest('form'),h=form.elements.shop,on=h.value!==id;h.value=on?id:'';
    form.querySelectorAll('[data-a=shop]').forEach(x=>x.classList.toggle('on',on&&x===b));
    if(on){if(D.set.cats.includes(D.set.shopCat[id]))form.elements.cat.value=D.set.shopCat[id];
      const p=D.set.shopPay[id]||D.tx.filter(t=>t.type==='expense'&&t.shop===id).sort((x,y)=>y.m-x.m)[0]?.pay;
      if(p&&[...form.elements.pay.options].some(o=>o.value===p))form.elements.pay.value=p}
    return;
  }
  if(a==='newcat'||a==='newshop'){
    const form=b.closest('form'),n=(prompt(a==='newcat'?'새 지출 분류 이름':'새 구매처 이름')||'').trim().replace(/,/g,' ').slice(0,20);if(!n)return;
    const list=a==='newcat'?D.set.cats:D.set.shops;
    if(!list.includes(n)){list.push(n);if(a==='newcat')keepName('cats',n);D.set.m=Date.now();save();
      if(a==='newcat')for(const k of['cat','splitCat'])form.elements[k].add(new Option(n,n));
      else{const x=document.createElement('button');x.type='button';x.dataset.a='shop';x.dataset.id=n;x.textContent=n;b.before(x)}}
    if(a==='newcat')form.elements.cat.value=n;
    return;
  }
  busy=true;
  try{
    const sec=b.closest('[data-sec]')?.dataset.sec;
    const r=await actions[a](id);
    if(r!==false){if(sec&&a!=='tab')view.sec=sec;if(D&&!['tab','cancel','type','quick','edit','subedit','mode','go','quickrange','cardedit','loanedit','quickedit','canceledit'].includes(a))await save();keepRender(null,['cardedit','loanedit','quickedit','canceledit','subedit','tab'].includes(a))}
  }catch(e){alert(e.message)}finally{busy=false}
});
document.addEventListener('input',ev=>{
  const i=ev.target;
  if(i.dataset.money!==undefined){const neg=i.value.trim().startsWith('-'),d=i.value.replace(/\D/g,'').slice(0,13);i.value=(neg?'-':'')+(d?Number(d).toLocaleString('ko-KR'):'')}
  if(i.dataset.live){view[i.dataset.live]=i.value;$('#rows').innerHTML=listRows()}
  if(i.name==='splitAmt'||i.name==='amount'){const f=i.form,s=f?.elements.splitAmt,r=$('#rest');if(s&&r)r.textContent=num(s.value)?'남은 '+won(num(f.elements.amount.value)-num(s.value))+'은 위의 분류로 저장됩니다.':''}
});
/* ≡ 손잡이를 끌어서 분류·구매처 순서 바꾸기 */
let drag=null;
document.addEventListener('pointerdown',ev=>{
  const h=ev.target.closest('[data-drag]');if(!h||drag||busy||ev.button)return;
  ev.preventDefault();
  const item=h.closest('.item'),list=item.parentElement;
  drag={h,item,list,kind:h.dataset.drag,id:ev.pointerId,y:ev.clientY,before:[...list.children].map(x=>x.dataset.n).join('\n')};
  h.setPointerCapture(ev.pointerId);item.classList.add('dragging');
  drag.timer=setInterval(()=>{const edge=90,d=drag.y<edge?-12:drag.y>innerHeight-edge?12:0;if(d){scrollBy(0,d);place()}},30);
});
function place(){
  const{item,list,y}=drag;
  const next=[...list.children].find(x=>{if(x===item)return false;const r=x.getBoundingClientRect();return y<r.top+r.height/2})||null;
  if(next!==item.nextElementSibling)list.insertBefore(item,next);
}
document.addEventListener('pointermove',ev=>{if(drag&&ev.pointerId===drag.id){drag.y=ev.clientY;last=Date.now();place()}});
async function drop(ev){
  if(!drag||ev.pointerId!==drag.id)return;
  const{item,list,kind,before,timer}=drag;drag=null;clearInterval(timer);item.classList.remove('dragging');
  const names=[...list.children].map(x=>x.dataset.n);
  if(!D||!item.isConnected||names.join('\n')===before)return;
  view.sec=list.closest('[data-sec]')?.dataset.sec;
  if(ev.type==='pointercancel'){keepRender();return}
  busy=true;
  try{D.set[kind]=names;D.set.m=Date.now();await save();keepRender()}catch(e){alert(e.message)}finally{busy=false}
}
document.addEventListener('pointerup',drop);
document.addEventListener('pointercancel',drop);

/* 10분 동안 쓰지 않으면 잠금 */
const check=()=>{if(D&&Date.now()-last>IDLE)lock()};
for(const e of['pointerdown','keydown','input','scroll'])document.addEventListener(e,()=>{check();last=Date.now()},{capture:true,passive:true});
setInterval(check,15000);
document.addEventListener('visibilitychange',check);
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
lockScreen();
