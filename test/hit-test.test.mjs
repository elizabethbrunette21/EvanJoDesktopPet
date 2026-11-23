import test from 'node:test';
import assert from 'node:assert/strict';
import { hitsSprite } from '../src/sprite-hit.mjs';

test('透明空白和描边外缘不截鼠标，实体像素仍能点击；正确映射高分屏', () => {
  let alpha = 255; const sampled = [];
  const canvas = {
    width: 480, height: 520,
    getBoundingClientRect: () => ({ left: 8, top: 48, right: 200, bottom: 256, width: 192, height: 208 }),
    getContext: () => ({ getImageData: (x,y) => { sampled.push([x,y]); return { data: [0,0,0,alpha] }; } })
  };
  assert.equal(hitsSprite(canvas,104,152),true); assert.deepEqual(sampled.pop(),[240,260]);
  for (alpha of [0,1,31]) assert.equal(hitsSprite(canvas,104,152),false);
  alpha=32; assert.equal(hitsSprite(canvas,104,152),true);
  sampled.length=0;
  for(const [x,y] of [[7,100],[200,100],[100,47],[100,256],[NaN,100]]) assert.equal(hitsSprite(canvas,x,y),false);
  assert.equal(sampled.length,0);
});
