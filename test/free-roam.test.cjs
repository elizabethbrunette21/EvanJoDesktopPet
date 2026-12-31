const test=require('node:test');
const assert=require('node:assert/strict');
const {SIZE}=require('../src/position.cjs');
const {FreeRoamMotion,isBlocked,nearestSafePosition,avoidanceState}=require('../src/free-roam.cjs');

test('被窗口覆盖且有空位时可见让路，不受日常走动偏好限制；安全后结束让路',()=>{
  const area={x:0,y:0,width:1400,height:1000},window={x:300,y:200,width:700,height:500};
  const controls={roaming:false};
  assert.deepEqual(avoidanceState({x:400,y:300},area,[window],controls),{yielding:true,hidden:false});
  assert.deepEqual(avoidanceState({x:79,y:300},area,[window],controls),{yielding:false,hidden:false});
  assert.deepEqual(controls,{roaming:false});
  assert.equal(isBlocked({x:80,y:300},area,[window]),false);
  assert.deepEqual(avoidanceState({x:80,y:300},area,[window]),{yielding:true,hidden:false});
  assert.deepEqual(avoidanceState({x:79.75,y:300},area,[window]),{yielding:false,hidden:false});
});

test('满屏、未知窗口或不允许移动时隐藏；拖动具有最高可见优先级',()=>{
  const area={x:0,y:0,width:1400,height:1000},window={x:300,y:200,width:700,height:500};
  const covered={x:400,y:300},safe={x:0,y:0};
  assert.deepEqual(avoidanceState(covered,area,[area]),{yielding:false,hidden:true});
  assert.deepEqual(avoidanceState(safe,area,[],{ready:false}),{yielding:false,hidden:true});
  for(const key of ['paused','resting']) {
    assert.deepEqual(avoidanceState(covered,area,[window],{[key]:true}),{yielding:false,hidden:true});
    assert.deepEqual(avoidanceState(safe,area,[window],{[key]:true}),{yielding:false,hidden:false});
  }
  assert.deepEqual(avoidanceState(safe,area,[],{visible:false}),{yielding:false,hidden:true});
  assert.deepEqual(avoidanceState(covered,area,[area],{dragging:true,ready:false,visible:false,paused:true,resting:true}),
    {yielding:false,hidden:false});
});

test('让路途中保护窗口改变时重新决定继续、隐藏或结束，不保留过时的让路状态',()=>{
  const area={x:0,y:0,width:1400,height:1000},window={x:300,y:200,width:700,height:500};
  const motion=new FreeRoamMotion({x:400,y:300});
  for(let i=0;i<30;i++)motion.step(1/60,true,area,[window]);
  const point=motion.snapshot();
  assert.deepEqual(avoidanceState(point,area,[window]),{yielding:true,hidden:false});
  assert.deepEqual(avoidanceState(point,area,[area]),{yielding:false,hidden:true});
  assert.deepEqual(avoidanceState(point,area,[]),{yielding:false,hidden:false});
});

test('显示角色选择最近完整安全空位，原位置安全时不移动，满屏返回null',()=>{
  const area={x:0,y:0,width:1400,height:1000},obstacle={x:300,y:200,width:700,height:500};
  assert.deepEqual(nearestSafePosition({x:0,y:0},area,[obstacle]),{x:0,y:0});
  const safe=nearestSafePosition({x:400,y:300},area,[obstacle]);
  assert.deepEqual(safe,{x:79,y:300});
  assert.equal(isBlocked(safe,area,[obstacle]),false);
  assert.ok(safe.x+SIZE.width+12<=obstacle.x);
  assert.equal(nearestSafePosition({x:400,y:300},area,[area]),null);
  const negativeArea={x:-1400,y:-200,width:1400,height:1000};
  const negativeObstacle={x:-1100,y:0,width:700,height:500};
  assert.deepEqual(nearestSafePosition({x:-1000,y:100},negativeArea,[negativeObstacle]),{x:-1321,y:100});
});

