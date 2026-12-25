const P=__dirname+'/../public/',M=require(P+'market.js'),E=require(P+'engine.js'),D=require(P+'desk.js'),L=require(P+'strategies.js'),fs=require('fs');
let bad=0;const ok=(n,a,b,t=1e-6)=>{if(!(Math.abs(a-b)<=t)){bad++;console.log('FAIL',n,a,b)}},is=(n,c)=>{if(!c){bad++;console.log('FAIL',n)}};
// Black-76, independent formula
const N=E.cdf,b76=(c,F,K,T,r,v)=>{const s=v*Math.sqrt(T),d=(Math.log(F/K)+s*s/2)/s,x=c?1:-1;return Math.exp(-r*T)*x*(F*N(x*d)-K*N(x*(d-s)))};
const fm={iv:.4,base:.4,r:.05,q:0,mult:1000,fut:true,S0:80};
for(const t of'CP')for(const K of[60,80,100]){const l=[{q:1,t,k:K,d:90}],T=90/365,p=E.position(l,80,0,fm),f=(F,T,r,v)=>1000*b76(t==='C',F,K,T,r,v),e=1e-4;
 ok('b76',p.price,f(80,T,.05,.4),1e-6);ok('b76 rho',p.rho,(f(80,T,.05+e,.4)-f(80,T,.05-e,.4))/2/e/100,1e-3);ok('b76 th',p.theta,-(f(80,T+1e-6,.05,.4)-f(80,T-1e-6,.05,.4))/2e-6/365,1e-2);ok('b76 d',p.delta,(f(80+e,T,.05,.4)-f(80-e,T,.05,.4))/2/e,1e-3)}
// Hull: Black put F=20 K=20 r=9% v=25% T=4/12 -> 1.12
ok('hull black',b76(false,20,20,4/12,.09,.25),1.12,.005);
for(const v of[.1,.4,1.5])ok('implied',E.implied('P',E.option('P',50,45,.2,.04,.01,v).price,50,45,.2,.04,.01),v,1e-6);
// build chains with a known skew, in several layouts
const S=250,r=.04,q=.01,sk=(k,d)=>.35-.25*Math.log(k/S)+.02*(d>40),exps=[['2027-01-22',28],['2027-02-19',56],['2027-03-19',84]],Ks=Array.from({length:41},(_,i)=>150+5*i),pr=(t,k,d)=>E.option(t,S,k,d/365,r,q,sk(k,d)).price;
const M3=['Jan','Feb','Mar'],long=d=>{const[y,m,x]=d.split('-');return`Fri ${M3[m-1]} ${x} ${y}`};
let cb='\n"TEST (TEST INC)",Last: 250.00,Change: 1.0\n"Date: December 25, 2026 at 3:59 PM EST",Bid: 249.9,Ask: 250.1,Size: 1*1,Volume: 1\nExpiration Date,Calls,Last Sale,Net,Bid,Ask,Volume,IV,Delta,Gamma,Open Interest,Strike,Puts,Last Sale,Net,Bid,Ask,Volume,IV,Delta,Gamma,Open Interest\n',lg='expiration,strike,type,bid,ask,underlying_price\n',yh='Contract Name\tLast Trade Date\tStrike\tLast Price\tBid\tAsk\tChange\t% Change\tVolume\tOpen Interest\tImplied Volatility\n';
for(const[d,n]of exps)for(const k of Ks){const c=pr('C',k,n),p=pr('P',k,n),b=x=>[(x*.99).toFixed(4),(x*1.01).toFixed(4)];cb+=[long(d),'X',0,0,...b(c),1,sk(k,n).toFixed(4),0,0,1,k.toFixed(2),'Y',0,0,...b(p),1,sk(k,n).toFixed(4),0,0,1].join()+'\n';
 for(const[t,x]of[['call',c],['put',p]])lg+=[d,k,t,...b(x),S].join()+'\n';yh+=[`TEST${d.slice(2).replace(/-/g,'')}C${String(k*1000).padStart(8,'0')}`,'12/24/2026 3:59 PM',k,c,...b(c),0,'0%','1,234',5,(sk(k,n)*100).toFixed(2)+'%'].join('\t')+'\n'}
const date=M.dayNo('2026-12-25');
for(const[n,t,o]of[['cboe',cb,{}],['long',lg,{date}],['yahoo',yh,{date,price:250}]]){const c=M.parse(t,o);is(n+' kind',c.kind==='chain');ok(n+' exps',c.exps.length,3);ok(n+' days',c.exps[1].d,56);ok(n+' S',c.S,250);const v=M.level(c,r,false);ok(n+' atm',v.iv,sk(250,56),n==='yahoo'?.03:.006);if(n!=='yahoo')ok(n+' q',v.q,q,.004);
 for(const s of L){const scale=v.iv/.25,legs=M.fit(c,s.legs.map(l=>({...l,k:l.t==='S'?0:S*Math.exp(Math.log(l.k/100)*scale)})),{S,r,q:v.q}),ks=legs.filter(l=>l.t!=='S');for(const l of ks){is(n+s.id+' listed',Ks.includes(l.k));ok(n+s.id+' vol',l.v,sk(l.k,l.d),n==='yahoo'?.04:.01)}ok(n+s.id+' distinct',new Set(ks.map(l=>l.k)).size,new Set(s.legs.filter(l=>l.t!=='S').map(l=>l.k)).size);
  if(n==='cboe'){const cost=E.summary(legs,S,{iv:v.iv,base:v.iv,r,q:v.q}).cost,mid=legs.reduce((a,l)=>a+l.q*100*(l.t==='S'?S:pr(l.t,l.k,l.d)),0);ok(s.id+' cost=mid',cost,mid,.05)}}}
for(const[t,w]of[['hello','table'],['a,b\n1,2\n3,4','heading'],['strike,bid,ask\n1,2,3\n2,3,4','calls'],['strike,type,bid,ask\n10,call,1,2\n11,call,1,2','expiry']]){let e='';try{M.parse(t)}catch(x){e=x.message}is('msg '+w+': '+e,e.includes(w))}
console.log('import and Black-76 failures',bad);
const m={iv:.25,r:.04,q:0},o={side:1,hedge:'daily',opt:false,edge:0,bps:1,level:1};
for(const f of['sp500','wti']){const h=M.parse(fs.readFileSync(P+`history-${f}.csv`,'utf8'));is('observed',h.observed);
 for(const id of['long-call','long-put','long-straddle','iron-condor'])for(const[n,x]of[['daily',{}],['full',{opt:true}],['none',{hedge:'none'}],['x0.9',{level:.9}]]){const l=L.find(s=>s.id===id).legs;console.time('t');const t=M.test(h,l,100,{...o,...x},{...m,fut:f==='wti'}),a=t.trades,av=g=>a.reduce((s,y)=>s+g(y),0)/a.length;for(const y of a){const w=Object.values(y.why).reduce((p,c)=>p+c,0);if(Math.abs(w-y.total)>1e-3)bad++}
 const w=a.reduce((p,c)=>c.total<p.total?c:p);console.log(f,id,n,a.length,'skip',t.skipped,'mean',av(y=>y.total).toFixed(0),'win',(100*av(y=>+(y.total>0))).toFixed(0),'worst',w.total.toFixed(0),w.date,'iv',av(y=>y.iv0).toFixed(3),'real',av(y=>y.real).toFixed(3))}}
console.log('failures',bad);
