const P=__dirname+'/../public/',D=require(P+'desk.js'),L=require(P+'strategies.js'),E=require(P+'engine.js');
const m={iv:.25,r:.04,q:.01},o={side:1,size:100,hedge:'daily',opt:false,edge:0,bps:0,rv:.25,shock:'none',seed:7},g=(id,x,n=600)=>D.many(L.find(s=>s.id===id).legs,100,m,{...o,...x},n);
const f=r=>['hedged','bare'].map(k=>k+' mean '+r[k].mean.toFixed(0)+' sd '+r[k].sd.toFixed(0)+' low '+r[k].low.toFixed(0)).join(' | ');
let bad=0;for(const s of L)for(const x of[{},{opt:true,edge:1,bps:2,shock:'crash'},{hedge:'band',side:-1,shock:'vol'},{hedge:'none'}]){const r=D.one(s.legs,100,m,{...o,...x}),w=Object.values(r.why).reduce((a,b)=>a+b,0),z=r.rows.at(-1);
 if(!(Math.abs(w-r.total)<1e-4*(1+Math.abs(r.v0))))bad++,console.log('sum',s.id,w,r.total);if(!isFinite(r.total))bad++;if(x.hedge==='none'&&Math.abs(r.total-r.bare)>1e-4)bad++,console.log('bare',s.id,r.total,r.bare)}
console.log('identity failures',bad);
for(const[n,x]of[['daily',{}],['weekly',{hedge:'weekly'}],['once',{hedge:'once'}],['daily+opt',{opt:true}],['rv40',{rv:.4}],['rv15',{rv:.15}],['crash',{shock:'crash'}],['crash+opt',{shock:'crash',opt:true}],['costs',{bps:2,edge:1}]])console.log('short call',n,f(g('long-call',x)));
const S=D.one(L[0].legs,100,m,{...o,rv:.4});console.log(S.why);
console.time('mc');for(const s of L){const a=g(s.id,{edge:1,bps:2},400),b=g(s.id,{edge:1,bps:2,opt:true},400);console.log(s.id.padEnd(22),f(a),'| +opt sd',b.hedged.sd.toFixed(0))}console.timeEnd('mc')