test('二维桌面移动平滑且以真实欧氏距离驱动步态，负坐标副屏不越界',()=>{
  const area={x:-1600,y:-200,width:1600,height:1000},m=new FreeRoamMotion({x:-1200,y:300},1,()=>.8);
  let total=0,previous=m.snapshot(),changedY=false;
  for(let i=0;i<1200;i++) {
    const s=m.step(1/60,true,area);
    const moved=Math.hypot(s.x-previous.x,s.y-previous.y);total+=moved;
    assert.ok(moved<=30/60+1e-8);assert.ok(s.speed>=0&&s.speed<=30);
    if(moved>1e-7)assert.ok(Math.abs(s.headingX*moved-(s.x-previous.x))<1e-9);
    assert.ok(s.x>=area.x&&s.x<=area.x+area.width-SIZE.width);
    assert.ok(s.y>=area.y&&s.y<=area.y+area.height-SIZE.height);
    assert.ok(Math.abs(s.offsetX)<=.5&&Math.abs(s.offsetY)<=.5);
    assert.equal(Math.abs(s.facing),1);assert.equal(s.blocked,false);
    changedY ||= Math.abs(s.y-300)>10;previous=s;
  }
  assert.ok(changedY);assert.ok(Math.abs(total-m.distance)<1e-7);
});

test('前台窗口出现即更新blocked；暂停的零步长不会移动，窗口离开立即恢复',()=>{
  const area={x:0,y:0,width:1400,height:1000},obstacle={x:300,y:200,width:700,height:500};
  const m=new FreeRoamMotion({x:400,y:300});
  const s=m.step(0,false,area,[obstacle]);assert.equal(s.blocked,true);
  assert.deepEqual([s.x,s.y],[400,300]);assert.equal(s.speed,0);
  assert.equal(isBlocked({x:400,y:300},area,[obstacle]),true);
  assert.equal(m.step(0,false,area,[]).blocked,false);
  assert.equal(isBlocked({x:0,y:0},area,[obstacle]),false);
});

test('被阅读窗口覆盖后从最近安全出口离开；满屏无空地则静止隐藏',()=>{
  const area={x:0,y:0,width:1400,height:1000},obstacle={x:300,y:200,width:700,height:500};
  const m=new FreeRoamMotion({x:400,y:300},-1,()=>.4);
  let escaped=false;
  for(let i=0;i<1200;i++) {
    const s=m.step(1/60,true,area,[obstacle]);
    if(!s.blocked){escaped=true;break;}
  }
  assert.ok(escaped);assert.equal(isBlocked(m.snapshot(),area,[obstacle]),false);
  const before={x:m.x,y:m.y};const blocked=m.step(.05,true,area,[area]);
  assert.equal(blocked.blocked,true);assert.equal(blocked.speed,0);assert.deepEqual({x:m.x,y:m.y},before);
  const tiny=new FreeRoamMotion({x:10,y:20});
  assert.equal(tiny.step(.05,true,{x:10,y:20,width:100,height:100}).blocked,true);
  assert.deepEqual([tiny.x,tiny.y],[10,20]);
});

test('随机目标在窗口另一侧时绕行，整个可见路径不穿过阅读窗口',()=>{
  const area={x:0,y:0,width:1500,height:1100},obstacle={x:600,y:420,width:250,height:250};
  const values=[.3,.95,.5];let randomIndex=0;
  const m=new FreeRoamMotion({x:100,y:400},1,()=>values[(randomIndex++)%values.length]);
  let reachedRight=false,detoured=false;
  for(let i=0;i<4000;i++) {
    const s=m.step(1/60,true,area,[obstacle]);
    assert.equal(s.blocked,false);assert.equal(isBlocked(s,area,[obstacle]),false);
    detoured ||= s.y<=152||s.y>=682;
    if(s.x>900){reachedRight=true;break;}
  }
  assert.ok(reachedRight);assert.ok(detoured);
});

test('停止与拖后重置无回跳；长帧不补跑，刷新率差异小',()=>{
  const area={x:0,y:0,width:2000,height:1300};
  const run=rate=>{const m=new FreeRoamMotion({x:100,y:100},1,()=>.75);for(let i=0;i<rate*2;i++)m.step(1/rate,true,area);return m;};
  const a=run(30),b=run(120);assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<.12);
  const m=run(60),before={x:m.x,y:m.y};m.step(10,true,area);
  assert.ok(distance(before,m)<=30*.05+1e-8);
  m.stop();const stopped=m.snapshot();m.step(.05,false,area);assert.deepEqual(m.snapshot(),stopped);
  m.reset({x:700,y:500});assert.deepEqual([m.x,m.y,m.snapshot().offsetY,m.snapshot().speed],[700,500,0,0]);
  const reset=m.snapshot();m.step(NaN,true,area);assert.deepEqual(m.snapshot(),reset);
});

