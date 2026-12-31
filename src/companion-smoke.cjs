const assert = require('node:assert/strict');
const fs = require('node:fs');
const { readPreferences } = require('./preferences.cjs');
const { sizeFor, resizedBounds } = require('./position.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(check, description) {
  for (let i=0; i<60; i++) {
    if (await check()) return;
    await delay(40);
  }
  throw new Error(description);
}

module.exports = async ({openSettings,preferencesFile,win,settings,action,setCursorPoint,getPassthrough,checkSize,petBounds,screen,mouseInput}) => {
  const panel = await openSettings();
  const inspect = code => panel.webContents.executeJavaScript(code);
  const pet = code => win.webContents.executeJavaScript(code);
  const click = selector => inspect('document.querySelector('+JSON.stringify(selector)+').click()');
  const choose = async (key,value) => {
    const selector = typeof value==='boolean' ? 'input[name='+key+']' : 'input[name='+key+'][value="'+value+'"]';
    if(settings[key]!==value) await click(selector);
    await until(()=>settings[key]===value,'Preference did not apply: '+key);
    assert.equal(readPreferences(preferencesFile)[key],value);
  };
  assert.equal(await openSettings(),panel);
  assert.equal(await inspect("typeof require + ':' + typeof window.evan"),'undefined:undefined');
  assert.equal(await pet('typeof window.companion'),'undefined');
  assert.equal(await inspect('document.querySelector("[name=login]").disabled'),true);
  assert.ok((await inspect("window.companion.set('login',true)")).error,'Smoke must not write OS login items');
  assert.ok((await inspect("window.companion.set('scale',9)")).error);
  assert.ok((await inspect("window.companion.set('manualWalking',true)")).error);
  action('idle');
  await choose('frequency','quiet');
  await choose('roaming',true);
  await choose('roaming',false);
  await choose('bubbles',false);
  await pet('document.querySelector("#pet").click()');
  await until(()=>pet('!!window.petDiagnostics.snapshot().response'),'Hidden bubbles must not disable replies');
  assert.equal(await pet('document.querySelector("#bubble").hidden'),true);
  action('idle');
  for(const scale of [.75,1.25,1]){
    const previous = petBounds();
    await choose('scale',scale);
    const {width,height}=sizeFor(scale);
    await until(()=>pet('document.querySelector("#sprite").clientWidth === '+(width-16)), 'Renderer size mismatch');
    const layout = await checkSize('Pet scale ' + scale, {width,height});
    const bounds = petBounds(), workspace = win.getContentBounds();
    const area = screen.getDisplayMatching(previous).workArea;
    assert.deepEqual(bounds,resizedBounds(previous,{width,height},area),'Resizing moved the foot anchor');
    const x = workspace.x+layout.x, y = workspace.y+layout.y;
    assert.deepEqual([x,y],[bounds.x,bounds.y],'Rendered pet does not match the resized desktop position');
    setCursorPoint({x:x+2,y:y+2});
    await until(getPassthrough,'Corner must stay transparent');
    const faceX = width/2+Math.round(26*scale), faceY = 48+Math.round(104*scale);
    setCursorPoint({x:x+faceX,y:y+faceY});
    await until(()=>!getPassthrough(),'Face should be interactive');
    if (scale === 1.25) {
      await until(()=>pet('window.petDiagnostics.snapshot().gaze>.1'),'Gaze did not follow the pointer');
    }
    await mouseInput('mousePressed',faceX,faceY,1);
    await mouseInput('mouseReleased',faceX,faceY,0);
    await until(()=>pet('!!window.petDiagnostics.snapshot().response'),'Click missed the resized pet');
    action('idle');
    setCursorPoint({x:x-5,y:y-5});
    await until(getPassthrough,'Workspace outside the pet must pass through clicks');
    if (scale === 1.25) await until(()=>pet('window.petDiagnostics.snapshot().gaze===0'),'Gaze did not settle');
  }
  await choose('bubbles',true);
  await choose('frequency','normal');
  // Make the isolated profile temporarily unwritable without changing OS permissions.
  const backup = preferencesFile + '.saved';
  fs.renameSync(preferencesFile, backup);
  try {
    fs.mkdirSync(preferencesFile);
    try {
      const failed = await inspect("window.companion.set('frequency','quiet')");
      assert.equal(failed.frequency,'quiet');
      assert.match(failed.error,/未能保存/);
    } finally { fs.rmdirSync(preferencesFile); }
  } finally { fs.renameSync(backup, preferencesFile); }
  await choose('frequency','normal');
  await click('#done');
  await until(()=>panel.isDestroyed(),'Settings did not close');
  console.log('Companion settings and hover passed');
};
