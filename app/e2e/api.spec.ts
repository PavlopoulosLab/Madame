import { expect,test,type APIRequestContext } from '@playwright/test';

// one after another: the server allows one address four analyses at a time
test.describe.configure({mode:'default'});

const endpoint='/api/v1/'; // the server of playwright.config.ts
const program=async(request:APIRequestContext)=>(await (await request.get('/')).text()).match(/\/assets\/index-[\w-]+\.js/)![0];
const table='taxon\ts1\ts2\ts3\ts4\nx\t10\t15\t80\t85\ny\t90\t85\t20\t15';
const metadata='id\tgroup\ns1\tA\ns2\tA\ns3\tB\ns4\tB';
const settings={groupField:'group',groupA:'A',groupB:'B'};

test('API rejects invalid thresholds, filters and groups',async({request})=>{
 for(const change of [{groupB:'A'},{alpha:2},{alpha:0},{alpha:'abc'},{alpha:null},{minDepth:-5},{topN:1.5},{minPrevalence:1.5},{permutations:1},{filters:[{}]}]){
   const response=await request.post(endpoint+'differential',{data:{table,metadata,settings:{...settings,...change}}});
   expect(response.status(),JSON.stringify(change)).toBe(400);
 }
 const conflict=await request.post(endpoint+'report?alpha=abc',{data:{table,metadata,settings}});
 expect(conflict.status()).toBe(400);
});

test('the API refuses names it does not know, an example beside a table, and public data',async({request})=>{
 const ask=async(path:string,data:unknown)=>{const r=await request.post(endpoint+path,{data}); return [r.status(),(await r.json()).error];};
 expect(await ask('alpha',{table,metadta:metadata})).toEqual([400,expect.stringContaining('no "metadta" in the request. Allowed: table, taxonomy, metadata')]);
 expect(await ask('alpha?groupfield=group',{table,metadata})).toEqual([400,expect.stringContaining('no "groupfield" in the address')]);
 expect(await ask('alpha',{table,example:true})).toEqual([400,expect.stringContaining('cannot be combined with table')]);
 expect(await ask('alpha',{table,metadata:'id\tgroup\nS_1\tA'})).toEqual([422,expect.stringContaining('"s1"')]);
 expect((await request.get(endpoint+'public/mgnify/PRJEB1220')).status()).toBe(410);
 const wrong=await request.get(endpoint+'alpha');
 expect([wrong.status(),wrong.headers().allow]).toEqual([405,'POST, OPTIONS']);
});

test('API preserves measurement type through JSON, multipart and query inputs',async({request})=>{
 for (const relativeInput of [true,false]){
   const response=await request.post(endpoint+'differential',{data:{table,metadata,settings,relativeInput}});
   expect(response.status()).toBe(200);
   expect((await response.json()).methods).toHaveLength(relativeInput?2:4);
 }
 const form=await request.post(endpoint+'summary',{multipart:{table,relativeInput:'true'}});
 expect((await form.json()).isRelative).toBe(true);
 const query=await request.post(endpoint+'summary?relativeInput=true',{data:table});
 expect((await query.json()).isRelative).toBe(true);
});

test('API validates measurement flags, ranges and metadata, and records exclusions', async ({request})=>{
  const summary=endpoint+'summary';
  for (const change of [{filters:[{kind:'range', field:'group',min:5,max:2}]},
    {filters:[{kind:'in',field:'unknown',values:['A']}]},{alpha:1}]) {
    expect((await request.post(summary,{data:{table,metadata,settings:change}})).status()).toBe(400);
  }
  expect((await request.post(summary+'?relativeInput=maybe',{data:table})).status()).toBe(400);
  const response=await request.post(summary,{data:{table,metadata,settings:{excluded:['s4']}}});
  expect((await response.json()).settings.excluded).toEqual(['s4']);
});

