import csv,datetime as dt
H='/home/user/';out='/mnt/project-files/options-explorer/public/'
def rd(p):return list(csv.DictReader(open(p)))
us=lambda s:dt.datetime.strptime(s,'%m/%d/%Y').date().isoformat()
vix={r['DATE'] if '-' in r['DATE'] else us(r['DATE']):float(r['CLOSE']) for r in rd(H+'datasets/finance-vix/data/vix-daily.csv')}
spx={r['date']:float(r['close']) for r in rd(H+'stefmolin/hands-on-data-analysis-with-pandas-2nd-edition/ch_07/data/sp500.csv')}
wti={r['Date']:float(r['Price']) for r in rd(H+'datasets/oil-prices/data/wti-daily.csv')}
ovx={us(r['DATE']):float(r['OVX']) for r in rd(H+'phykit/payoff-diagram/data/OVX_History.csv')}
for n,p,v in(('sp500',spx,vix),('wti',wti,ovx)):
    d=sorted(set(p)&set(v));open(out+f'history-{n}.csv','w').write('date,price,implied_vol\n'+''.join(f'{x},{p[x]:.2f},{v[x]:.2f}\n' for x in d))
    print(n,len(d),d[0],d[-1],'price days without vol',len([x for x in p if x not in v and d[0]<=x<=d[-1]]),'min',min((p[x],x) for x in d),'max vol',max((v[x],x) for x in d))
