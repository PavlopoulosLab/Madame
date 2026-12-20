import { expect,test } from '@playwright/test';

const endpoint='http://127.0.0.1:47231/api/v1/';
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
      expect(designChecks.confounding).toContain('batch effects cannot be separated');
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