test('differential results flag potential confounding in JSON and TSV', async ({request})=>{
  const data = {table,settings,metadata:'id\tgroup\tbatch\ns1\tA\t1\ns2\tA\t1\ns3\tB\t2\ns4\tB\t2'};
  for (const suffix of ['', '?format=tsv']) {
    const response = await request.post(endpoint+'differential'+suffix,{data});
    expect(response.status()).toBe(200);
    expect(response.headers()['x-madame-design-warning']).toBe('potential-confounding');
    if (!suffix) {
      const {designChecks} = await response.json();
      expect(designChecks.disjointFields).toEqual(['batch']);
      expect(designChecks.confounding).toMatch(/share no value of batch\..*does not by itself show a batch effect.*cannot be separated/);
    }
  }
  const balanced = await request.post(endpoint+'differential',{data:{...data,metadata:data.metadata.replace('s2\tA\t1','s2\tA\t2').replace('s3\tB\t2','s3\tB\t1')}});
  expect((await balanced.json()).designChecks.disjointFields).toEqual([]);
  expect(balanced.headers()['x-madame-design-warning']).toBeUndefined();
});

test('API rejects damaged abundance cells regardless of row and preserves exclusions', async ({request})=>{
  for (const bad of [2,21]) {
    const table = 'id\ts1\ts2\n'+Array.from({length:25},(_,j)=>'t'+(j+1)+'\t20\t'+(j+1===bad?'oops':30)).join('\n');
    const r=await request.post(endpoint+'summary',{data:{table}});
    expect(r.status()).toBe(422);
    expect(await r.text()).toContain('s2');
  }
  const r=await request.post(endpoint+'summary?minCount=30&minCountPrev=0.5',
    {data:{table:table+'\nz\t2\t2\t2\t2',metadata,settings:{excluded:['s3'],removedFeatures:['x'],minDepth:0}}});
  expect(await r.json()).toMatchObject({samples:{imported:4,kept:3,dropped:['s3']},taxa:{kept:1}});
});

test('API uses a paired design or explains why it cannot be fitted', async ({request})=>{
  const design={enabled:true,main:'group',block:'subject',covariates:[],standardise:true};
  const data={table:'id\ts1\ts2\ts3\ts4\ts5\ts6\nx\t10\t15\t80\t85\t9\t60\ny\t90\t85\t20\t15\t91\t40',
    metadata:'id\tgroup\tsubject\ns1\tA\tp1\ns2\tA\tp2\ns3\tB\tp1\ns4\tB\tp2\ns5\tA\tp3\ns6\tB\tp3',
    settings:{...settings,design}};
  const response=await request.post(endpoint+'differential',{data});
  const body=await response.json();
  expect(body.design).toMatchObject({formula:'~ group + subject',samples:6});
  expect(body.methods.map((m:{id:string})=>m.id)).toEqual(['clr_lm','aldex_glm','linda']);
  expect((await request.post(endpoint+'alpha',{data})).status()).toBe(400);
  const small=await request.post(endpoint+'differential',{data:{...data,table,metadata:data.metadata.split('\n').slice(0,5).join('\n')}});
  expect(small.status()).toBe(422);
});

test('addresses and methods that do not exist are refused, and HEAD answers like GET', async ({request})=>{
  for (const path of ['', 'health', 'openapi.json', 'example/table']) expect((await request.head(endpoint+path)).status(),path).toBe(200);
  expect((await request.head(endpoint+'share/'+'a'.repeat(24))).status()).toBe(405);
  for (const name of ['constructor','toString','__proto__']) expect((await request.post(endpoint+name,{data:{example:true}})).status(),name).toBe(404);
  for (const path of ['/%E0%A4%A','/api/v1/public/mgnify/%E0%A4%A']) expect((await request.get(path)).status(),path).toBe(400);
});

test('API names inputs of the wrong type and refuses tables that are too large, then keeps working', async ({request})=>{
  for (const data of [{table:5},{table,taxonomy:5},{table,metadata:5},{table,tableName:5}]) {
    const r=await request.post(endpoint+'summary',{data});
    expect(r.status(),JSON.stringify(data)).toBe(400);
    expect(await r.text()).toContain('must be text');
  }
  const ids=(p:string)=>Array.from({length:30000},(_,i)=>({id:p+i,metadata:null}));
  const biom=JSON.stringify({format:'Biological Observation Matrix 1.0.0',type:'OTU table',matrix_type:'sparse',matrix_element_type:'int',
    shape:[30000,30000],data:[[0,0,1]],rows:ids('f'),columns:ids('s')});
  const large=await request.post(endpoint+'summary',{data:{table:biom}});
  expect(large.status()).toBe(413);
  expect(await large.text()).toContain('5 million cells');
  expect((await request.post(endpoint+'summary',{data:{example:true}})).status()).toBe(200);
});