test('相同窗口几何重复、重排序和元数据变化不重置路线或速度',()=>{
  const area={x:0,y:0,width:1600,height:1100};
  const a={x:650,y:400,width:250,height:250},b={x:1100,y:100,width:180,height:180};
  const m=new FreeRoamMotion({x:100,y:400},1,()=>.8);
  for(let i=0;i<60;i++)m.step(1/60,true,area,[a,b]);
  const snapshot=m.snapshot(),route=m.route,g=m.g,key=m.geometryKey;
  assert.ok(snapshot.speed>0);assert.ok(route.length>0);
  const reorderedArea={height:1100,width:1600,y:0,x:0,displayId:123};
  const reordered=[{height:b.height,width:b.width,y:b.y,x:b.x,title:'ignored'}, {...a}, {...a}];
  assert.deepEqual(m.step(0,false,reorderedArea,reordered),snapshot);
  assert.strictEqual(m.route,route);assert.strictEqual(m.g,g);assert.equal(m.geometryKey,key);
  const clone=new FreeRoamMotion({x:100,y:400},1,()=>.8);
  for(let i=0;i<60;i++)clone.step(1/60,true,area,[a,b]);
  for(let i=0;i<120;i++) {
    m.step(0,false,reorderedArea,i%2?reordered:[a,b]);
    m.step(1/60,true,reorderedArea,i%2?reordered:[a,b]);
    clone.step(1/60,true,area,[a,b]);
  }
  assert.deepEqual(m.snapshot(),clone.snapshot());
});

test('工作区缩小两像素不打断安全路线，行走保速，回应后仍走向原目标',()=>{
  const area={x:0,y:0,width:1500,height:1100},smaller={...area,height:1098};
  for(const greeting of [true,false]) {
    const m=new FreeRoamMotion({x:100,y:400},1,()=>.75);
    for(let i=0;i<60;i++)m.step(1/60,true,area);
    const target={...m.route[0]};
    assert.ok(m.velocity>0 && !isBlocked(target,smaller));
    if(greeting)m.stop();
    const before=m.snapshot();
    assert.deepEqual(m.step(0,false,smaller),before);
    assert.ok(m.step(1/60,true,smaller).speed>0);
    assert.deepEqual(m.route,[target]);
  }
});

test('首段仍安全时，后续目标越界或路径中段被挡也必须放弃旧路线',()=>{
  const area={x:0,y:0,width:1500,height:1100},smaller={...area,height:1098};
  const window={x:600,y:420,width:250,height:250},barrier={x:815,y:820,width:100,height:100};
  for(const obstructed of [false,true]) {
    const values=[.3,.95,obstructed ? .99 : .999];
    let i=0;
    const m=new FreeRoamMotion({x:100,y:400},1,()=>values[i++%values.length]);
    m.step(1/60,true,area,[window]);
    const [corner,target]=m.route,rects=obstructed?[window,barrier]:[window];
    assert.equal(isBlocked(corner,smaller,rects),false);
    assert.equal(isBlocked(target,smaller,rects),!obstructed);
    const middle={x:(corner.x+target.x)/2,y:(corner.y+target.y)/2};
    assert.equal(isBlocked(middle,smaller,rects),obstructed);
    const stopped=m.step(0,false,smaller,rects);
    assert.equal(stopped.speed,0);
    assert.deepEqual(m.route,[]);
  }
});

test('保护窗口真实改变时从当前位置重算，窗口离开立即丢弃旧让路路线',()=>{
  const area={x:0,y:0,width:1600,height:1100};
  const first={x:300,y:200,width:700,height:500};
  const m=new FreeRoamMotion({x:400,y:300},1,()=>.8);
  for(let i=0;i<30;i++)m.step(1/60,true,area,[first]);
  const position={x:m.x,y:m.y},oldRoute=m.route,oldTarget=oldRoute[0];
  assert.ok(oldTarget.x<position.x);assert.equal(m.escaping,true);
  const changed={x:0,y:0,width:position.x+40,height:900};
  m.step(0,false,area,[changed]);
  assert.deepEqual({x:m.x,y:m.y},position);assert.equal(m.velocity,0);assert.equal(m.route.length,0);
  const moving=m.step(1/60,true,area,[changed]);
  assert.ok(moving.x>position.x);assert.ok(m.route[0].x>position.x);assert.equal(m.escaping,true);
  const before={x:m.x,y:m.y};
  const safe=m.step(0,false,area,[]);
  assert.equal(safe.blocked,false);assert.equal(safe.speed,0);assert.equal(m.route.length,0);assert.equal(m.escaping,false);
  assert.deepEqual({x:m.x,y:m.y},before);
  for(let i=0;i<120;i++)m.step(1/60,false,area,[]);
  assert.deepEqual({x:m.x,y:m.y},before);assert.equal(m.route.length,0);
});

