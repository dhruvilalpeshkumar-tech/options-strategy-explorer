const E=require('../public/engine.js'),L=require('../public/strategies.js');
let bad=0;const ok=(n,a,b,t)=>{if(!(Math.abs(a-b)<=t)){bad++;console.log('FAIL',n,a,b)}};
// Hull: S=42 K=40 r=10% v=20% T=.5 -> 4.76 / 0.81 ; Hull greeks S=49 K=50 r=5% v=20% T=20/52
ok('hullC',E.option('C',42,40,.5,.1,0,.2).price,4.76,.005);ok('hullP',E.option('P',42,40,.5,.1,0,.2).price,.81,.005);
let h=E.option('C',49,50,.3846,.05,0,.2);ok('d',h.delta,.522,.001);ok('g',h.gamma,.066,.001);ok('th',h.theta*365,-4.31,.01);ok('v',h.vega*100,12.1,.05);ok('rho',h.rho*100,8.91,.01);
let n=0;for(const t of'CP')for(const S of[70,95,100,130])for(const T of[.01,.1,1])for(const q of[0,.03])for(const v of[.15,.6]){const f=(S,T,r,v)=>E.option(t,S,100,T,r,q,v),r=.04,g=f(S,T,r,v),e=1e-4;
const c=(k,x,tol)=>{n++;ok([t,S,T,q,v,k].join(),g[k],x,tol)};
c('delta',(f(S+e,T,r,v).price-f(S-e,T,r,v).price)/(2*e),1e-6);c('gamma',(f(S+e,T,r,v).delta-f(S-e,T,r,v).delta)/(2*e),1e-6);
c('theta',-(f(S,T+1e-6,r,v).price-f(S,T-1e-6,r,v).price)/2e-6/365,1e-5);c('vega',(f(S,T,r,v+e).price-f(S,T,r,v-e).price)/(2*e)/100,1e-6);c('rho',(f(S,T,r+e,v).price-f(S,T,r-e,v).price)/(2*e)/100,1e-6);
c('vanna',(f(S,T,r,v+e).delta-f(S,T,r,v-e).delta)/(2*e)/100,1e-6);c('charm',-(f(S,T+1e-6,r,v).delta-f(S,T-1e-6,r,v).delta)/2e-6/365,1e-5);c('vomma',(f(S,T,r,v+e).vega-f(S,T,r,v-e).vega)/(2*e)/100,1e-6);}
console.log(n,'finite-difference checks,',bad,'failures');
const m={iv:.25,r:.04,q:0};
for(const s of L){const S=100,F=E.front(s.legs),z=E.summary(s.legs,S,m),xs=E.grid(...E.range(s.legs,S,m.iv),241);
const line=['delta','gamma','theta','vega','rho'].map(g=>{const b=E.baseline(g,s.legs,S,m,xs);return g+'('+b.ref.toFixed(1)+')'+[Math.round(F*.75),F-1].map(d=>':'+E.zones(xs,xs.map(x=>E.position(s.legs,x,d,m)[g]),b).map(o=>o.kind[0]+Math.round(o.a)+'-'+Math.round(o.b)).join('/')).join('')}).join(' ');
console.log(s.id,'| cost',z.cost.toFixed(0),'max',z.max.toFixed(0),'min',z.min.toFixed(0),'be',z.be.map(x=>x.toFixed(1)).join(),'pop',(z.pop*100).toFixed(0),'\n   ',line)}