test('samples without a group take no part in the tests', async ({request})=>{
  const table=await (await request.get(endpoint+'example/table')).text();
  const rows=(await (await request.get(endpoint+'example/metadata')).text()).trim().split('\n').map(line=>line.split('\t'));
  const diagnosis=rows[0].indexOf('diagnosis');
  let k=0;
  const metadata=['id\tarm',...rows.slice(1).map(r=>r[0]+'\t'+(r[diagnosis]==='Control'?'arm'+(1+k++%2):'NA'))].join('\n');
  expect(k).toBe(24);
  const beta=await (await request.post(endpoint+'beta',{data:{table,metadata,settings:{groupField:'arm'}}})).json();
  expect(beta.permanova.pseudoF).toBeCloseTo(0.640209,5);
  expect(beta.permanova.p).toBeCloseTo(0.774,6);
  expect(beta.samplesWithoutGroup).toHaveLength(26);
});

test('the app is served compressed, revalidated and without a page for missing files', async ({request})=>{
  const missing=await request.get('/assets/missing-OLD.js');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).toContain('text/plain');
  expect((await request.get('/some/route')).headers()['content-type']).toContain('text/html');
  const file=await program(request), first=await request.get(file,{headers:{'Accept-Encoding':'br'}});
  expect(first.headers()).toMatchObject({'content-encoding':'br',vary:'Accept-Encoding'});
  const again=await request.get(file,{headers:{'Accept-Encoding':'br','If-None-Match':first.headers().etag}});
  expect(again.status()).toBe(304);
  expect(await again.body()).toHaveLength(0);
});

test('a snapshot is stored, opened and deleted, and its size limit counts what is stored', async ({request})=>{
  const {snapshots}=await (await request.get(endpoint+'health')).json();
  expect(snapshots).toEqual({enabled:true,days:30,maxMB:20});
  const dataset={name:'\u00e9t\u00e9 "payload":{',samples:['a'],features:['b'],counts:[[1.5]],taxonomy:{b:['k']}}, state={v:1,tab:'data'};
  const made=await (await request.post(endpoint+'share',{data:{dataset,state,unknown:1}})).json();
  expect(made.days).toBe(snapshots.days);
  const opened=await request.get(endpoint+'share/'+made.id);
  expect(await opened.json()).toEqual({id:made.id,createdAt:expect.any(String),expiresAt:made.expiresAt,dataset,state});
  expect(Number(opened.headers()['content-length'])).toBe((await opened.body()).length);
  const remove=(token:string)=>request.delete(endpoint+'share/'+made.id,{headers:{Authorization:'Bearer '+token}});
  expect((await remove('wrong')).status()).toBe(403);
  expect((await remove(made.deleteToken)).status()).toBe(200);
  expect((await request.get(endpoint+'share/'+made.id)).status()).toBe(404);
  // 1e20 takes 4 characters here and 21 in the stored file
  const grows=`{"dataset":{"samples":["a"],"features":["b"],"counts":[[${Array(1e6).fill('1e20').join()}]],"taxonomy":{}},"state":{"v":1}}`;
  const refused=await request.post(endpoint+'share',{headers:{'Content-Type':'application/json'},data:Buffer.from(grows)});
  expect(refused.status()).toBe(413);
});

test('one address cannot fill the analysis queue', async ({request})=>{
  const statuses=async()=>(await Promise.all(Array.from({length:8},()=>request.post(endpoint+'beta',{data:{example:true,settings:{permutations:9999}}})))).map(r=>r.status());
  const seen=await statuses();
  expect(new Set(seen)).toEqual(new Set([200,429]));
  expect(seen.filter(s=>s===200).length).toBeGreaterThanOrEqual(4);
  expect((await request.post(endpoint+'summary',{data:{example:true}})).status()).toBe(200);
});