test('让路途中重复采样保留同一出口，安全后不残留让路路线',()=>{
  const area={x:0,y:0,width:1400,height:1000},obstacle={x:300,y:200,width:700,height:500};
  const m=new FreeRoamMotion({x:400,y:300},1);
  m.step(1/60,true,area,[obstacle]);
  const route=m.route,target=route[0];
  for(let i=0;i<60;i++) {
    const before=m.snapshot();
    assert.deepEqual(m.step(0,false,{...area},[{...obstacle}]),before);
    m.step(1/60,true,area,[obstacle]);
    assert.strictEqual(m.route,route);assert.strictEqual(m.route[0],target);
  }
  for(let i=0;i<1200&&m.escaping;i++)m.step(1/60,true,area,[obstacle]);
  assert.equal(m.escaping,false);assert.equal(m.route.length,0);assert.equal(m.velocity,0);
  assert.equal(isBlocked(m.snapshot(),area,[obstacle]),false);
});

test('固定正脸的反向起步和路径转折无需镜像停顿',()=>{
  const area={x:0,y:0,width:1600,height:1100};
  const m=new FreeRoamMotion({x:1000,y:400},1,()=>.1);
  const first=m.step(1/60,true,area);
  assert.ok(first.x<1000);assert.ok(first.speed>0);assert.equal(first.direction,-1);assert.equal(first.turning,false);
  m.reset({x:100,y:100});m.step(0,false,area);
  m.route=[{x:100.01,y:100},{x:20,y:100}];m.direction=1;
  m.step(1/60,true,area);
  assert.equal(m.x,100.01);
  const next=m.step(1/60,true,area);
  assert.ok(next.x<100.01);assert.ok(next.speed>0);assert.equal(next.turning,false);
});
function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}

test('长距离让路比散步快，仍从静止逐步加速，抵达后收步', () => {
  const area = {x:0,y:0,width:1400,height:1000};
  const rect = {x:300,y:200,width:700,height:500};
  const m = new FreeRoamMotion({x:400,y:300});
  let peak = 0, last = 0, elapsed = 0;
  for (;elapsed < 10; elapsed += 1/60) {
    const s = m.step(1/60, true, area, [rect]);
    peak = Math.max(peak, s.speed);
    assert.ok(Math.abs(s.speed - last) <= 155/60 + .001, [last,s.speed]);
    last = s.speed;
    if (!m.escaping) break;
  }
  assert.ok(peak > 30 && peak <= 54);
  assert.ok(elapsed < 7);
  assert.equal(last, 0);
  assert.equal(m.x, 79);
});

test('两个出口距离接近时，前台窗口轻微移动不会令让路来回掉头', () => {
  const area = {x:0,y:0,width:1600,height:920};
  const rect = {x:520,y:0,width:460,height:920};
  const m = new FreeRoamMotion({x:645,y:300});
  m.step(1/60,true,area,[rect]);
  assert.ok(m.route[0].x < m.x);
  const next = m.step(1/60,true,area,[{...rect,x:515}]);
  assert.equal(next.direction,-1);
  assert.ok(m.route[0].x < m.x);
});

test('切换尺寸后底部居中，负坐标副屏让路、避障和判定共用实际窗口大小',()=>{
  const {sizeFor, resizedBounds}=require('../src/position.cjs');
  const area={x:-1480,y:-140,width:1480,height:960};
  const start={x:-950,y:280,...SIZE};
  for(const scale of [.75,1,1.25]) {
    const size=sizeFor(scale), b=resizedBounds(start,size,area);
    assert.equal(b.x+size.width/2,start.x+SIZE.width/2);
    assert.equal(b.y+size.height,start.y+SIZE.height);
    const edge=resizedBounds({x:-210,y:564,...SIZE},size,area);
    assert.ok(edge.x+size.width<=0 && edge.y+size.height<=820);
    const rects=[{x:b.x+size.width-12,y:area.y,width:720,height:area.height}];
    const m=new FreeRoamMotion(b,1,()=>.75,size);
    for(let i=0;i<200 && avoidanceState(m,area,rects,{size}).yielding;i++) m.step(1/60,true,area,rects);
    assert.ok(m.x+size.width+12<=rects[0].x);
    assert.equal(isBlocked(m,area,rects,size),false);
    assert.equal(avoidanceState(m,area,rects,{size}).hidden,false);
  }
});