test('limits count an IPv6 network once and ignore invented proxy entries', async ()=>{
  const {addressKey,clientIp}=await import('../server/security');
  for (const [address,key] of [
    ['192.0.2.7','192.0.2.7'],['192.0.2.7:4433','192.0.2.7'],['::ffff:192.0.2.7','192.0.2.7'],['::ffff:c000:207','192.0.2.7'],
    ['2001:db8:1:2:3:4:5:6','2001:db8:1:2::/64'],['2001:DB8:1:2::9','2001:db8:1:2::/64'],['[2001:db8:1:2::9]:443','2001:db8:1:2::/64'],
    ['2001:db8::1','2001:db8:0:0::/64'],['fe80::1%en0','fe80:0:0:0::/64'],['::1','0:0:0:0::/64'],['unknown','unknown'],
  ]) expect(addressKey(address),address).toBe(key);
  // without MADAME_TRUST_PROXY the header is not used at all
  const visitor={headers:{'x-forwarded-for':'10.0.0.1'},socket:{remoteAddress:'::ffff:192.0.2.7'}} as unknown as Parameters<typeof clientIp>[0];
  expect(clientIp(visitor)).toBe('192.0.2.7');
});

test('a crafted address or header does not hold the server up', async ({request})=>{
  const start=Date.now();
  await request.get('/a'+'/'.repeat(15000)+'x');
  await request.get('/',{headers:{'Accept-Encoding':'a'+' '.repeat(15000)+'x'}});
  expect(Date.now()-start).toBeLessThan(1000);
  // the usual forms still work
  expect((await request.get(endpoint+'health///')).status()).toBe(200);
  const file=await program(request), encoding=async(accept:string)=>(await request.get(file,{headers:{'Accept-Encoding':accept}})).headers()['content-encoding'];
  expect([await encoding('gzip;q=1.0, br;q=0'),await encoding('br ; q=0.5'),await encoding('identity')]).toEqual(['gzip','br',undefined]);
});

test('a differential analysis that needs too much memory is refused, and the report keeps its other parts', async ({request})=>{
  const n=1000, taxa=800, ids=Array.from({length:n},(_,j)=>'s'+j);
  const table=['id\t'+ids.join('\t'),...Array.from({length:taxa},(_,i)=>'t'+i+'\t'+ids.map((_,j)=>1+(i*7+j*3)%50).join('\t'))].join('\n');
  const metadata='id\tgroup\n'+ids.map((s,j)=>s+'\t'+(j%2?'A':'B')).join('\n');
  const refused=await request.post(endpoint+'differential',{data:{table,metadata,settings:{...settings,minPrevalence:0,minRelAbundance:0}}});
  expect(refused.status()).toBe(413);
  expect(await refused.text()).toContain('more memory than the server allows');
  const report=await (await request.post(endpoint+'report',{data:{table,metadata,settings:{...settings,minPrevalence:0,minRelAbundance:0,permutations:99}}})).json();
  expect(Object.keys(report)).toEqual(['summary','alpha','beta','note','notes']);
  expect((await request.post(endpoint+'differential',{data:{table:'id\ts1\ts2\ts3\ts4\nx\t10\t15\t80\t85\ny\t90\t85\t20\t15',metadata:'id\tgroup\ns1\tA\ns2\tA\ns3\tB\ns4\tB',settings}})).status()).toBe(200);
});

test('names that every object has are ordinary taxa, samples and values', async ({request})=>{
  const r=await request.post(endpoint+'summary',{data:{table:'id\tconstructor\t__proto__\ts3\ts4\ntoString\t10\t15\t80\t85\ny\t90\t85\t20\t15',
    taxonomy:'id\ttaxon\nz\tk__B',metadata:'id\tgroup\n__proto__\tA\ns3\tB',settings:{minDepth:0}}});
  expect(r.status()).toBe(200);
  const text=await r.text();
  expect(text).toContain('Taxonomy file matched 0 of 2');
  expect(text).toContain('2 sample(s) have no metadata row');
});
